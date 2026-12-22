-- Calendar view on student Home (docs/hand-in-grader-calendar-design.md,
-- Part 3; queue C1). Read-only: one function, no tables or stored data.
--
-- my_no_school_days(from, to): the weekdays in that range with no school,
-- for the signed-in student, from the school calendars of the teachers of
-- their active classes. A date counts only inside a calendar's school year
-- (first_day to last_day) and only for a calendar that has days in it (a
-- calendar never filled or synced says nothing). With several calendars, a
-- day is no school only when every calendar covering it says so. Weekends
-- aren't returned (the grid shows them as weekends already).

create function public.my_no_school_days(p_from date, p_to date)
returns table (day date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 100 then
    raise exception 'mastery_lab: choose up to 100 days' using errcode = '22023';
  end if;
  return query
    with cals as (
      select distinct sc.id, sc.first_day, sc.last_day
        from public.class_enrollments e
        join public.classes cl on cl.id = e.class_id
        join public.courses co on co.id = cl.course_id
        join public.school_calendars sc on sc.teacher_id = co.teacher_id and sc.school_year = co.school_year
       where e.student_id = v_uid and e.status = 'active'
         and sc.first_day is not null and sc.last_day is not null
         and exists (select 1 from public.school_days sd where sd.school_calendar_id = sc.id)
    ), days as (
      select d::date as day
        from generate_series(p_from, p_to, interval '1 day') d
       where extract(isodow from d) <= 5
    )
    select days.day
      from days
     where exists (select 1 from cals where days.day between cals.first_day and cals.last_day)
       and not exists (
         select 1 from cals
          where days.day between cals.first_day and cals.last_day
            and private.school_day_type(cals.id, days.day) is not null)
     order by days.day;
end;
$$;

revoke all on function public.my_no_school_days(date, date) from public, anon, authenticated, service_role;
grant execute on function public.my_no_school_days(date, date) to authenticated;
