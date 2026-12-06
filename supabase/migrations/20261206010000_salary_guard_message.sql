-- Salary & Wages moved out of Settings to its own screen (More → Salary), so
-- the message for editing a salary-booked expense points there now.
create or replace function expenses_salary_guard()
returns trigger
language plpgsql
as $$
begin
  if old.salary_payment_id is not null
     and coalesce(current_setting('sai.salary_sync', true), '') <> 'on' then
    raise exception 'This expense is a salary payment. Change it from More → Salary (void the payment).'
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
