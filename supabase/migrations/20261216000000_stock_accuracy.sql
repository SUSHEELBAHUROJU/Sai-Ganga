-- Stock accuracy: when things happened, and checks that surface what is off.
--
-- 1. Production and recycling record the run they came from (start → end,
--    date and time), and a stock count records the time it was taken. A
--    count dated the same day as a shift used to take the whole day's output
--    as "before the count". Now a run that straddles a count is split by
--    time: a 08:00–20:00 shift counted at 18:00 puts 10/12 of its output in
--    the period that ends at the count and 2/12 in the next one. Entries
--    saved before this (no times) keep the old rule: dated on or before the
--    count day = before the count. A count with no time = end of its day.
--
--    Purchases and returns are still dated only, so one dated on a count day
--    is taken as received before that count.
--
-- 2. Each stock-count line can carry a reason, used when the count is more
--    than the app expected (material can't appear from nowhere: a purchase or
--    recycling entry is missing, or an earlier count was wrong).
--
-- 3. Audit helpers read by Reports → Stock Check-up:
--      rpc_bill_sales_mismatches       active bills whose sale rows differ
--      resync_bill_sales               rewrite a bill's sale rows from the bill
--      rpc_production_reconciliation   operator kg vs stock production kg
--      rpc_possible_duplicate_recycling
--    and Reports → Stock Movement: rpc_daily_stock_movement.
--
-- Everything stays derived: adding a missed purchase or production entry
-- dated before a count moves that count's period at once.

-- =========================================================================
-- 1. Run times on production and recycling
-- =========================================================================
-- Wall-clock (factory local) times: every date in this app is a local date,
-- so local timestamps compare with them without any time zone arithmetic.
alter table production_entries
  add column started_at timestamp,
  add column ended_at timestamp,
  add constraint production_entries_run_times check (
    (started_at is null and ended_at is null)
    or (started_at is not null and ended_at is not null
        and ended_at > started_at
        and ended_at - started_at <= interval '31 days')
  );

alter table recycling_entries
  add column started_at timestamp,
  add column ended_at timestamp,
  add constraint recycling_entries_run_times check (
    (started_at is null and ended_at is null)
    or (started_at is not null and ended_at is not null
        and ended_at > started_at
        and ended_at - started_at <= interval '31 days')
  );

-- A timed entry belongs to the day its run started (a night shift from
-- 20:00 on the 15th is the 15th's production).
create or replace function entry_date_from_run_start()
returns trigger language plpgsql as $$
begin
  if new.started_at is not null then
    new.entry_date := new.started_at::date;
  end if;
  return new;
end;
$$;

create trigger production_entries_date_from_run
  before insert or update on production_entries
  for each row execute function entry_date_from_run_start();

create trigger recycling_entries_date_from_run
  before insert or update on recycling_entries
  for each row execute function entry_date_from_run_start();

-- Same pipe on the same day now merges only within the same run: a day
-- shift and a night shift stay two rows. Untimed rows (null, null) still
-- merge with each other exactly as before.
alter table production_entries drop constraint production_entries_date_product_unique;
alter table production_entries
  add constraint production_entries_date_product_run_unique
  unique nulls not distinct (entry_date, pipe_product_id, started_at, ended_at);

create or replace function add_production_quantities_batch(p_rows jsonb)
returns setof production_entries language plpgsql as $$
declare
  r jsonb;
  v_row production_entries;
  v_start timestamp;
  v_end timestamp;
begin
  for r in select * from jsonb_array_elements(p_rows)
  loop
    v_start := nullif(r->>'started_at', '')::timestamp;
    v_end := nullif(r->>'ended_at', '')::timestamp;
    insert into production_entries (entry_date, pipe_product_id, quantity, notes, started_at, ended_at)
    values (
      coalesce(v_start::date, (r->>'entry_date')::date),
      (r->>'pipe_product_id')::uuid,
      (r->>'quantity')::numeric,
      r->>'notes',
      v_start,
      v_end
    )
    on conflict on constraint production_entries_date_product_run_unique
    do update set
      quantity = production_entries.quantity + excluded.quantity,
      notes = coalesce(excluded.notes, production_entries.notes),
      updated_at = now()
    returning * into v_row;
    return next v_row;
  end loop;
  return;
end;
$$;

-- The single-line RPC from 20260728000000 named the dropped constraint's
-- columns; keep it working for untimed rows.
create or replace function add_production_quantity(
  p_entry_date date,
  p_pipe_product_id uuid,
  p_quantity numeric,
  p_notes text default null
) returns production_entries
language plpgsql
as $$
declare
  v_row production_entries;
begin
  insert into production_entries (entry_date, pipe_product_id, quantity, notes)
  values (p_entry_date, p_pipe_product_id, p_quantity, p_notes)
  on conflict on constraint production_entries_date_product_run_unique
  do update set
    quantity = production_entries.quantity + excluded.quantity,
    notes = coalesce(excluded.notes, production_entries.notes),
    updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

-- Moving entries to another date moves their run times by the same number
-- of days; a moved row merges only into a row for the same pipe and run.
create or replace function move_entries_date(
  p_production_ids uuid[],
  p_recycling_ids uuid[],
  p_new_date date
)
returns table (moved integer, merged integer)
language plpgsql as $$
declare
  rec production_entries;
  v_shift interval;
  v_moved integer := 0;
  v_merged integer := 0;
  v_count integer;
begin
  if p_new_date is null then
    raise exception 'A date is required';
  end if;

  for rec in
    select * from production_entries
    where id = any(coalesce(p_production_ids, '{}'))
      and entry_date <> p_new_date
    for update
  loop
    v_shift := (p_new_date - rec.entry_date) * interval '1 day';

    update production_entries
    set quantity = quantity + rec.quantity,
        notes = coalesce(notes, rec.notes),
        updated_at = now()
    where entry_date = p_new_date
      and pipe_product_id = rec.pipe_product_id
      and started_at is not distinct from rec.started_at + v_shift
      and ended_at is not distinct from rec.ended_at + v_shift;

    if found then
      delete from production_entries where id = rec.id;
      v_merged := v_merged + 1;
    else
      update production_entries
      set entry_date = p_new_date,
          started_at = started_at + v_shift,
          ended_at = ended_at + v_shift
      where id = rec.id;
    end if;
    v_moved := v_moved + 1;
  end loop;

  update recycling_entries
  set entry_date = p_new_date,
      started_at = started_at + (p_new_date - entry_date) * interval '1 day',
      ended_at = ended_at + (p_new_date - entry_date) * interval '1 day'
  where id = any(coalesce(p_recycling_ids, '{}'))
    and entry_date <> p_new_date;
  get diagnostics v_count = row_count;
  v_moved := v_moved + v_count;

  return query select v_moved, v_merged;
end;
$$;

-- =========================================================================
-- 2. Count time and per-line reasons
-- =========================================================================
alter table stock_counts add column count_time time;
alter table stock_count_items add column reason text;

-- The moment a count was taken; end of its day when no time was recorded.
create or replace function stock_count_at(p_date date, p_time time)
returns timestamp
language sql immutable as $$
  select case when p_time is null then (p_date + 1)::timestamp else p_date + p_time end;
$$;

create or replace function save_stock_count(p_date date, p_time time, p_notes text, p_items jsonb)
returns stock_counts
language plpgsql as $$
declare
  v_count stock_counts;
  v_item jsonb;
begin
  insert into stock_counts (count_date, count_time, notes)
  values (p_date, p_time, nullif(btrim(coalesce(p_notes, '')), ''))
  on conflict (count_date) do update
    set count_time = excluded.count_time, notes = excluded.notes, updated_at = now()
  returning * into v_count;

  delete from stock_count_items where count_id = v_count.id;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    insert into stock_count_items (count_id, raw_material_type_id, entry_mode, pack_kg, num_bags, quantity_kg, reason)
    values (
      v_count.id,
      (v_item->>'raw_material_type_id')::uuid,
      v_item->>'entry_mode',
      (v_item->>'pack_kg')::numeric,
      (v_item->>'num_bags')::numeric,
      (v_item->>'quantity_kg')::numeric,
      nullif(btrim(coalesce(v_item->>'reason', '')), '')
    );
  end loop;

  return v_count;
end;
$$;

revoke execute on function save_stock_count(date, time, text, jsonb) from public;
grant execute on function save_stock_count(date, time, text, jsonb) to authenticated;

-- =========================================================================
-- 3. Time-aware inflow
-- =========================================================================
-- Share of an entry that happened at or before a cut-off. Timed entries are
-- split by time; untimed ones count whole when dated on or before the
-- cut-off day.
create or replace function entry_share_before(
  p_entry_date date,
  p_started_at timestamp,
  p_ended_at timestamp,
  p_cut_date date,
  p_cut_at timestamp
)
returns numeric
language sql immutable as $$
  select case
    when p_cut_date is null then 0::numeric
    when p_started_at is null or p_ended_at is null
      then case when p_entry_date <= p_cut_date then 1::numeric else 0::numeric end
    when p_cut_at >= p_ended_at then 1::numeric
    when p_cut_at <= p_started_at then 0::numeric
    else (extract(epoch from p_cut_at - p_started_at) / extract(epoch from p_ended_at - p_started_at))::numeric
  end;
$$;

-- Everything that had come into a material's stock by a moment: opening +
-- purchases − returns (by date) + recycled granules (by run time).
create or replace function raw_material_inflow_kg(p_material_id uuid, p_upto date, p_upto_at timestamp)
returns numeric
language sql stable as $$
  select
    coalesce((
      select quantity from opening_balances
      where item_type = 'raw_material' and item_id = p_material_id
    ), 0)
    + coalesce((
      select sum(total_qty_kg) from raw_material_purchases
      where raw_material_type_id = p_material_id and entry_date <= p_upto
    ), 0)
    - coalesce((
      select sum(r.quantity_kg)
      from raw_material_purchase_returns r
      join raw_material_purchases rp on rp.id = r.purchase_id
      where rp.raw_material_type_id = p_material_id and r.return_date <= p_upto
    ), 0)
    + coalesce((
      select round(sum(re.total_output_kg
        * entry_share_before(re.entry_date, re.started_at, re.ended_at, p_upto, p_upto_at)), 3)
      from recycling_entries re
      join raw_material_types t on t.id = p_material_id
      where t.is_recycled_output
        and re.source_scrap_type_id = t.linked_scrap_type_id
        and re.output_mode = 'granules'
        and re.entry_date <= greatest(p_upto, p_upto_at::date)
    ), 0);
$$;

-- The date-only form now means "end of that day".
create or replace function raw_material_inflow_kg(p_material_id uuid, p_upto date)
returns numeric
language sql stable as $$
  select raw_material_inflow_kg(p_material_id, p_upto, (p_upto + 1)::timestamp);
$$;

revoke execute on function stock_count_at(date, time) from public;
revoke execute on function entry_share_before(date, timestamp, timestamp, date, timestamp) from public;
revoke execute on function raw_material_inflow_kg(uuid, date, timestamp) from public;
grant execute on function stock_count_at(date, time) to authenticated;
grant execute on function entry_share_before(date, timestamp, timestamp, date, timestamp) to authenticated;
grant execute on function raw_material_inflow_kg(uuid, date, timestamp) to authenticated;

-- Same columns as 20260928000000; live stock starts from the latest count at
-- the moment it was taken.
create or replace view raw_material_stock
  with (security_invoker = true) as
with last_count as (
  select distinct on (ci.raw_material_type_id)
    ci.raw_material_type_id, sc.count_date, sc.count_time, ci.quantity_kg
  from stock_count_items ci
  join stock_counts sc on sc.id = ci.count_id
  order by ci.raw_material_type_id, sc.count_date desc
),
returned as (
  select rp.raw_material_type_id, sum(r.quantity_kg) as total
  from raw_material_purchase_returns r
  join raw_material_purchases rp on rp.id = r.purchase_id
  group by rp.raw_material_type_id
),
base as (
  select
    t.id,
    t.name,
    t.is_active,
    t.is_recycled_output,
    coalesce(ob.quantity, 0) as opening_kg,
    coalesce(purch.total, 0) as purchased_kg,
    case when t.is_recycled_output then coalesce(recy.total, 0) else 0 end as recycled_output_kg,
    coalesce(ret.total, 0) as returned_kg,
    lc.count_date as last_count_date,
    lc.count_time as last_count_time,
    lc.quantity_kg as last_count_kg,
    lst.min_quantity
  from raw_material_types t
  left join opening_balances ob on ob.item_type = 'raw_material' and ob.item_id = t.id
  left join (
    select raw_material_type_id, sum(total_qty_kg) as total
    from raw_material_purchases
    group by raw_material_type_id
  ) purch on purch.raw_material_type_id = t.id
  left join (
    select source_scrap_type_id, sum(total_output_kg) as total
    from recycling_entries
    where output_mode = 'granules'
    group by source_scrap_type_id
  ) recy on t.is_recycled_output and recy.source_scrap_type_id = t.linked_scrap_type_id
  left join returned ret on ret.raw_material_type_id = t.id
  left join last_count lc on lc.raw_material_type_id = t.id
  left join low_stock_thresholds lst on lst.item_type = 'raw_material' and lst.item_id = t.id
),
stock as (
  select
    b.*,
    case
      when b.last_count_date is null
        then b.opening_kg + b.purchased_kg - b.returned_kg + b.recycled_output_kg
      else b.last_count_kg
        + b.opening_kg + b.purchased_kg - b.returned_kg + b.recycled_output_kg
        - raw_material_inflow_kg(b.id, b.last_count_date, stock_count_at(b.last_count_date, b.last_count_time))
    end as current_stock
  from base b
)
select
  s.id as raw_material_type_id,
  s.name,
  s.is_active,
  s.is_recycled_output,
  s.opening_kg,
  s.purchased_kg,
  s.recycled_output_kg,
  s.current_stock,
  s.min_quantity as low_stock_threshold,
  s.min_quantity is not null and s.current_stock < s.min_quantity as is_low_stock,
  s.returned_kg,
  s.last_count_date,
  s.last_count_kg
from stock s;

-- Most each material could have at a moment if none was used.
create or replace function rpc_expected_raw_material_stock(p_date date, p_time time)
returns table (raw_material_type_id uuid, expected_kg numeric)
language sql stable as $$
  select
    t.id,
    case
      when lc.count_date is null
        then raw_material_inflow_kg(t.id, p_date, stock_count_at(p_date, p_time))
      else lc.quantity_kg
        + raw_material_inflow_kg(t.id, p_date, stock_count_at(p_date, p_time))
        - raw_material_inflow_kg(t.id, lc.count_date, stock_count_at(lc.count_date, lc.count_time))
    end
  from raw_material_types t
  left join lateral (
    select sc.count_date, sc.count_time, ci.quantity_kg
    from stock_count_items ci
    join stock_counts sc on sc.id = ci.count_id
    where ci.raw_material_type_id = t.id and sc.count_date < p_date
    order by sc.count_date desc
    limit 1
  ) lc on true;
$$;

create or replace function rpc_expected_raw_material_stock(p_date date)
returns table (raw_material_type_id uuid, expected_kg numeric)
language sql stable as $$
  select * from rpc_expected_raw_material_stock(p_date, null::time);
$$;

revoke execute on function rpc_expected_raw_material_stock(date, time) from public;
grant execute on function rpc_expected_raw_material_stock(date, time) to authenticated;

-- =========================================================================
-- 4. Stock check report and its production, split at the count moment
-- =========================================================================
-- Same shape as 20261205000000.
create or replace function rpc_stock_check_report(p_from date, p_to date)
returns table (
  count_id uuid,
  prev_count_date date,
  count_date date,
  opening_count_date date,
  raw_material_type_id uuid,
  material_name text,
  is_recycled_output boolean,
  opening_kg numeric,
  purchased_kg numeric,
  returned_kg numeric,
  recycled_kg numeric,
  closing_kg numeric,
  consumed_kg numeric,
  consumed_cost numeric,
  unpriced_kg numeric,
  produced_kg numeric,
  factory_waste_kg numeric
)
language sql stable as $$
  with
  returns_by_purchase as (
    select purchase_id, sum(quantity_kg) as kg
    from raw_material_purchase_returns
    group by purchase_id
  ),
  rates as (
    select
      rp.raw_material_type_id as material_id, rp.entry_date as rate_date, rp.created_at,
      coalesce(rp.price_per_kg, case when rp.total_qty_kg > 0 then rp.cost / rp.total_qty_kg end)
        + case when rp.total_qty_kg - coalesce(r.kg, 0) > 0
            then (coalesce(rp.transport_charges, 0) + coalesce(rp.extra_charges, 0)) / (rp.total_qty_kg - coalesce(r.kg, 0))
            else 0 end as rate
    from raw_material_purchases rp
    left join returns_by_purchase r on r.purchase_id = rp.id
    union all
    select
      t.id, sp.entry_date, sp.created_at,
      (coalesce(sp.price_per_kg, case when sp.quantity_kg > 0 then sp.cost / sp.quantity_kg end)
        + case when sp.quantity_kg > 0 then (coalesce(sp.transport_charges, 0) + coalesce(sp.extra_charges, 0)) / sp.quantity_kg else 0 end)
        / (1 - st.loss_pct / 100)
    from scrap_purchases sp
    join scrap_types st on st.id = sp.scrap_type_id
    join raw_material_types t on t.is_recycled_output and t.linked_scrap_type_id = sp.scrap_type_id
  ),
  counts as (
    select id, count_date, count_time,
      lag(count_date) over (order by count_date) as prev_count_date,
      lag(count_time) over (order by count_date) as prev_count_time
    from stock_counts
  ),
  items as (
    select
      c.id as count_id, c.count_date, c.count_time,
      c.prev_count_date as period_prev_date, c.prev_count_time as period_prev_time,
      ci.raw_material_type_id as material_id, ci.quantity_kg,
      lag(c.count_date) over w as prev_date,
      lag(c.count_time) over w as prev_time,
      lag(ci.quantity_kg) over w as prev_qty
    from stock_count_items ci
    join counts c on c.id = ci.count_id
    window w as (partition by ci.raw_material_type_id order by c.count_date)
  ),
  periods as (
    select
      i.*,
      stock_count_at(i.count_date, i.count_time) as cut_at,
      stock_count_at(i.prev_date, i.prev_time) as prev_cut_at,
      stock_count_at(i.period_prev_date, i.period_prev_time) as period_prev_cut_at,
      raw_material_inflow_kg(i.material_id, i.prev_date, stock_count_at(i.prev_date, i.prev_time)) - i.prev_qty as c_start,
      raw_material_inflow_kg(i.material_id, i.count_date, stock_count_at(i.count_date, i.count_time)) - i.quantity_kg as c_end
    from items i
    where i.prev_date is not null
      and i.count_date between p_from and p_to
  ),
  costed as (
    select p.*, coalesce(latest.rate, first_after.rate) as rate
    from periods p
    left join lateral (
      select r.rate from rates r
      where r.material_id = p.material_id and r.rate is not null and r.rate_date <= p.count_date
      order by r.rate_date desc, r.created_at desc
      limit 1
    ) latest on true
    left join lateral (
      select r.rate from rates r
      where r.material_id = p.material_id and r.rate is not null
      order by r.rate_date, r.created_at
      limit 1
    ) first_after on true
  )
  select
    c.count_id,
    c.period_prev_date,
    c.count_date,
    c.prev_date,
    c.material_id,
    t.name,
    t.is_recycled_output,
    c.prev_qty,
    coalesce((
      select sum(rp.total_qty_kg) from raw_material_purchases rp
      where rp.raw_material_type_id = c.material_id
        and rp.entry_date > c.prev_date and rp.entry_date <= c.count_date
    ), 0),
    coalesce((
      select sum(r.quantity_kg)
      from raw_material_purchase_returns r
      join raw_material_purchases rp on rp.id = r.purchase_id
      where rp.raw_material_type_id = c.material_id
        and r.return_date > c.prev_date and r.return_date <= c.count_date
    ), 0),
    case when t.is_recycled_output then coalesce((
      select round(sum(re.total_output_kg * (
          entry_share_before(re.entry_date, re.started_at, re.ended_at, c.count_date, c.cut_at)
          - entry_share_before(re.entry_date, re.started_at, re.ended_at, c.prev_date, c.prev_cut_at))), 2)
      from recycling_entries re
      where re.source_scrap_type_id = t.linked_scrap_type_id
        and re.output_mode = 'granules'
        and re.entry_date >= c.prev_date - 31 and re.entry_date <= c.count_date
    ), 0) else 0 end,
    c.quantity_kg,
    c.c_end - c.c_start,
    round((c.c_end - c.c_start) * coalesce(c.rate, 0), 2),
    case when c.rate is null then round(abs(c.c_end - c.c_start), 2) else 0 end,
    coalesce((
      select round(sum(pe.quantity * pp.weight_kg * (
          entry_share_before(pe.entry_date, pe.started_at, pe.ended_at, c.count_date, c.cut_at)
          - entry_share_before(pe.entry_date, pe.started_at, pe.ended_at, c.period_prev_date, c.period_prev_cut_at))), 2)
      from production_entries pe
      join pipe_products pp on pp.id = pe.pipe_product_id
      where pe.entry_date >= c.period_prev_date - 31 and pe.entry_date <= c.count_date
    ), 0),
    coalesce((
      select sum(fw.quantity_kg) from factory_waste_entries fw
      where fw.entry_date > c.period_prev_date and fw.entry_date <= c.count_date
    ), 0)
  from costed c
  join raw_material_types t on t.id = c.material_id
  order by c.count_date desc, t.name;
$$;

create or replace function rpc_stock_check_production(p_from date, p_to date)
returns table (
  count_id uuid,
  pipe_product_id uuid,
  diameter_inches numeric,
  weight_kg numeric,
  pcs numeric,
  kg numeric
)
language sql stable as $$
  with counts as (
    select id, count_date, count_time,
      lag(count_date) over (order by count_date) as prev_count_date,
      lag(count_time) over (order by count_date) as prev_count_time
    from stock_counts
  ),
  shares as (
    select
      c.id, pe.pipe_product_id,
      pe.quantity * (
        entry_share_before(pe.entry_date, pe.started_at, pe.ended_at,
          c.count_date, stock_count_at(c.count_date, c.count_time))
        - entry_share_before(pe.entry_date, pe.started_at, pe.ended_at,
          c.prev_count_date, stock_count_at(c.prev_count_date, c.prev_count_time))
      ) as pcs
    from counts c
    join production_entries pe
      on pe.entry_date >= c.prev_count_date - 31 and pe.entry_date <= c.count_date
    where c.prev_count_date is not null
      and c.count_date between p_from and p_to
  )
  select
    s.id, pp.id, pp.diameter_inches, pp.weight_kg,
    round(sum(s.pcs), 2), round(sum(s.pcs * pp.weight_kg), 2)
  from shares s
  join pipe_products pp on pp.id = s.pipe_product_id
  group by s.id, pp.id, pp.diameter_inches, pp.weight_kg
  having sum(s.pcs) <> 0
  order by pp.diameter_inches, pp.weight_kg;
$$;

-- =========================================================================
-- 5. Operator production vs stock production
-- =========================================================================
-- Which stock figure an operator production type should match.
alter table salary_production_types
  add column stock_link text check (stock_link in ('pipes', 'granules'));

update salary_production_types set stock_link = 'granules'
where lower(name) like '%granule%' or lower(name) like '%dana%';
update salary_production_types set stock_link = 'pipes'
where stock_link is null and lower(name) like '%pipe%';

create or replace function rpc_production_reconciliation(p_from date, p_to date)
returns table (day date, stock_link text, operator_kg numeric, stock_kg numeric)
language sql stable as $$
  with op as (
    select sop.work_date as day, t.stock_link, sum(sop.quantity_kg) as kg
    from salary_operator_production sop
    join salary_production_types t on t.id = sop.production_type_id
    where t.stock_link is not null and sop.work_date between p_from and p_to
    group by sop.work_date, t.stock_link
  ),
  st as (
    select pe.entry_date as day, 'pipes'::text as stock_link, sum(pe.quantity * pp.weight_kg) as kg
    from production_entries pe
    join pipe_products pp on pp.id = pe.pipe_product_id
    where pe.entry_date between p_from and p_to
    group by pe.entry_date
    union all
    select re.entry_date, 'granules', sum(re.total_output_kg)
    from recycling_entries re
    where re.output_mode = 'granules' and re.entry_date between p_from and p_to
    group by re.entry_date
  )
  select
    coalesce(op.day, st.day),
    coalesce(op.stock_link, st.stock_link),
    coalesce(op.kg, 0),
    coalesce(st.kg, 0)
  from op
  full join st on st.day = op.day and st.stock_link = op.stock_link
  order by 1, 2;
$$;

revoke execute on function rpc_production_reconciliation(date, date) from public;
grant execute on function rpc_production_reconciliation(date, date) to authenticated;

-- =========================================================================
-- 6. Bills whose sale rows don't match the bill
-- =========================================================================
-- Bills created before 20260926030000 / 20261030000000 could end up with sale
-- rows that differ from their line items (a sale merged into the bill's row,
-- or a half-finished edit). Stock follows the sale rows; the customer was
-- charged by the bill.
create or replace function rpc_bill_sales_mismatches()
returns table (
  bill_id uuid,
  bill_number text,
  bill_date date,
  customer_name text,
  pipe_product_id uuid,
  diameter_inches numeric,
  weight_kg numeric,
  bill_pcs numeric,
  stock_pcs numeric
)
language sql stable as $$
  with bl as (
    select b.id, (li->>'pipe_product_id')::uuid as pid, sum((li->>'quantity_pcs')::numeric) as pcs
    from bills b
    cross join lateral jsonb_array_elements(coalesce(b.line_items, '[]'::jsonb)) li
    where b.status = 'active'
      and li->>'pipe_product_id' is not null
      and coalesce((li->>'quantity_pcs')::numeric, 0) > 0
    group by b.id, (li->>'pipe_product_id')::uuid
  ),
  sl as (
    select e.bill_id as id, e.pipe_product_id as pid, sum(e.quantity) as pcs
    from sales_entries e
    join bills b on b.id = e.bill_id
    where b.status = 'active'
    group by e.bill_id, e.pipe_product_id
  )
  select
    b.id, b.bill_number, b.bill_date, b.customer_name,
    pp.id, pp.diameter_inches, pp.weight_kg,
    coalesce(bl.pcs, 0), coalesce(sl.pcs, 0)
  from bl
  full join sl on sl.id = bl.id and sl.pid = bl.pid
  join bills b on b.id = coalesce(bl.id, sl.id)
  join pipe_products pp on pp.id = coalesce(bl.pid, sl.pid)
  where coalesce(bl.pcs, 0) <> coalesce(sl.pcs, 0)
  order by b.bill_date desc, b.bill_number, pp.diameter_inches, pp.weight_kg;
$$;

-- Rewrite a bill's sale rows from its line items — what update_bill_with_sales
-- does on every edit, without changing the bill.
create or replace function resync_bill_sales(p_bill_id uuid)
returns void
language plpgsql as $$
declare
  v_bill bills;
  v_line jsonb;
begin
  select * into v_bill from bills where id = p_bill_id for update;
  if not found then
    raise exception 'Bill not found' using errcode = 'P0002';
  end if;
  if v_bill.status <> 'active' then
    raise exception 'Bill % is voided', v_bill.bill_number using errcode = 'P0001';
  end if;

  perform set_config('sai_ganga.bill_sync', 'on', true);

  delete from sales_entries where bill_id = p_bill_id;

  for v_line in select * from jsonb_array_elements(coalesce(v_bill.line_items, '[]'::jsonb))
  loop
    if v_line->>'pipe_product_id' is not null and coalesce((v_line->>'quantity_pcs')::numeric, 0) > 0 then
      insert into sales_entries (entry_date, pipe_product_id, customer_id, quantity, notes, bill_id)
      values (
        v_bill.bill_date,
        (v_line->>'pipe_product_id')::uuid,
        v_bill.customer_id,
        (v_line->>'quantity_pcs')::numeric,
        'Billed: ' || v_bill.customer_name,
        v_bill.id
      );
    end if;
  end loop;

  perform set_config('sai_ganga.bill_sync', 'off', true);
end;
$$;

revoke execute on function rpc_bill_sales_mismatches() from public;
revoke execute on function resync_bill_sales(uuid) from public;
grant execute on function rpc_bill_sales_mismatches() to authenticated;
grant execute on function resync_bill_sales(uuid) to authenticated;

-- =========================================================================
-- 7. Recycling entries that look like the same batch saved twice
-- =========================================================================
-- Same scrap source, dated within a day of each other, and either the same
-- kg or overlapping run times.
create or replace function rpc_possible_duplicate_recycling(p_from date, p_to date)
returns table (
  source_scrap_type_id uuid,
  scrap_name text,
  first_id uuid,
  first_date date,
  first_kg numeric,
  second_id uuid,
  second_date date,
  second_kg numeric,
  same_kg boolean,
  runs_overlap boolean
)
language sql stable as $$
  select
    a.source_scrap_type_id, st.name,
    a.id, a.entry_date, a.total_output_kg,
    b.id, b.entry_date, b.total_output_kg,
    a.total_output_kg = b.total_output_kg,
    coalesce(a.started_at < b.ended_at and b.started_at < a.ended_at, false)
  from recycling_entries a
  join recycling_entries b
    on b.source_scrap_type_id = a.source_scrap_type_id
   and b.output_mode = a.output_mode
   and b.id <> a.id
   and (b.entry_date, b.created_at, b.id) > (a.entry_date, a.created_at, a.id)
   and b.entry_date between a.entry_date - 1 and a.entry_date + 1
  join scrap_types st on st.id = a.source_scrap_type_id
  where a.output_mode = 'granules'
    and (a.entry_date between p_from and p_to or b.entry_date between p_from and p_to)
    and (
      a.total_output_kg = b.total_output_kg
      or coalesce(a.started_at < b.ended_at and b.started_at < a.ended_at, false)
    )
  order by a.entry_date desc;
$$;

revoke execute on function rpc_possible_duplicate_recycling(date, date) from public;
grant execute on function rpc_possible_duplicate_recycling(date, date) to authenticated;

-- =========================================================================
-- 8. Daily opening, in, out and closing stock
-- =========================================================================
-- One row per item per day (at most 93 days). Pipes are in pcs, raw
-- material and scrap in kg. Raw material use is only known from counts, so
-- its "out" shows on count days: what the count found missing.
create or replace function rpc_daily_stock_movement(p_from date, p_to date)
returns table (
  item_kind text,
  item_id uuid,
  item_name text,
  diameter_inches numeric,
  weight_kg numeric,
  day date,
  opening numeric,
  inward numeric,
  outward numeric,
  closing numeric,
  counted numeric
)
language sql stable as $$
  with
  days as (
    select d::date as day
    from generate_series(p_from, least(p_to, p_from + 92), interval '1 day') d
  ),
  last_day as (select max(day) as day from days),

  pipe_moves as (
    select pipe_product_id as id, entry_date as day, quantity as inward, 0::numeric as outward
    from production_entries
    where entry_date <= (select day from last_day)
    union all
    select e.pipe_product_id, e.entry_date, 0, e.quantity
    from sales_entries e
    left join bills b on b.id = e.bill_id
    where (b.id is null or b.status = 'active') and e.entry_date <= (select day from last_day)
  ),
  pipe_before as (
    select id, sum(inward - outward) as net from pipe_moves where day < p_from group by id
  ),
  pipe_day as (
    select id, day, sum(inward) as inward, sum(outward) as outward
    from pipe_moves where day >= p_from group by id, day
  ),
  pipe_rows as (
    select
      'pipe'::text as item_kind, p.id as item_id, null::text as item_name,
      p.diameter_inches, p.weight_kg, d.day,
      coalesce(pd.inward, 0) as inward, coalesce(pd.outward, 0) as outward,
      coalesce(ob.quantity, 0) + coalesce(pb.net, 0)
        + sum(coalesce(pd.inward, 0) - coalesce(pd.outward, 0)) over (partition by p.id order by d.day) as closing,
      null::numeric as counted
    from pipe_products p
    cross join days d
    left join pipe_day pd on pd.id = p.id and pd.day = d.day
    left join pipe_before pb on pb.id = p.id
    left join opening_balances ob on ob.item_type = 'pipe_product' and ob.item_id = p.id
  ),

  scrap_moves as (
    select scrap_type_id as id, entry_date as day, quantity_kg as inward, 0::numeric as outward
    from scrap_purchases where entry_date <= (select day from last_day)
    union all
    select scrap_type_id, entry_date, quantity_kg, 0
    from factory_waste_entries where entry_date <= (select day from last_day)
    union all
    select re.source_scrap_type_id, re.entry_date, 0, re.total_output_kg / (1 - st.loss_pct / 100)
    from recycling_entries re
    join scrap_types st on st.id = re.source_scrap_type_id
    where re.output_mode = 'granules' and re.total_output_kg > 0
      and re.entry_date <= (select day from last_day)
  ),
  scrap_before as (
    select id, sum(inward - outward) as net from scrap_moves where day < p_from group by id
  ),
  scrap_day as (
    select id, day, sum(inward) as inward, sum(outward) as outward
    from scrap_moves where day >= p_from group by id, day
  ),
  scrap_rows (item_kind, item_id, item_name, diameter_inches, weight_kg, day, inward, outward, closing, counted) as (
    select
      'scrap'::text, s.id, s.name, null::numeric, null::numeric, d.day,
      coalesce(sd.inward, 0), round(coalesce(sd.outward, 0), 2),
      round(coalesce(ob.quantity, 0) + coalesce(sb.net, 0)
        + sum(coalesce(sd.inward, 0) - coalesce(sd.outward, 0)) over (partition by s.id order by d.day), 2),
      null::numeric
    from scrap_types s
    cross join days d
    left join scrap_day sd on sd.id = s.id and sd.day = d.day
    left join scrap_before sb on sb.id = s.id
    left join opening_balances ob on ob.item_type = 'scrap' and ob.item_id = s.id
  ),

  raw_days as (
    select (p_from - 1) as day
    union all
    select day from days
  ),
  raw_close as (
    select
      t.id, t.name, d.day,
      raw_material_inflow_kg(t.id, d.day, (d.day + 1)::timestamp) as inflow_end,
      case
        when lc.count_date is null then raw_material_inflow_kg(t.id, d.day, (d.day + 1)::timestamp)
        else lc.quantity_kg
          + raw_material_inflow_kg(t.id, d.day, (d.day + 1)::timestamp)
          - raw_material_inflow_kg(t.id, lc.count_date, stock_count_at(lc.count_date, lc.count_time))
      end as closing,
      case when lc.count_date = d.day then lc.quantity_kg end as counted
    from raw_material_types t
    cross join raw_days d
    left join lateral (
      select sc.count_date, sc.count_time, ci.quantity_kg
      from stock_count_items ci
      join stock_counts sc on sc.id = ci.count_id
      where ci.raw_material_type_id = t.id and sc.count_date <= d.day
      order by sc.count_date desc
      limit 1
    ) lc on true
  ),
  raw_rows (item_kind, id, name, diameter_inches, weight_kg, day, inward, opening, closing, counted) as (
    select
      'raw'::text, id, name, null::numeric, null::numeric, day,
      inflow_end - lag(inflow_end) over w as inward,
      lag(closing) over w as opening,
      closing,
      counted
    from raw_close
    window w as (partition by id order by day)
  )

  select item_kind, item_id, item_name, diameter_inches, weight_kg, day,
    closing - inward + outward, inward, outward, closing, counted
  from pipe_rows
  union all
  select r.item_kind, r.item_id, r.item_name, r.diameter_inches, r.weight_kg, r.day,
    r.closing - r.inward + r.outward, r.inward, r.outward, r.closing, r.counted
  from scrap_rows r
  union all
  select 'raw', r.id, r.name, null, null, r.day,
    round(r.opening, 2), round(r.inward, 2),
    round(r.opening + r.inward - r.closing, 2),
    round(r.closing, 2), r.counted
  from raw_rows r
  where r.day >= p_from
  order by 1, 3, 4, 5, 6;
$$;

revoke execute on function rpc_daily_stock_movement(date, date) from public;
grant execute on function rpc_daily_stock_movement(date, date) to authenticated;
