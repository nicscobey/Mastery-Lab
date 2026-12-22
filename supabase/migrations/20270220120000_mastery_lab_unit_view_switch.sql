-- Class settings › Units: may students switch between List and Week by week?
-- (docs/units-page-design.md §3.)
--
-- The teacher picks the view ("Students see units as", student_unit_view).
-- Until now a student could always switch. Now they can't unless the class
-- allows it: off for every class, old and new, as the teacher asked. This is
-- how a page is laid out, not what a student may see: both views draw the
-- same filtered items.
--
-- Only adds a column and one teacher-only function: the database can (and
-- must) go live before the code.

alter table public.courses
  add column student_unit_view_switch boolean not null default false;
comment on column public.courses.student_unit_view_switch is
  'Students may switch their class page between List and Week by week; off: only student_unit_view.';

-- The class's own teacher sets it; nobody else.
create function public.set_student_unit_view_switch(p_course_id uuid, p_allowed boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_allowed is null then
    raise exception 'mastery_lab: choose whether students can switch views' using errcode = '22023';
  end if;
  update public.courses c set student_unit_view_switch = p_allowed where c.id = p_course_id;
  return p_allowed;
end;
$$;

revoke all on function public.set_student_unit_view_switch(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_student_unit_view_switch(uuid, boolean) to authenticated;
