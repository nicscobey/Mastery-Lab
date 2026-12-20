-- U5: Week by week (docs/units-page-design.md §3).
--
-- A class setting, "Students see units as": List (today's page, the
-- default for every class) or Week by week. Students can switch on their own
-- page; this is only where they start. The week view itself is drawn from
-- what each page already reads (headings with dates, U2), so nothing else is
-- stored.
--
-- Only adds a column with today's behavior as its default, and one teacher-only
-- function: the database can go live before the code.

alter table public.courses
  add column student_unit_view text not null default 'list'
    constraint courses_student_unit_view_check check (student_unit_view in ('list', 'week'));

-- The class's own teacher sets it; nobody else.
create function public.set_student_unit_view(p_course_id uuid, p_view text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_view is null or p_view not in ('list', 'week') then
    raise exception 'mastery_lab: choose List or Week by week' using errcode = '22023';
  end if;
  update public.courses c set student_unit_view = p_view where c.id = p_course_id;
  return p_view;
end;
$$;

revoke all on function public.set_student_unit_view(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.set_student_unit_view(uuid, text) to authenticated;
