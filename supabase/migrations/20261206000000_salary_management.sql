-- Salary & wages (Settings → Salary & Wages).
--
-- Three kinds of worker, each paid differently:
--   operator   — paid per kg produced, weekly (Mon–Sun), plus any extra
--                daily wage for non-production work
--   daily_wage — paid per day present, weekly (Mon–Sun)
--   employee   — fixed monthly salary, optionally cut for days absent
--
-- What a worker earned for a week or a month is never stored: it is worked
-- out from the saved work records (production lines, extra wages,
-- attendance) and the rate in force on each day. So a period can't hold two
-- conflicting salary figures, and correcting a day's attendance corrects the
-- salary with it.
--
-- History is kept, never rewritten:
--   * a rate change is a new row in salary_rates from a date, so earlier
--     weeks keep the rate they were worked at;
--   * a production line carries the rate per kg it was paid at;
--   * a payment is never edited or deleted — a mistaken one is voided (it
--     stays, struck through, with the reason);
--   * a worker is deactivated, not deleted.
--
-- Every cash payment also books an expense under the Weekly Salary / Monthly
-- Salary expense type, so the Expenses report and the cost of making 1 kg of
-- pipe include wages without entering them twice. That expense belongs to
-- the payment: it can only be changed by voiding the payment.

-- =========================================================================
-- 1. Workers and their rates
-- =========================================================================
create table salary_workers (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in ('operator', 'daily_wage', 'employee')),
  name text not null check (btrim(name) <> ''),
  phone text,
  -- Employees only: 'fixed' pays the full monthly salary; 'attendance' cuts
  -- one day's pay (salary ÷ days in the month) for each day absent.
  salary_mode text not null default 'fixed' check (salary_mode in ('fixed', 'attendance')),
  notes text,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The same name twice in one category would make attendance rows and
-- reports ambiguous.
create unique index salary_workers_name_unique on salary_workers (category, lower(btrim(name)));

create trigger set_salary_workers_updated_at before update on salary_workers
  for each row execute function set_updated_at();

-- Daily wage rate (daily_wage) or monthly salary (employee), from a date.
-- The rate for a day is the latest row on or before it.
create table salary_rates (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references salary_workers(id) on delete restrict,
  effective_from date not null,
  rate numeric(12,2) not null check (rate >= 0),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (worker_id, effective_from)
);

create trigger set_salary_rates_updated_at before update on salary_rates
  for each row execute function set_updated_at();

-- =========================================================================
-- 2. Operators: production lines and extra wages
-- =========================================================================
create table salary_production_types (
  id uuid primary key default gen_random_uuid(),
  name text not null check (btrim(name) <> ''),
  -- Suggested rate for a new line; each line keeps the rate it was paid at.
  default_rate_per_kg numeric(10,4) not null default 0 check (default_rate_per_kg >= 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index salary_production_types_name_unique on salary_production_types (lower(btrim(name)));

create trigger set_salary_production_types_updated_at before update on salary_production_types
  for each row execute function set_updated_at();

insert into salary_production_types (name, sort_order) values
  ('Normal Pipes', 1),
  ('Recycled Pipe Granules', 2);

create table salary_operator_production (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references salary_workers(id) on delete restrict,
  work_date date not null,
  production_type_id uuid not null references salary_production_types(id) on delete restrict,
  quantity_kg numeric(12,3) not null check (quantity_kg > 0),
  rate_per_kg numeric(10,4) not null check (rate_per_kg >= 0),
  -- Exact decimal maths, rounded to paise once, here.
  amount numeric(14,2) generated always as (round(quantity_kg * rate_per_kg, 2)) stored,
  notes text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_salary_operator_production_date on salary_operator_production (work_date);
create index idx_salary_operator_production_worker on salary_operator_production (worker_id, work_date);

create trigger set_salary_operator_production_updated_at before update on salary_operator_production
  for each row execute function set_updated_at();

create table salary_operator_extra_wages (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references salary_workers(id) on delete restrict,
  work_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  description text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_salary_operator_extra_date on salary_operator_extra_wages (work_date);
create index idx_salary_operator_extra_worker on salary_operator_extra_wages (worker_id, work_date);

create trigger set_salary_operator_extra_wages_updated_at before update on salary_operator_extra_wages
  for each row execute function set_updated_at();

-- =========================================================================
-- 3. Attendance — one mark per worker per day
-- =========================================================================
create table salary_attendance (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references salary_workers(id) on delete restrict,
  att_date date not null,
  status text not null check (status in ('present', 'absent', 'paid_leave', 'weekly_off', 'holiday')),
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (worker_id, att_date)
);

create index idx_salary_attendance_date on salary_attendance (att_date);

create trigger set_salary_attendance_updated_at before update on salary_attendance
  for each row execute function set_updated_at();

-- =========================================================================
-- 4. Payments — append-only
-- =========================================================================
create table salary_payments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references salary_workers(id) on delete restrict,
  paid_on date not null,
  amount numeric(12,2) not null check (amount > 0),
  -- 'salary' pays a week or month (period set); 'advance' is money given
  -- ahead, not tied to a period.
  kind text not null check (kind in ('salary', 'advance')),
  -- 'advance_adjust' settles part of a period from an advance already given:
  -- no cash moves, so it books no expense.
  method text not null check (method in ('cash', 'upi', 'bank', 'advance_adjust')),
  period_start date,
  period_end date,
  notes text,
  voided_at timestamptz,
  void_reason text,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  check ((kind = 'salary') = (period_start is not null and period_end is not null)),
  check (kind = 'salary' or (period_start is null and period_end is null)),
  check (period_end is null or period_end >= period_start),
  check (kind = 'salary' or method <> 'advance_adjust'),
  check (voided_at is null or btrim(coalesce(void_reason, '')) <> '')
);

create index idx_salary_payments_worker on salary_payments (worker_id, paid_on);
create index idx_salary_payments_paid_on on salary_payments (paid_on);
create index idx_salary_payments_period on salary_payments (worker_id, period_start);

-- The expense a cash payment booked (see section 6).
alter table expenses
  add column salary_payment_id uuid unique references salary_payments(id) on delete restrict;

-- =========================================================================
-- 5. Rules the database enforces
-- =========================================================================

/** The worker's category, or null when there is no such worker. */
create or replace function salary_worker_category(p_worker_id uuid)
returns text
language sql
stable
as $$
  select category from salary_workers where id = p_worker_id
$$;

create or replace function salary_rates_guard()
returns trigger
language plpgsql
as $$
declare
  v_category text := salary_worker_category(new.worker_id);
begin
  if v_category = 'operator' then
    raise exception 'Operators are paid per kg — they have no daily or monthly rate' using errcode = 'P0001';
  end if;
  if v_category = 'employee' and extract(day from new.effective_from) <> 1 then
    raise exception 'A monthly salary change starts from the 1st of a month' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger salary_rates_guard before insert or update on salary_rates
  for each row execute function salary_rates_guard();

create or replace function salary_operator_work_guard()
returns trigger
language plpgsql
as $$
begin
  if salary_worker_category(new.worker_id) is distinct from 'operator' then
    raise exception 'Production and extra wages are recorded for operators only' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger salary_operator_production_guard before insert or update on salary_operator_production
  for each row execute function salary_operator_work_guard();
create trigger salary_operator_extra_wages_guard before insert or update on salary_operator_extra_wages
  for each row execute function salary_operator_work_guard();

create or replace function salary_attendance_guard()
returns trigger
language plpgsql
as $$
declare
  v_category text := salary_worker_category(new.worker_id);
begin
  if v_category = 'operator' then
    raise exception 'Operators are paid per kg — attendance is not kept for them' using errcode = 'P0001';
  end if;
  if v_category = 'daily_wage' and new.status not in ('present', 'absent') then
    raise exception 'Daily wage attendance is Present or Absent' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger salary_attendance_guard before insert or update on salary_attendance
  for each row execute function salary_attendance_guard();

/** Advance given and not yet settled against a salary, for one worker. */
create or replace function salary_advance_outstanding(p_worker_id uuid)
returns numeric
language sql
stable
as $$
  select coalesce(sum(case when kind = 'advance' then amount else 0 end), 0)
       - coalesce(sum(case when method = 'advance_adjust' then amount else 0 end), 0)
  from salary_payments
  where worker_id = p_worker_id and voided_at is null
$$;

create or replace function salary_payments_insert_guard()
returns trigger
language plpgsql
as $$
declare
  v_category text := salary_worker_category(new.worker_id);
  v_outstanding numeric;
begin
  if v_category is null then
    raise exception 'Worker not found' using errcode = 'P0002';
  end if;
  if new.voided_at is not null then
    raise exception 'A payment cannot be saved already voided' using errcode = 'P0001';
  end if;

  -- The period must be exactly the worker's pay period, so payments for
  -- the same week or month always line up with each other.
  if new.kind = 'salary' then
    if v_category = 'employee' then
      if new.period_start <> date_trunc('month', new.period_start)::date
         or new.period_end <> (date_trunc('month', new.period_start) + interval '1 month - 1 day')::date then
        raise exception 'An employee is paid for a whole calendar month' using errcode = 'P0001';
      end if;
    else
      if extract(isodow from new.period_start) <> 1 or new.period_end <> new.period_start + 6 then
        raise exception 'Operators and daily wage workers are paid for a Monday–Sunday week'
          using errcode = 'P0001';
      end if;
    end if;
  end if;

  if new.method = 'advance_adjust' then
    v_outstanding := salary_advance_outstanding(new.worker_id);
    if new.amount > v_outstanding then
      raise exception 'Only Rs. % of advance is left to adjust', v_outstanding using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger salary_payments_insert_guard before insert on salary_payments
  for each row execute function salary_payments_insert_guard();

-- A payment is a fact about money that moved: it is never changed or
-- removed. The one allowed change is voiding it, with a reason.
create or replace function salary_payments_update_guard()
returns trigger
language plpgsql
as $$
begin
  if old.voided_at is not null then
    raise exception 'This payment is already voided' using errcode = 'P0001';
  end if;
  if new.voided_at is null
     or (new.id, new.worker_id, new.paid_on, new.amount, new.kind, new.method,
         new.period_start, new.period_end, new.notes, new.created_by, new.created_at)
        is distinct from
        (old.id, old.worker_id, old.paid_on, old.amount, old.kind, old.method,
         old.period_start, old.period_end, old.notes, old.created_by, old.created_at) then
    raise exception 'A salary payment cannot be edited — void it and record it again'
      using errcode = 'P0001';
  end if;
  -- Voiding an advance that has already been adjusted against a salary
  -- would leave the worker owing a negative advance.
  if old.kind = 'advance' and salary_advance_outstanding(old.worker_id) - old.amount < 0 then
    raise exception 'Part of this advance was already adjusted against a salary — void that adjustment first'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger salary_payments_update_guard before update on salary_payments
  for each row execute function salary_payments_update_guard();

create or replace function salary_payments_delete_guard()
returns trigger
language plpgsql
as $$
begin
  raise exception 'A salary payment is never deleted — void it instead' using errcode = 'P0001';
end;
$$;

create trigger salary_payments_delete_guard before delete on salary_payments
  for each row execute function salary_payments_delete_guard();

-- =========================================================================
-- 6. Each cash payment books an expense
-- =========================================================================

/**
 * The expense type wages are booked under: Weekly Salary (operators, daily
 * wage) or Monthly Salary (employees), found by is_salary + period style so
 * a renamed type still works. Created if it has been removed entirely.
 */
create or replace function salary_expense_category(p_worker_category text)
returns uuid
language plpgsql
as $$
declare
  v_period text := case when p_worker_category = 'employee' then 'month' else 'date_range' end;
  v_name text := case when p_worker_category = 'employee' then 'Monthly Salary' else 'Weekly Salary' end;
  v_id uuid;
begin
  select id into v_id from expense_categories
    where is_salary and period_type = v_period
    order by is_active desc, created_at
    limit 1;
  if v_id is null then
    select id into v_id from expense_categories
      where is_salary
      order by is_active desc, created_at
      limit 1;
  end if;
  if v_id is null then
    insert into expense_categories (name, is_salary, period_type)
      values (v_name, true, v_period)
      on conflict (name) do update set is_salary = true
      returning id into v_id;
  end if;
  return v_id;
end;
$$;

create or replace function salary_payments_sync_expense()
returns trigger
language plpgsql
as $$
declare
  v_worker salary_workers%rowtype;
  v_method text;
begin
  perform set_config('sai.salary_sync', 'on', true);

  if tg_op = 'INSERT' and new.method <> 'advance_adjust' then
    select * into v_worker from salary_workers where id = new.worker_id;
    v_method := case new.method when 'cash' then 'Cash' when 'upi' then 'UPI' else 'Bank' end;
    insert into expenses (entry_date, category_id, amount, notes, period_start, period_end, salary_payment_id)
    values (
      new.paid_on,
      salary_expense_category(v_worker.category),
      new.amount,
      concat_ws(' · ',
        case when new.kind = 'advance' then 'Advance' else 'Salary' end || ' — ' || v_worker.name,
        v_method,
        nullif(btrim(coalesce(new.notes, '')), '')),
      coalesce(new.period_start, new.paid_on),
      coalesce(new.period_end, new.paid_on),
      new.id
    );
  elsif tg_op = 'UPDATE' and old.voided_at is null and new.voided_at is not null then
    delete from expenses where salary_payment_id = new.id;
  end if;

  perform set_config('sai.salary_sync', 'off', true);
  return new;
end;
$$;

create trigger salary_payments_sync_expense after insert or update on salary_payments
  for each row execute function salary_payments_sync_expense();

-- The booked expense mirrors the payment, so it changes only with it.
create or replace function expenses_salary_guard()
returns trigger
language plpgsql
as $$
begin
  if old.salary_payment_id is not null
     and coalesce(current_setting('sai.salary_sync', true), '') <> 'on' then
    raise exception 'This expense is a salary payment. Change it from Settings → Salary & Wages (void the payment).'
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger expenses_salary_guard before update or delete on expenses
  for each row execute function expenses_salary_guard();

-- =========================================================================
-- 7. Access — signed-in users only, same as every other table
-- =========================================================================
do $$
declare
  t text;
begin
  foreach t in array array[
    'salary_workers', 'salary_rates', 'salary_production_types', 'salary_operator_production',
    'salary_operator_extra_wages', 'salary_attendance', 'salary_payments'
  ]
  loop
    execute format('alter table %I enable row level security;', t);
    execute format(
      'create policy "must be signed in" on %I for all using (auth.uid() is not null) with check (auth.uid() is not null);',
      t
    );
    execute format('revoke all on %I from public, anon;', t);
    execute format('grant select, insert, update, delete on %I to authenticated;', t);
  end loop;
end $$;

revoke execute on function salary_worker_category(uuid) from public, anon;
revoke execute on function salary_advance_outstanding(uuid) from public, anon;
revoke execute on function salary_expense_category(text) from public, anon;
grant execute on function salary_worker_category(uuid) to authenticated;
grant execute on function salary_advance_outstanding(uuid) to authenticated;
grant execute on function salary_expense_category(text) to authenticated;
