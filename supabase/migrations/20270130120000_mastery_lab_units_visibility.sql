-- U1: show and hide from the Units list (docs/units-page-design.md §1, §7;
-- docs/review/units-visibility.md).
--
-- Items keep today's rules: graded work (practice, assessments, labs, videos)
-- is shown to a period by its per-period row, and hidden by archiving that
-- row; a resource by its visible flag. What's new:
--
-- 1. A unit can be hidden, or shown from a date. Students never read a unit
--    that isn't shown, nor anything in it: the read rules on units,
--    activities and resources, and the my_assignments view, all check it, so
--    a hidden unit's work never leaves the database for a student. Existing
--    units stay shown (today's behavior).
-- 2. Starting work in a unit that isn't shown is refused by a check on the
--    tables a start writes to (practice rounds, assessment attempts, assigned
--    lab attempts, video progress), whatever function writes them. The
--    class's teacher is let through.
-- 3. set_unit_visibility: the teacher's unit eye. (An item's eye uses the
--    existing functions: assign or reopen a period to show, archive to hide.)
--
-- Nothing here changes stored scores, grades or attempts.

-- ---------------------------------------------------------------------------
-- 1. The unit's own setting
-- ---------------------------------------------------------------------------

alter table public.units
  add column hidden boolean not null default false,
  add column shows_at timestamptz;

-- Shown to students: not hidden, and its date (if any) has come. No unit
-- (null) is always shown. A unit that can't be found is not shown.
create function private.unit_shown(p_unit_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select p_unit_id is null
      or coalesce((select not u.hidden and (u.shows_at is null or u.shows_at <= now())
                     from public.units u where u.id = p_unit_id), false);
$$;

-- A practice's unit, by the class and review (practice rows don't name their activity).
create function private.practice_unit_shown(p_course_id uuid, p_review_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select coalesce((select bool_and(private.unit_shown(a.unit_id)) from public.activities a
                    where a.course_id = p_course_id and a.review_id = p_review_id), true);
$$;

drop policy units_select on public.units;
create policy units_select on public.units
  for select to authenticated
  using (teacher_id = (select auth.uid()) or (private.is_course_student(course_id) and private.unit_shown(id)));

drop policy activities_select on public.activities;
create policy activities_select on public.activities
  for select to authenticated
  using (teacher_id = (select auth.uid()) or (private.is_course_student(course_id) and private.unit_shown(unit_id)));

-- As in 20270125120000, plus its unit being shown.
create or replace function private.can_read_resource(p_resource_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select exists (select 1 from public.resources r where r.id = p_resource_id and r.teacher_id = (select auth.uid()))
      or exists (select 1 from public.resources r
                   join public.activities a on a.resource_id = r.id
                  where r.id = p_resource_id and r.visible and private.is_course_student(a.course_id)
                    and private.unit_shown(a.unit_id));
$$;

-- Practice (students): as in 20261227120000, plus its unit being shown.
create or replace view public.my_assignments
with (security_invoker = true) as
select
  a.id as assignment_id,
  a.class_id,
  c.name as class_name,
  c.section as class_section,
  r.title as review_title,
  a.mode,
  a.opens_at,
  case when a.mode = 'graded' then greatest(a.due_at, coalesce(sd.due_at, a.due_at)) else a.due_at end as due_at,
  (select count(*) from public.assignment_objectives ao where ao.assignment_id = a.id) as objective_count,
  pr.current_pct,
  pr.best_pct_before_due,
  (ar.assignment_id is not null) as finalized,
  case when ar.assignment_id is not null then coalesce(lo.override_pct, ar.final_pct) end as effective_pct,
  case when pg.grade is not null then coalesce(lo.override_pct, pg.grade) end as policy_grade_pct,
  case when pg.grade is not null and lo.override_pct is null then pg.late_deduction end as late_deduction,
  lk.lock_at as grade_locks_at,
  a.after_lock,
  coalesce(now() >= lk.lock_at, false) as grade_locked
from public.class_enrollments ce
join public.assignments a on a.class_id = ce.class_id
join public.classes c on c.id = a.class_id
join public.reviews r on r.id = a.review_id
left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
left join public.assignment_progress pr on pr.assignment_id = a.id and pr.student_id = ce.student_id
left join public.assignment_results ar on ar.assignment_id = a.id and ar.student_id = ce.student_id
left join lateral (
  select go.override_pct from public.grade_overrides go
  where go.assignment_id = a.id and go.student_id = ce.student_id
  order by go.created_at desc, go.id desc limit 1
) lo on true
cross join lateral (select private.practice_lock_at(a.id, ce.student_id) as lock_at) lk
left join lateral private.practice_policy_grade(
  case when a.mode = 'graded' and now() > greatest(a.due_at, coalesce(sd.due_at, a.due_at))
       then private.late_policy(c.course_id) end,
  a.id, ce.student_id, greatest(a.due_at, coalesce(sd.due_at, a.due_at)),
  ar.final_pct, pr.best_pct_before_due, pr.current_pct,
  private.late_waived('practice', a.id, ce.student_id)) pg on true
where ce.student_id = (select auth.uid())
  and ce.status = 'active'
  and a.archived_at is null
  and c.archived_at is null
  and a.opens_at <= now()
  and private.practice_unit_shown(c.course_id, a.review_id);

-- ---------------------------------------------------------------------------
-- 2. No starting work in a unit that isn't shown
-- ---------------------------------------------------------------------------

-- Runs inside the start functions (security definer), so it reads as they do.
create function private.tg_unit_shown_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_unit uuid;
  v_teacher uuid;
  v_found boolean := false;
begin
  if new.assignment_id is null then
    return new;                       -- a lab in free play: not in a class
  end if;
  if tg_table_name = 'practice_attempts' then
    select act.unit_id, a.teacher_id, true into v_unit, v_teacher, v_found
      from public.assignments a
      join public.classes c on c.id = a.class_id
      join public.activities act on act.course_id = c.course_id and act.review_id = a.review_id
     where a.id = new.assignment_id
     order by private.unit_shown(act.unit_id)   -- false first: any hidden copy refuses
     limit 1;
  elsif tg_table_name = 'assessment_attempts' then
    select act.unit_id, aa.teacher_id, true into v_unit, v_teacher, v_found
      from public.assessment_assignments aa
      join public.classes c on c.id = aa.class_id
      join public.activities act on act.course_id = c.course_id and act.assessment_id = aa.assessment_id
     where aa.id = new.assignment_id
     limit 1;
  elsif tg_table_name = 'lab_attempts' then
    select act.unit_id, la.teacher_id, true into v_unit, v_teacher, v_found
      from public.lab_assignments la
      join public.activities act on act.id = la.activity_id
     where la.id = new.assignment_id
     limit 1;
  elsif tg_table_name = 'video_progress' then
    select act.unit_id, va.teacher_id, true into v_unit, v_teacher, v_found
      from public.video_assignments va
      join public.classes c on c.id = va.class_id
      join public.activities act on act.course_id = c.course_id and act.video_id = va.video_id
     where va.id = new.assignment_id
     limit 1;
  end if;
  if v_found and not private.unit_shown(v_unit) and v_teacher is distinct from (select auth.uid()) then
    raise exception 'mastery_lab: your teacher hasn''t opened this yet' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger practice_attempts_unit_shown
  before insert on public.practice_attempts
  for each row execute function private.tg_unit_shown_guard();
create trigger assessment_attempts_unit_shown
  before insert on public.assessment_attempts
  for each row execute function private.tg_unit_shown_guard();
create trigger lab_attempts_unit_shown
  before insert on public.lab_attempts
  for each row execute function private.tg_unit_shown_guard();
create trigger video_progress_unit_shown
  before insert on public.video_progress
  for each row execute function private.tg_unit_shown_guard();

-- ---------------------------------------------------------------------------
-- 3. The teacher's controls
-- ---------------------------------------------------------------------------

-- The unit eye: hidden, shown, or shown from a date (p_shows_at; null = now).
create function public.set_unit_visibility(p_unit_id uuid, p_hidden boolean, p_shows_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_hidden is null then
    raise exception 'mastery_lab: hidden must be true or false' using errcode = '22023';
  end if;
  update public.units u
     set hidden = p_hidden,
         shows_at = case when p_hidden or p_shows_at <= now() then null else p_shows_at end
   where u.id = p_unit_id and u.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.unit_shown(uuid) from public, anon, authenticated, service_role;
revoke all on function private.practice_unit_shown(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.tg_unit_shown_guard() from public, anon, authenticated, service_role;
revoke all on function public.set_unit_visibility(uuid, boolean, timestamptz) from public, anon, authenticated, service_role;
-- The read rules and the view call these as the reader.
grant execute on function private.unit_shown(uuid) to authenticated;
grant execute on function private.practice_unit_shown(uuid, uuid) to authenticated;
grant execute on function public.set_unit_visibility(uuid, boolean, timestamptz) to authenticated;
