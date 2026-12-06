-- Operators are paid on a running account, not week by week: a week's
-- earnings can be paid partly now and the rest next week, and an advance is
-- just money paid ahead. To show "brought forward" for any week, the app
-- needs every earlier week's earnings — this view gives them per operator
-- per Monday–Sunday week, already added up, instead of every production line.

create view salary_operator_weekly_earnings
with (security_invoker = true) as
select worker_id,
       date_trunc('week', work_date)::date as week_start,   -- ISO week: Monday
       sum(amount) as amount
from (
  select worker_id, work_date, amount from salary_operator_production
  union all
  select worker_id, work_date, amount from salary_operator_extra_wages
) work
group by worker_id, date_trunc('week', work_date)::date;

revoke all on salary_operator_weekly_earnings from public, anon;
grant select on salary_operator_weekly_earnings to authenticated;
