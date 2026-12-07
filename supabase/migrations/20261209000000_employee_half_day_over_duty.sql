-- Monthly employees: half days and over duty.
--
--   half_day  — a new attendance mark: came for half the day. In
--               attendance-based pay it cuts half a day's pay.
--   over_duty — an extra duty on top of the day's mark (a double shift, or
--               work on a weekly off / holiday). Each one adds one day's pay
--               (monthly salary ÷ days in the month), whatever the pay mode.
--
-- Daily wage attendance stays Present or Absent with no over duty;
-- operators have no attendance at all.

alter table salary_attendance drop constraint salary_attendance_status_check;
alter table salary_attendance add constraint salary_attendance_status_check
  check (status in ('present', 'absent', 'half_day', 'paid_leave', 'weekly_off', 'holiday'));

alter table salary_attendance add column over_duty boolean not null default false;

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
  if v_category = 'daily_wage' and new.over_duty then
    raise exception 'Over duty is kept for monthly employees only' using errcode = 'P0001';
  end if;
  if new.over_duty and new.status = 'absent' then
    raise exception 'An absent day cannot have over duty' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
