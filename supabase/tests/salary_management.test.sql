-- Integration test for the salary & wages tables (20261206000000_salary_management.sql).
--
-- Runs inside a transaction that is always rolled back, so it leaves the
-- database exactly as it found it. Run against the linked project with:
--
--   npm run test:db
--
-- Any failed check raises an exception (and the run stops with its message);
-- a clean run ends by printing "salary tests passed".

begin;

create function pg_temp.expect_error(p_sql text, p_like text) returns void
language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlerrm not ilike p_like then
      raise exception 'Expected an error like "%" but got "%" for: %', p_like, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception 'Expected an error like "%" but it succeeded: %', p_like, p_sql;
end $$;

create function pg_temp.check(p_ok boolean, p_what text) returns void
language plpgsql as $$
begin
  if p_ok is distinct from true then
    raise exception 'Check failed: %', p_what;
  end if;
end $$;

do $$
declare
  v_op uuid;
  v_dw uuid;
  v_emp uuid;
  v_pipes uuid;
  v_pay uuid;
  v_adv uuid;
  v_adj uuid;
  v_amount numeric;
  v_n int;
begin
  -- ---------------------------------------------------------------- workers
  insert into salary_workers (category, name) values ('operator', 'Test Operator Ravi') returning id into v_op;
  insert into salary_workers (category, name) values ('daily_wage', 'Test Daily Sita') returning id into v_dw;
  insert into salary_workers (category, name, salary_mode) values ('employee', 'Test Employee Anil', 'attendance')
    returning id into v_emp;

  perform pg_temp.expect_error(
    format($q$insert into salary_workers (category, name) values ('operator', '  test operator ravi ')$q$),
    '%salary_workers_name_unique%');
  -- Same name in another category is a different person.
  insert into salary_workers (category, name) values ('daily_wage', 'Test Operator Ravi');

  -- ------------------------------------------------------------------ rates
  insert into salary_rates (worker_id, effective_from, rate) values (v_dw, '2026-11-02', 500);
  insert into salary_rates (worker_id, effective_from, rate) values (v_dw, '2026-11-09', 550);
  insert into salary_rates (worker_id, effective_from, rate) values (v_emp, '2026-11-01', 15000);
  perform pg_temp.expect_error(
    format('insert into salary_rates (worker_id, effective_from, rate) values (%L, %L, 1)', v_op, '2026-11-02'),
    '%Operators are paid per kg%');
  perform pg_temp.expect_error(
    format('insert into salary_rates (worker_id, effective_from, rate) values (%L, %L, 1)', v_emp, '2026-11-15'),
    '%1st of a month%');
  perform pg_temp.expect_error(
    format('insert into salary_rates (worker_id, effective_from, rate) values (%L, %L, 1)', v_dw, '2026-11-09'),
    '%duplicate key%');

  -- ------------------------------------------------------- operator production
  -- Its own type, so the test doesn't depend on the seeded names (which can be renamed in the app).
  insert into salary_production_types (name, default_rate_per_kg) values ('Test Pipes', 2.50) returning id into v_pipes;
  perform pg_temp.expect_error(
    $q$insert into salary_production_types (name) values (' test pipes')$q$, '%salary_production_types_name_unique%');

  insert into salary_operator_production (worker_id, work_date, production_type_id, quantity_kg, rate_per_kg)
    values (v_op, '2026-11-02', v_pipes, 1000, 2.50) returning amount into v_amount;
  perform pg_temp.check(v_amount = 2500.00, '1,000 kg x Rs.2.50 = Rs.2,500');

  insert into salary_operator_production (worker_id, work_date, production_type_id, quantity_kg, rate_per_kg)
    values (v_op, '2026-11-02', v_pipes, 333.333, 2.4567) returning amount into v_amount;
  perform pg_temp.check(v_amount = 818.90, 'amount is exact decimal rounded to paise (818.8992 -> 818.90)');

  perform pg_temp.expect_error(
    format('insert into salary_operator_production (worker_id, work_date, production_type_id, quantity_kg, rate_per_kg) values (%L, %L, %L, 10, 1)',
      v_dw, '2026-11-02', v_pipes),
    '%operators only%');
  perform pg_temp.expect_error(
    format('insert into salary_operator_production (worker_id, work_date, production_type_id, quantity_kg, rate_per_kg) values (%L, %L, %L, 0, 1)',
      v_op, '2026-11-02', v_pipes),
    '%check%');
  insert into salary_operator_extra_wages (worker_id, work_date, amount, description)
    values (v_op, '2026-11-03', 400, 'Loading');
  perform pg_temp.expect_error(
    format('insert into salary_operator_extra_wages (worker_id, work_date, amount) values (%L, %L, 100)', v_emp, '2026-11-03'),
    '%operators only%');

  -- ------------------------------------------------------------- attendance
  insert into salary_attendance (worker_id, att_date, status) values (v_dw, '2026-11-02', 'present');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status) values (%L, %L, %L)', v_dw, '2026-11-02', 'absent'),
    '%duplicate key%');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status) values (%L, %L, %L)', v_dw, '2026-11-03', 'paid_leave'),
    '%Present or Absent%');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status) values (%L, %L, %L)', v_op, '2026-11-03', 'present'),
    '%attendance is not kept%');
  insert into salary_attendance (worker_id, att_date, status) values (v_emp, '2026-11-03', 'paid_leave');
  -- Editing a mark is an update of the same row.
  update salary_attendance set status = 'absent' where worker_id = v_dw and att_date = '2026-11-02';

  -- Monthly employees: half days and over duty.
  insert into salary_attendance (worker_id, att_date, status) values (v_emp, '2026-11-04', 'half_day');
  insert into salary_attendance (worker_id, att_date, status, over_duty) values (v_emp, '2026-11-05', 'present', true);
  insert into salary_attendance (worker_id, att_date, status, over_duty) values (v_emp, '2026-11-08', 'weekly_off', true);
  perform pg_temp.check(
    (select count(*) from salary_attendance where worker_id = v_emp and over_duty) = 2, 'over duty saved');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status, over_duty) values (%L, %L, %L, true)', v_emp, '2026-11-06', 'absent'),
    '%absent day cannot have over duty%');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status) values (%L, %L, %L)', v_dw, '2026-11-04', 'half_day'),
    '%Present or Absent%');
  perform pg_temp.expect_error(
    format('insert into salary_attendance (worker_id, att_date, status, over_duty) values (%L, %L, %L, true)', v_dw, '2026-11-04', 'present'),
    '%monthly employees only%');

  -- --------------------------------------------------------------- payments
  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
               values (%L, '2026-11-09', 100, 'salary', 'cash', '2026-11-03', '2026-11-09')$q$, v_op),
    '%Monday%Sunday week%');
  -- Daily wage weeks run Sunday–Saturday (paid on the Saturday).
  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
               values (%L, '2026-11-07', 100, 'salary', 'cash', '2026-11-02', '2026-11-08')$q$, v_dw),
    '%Sunday%Saturday week%');
  insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
    values (v_dw, '2026-11-07', 500, 'salary', 'cash', '2026-11-01', '2026-11-07');
  perform pg_temp.check(exists (select 1 from expenses e join salary_payments p on p.id = e.salary_payment_id
      where p.worker_id = v_dw and e.period_start = '2026-11-01' and e.period_end = '2026-11-07'),
    'a daily wage payment books its Sunday–Saturday week');
  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
               values (%L, '2026-11-30', 100, 'salary', 'cash', '2026-11-01', '2026-11-29')$q$, v_emp),
    '%whole calendar month%');
  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method)
               values (%L, '2026-11-09', 100, 'salary', 'cash')$q$, v_op),
    '%check%');

  insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
    values (v_op, '2026-11-09', 2000, 'salary', 'upi', '2026-11-02', '2026-11-08') returning id into v_pay;

  -- The cash payment booked one expense, under Weekly Salary, for the week.
  select count(*) into v_n from expenses e join expense_categories c on c.id = e.category_id
    where e.salary_payment_id = v_pay and e.amount = 2000 and c.is_salary and c.period_type = 'date_range'
      and e.entry_date = '2026-11-09' and e.period_start = '2026-11-02' and e.period_end = '2026-11-08';
  perform pg_temp.check(v_n = 1, 'a salary payment books one Weekly Salary expense for its week');

  insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
    values (v_emp, '2026-11-30', 5000, 'salary', 'bank', '2026-11-01', '2026-11-30');
  select count(*) into v_n from expenses e join expense_categories c on c.id = e.category_id
    join salary_payments p on p.id = e.salary_payment_id
    where p.worker_id = v_emp and c.period_type = 'month' and e.period_start = '2026-11-01' and e.period_end = '2026-11-30';
  perform pg_temp.check(v_n = 1, 'an employee payment books a Monthly Salary expense for the month');

  -- Payments are never edited or deleted.
  perform pg_temp.expect_error(format('update salary_payments set amount = 1 where id = %L', v_pay), '%cannot be edited%');
  perform pg_temp.expect_error(format('update salary_payments set paid_on = %L where id = %L', '2026-11-10', v_pay), '%cannot be edited%');
  perform pg_temp.expect_error(format('delete from salary_payments where id = %L', v_pay), '%never deleted%');
  perform pg_temp.expect_error(format('update salary_payments set voided_at = now() where id = %L', v_pay), '%check%');

  -- Its expense can't be changed on its own either.
  perform pg_temp.expect_error(
    format('update expenses set amount = 1 where salary_payment_id = %L', v_pay), '%is a salary payment%');
  perform pg_temp.expect_error(
    format('delete from expenses where salary_payment_id = %L', v_pay), '%is a salary payment%');

  -- Voiding keeps the payment and removes its expense.
  update salary_payments set voided_at = now(), void_reason = 'Wrong amount' where id = v_pay;
  perform pg_temp.check(exists (select 1 from salary_payments where id = v_pay and voided_at is not null),
    'a voided payment is kept');
  perform pg_temp.check(not exists (select 1 from expenses where salary_payment_id = v_pay),
    'voiding removes the booked expense');
  perform pg_temp.expect_error(
    format($q$update salary_payments set void_reason = 'again' where id = %L$q$, v_pay), '%already voided%');

  -- --------------------------------------------------------------- advances
  insert into salary_payments (worker_id, paid_on, amount, kind, method)
    values (v_op, '2026-11-04', 1000, 'advance', 'cash') returning id into v_adv;
  perform pg_temp.check(exists (select 1 from expenses where salary_payment_id = v_adv and period_start = '2026-11-04'),
    'an advance books an expense on the day it was given');
  perform pg_temp.check(salary_advance_outstanding(v_op) = 1000, 'advance outstanding is 1,000');

  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method)
               values (%L, '2026-11-04', 100, 'advance', 'advance_adjust')$q$, v_op),
    '%check%');

  insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
    values (v_op, '2026-11-09', 600, 'salary', 'advance_adjust', '2026-11-02', '2026-11-08') returning id into v_adj;
  perform pg_temp.check(not exists (select 1 from expenses where salary_payment_id = v_adj),
    'adjusting from an advance moves no cash, so books no expense');
  perform pg_temp.check(salary_advance_outstanding(v_op) = 400, 'advance outstanding is 400 after adjusting 600');

  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end)
               values (%L, '2026-11-16', 500, 'salary', 'advance_adjust', '2026-11-09', '2026-11-15')$q$, v_op),
    '%advance is left%');

  perform pg_temp.expect_error(
    format($q$update salary_payments set voided_at = now(), void_reason = 'x' where id = %L$q$, v_adv),
    '%void that adjustment first%');
  update salary_payments set voided_at = now(), void_reason = 'Mistake' where id = v_adj;
  update salary_payments set voided_at = now(), void_reason = 'Mistake' where id = v_adv;
  perform pg_temp.check(salary_advance_outstanding(v_op) = 0, 'advance outstanding is 0 after voiding both');

  -- Part from advance + part in cash is one statement: both rows or neither.
  insert into salary_payments (worker_id, paid_on, amount, kind, method)
    values (v_op, '2026-11-20', 300, 'advance', 'cash');
  select count(*) into v_n from salary_payments where worker_id = v_op and period_start = '2026-11-16';
  perform pg_temp.expect_error(
    format($q$insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end) values
               (%1$L, '2026-11-23', 500, 'salary', 'advance_adjust', '2026-11-16', '2026-11-22'),
               (%1$L, '2026-11-23', 700, 'salary', 'cash', '2026-11-16', '2026-11-22')$q$, v_op),
    '%advance is left%');
  perform pg_temp.check(
    (select count(*) from salary_payments where worker_id = v_op and period_start = '2026-11-16') = v_n,
    'a rejected advance part leaves the cash part unsaved too');
  insert into salary_payments (worker_id, paid_on, amount, kind, method, period_start, period_end) values
    (v_op, '2026-11-23', 300, 'salary', 'advance_adjust', '2026-11-16', '2026-11-22'),
    (v_op, '2026-11-23', 700, 'salary', 'cash', '2026-11-16', '2026-11-22');
  perform pg_temp.check(salary_advance_outstanding(v_op) = 0, 'the advance part settled the advance');
  perform pg_temp.check(
    (select count(*) from expenses e join salary_payments p on p.id = e.salary_payment_id
      where p.worker_id = v_op and p.period_start = '2026-11-16') = 1,
    'only the cash part books an expense');

  -- ----------------------------------------------------- deactivate, don't delete
  perform pg_temp.expect_error(format('delete from salary_workers where id = %L', v_op), '%foreign key%');
  update salary_workers set is_active = false where id = v_op;
  perform pg_temp.check(exists (select 1 from salary_operator_production where worker_id = v_op),
    'a deactivated worker keeps their records');
end $$;

select 'salary tests passed' as result;

rollback;
