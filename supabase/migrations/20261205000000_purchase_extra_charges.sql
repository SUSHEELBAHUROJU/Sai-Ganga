-- Purchase extra charges: GST and other charges billed on a purchase.
--
-- The forms take the rate per kg (cost = rate × kg) and, separately, one
-- total for GST / other charges on the supplier's bill. Unlike transport
-- (paid to the transporter), these are paid to the supplier, so:
--   * the supplier ledger and passbook count cost + extra_charges as what a
--     purchase adds to the balance; a return credits back its share of the
--     extra charges along with the material at the purchase's rate
--   * the stock-check report (and so Reports → Cost per kg, which reads it)
--     prices material at landed cost: rate + (transport + extra charges)
--     spread over the kg kept, the same way transport already was.

alter table raw_material_purchases
  add column extra_charges numeric(10,2) not null default 0
  check (extra_charges >= 0);

alter table scrap_purchases
  add column extra_charges numeric(10,2) not null default 0
  check (extra_charges >= 0);

-- A returned quantity's share of the purchase's extra charges.
create or replace function purchase_return_extra(p_qty numeric, p_extra numeric, p_total_qty numeric)
returns numeric
language sql immutable as $$
  select case when p_total_qty > 0 then round(p_qty * coalesce(p_extra, 0) / p_total_qty, 2) else 0 end;
$$;

revoke execute on function purchase_return_extra(numeric, numeric, numeric) from public;
grant execute on function purchase_return_extra(numeric, numeric, numeric) to authenticated;

-- Same shape as 20260928000000 (not redefined since).
create or replace view supplier_ledger_balance
  with (security_invoker = true) as
with txn_totals as (
  select
    party_type,
    coalesce(supplier_id, scrap_dealer_id) as party_id,
    coalesce(sum(amount) filter (where type = 'due'), 0) as manual_due,
    coalesce(sum(amount) filter (where type = 'payment'), 0) as paid,
    coalesce(sum(amount) filter (where type = 'refund'), 0) as refunded
  from supplier_ledger_transactions
  group by party_type, coalesce(supplier_id, scrap_dealer_id)
),
supplier_returns as (
  select rp.supplier_id,
    sum(purchase_return_amount(r.quantity_kg, rp.price_per_kg, rp.cost, rp.total_qty_kg)
      + purchase_return_extra(r.quantity_kg, rp.extra_charges, rp.total_qty_kg)) as total
  from raw_material_purchase_returns r
  join raw_material_purchases rp on rp.id = r.purchase_id
  where rp.supplier_id is not null and rp.cost is not null
  group by rp.supplier_id
),
parties as (
  select
    'supplier'::text as party_type,
    s.id as party_id,
    s.name,
    s.phone,
    s.is_active,
    coalesce(p.total, 0) - coalesce(sr.total, 0) as purchased
  from raw_material_suppliers s
  left join (
    select supplier_id, sum(cost + extra_charges) as total
    from raw_material_purchases
    where supplier_id is not null and cost is not null
    group by supplier_id
  ) p on p.supplier_id = s.id
  left join supplier_returns sr on sr.supplier_id = s.id
  union all
  select
    'scrap_dealer'::text,
    d.id,
    d.name,
    d.phone,
    d.is_active,
    coalesce(p.total, 0)
  from scrap_dealers d
  left join (
    select scrap_dealer_id, sum(cost + extra_charges) as total
    from scrap_purchases
    where scrap_dealer_id is not null and cost is not null
    group by scrap_dealer_id
  ) p on p.scrap_dealer_id = d.id
)
select
  pa.party_type,
  pa.party_id,
  pa.name,
  pa.phone,
  pa.is_active,
  pa.purchased + coalesce(t.manual_due, 0) as total_purchased,
  coalesce(t.paid, 0) - coalesce(t.refunded, 0) as total_paid,
  pa.purchased + coalesce(t.manual_due, 0) + coalesce(t.refunded, 0) - coalesce(t.paid, 0) as balance
from parties pa
left join txn_totals t on t.party_type = pa.party_type and t.party_id = pa.party_id;

-- Same shape as 20261030010000 (with paid_by_customer_*); purchases and
-- returns now include GST / other charges.
create or replace function rpc_supplier_passbook(p_party_type text, p_party_id uuid)
returns table (
  id uuid,
  kind text,
  entry_date date,
  amount numeric,
  running_balance numeric,
  item_name text,
  quantity_kg numeric,
  price_per_kg numeric,
  payment_mode text,
  payment_app text,
  paid_to text,
  reference_no text,
  bank_account text,
  paid_by text,
  note text,
  created_at timestamptz,
  paid_by_customer_id uuid,
  paid_by_customer_name text
)
language sql stable as $$
  with events as (
    select
      rp.id, 'purchase'::text as kind, rp.entry_date, rp.cost + rp.extra_charges as amount,
      rt.name as item_name, rp.total_qty_kg as quantity_kg, rp.price_per_kg,
      null::text as payment_mode, null::text as payment_app, null::text as paid_to, null::text as reference_no,
      null::text as bank_account, null::text as paid_by, rp.notes as note, rp.created_at,
      null::uuid as paid_by_customer_id, null::text as paid_by_customer_name
    from raw_material_purchases rp
    left join raw_material_types rt on rt.id = rp.raw_material_type_id
    where p_party_type = 'supplier' and rp.supplier_id = p_party_id and rp.cost is not null

    union all

    select
      r.id, 'return', r.return_date,
      purchase_return_amount(r.quantity_kg, rp.price_per_kg, rp.cost, rp.total_qty_kg)
        + purchase_return_extra(r.quantity_kg, rp.extra_charges, rp.total_qty_kg),
      rt.name, r.quantity_kg,
      coalesce(rp.price_per_kg, case when rp.total_qty_kg > 0 then round(rp.cost / rp.total_qty_kg, 2) end),
      null, null, null, null, null, null, r.reason, r.created_at,
      null, null
    from raw_material_purchase_returns r
    join raw_material_purchases rp on rp.id = r.purchase_id
    left join raw_material_types rt on rt.id = rp.raw_material_type_id
    where p_party_type = 'supplier' and rp.supplier_id = p_party_id and rp.cost is not null

    union all

    select
      sp.id, 'purchase', sp.entry_date, sp.cost + sp.extra_charges,
      st.name, sp.quantity_kg, sp.price_per_kg,
      null, null, null, null, null, null, sp.notes, sp.created_at,
      null, null
    from scrap_purchases sp
    left join scrap_types st on st.id = sp.scrap_type_id
    where p_party_type = 'scrap_dealer' and sp.scrap_dealer_id = p_party_id and sp.cost is not null

    union all

    select
      t.id, t.type, t.date, t.amount,
      null, null, null,
      t.payment_mode, t.payment_app, t.paid_to, t.reference_no, t.bank_account, t.paid_by, t.note, t.created_at,
      c.id, c.name
    from supplier_ledger_transactions t
    left join ledger_transactions lt on lt.id = t.customer_ledger_txn_id
    left join customers c on c.id = lt.customer_id
    where t.party_type = p_party_type
      and coalesce(t.supplier_id, t.scrap_dealer_id) = p_party_id
  )
  select
    id, kind, entry_date, amount,
    sum(case when kind in ('payment', 'return') then -amount else amount end)
      over (order by entry_date, created_at, id rows between unbounded preceding and current row) as running_balance,
    item_name, quantity_kg, price_per_kg,
    payment_mode, payment_app, paid_to, reference_no, bank_account, paid_by, note, created_at,
    paid_by_customer_id, paid_by_customer_name
  from events
  order by entry_date desc, created_at desc, id desc;
$$;

-- Same shape as 20261013020000.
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
  -- Every known rate per material, dated.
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
    select id, count_date, lag(count_date) over (order by count_date) as prev_count_date
    from stock_counts
  ),
  -- Each material's count, paired with that material's own previous count.
  items as (
    select
      c.id as count_id, c.count_date, c.prev_count_date as period_prev_date,
      ci.raw_material_type_id as material_id, ci.quantity_kg,
      lag(c.count_date) over w as prev_date,
      lag(ci.quantity_kg) over w as prev_qty
    from stock_count_items ci
    join counts c on c.id = ci.count_id
    window w as (partition by ci.raw_material_type_id order by c.count_date)
  ),
  periods as (
    select
      i.*,
      raw_material_inflow_kg(i.material_id, i.prev_date) - i.prev_qty as c_start,
      raw_material_inflow_kg(i.material_id, i.count_date) - i.quantity_kg as c_end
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
      select sum(re.total_output_kg) from recycling_entries re
      where re.source_scrap_type_id = t.linked_scrap_type_id
        and re.output_mode = 'granules'
        and re.entry_date > c.prev_date and re.entry_date <= c.count_date
    ), 0) else 0 end,
    c.quantity_kg,
    c.c_end - c.c_start,
    round((c.c_end - c.c_start) * coalesce(c.rate, 0), 2),
    case when c.rate is null then round(abs(c.c_end - c.c_start), 2) else 0 end,
    coalesce((
      select sum(pe.quantity * pp.weight_kg)
      from production_entries pe
      join pipe_products pp on pp.id = pe.pipe_product_id
      where pe.entry_date > c.period_prev_date and pe.entry_date <= c.count_date
    ), 0),
    coalesce((
      select sum(fw.quantity_kg) from factory_waste_entries fw
      where fw.entry_date > c.period_prev_date and fw.entry_date <= c.count_date
    ), 0)
  from costed c
  join raw_material_types t on t.id = c.material_id
  order by c.count_date desc, t.name;
$$;
