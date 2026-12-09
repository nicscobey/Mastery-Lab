-- =============================================================================
-- Navigation redesign, phase 6: student pages (docs/redesign-phase-6-plan.md;
-- docs/navigation-redesign-tech.md §3.2).
--
-- On screen a `courses` row is a "class" and a `classes` row is a "period".
--
-- What this migration does (additions only; teachers' access doesn't change):
--   1. private.is_course_student(course): the signed-in user is active in a
--      period of that class. Added to the read rules of courses, units,
--      activities and course_shared_skills, so a student's Home, class page
--      and My skills can show the class name and current unit, its units in
--      order, and which unit each practice and skill sits in. Practice titles
--      stay behind reviews' own rule (only what's assigned to them).
--   2. public.my_recent_answers: per assignment and skill, the student's own
--      latest answer to each question, newest 10 first: exactly what the
--      proficiency rule checks, for the ✓ / ✕ marks and "how close".
--   3. skill_question_stats and skill_proficiency_by_period (phase 2) get an
--      explicit "the class's teacher" condition. They relied on courses'
--      read rule to hide every row from students; after (1) a student would
--      see statistics built from their own answers. Same columns; teachers
--      see exactly what they did. (gradebook_cells and student_inactive
--      already check private.is_class_teacher; student_missing_work reads
--      gradebook_cells.)
--
-- Deploy order: this migration first, then the app. The live app doesn't
-- read any of this.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Students read their class's structure
-- -----------------------------------------------------------------------------

-- Active in any period of the class (archived or not). Removed students
-- don't qualify: their old class shows as Removed, without its contents.
create function private.is_course_student(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.classes c
    join public.class_enrollments e on e.class_id = c.id
    where c.course_id = p_course_id
      and e.student_id = (select auth.uid())
      and e.status = 'active'
  );
$$;

drop policy courses_select on public.courses;
create policy courses_select on public.courses
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.is_course_student(id));

drop policy units_select on public.units;
create policy units_select on public.units
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.is_course_student(course_id));

drop policy activities_select on public.activities;
create policy activities_select on public.activities
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.is_course_student(course_id));

drop policy course_shared_skills_select on public.course_shared_skills;
create policy course_shared_skills_select on public.course_shared_skills
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.is_course_student(course_id));


-- -----------------------------------------------------------------------------
-- 2. The student's last 10 answers per assignment and skill
-- -----------------------------------------------------------------------------

-- Own rows only (also enforced by question_responses' read rule). The same
-- evidence the proficiency rule uses (private.replay_mastery): the latest
-- answer to each question, ranked newest first (response_seq), of which the
-- rule checks the newest 10 (9 right needed) and newest 5 (4 right needed).
-- So a question answered twice counts once, with its latest answer. recency
-- 1 is the newest.
create view public.my_recent_answers
with (security_invoker = true) as
select x.assignment_id, x.objective_id, x.recency, x.is_correct, x.answered_at
from (
  select l.assignment_id, l.objective_id, l.is_correct, l.answered_at,
         row_number() over (partition by l.assignment_id, l.objective_id
                            order by l.response_seq desc)::int as recency
  from (
    select distinct on (qr.assignment_id, qr.objective_id, qr.question_id)
           qr.assignment_id, qr.objective_id, qr.is_correct, qr.answered_at, qr.response_seq
    from public.question_responses qr
    where qr.student_id = (select auth.uid())
    order by qr.assignment_id, qr.objective_id, qr.question_id, qr.response_seq desc
  ) l
) x
where x.recency <= 10;


-- -----------------------------------------------------------------------------
-- 3. Teacher-only statistics stay teacher-only
-- -----------------------------------------------------------------------------

-- As in 20261208120000_mastery_lab_units.sql §8, plus the class's teacher
-- condition in `answered`.
create or replace view public.skill_question_stats
with (security_invoker = true) as
with answered as (
  select co.id as course_id, c.id as class_id, qr.objective_id, qr.question_id,
         qr.selected_choice_id, qr.is_correct
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
    join public.courses co on co.id = c.course_id
   where co.teacher_id = (select auth.uid())
     and co.school_year = private.current_school_year()
     and co.archived_at is null
     and c.archived_at is null
), totals as (
  select x.course_id, x.class_id, x.objective_id, x.question_id,
         count(*)::int as answers,
         count(*) filter (where x.is_correct)::int as correct
    from answered x
   group by grouping sets ((x.course_id, x.class_id, x.objective_id, x.question_id),
                           (x.course_id, x.objective_id, x.question_id))
), wrong as (
  select x.course_id, x.class_id, x.question_id, x.selected_choice_id, count(*)::int as picks
    from answered x
   where not x.is_correct
   group by grouping sets ((x.course_id, x.class_id, x.question_id, x.selected_choice_id),
                           (x.course_id, x.question_id, x.selected_choice_id))
)
select t.course_id,
       t.class_id,
       t.objective_id,
       t.question_id,
       t.answers,
       t.correct,
       w.selected_choice_id as top_wrong_choice_id,
       coalesce(w.picks, 0) as top_wrong_picks
  from totals t
  left join lateral (
    select wc.selected_choice_id, wc.picks
      from wrong wc
     where wc.course_id = t.course_id
       and wc.class_id is not distinct from t.class_id
       and wc.question_id = t.question_id
     order by wc.picks desc, wc.selected_choice_id
     limit 1
  ) w on true;

-- As in 20261208120000_mastery_lab_units.sql §8, plus the class's teacher
-- condition in `per_student`.
create or replace view public.skill_proficiency_by_period
with (security_invoker = true) as
with per_student as (
  select co.id as course_id, c.id as class_id, ao.objective_id, e.student_id,
         bool_or(coalesce(om.is_mastered, false)) as proficient
    from public.courses co
    join public.classes c on c.course_id = co.id
    join public.assignments a on a.class_id = c.id
    join public.assignment_objectives ao on ao.assignment_id = a.id
    join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
    left join public.objective_mastery om
      on om.assignment_id = a.id and om.student_id = e.student_id and om.objective_id = ao.objective_id
   where co.teacher_id = (select auth.uid())
     and co.school_year = private.current_school_year()
     and co.archived_at is null
     and c.archived_at is null
   group by co.id, c.id, ao.objective_id, e.student_id
)
select p.course_id,
       p.class_id,
       p.objective_id,
       count(*)::int as active_students,
       count(*) filter (where p.proficient)::int as proficient_students
  from per_student p
 group by grouping sets ((p.course_id, p.class_id, p.objective_id), (p.course_id, p.objective_id));


-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------

revoke all on function private.is_course_student(uuid) from public, anon, authenticated, service_role;
grant execute on function private.is_course_student(uuid) to authenticated;

revoke all on public.my_recent_answers from anon, authenticated, service_role;
grant select on public.my_recent_answers to authenticated;

-- create or replace keeps the grants; restated so this file says it.
revoke all on public.skill_question_stats, public.skill_proficiency_by_period from anon, authenticated, service_role;
grant select on public.skill_question_stats, public.skill_proficiency_by_period to authenticated;
