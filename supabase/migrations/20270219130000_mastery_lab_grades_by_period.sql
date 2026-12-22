-- =============================================================================
-- STEMwise: group the Grades page by period, or not (docs/class-grade-design.md,
-- "Group by period").
--
-- One column that only says how the Grades page lists students, starting as
-- today (grouped). No score or grade changes. Like the migration before it,
-- the database can (and must) go live before the code.
--
--   courses.grades_by_period            true = a group for each period, as before
--   public.set_course_grades_by_period  the class's choice (its teacher)
-- =============================================================================

alter table public.courses
  add column grades_by_period boolean not null default true;
comment on column public.courses.grades_by_period is
  'The Grades page lists students by period (true) or in one list by name (false).';

create function public.set_course_grades_by_period(p_course_id uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_on is null then
    raise exception 'mastery_lab: choose on or off' using errcode = '22023';
  end if;
  update public.courses c set grades_by_period = p_on where c.id = p_course_id;
  return p_on;
end;
$$;

revoke all on function public.set_course_grades_by_period(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_course_grades_by_period(uuid, boolean) to authenticated;
