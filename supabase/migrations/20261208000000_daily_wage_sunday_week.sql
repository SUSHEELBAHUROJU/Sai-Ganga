-- Daily wage workers are paid on Saturday, for a Sunday–Saturday week.
-- Operators keep their Monday–Sunday week.
--
-- 1. A daily wage salary payment must now cover a Sunday–Saturday week.
-- 2. Daily wage payments already recorded for a Monday–Sunday week move to
--    the Sunday–Saturday week that shares six of its days (one day
--    earlier), along with the expense each one booked. Payments are
--    otherwise never edited, so the guard is switched off for this one
--    statement only.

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
    elsif v_category = 'daily_wage' then
      if extract(isodow from new.period_start) <> 7 or new.period_end <> new.period_start + 6 then
        raise exception 'Daily wage workers are paid for a Sunday–Saturday week' using errcode = 'P0001';
      end if;
    else
      if extract(isodow from new.period_start) <> 1 or new.period_end <> new.period_start + 6 then
        raise exception 'Operators are paid for a Monday–Sunday week' using errcode = 'P0001';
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

-- Move existing daily wage weeks: Mon–Sun → the Sun–Sat week one day earlier.
create temporary table daily_wage_moved on commit drop as
  select p.id
  from salary_payments p
  join salary_workers w on w.id = p.worker_id
  where w.category = 'daily_wage'
    and p.kind = 'salary'
    and extract(isodow from p.period_start) = 1;

alter table salary_payments disable trigger salary_payments_update_guard;

update salary_payments
set period_start = period_start - 1,
    period_end = period_end - 1
where id in (select id from daily_wage_moved);

alter table salary_payments enable trigger salary_payments_update_guard;

-- The booked expenses carry the same week; the guard on salary expenses
-- lets the salary sync change them.
select set_config('sai.salary_sync', 'on', true);

update expenses
set period_start = period_start - 1,
    period_end = period_end - 1
where salary_payment_id in (select id from daily_wage_moved);

select set_config('sai.salary_sync', 'off', true);
