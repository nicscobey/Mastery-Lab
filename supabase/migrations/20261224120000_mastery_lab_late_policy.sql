-- =============================================================================
-- Late and missing work, and the grade lock in grading
-- (docs/one-page-builder-design.md §8, §16 step 6).
--
-- Additive. Three new tables and new functions; the grade views are replaced
-- with the same columns (new ones only at the end). Nothing about any grade
-- changes until a teacher saves a class policy AND clicks Apply: with no
-- applied policy (or one with both switches off) every view gives exactly
-- what it gives today.
--
--   1. Tables: course_late_policy (applied values + an unapplied draft),
--      course_late_policy_applies (the log), late_waivers.
--   2. The rules: the applied policy, points off, the lowest grade, the
--      missing grade, waivers.
--   3. Practice: only what was gained after Due is reduced.
--   4. Assessments: each attempt's own deduction, then the counted attempt.
--   5. Labs: each hand-in's own deduction, then the best.
--   6. The grade views (teacher and student), Canvas-ready states.
--   7. Teacher RPCs: late_policy_of, save_late_policy_draft,
--      discard_late_policy_draft, apply_late_policy, set_late_waiver.
--   8. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- One policy per class (course). The applied values are what grading uses;
-- `pending` is what the teacher has typed but not applied yet ("Not applied
-- yet… Apply to N grades"), kept so a reload doesn't lose it.
create table public.course_late_policy (
  course_id        uuid primary key,
  teacher_id       uuid not null,
  missing_on       boolean not null default false,
  missing_percent  numeric(5, 2) not null default 0 check (missing_percent between 0 and 100),
  late_on          boolean not null default false,
  late_percent     numeric(5, 2) not null default 10 check (late_percent > 0 and late_percent <= 100),
  late_interval    text not null default 'day' check (late_interval in ('day', 'hour')),
  lowest_percent   numeric(5, 2) not null default 0 check (lowest_percent between 0 and 100),
  applied_at       timestamptz,
  applied_by       uuid,
  pending          jsonb check (pending is null or jsonb_typeof(pending) = 'object'),
  pending_at       timestamptz,
  constraint course_late_policy_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);

create trigger course_late_policy_immutable
  before update on public.course_late_policy
  for each row execute function private.tg_immutable_columns('course_id', 'teacher_id');

-- Every Apply: what it was, what it became, how many grades changed.
create table public.course_late_policy_applies (
  id              bigint generated always as identity primary key,
  course_id       uuid not null references public.course_late_policy (course_id) on delete restrict,
  teacher_id      uuid not null,
  applied_at      timestamptz not null default now(),
  before          jsonb,
  after           jsonb not null,
  grades_changed  integer not null check (grades_changed >= 0)
);
create index course_late_policy_applies_course_idx on public.course_late_policy_applies (course_id, id);

create trigger course_late_policy_applies_append_only
  before update or delete on public.course_late_policy_applies
  for each row execute function private.tg_append_only();

-- Waive the late deduction for one student on one item. Append-only: the
-- newest row for the student and item says whether it's waived, so the log
-- is the table.
create table public.late_waivers (
  id                        bigint generated always as identity primary key,
  teacher_id                uuid not null,
  student_id                uuid not null,
  assignment_id             uuid references public.assignments (id) on delete cascade,
  lab_assignment_id         uuid references public.lab_assignments (id) on delete cascade,
  assessment_assignment_id  uuid references public.assessment_assignments (id) on delete cascade,
  waived                    boolean not null,
  created_at                timestamptz not null default now(),
  constraint late_waivers_one_item check (num_nonnulls(assignment_id, lab_assignment_id, assessment_assignment_id) = 1)
);
create index late_waivers_practice_idx on public.late_waivers (assignment_id, student_id, id) where assignment_id is not null;
create index late_waivers_lab_idx on public.late_waivers (lab_assignment_id, student_id, id) where lab_assignment_id is not null;
create index late_waivers_test_idx on public.late_waivers (assessment_assignment_id, student_id, id) where assessment_assignment_id is not null;

-- Rows are never changed (a cascade from a removed item may delete them).
create trigger late_waivers_no_update
  before update on public.late_waivers
  for each row execute function private.tg_append_only();

alter table public.course_late_policy enable row level security;
alter table public.course_late_policy_applies enable row level security;
alter table public.late_waivers enable row level security;

-- The teacher reads their own; a student reads their own waivers. Every
-- write goes through the RPCs below.
create policy course_late_policy_select on public.course_late_policy
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy course_late_policy_applies_select on public.course_late_policy_applies
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy late_waivers_select on public.late_waivers
  for select to authenticated
  using (teacher_id = (select auth.uid()) or student_id = (select auth.uid()));


-- -----------------------------------------------------------------------------
-- 2. The rules
-- -----------------------------------------------------------------------------

-- A policy as jsonb (the shape the RPCs and the page use):
-- {missing_on, missing_percent, late_on, late_percent, late_interval, lowest_percent}.
-- Null when both switches are off: grading is then exactly as before.
create function private.late_policy_effective(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when coalesce((p ->> 'missing_on')::boolean, false) or coalesce((p ->> 'late_on')::boolean, false)
              then p end;
$$;

create function private.late_policy_json(lp public.course_late_policy)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'missing_on', lp.missing_on, 'missing_percent', lp.missing_percent,
    'late_on', lp.late_on, 'late_percent', lp.late_percent, 'late_interval', lp.late_interval,
    'lowest_percent', lp.lowest_percent);
$$;

-- The class's applied policy, or null (none applied, or both switches off).
-- While apply_late_policy counts what an Apply would change, the
-- mastery_lab.policy_preview setting names the class and the teacher's
-- draft is used instead (for that teacher only).
create function private.late_policy(p_course_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.late_policy_effective(
           case when lp.pending is not null
                     and current_setting('mastery_lab.policy_preview', true) = p_course_id::text
                     and lp.teacher_id = (select auth.uid())
                then lp.pending
                when lp.applied_at is not null then private.late_policy_json(lp)
           end)
    from public.course_late_policy lp
   where lp.course_id = p_course_id;
$$;

-- The same for a period (class) id: a student removed from the period may
-- no longer read it.
create function private.class_late_policy(p_class_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.late_policy(c.course_id) from public.classes c where c.id = p_class_id;
$$;

-- Points off for work done at p_at against p_due: the percent for each day
-- or hour late, a part counting as a whole (Canvas does the same), up to 100.
create function private.late_points(p jsonb, p_due timestamptz, p_at timestamptz)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p is null or not coalesce((p ->> 'late_on')::boolean, false)
         or p_due is null or p_at is null or p_at <= p_due or p_due = 'infinity'::timestamptz then 0
    else least(100, ceil(extract(epoch from (p_at - p_due))
                         / case p ->> 'late_interval' when 'hour' then 3600 else 86400 end)
                    * (p ->> 'late_percent')::numeric)
  end;
$$;

-- A score with points off, never below the lowest grade; a score already
-- below the lowest grade isn't raised.
create function private.late_score(p jsonb, p_score numeric, p_points numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
    when p_score is null then null
    when coalesce(p_points, 0) <= 0 then p_score
    when p_score <= coalesce((p ->> 'lowest_percent')::numeric, 0) then p_score
    else greatest(p_score - p_points, coalesce((p ->> 'lowest_percent')::numeric, 0))
  end;
$$;

-- The grade for missing work: the policy's, else 0 (as before).
create function private.missing_grade(p jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p is not null and coalesce((p ->> 'missing_on')::boolean, false)
              then (p ->> 'missing_percent')::numeric else 0 end;
$$;

-- Whether the late deduction is waived for a student on an item
-- (kind: practice, lab, assessment). Only for the student or the teacher.
create function private.late_waived(p_kind text, p_item_id uuid, p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select w.waived from public.late_waivers w
     where w.student_id = p_student_id
       and case p_kind when 'practice' then w.assignment_id
                       when 'lab' then w.lab_assignment_id
                       when 'assessment' then w.assessment_assignment_id end = p_item_id
       and (w.student_id = (select auth.uid()) or w.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
     order by w.id desc
     limit 1), false);
$$;


-- -----------------------------------------------------------------------------
-- 3. Practice
-- -----------------------------------------------------------------------------

-- A graded practice's grade under a policy, once Due has passed (§8.2):
--   nothing done at all              the missing grade
--   otherwise                        the grade by Due (finalized, else the best
--                                    share by Due), plus each rise after Due
--                                    reduced by its own lateness:
--                                    80% on time, 100% two days late at 10% a
--                                    day: 80 + 20 × 0.8 = 96
--   never below the lowest grade when late work raised it (but not above what
--   was reached). Waived: the rises count in full.
-- Returns the grade and the points the policy took off. Nothing when p is
-- null (no policy: the views keep today's rule). Only for the student or
-- the teacher.
create function private.practice_policy_grade(
  p jsonb, p_assignment_id uuid, p_student_id uuid, p_due timestamptz,
  p_final numeric, p_before_due numeric, p_current numeric, p_waived boolean)
returns table (grade numeric, late_deduction numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base    numeric;
  v_reached numeric;
  v_total   numeric;
  v_snap    record;
  v_points  numeric;
  v_lowest  numeric;
begin
  if p is null or p_due is null then
    return;
  end if;
  if p_student_id is distinct from (select auth.uid()) and (select auth.uid()) is not null
     and not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = (select auth.uid())) then
    return;
  end if;
  if p_before_due is null and coalesce(p_current, 0) <= 0 then
    grade := private.missing_grade(p);
    late_deduction := 0;
    return next;
    return;
  end if;
  v_base := coalesce(p_final, p_before_due, 0);
  v_reached := v_base;
  v_total := v_base;
  for v_snap in
    select ms.overall_pct, ms.answered_at
      from public.mastery_snapshots ms
     where ms.assignment_id = p_assignment_id and ms.student_id = p_student_id and ms.answered_at > p_due
     order by ms.response_seq
  loop
    if v_snap.overall_pct > v_reached then
      v_points := case when coalesce(p_waived, false) then 0 else private.late_points(p, p_due, v_snap.answered_at) end;
      v_total := v_total + (v_snap.overall_pct - v_reached) * (1 - v_points / 100);
      v_reached := v_snap.overall_pct;
    end if;
  end loop;
  if v_reached > v_base and not coalesce(p_waived, false) then
    v_lowest := coalesce((p ->> 'lowest_percent')::numeric, 0);
    v_total := greatest(v_total, least(v_reached, v_lowest));
  end if;
  grade := round(v_total, 2);
  late_deduction := round(v_reached - v_total, 2);
  return next;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Assessments
-- -----------------------------------------------------------------------------

-- When work is due for a student: the period's Due plus their extra minutes
-- (as the close time adds them). Null when they have their own window (8c):
-- own windows are never late, and missing waits for their own close.
create function private.test_student_due_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when s.closes_at is null and aa.due_at is not null then
           aa.due_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                       private.test_student_multiplier(aa.id, p_student_id)))
         end
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;

-- An attempt's score for the grade: its score (with any override), then the
-- late deduction when the class has a policy (§8.2). An attempt is late when
-- it started after the student's Due, or the student submitted it after Due
-- and (timed) after its own time ran out. One started by Due and ended by
-- the timer, the close or the teacher (time limits, extra time, a pause) is
-- on time. An overridden score is the teacher's number: no deduction. Also
-- returns whether it was late and the points taken off. Only for the
-- student or the teacher (as test_attempt_score).
create function private.test_attempt_graded(p_attempt_id uuid)
returns table (score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean,
               late boolean, late_deduction numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select case when x.points > 0 then private.late_score(x.policy, s.score_percent, x.points) else s.score_percent end,
         case when x.points > 0
              then round(s.points_possible * private.late_score(x.policy, s.score_percent, x.points) / 100, 2)
              else s.points_earned end,
         s.points_possible,
         s.overridden,
         x.late,
         s.score_percent - case when x.points > 0 then private.late_score(x.policy, s.score_percent, x.points)
                                else s.score_percent end
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id
    cross join lateral private.test_attempt_score(at.id) s
    cross join lateral (select private.test_student_due_at(aa.id, at.student_id) as due) d
    cross join lateral (
      select (d.due is not null and at.status <> 'in_progress'
              and (at.started_at > d.due
                   or (at.status = 'submitted' and at.submitted_at > d.due
                       and (t.time_limit_minutes is null or at.submitted_at > at.deadline_at)))) as late
    ) l
    cross join lateral (
      select l.late,
             private.late_policy(c.course_id) as policy,
             case when l.late and aa.graded and not s.overridden
                       and not private.late_waived('assessment', aa.id, at.student_id)
                  then private.late_points(private.late_policy(c.course_id), d.due, at.submitted_at)
                  else 0 end as points
    ) x
   where at.id = p_attempt_id;
$$;

-- As in 20261218120000, with each attempt's late deduction applied before
-- the highest is picked.
create or replace function private.test_counted_attempt(p_assignment_id uuid, p_student_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select at.id
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    cross join lateral private.test_attempt_graded(at.id) s
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status <> 'in_progress'
     and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
   order by case when aa.attempt_counts = 'highest' then s.score_percent end desc nulls last, at.attempt_number desc
   limit 1;
$$;


-- -----------------------------------------------------------------------------
-- 5. The grade views
-- -----------------------------------------------------------------------------
-- Columns added at the end of the teacher views (the Canvas-ready grade
-- states, §8 / roadmap Canvas sync):
--   late_deduction      points the policy took off (0 without one)
--   late_waived         the teacher waived the deduction for this student
--   late_policy_status  'missing', 'late' or 'none' (Canvas's names)
--   excused             always false: there's no Excuse yet
--   locked              past the grade lock: nothing but the teacher's own
--                       grade changes it (practice and labs get a lock with
--                       their dates pages, steps 9 and 11)
--   policy_on           a class policy is applied

-- Practice (teachers): as in 20261215120000, except with a policy the grade
-- is private.practice_policy_grade (late work counts, reduced; missing gets
-- the missing grade). The teacher's adjusted grade still wins.
create or replace view public.gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    a.id as assignment_id,
    a.teacher_id,
    c.course_id,
    a.class_id,
    a.review_id,
    act.id as activity_id,
    act.unit_id,
    act.position as activity_position,
    a.mode,
    a.opens_at,
    a.due_at as class_due_at,
    (a.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    case when a.mode = 'graded' then greatest(a.due_at, coalesce(sd.due_at, a.due_at)) end as effective_due_at,
    (pr.assignment_id is not null) as started,
    coalesce(pr.current_pct, 0) as current_pct,
    pr.best_pct_before_due,
    pr.last_activity_at,
    ar.final_pct,
    lo.override_pct as adjusted_pct,
    (select count(*) from public.assignment_objectives ao where ao.assignment_id = a.id)::int as skills_total,
    (select count(*) from public.objective_mastery om
       join public.assignment_objectives ao on ao.assignment_id = om.assignment_id and ao.objective_id = om.objective_id
      where om.assignment_id = a.id and om.student_id = ce.student_id and om.is_mastered)::int as skills_proficient,
    case when a.mode = 'graded' then private.late_policy(c.course_id) end as policy
  from public.assignments a
  join public.classes c on c.id = a.class_id
  join public.courses co on co.id = c.course_id
  join public.activities act on act.review_id = a.review_id
  join public.class_enrollments ce on ce.class_id = a.class_id
  left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
  left join public.assignment_progress pr on pr.assignment_id = a.id and pr.student_id = ce.student_id
  left join public.assignment_results ar on ar.assignment_id = a.id and ar.student_id = ce.student_id
  left join lateral (
    select go.override_pct
    from public.grade_overrides go
    where go.assignment_id = a.id and go.student_id = ce.student_id
    order by go.created_at desc, go.id desc
    limit 1
  ) lo on true
  where co.school_year = private.current_school_year()
    and private.is_class_teacher(a.class_id)
), timed as (
  select cells.*,
         (mode = 'graded' and now() > effective_due_at) as past_due
  from cells
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = cells.class_id and ev.student_id = cells.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= coalesce(cells.effective_due_at, 'infinity'::timestamptz)
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
), graded as (
  select timed.*, w.waived, pg.grade as policy_grade, pg.late_deduction as policy_deduction
  from timed
  cross join lateral (
    select case when timed.policy is not null then private.late_waived('practice', timed.assignment_id, timed.student_id)
                else false end as waived
  ) w
  left join lateral private.practice_policy_grade(
    case when timed.past_due then timed.policy end, timed.assignment_id, timed.student_id, timed.effective_due_at,
    timed.final_pct, timed.best_pct_before_due, timed.current_pct, w.waived) pg on true
)
select
  assignment_id, teacher_id, course_id, class_id, review_id, activity_id, unit_id, activity_position,
  mode, opens_at, class_due_at, effective_due_at, live, student_id, enrollment_status,
  started, current_pct, best_pct_before_due, final_pct, adjusted_pct, skills_total, skills_proficient,
  last_activity_at, past_due,
  case
    when past_due and adjusted_pct is null and best_pct_before_due is null and current_pct > 0 then 'late'
    when past_due and adjusted_pct is null and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when current_pct >= 100 then 'proficient'
    when started then 'in_progress'
    else 'not_started'
  end as status,
  case when past_due then coalesce(adjusted_pct, policy_grade, final_pct, best_pct_before_due, 0) end as grade_pct,
  (past_due and current_pct > coalesce(best_pct_before_due, 0)) as late,
  case when past_due and current_pct > coalesce(best_pct_before_due, 0) then current_pct end as late_pct,
  case when past_due and adjusted_pct is null then coalesce(policy_deduction, 0) else 0 end as late_deduction,
  waived as late_waived,
  case
    when not past_due or adjusted_pct is not null then 'none'
    when best_pct_before_due is null and current_pct > 0 then 'late'
    when best_pct_before_due is null then 'missing'
    when current_pct > best_pct_before_due then 'late'
    else 'none'
  end as late_policy_status,
  false as excused,
  false as locked,
  (policy is not null) as policy_on
from graded;

-- Practice (students): as in 20261130120900, plus policy_grade_pct (the
-- grade under the class policy once Due has passed; null without one: the
-- page then shows effective_pct as before) and late_deduction.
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
  case when pg.grade is not null and lo.override_pct is null then pg.late_deduction end as late_deduction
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
  and a.opens_at <= now();

-- Practice results (teachers' practice grading page and students): as in
-- 20261130120900, plus the same policy_grade_pct and late_deduction, and
-- late_waived.
create or replace view public.student_assignment_grades
with (security_invoker = true) as
select
  a.id as assignment_id,
  a.class_id,
  a.teacher_id,
  ce.student_id,
  pf.display_name as student_display_name,
  ce.status as enrollment_status,
  a.mode,
  case when a.mode = 'graded' then greatest(a.due_at, coalesce(sd.due_at, a.due_at)) end as effective_due_at,
  (sd.due_at is not null and sd.due_at > a.due_at) as has_individual_deadline,
  pr.current_pct,
  pr.best_pct_before_due,
  ar.final_pct,
  lo.override_pct as adjusted_pct,
  case when ar.assignment_id is not null then coalesce(lo.override_pct, ar.final_pct) end as effective_pct,
  lo.student_explanation,
  lo.created_at as adjusted_at,
  lo.created_by as adjusted_by,
  n.internal_reason,                    -- NULL for students (teacher-only table)
  dc.discrepancy_rows,                  -- 0 for students (teacher-only table)
  case when pg.grade is not null then coalesce(lo.override_pct, pg.grade) end as policy_grade_pct,
  case when pg.grade is not null and lo.override_pct is null then pg.late_deduction end as late_deduction,
  w.waived as late_waived
from public.assignments a
join public.class_enrollments ce on ce.class_id = a.class_id
left join public.profiles pf on pf.id = ce.student_id
left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
left join public.assignment_progress pr on pr.assignment_id = a.id and pr.student_id = ce.student_id
left join public.assignment_results ar on ar.assignment_id = a.id and ar.student_id = ce.student_id
left join lateral (
  select go.id, go.override_pct, go.student_explanation, go.created_at, go.created_by
  from public.grade_overrides go
  where go.assignment_id = a.id and go.student_id = ce.student_id
  order by go.created_at desc, go.id desc
  limit 1
) lo on true
left join public.grade_override_internal_notes n on n.override_id = lo.id
left join lateral (
  select count(*) as discrepancy_rows from public.assignment_result_discrepancies d
  where d.assignment_id = a.id and d.student_id = ce.student_id
) dc on true
cross join lateral (select private.late_waived('practice', a.id, ce.student_id) as waived) w
left join lateral private.practice_policy_grade(
  case when a.mode = 'graded' and now() > greatest(a.due_at, coalesce(sd.due_at, a.due_at))
       then private.class_late_policy(a.class_id) end,
  a.id, ce.student_id, greatest(a.due_at, coalesce(sd.due_at, a.due_at)),
  ar.final_pct, pr.best_pct_before_due, pr.current_pct, w.waived) pg on true;

-- Labs (teachers): as in 20261215120000, except with a policy (graded labs,
-- past the student's deadline, no score pending):
--   score labs       the best of the scores by the deadline and each later
--                    hand-in's score with its own deduction; nothing handed
--                    in: the missing grade
--   completion labs  100 by the deadline; handed in only after it: 100 with
--                    the first late hand-in's deduction; else the missing grade
-- "Accept late work" (a later deadline for the student) keeps work on time.
create or replace view public.lab_gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    la.id as lab_assignment_id,
    la.teacher_id,
    c.course_id,
    la.class_id,
    la.activity_id,
    la.lab_id,
    act.unit_id,
    act.position as activity_position,
    la.graded,
    la.completion,
    la.opens_at,
    la.due_at as class_due_at,
    (la.archived_at is null and act.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) end as effective_due_at,
    case when la.graded then private.late_policy(c.course_id) end as policy
  from public.lab_assignments la
  join public.classes c on c.id = la.class_id
  join public.courses co on co.id = c.course_id
  join public.activities act on act.id = la.activity_id
  join public.class_enrollments ce on ce.class_id = la.class_id
  left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
  where co.school_year = private.current_school_year()
    and la.teacher_id = (select auth.uid())
), scored as (
  select cells.*,
         st.attempts, st.handed_in, st.in_progress, st.best_pct, st.best_pct_before_due, st.last_activity_at,
         st.pending_by_due, st.pending_after_due, st.handed_in_by_due, st.last_handed_in_at, st.first_late_at,
         rp.report_attempt_id, w.waived, lb.late_adj, lb.late_raw
  from cells
  cross join lateral (
    select case when cells.policy is not null then private.late_waived('lab', cells.lab_assignment_id, cells.student_id)
                else false end as waived
  ) w
  left join lateral (
    select count(*)::int as attempts,
           count(*) filter (where lt.status = 'handed_in')::int as handed_in,
           coalesce(bool_or(lt.status = 'in_progress'), false) as in_progress,
           max(s.total) as best_pct,
           max(s.total) filter (where cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at)
             as best_pct_before_due,
           max(lt.last_saved_at) as last_activity_at,
           -- Handed in by the deadline (or with none), score not stored yet.
           count(*) filter (where lt.status = 'handed_in' and s.attempt_id is null
                              and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at))::int
             as pending_by_due,
           -- Handed in after the deadline, score not stored yet.
           count(*) filter (where lt.status = 'handed_in' and s.attempt_id is null
                              and lt.ended_at > cells.effective_due_at)::int
             as pending_after_due,
           -- Handed in by the deadline, scored or not (completion).
           count(*) filter (where lt.status = 'handed_in'
                              and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at))::int
             as handed_in_by_due,
           max(lt.ended_at) filter (where lt.status = 'handed_in') as last_handed_in_at,
           min(lt.ended_at) filter (where lt.status = 'handed_in' and lt.ended_at > cells.effective_due_at)
             as first_late_at
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
  ) st on true
  -- The best late hand-in after its own deduction (with a policy).
  left join lateral (
    select private.late_score(cells.policy, s.total,
             case when w.waived then 0 else private.late_points(cells.policy, cells.effective_due_at, lt.ended_at) end)
             as late_adj,
           s.total as late_raw
    from public.lab_attempts lt
    join public.lab_attempt_scores s on s.attempt_id = lt.id
    where cells.policy is not null
      and lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
      and lt.status = 'handed_in' and lt.ended_at > cells.effective_due_at
    order by 1 desc, 2 desc
    limit 1
  ) lb on true
  -- The attempt "View report" opens: one handed in by the deadline waiting
  -- for its score (opening the report stores it), else a late one waiting
  -- when nothing by the deadline is scored, else the one that counts, else
  -- the latest.
  left join lateral (
    select lt.id as report_attempt_id
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
    order by (lt.status = 'handed_in' and s.attempt_id is null
              and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at)) desc,
             (lt.status = 'handed_in' and s.attempt_id is null and st.best_pct_before_due is null) desc,
             (s.total is not null and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at)) desc,
             s.total desc nulls last, lt.started_at desc
    limit 1
  ) rp on true
), timed as (
  select scored.*,
         (graded and now() > effective_due_at) as past_due,
         -- Score labs: a score is pending, by the deadline, or (nothing scored
         -- by it) after it. Completion labs never wait for a score.
         (not completion
           and (pending_by_due > 0
                or (graded and now() > effective_due_at and best_pct_before_due is null and pending_after_due > 0)))
           as waiting
  from scored
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = scored.class_id and ev.student_id = scored.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= coalesce(scored.effective_due_at, 'infinity'::timestamptz)
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= scored.opens_at)
), graded_cells as (
  select timed.*,
         case
           when policy is null or not past_due or waiting then null
           when completion then
             case when handed_in_by_due > 0 then 100
                  when handed_in > 0 then private.late_score(policy, 100,
                    case when waived then 0 else private.late_points(policy, effective_due_at, first_late_at) end)
                  else private.missing_grade(policy) end
           when best_pct_before_due is null and late_adj is null then private.missing_grade(policy)
           else greatest(best_pct_before_due, late_adj)
         end as policy_grade
  from timed
)
select
  lab_assignment_id, teacher_id, course_id, class_id, activity_id, lab_id, unit_id, activity_position,
  graded, opens_at, class_due_at, effective_due_at, live, student_id, enrollment_status,
  attempts, handed_in, in_progress, best_pct, best_pct_before_due, last_activity_at, report_attempt_id,
  past_due,
  case
    when completion then
      case
        when handed_in_by_due > 0 then 'complete'
        when past_due and handed_in > 0 then 'late'
        when past_due then 'missing'
        when in_progress then 'in_progress'
        else 'not_started'
      end
    when pending_by_due > 0 then 'score_pending'
    when waiting then 'late_score_pending'
    when past_due and best_pct_before_due is null and best_pct is not null then 'late'
    when past_due and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when best_pct is not null then 'handed_in'
    when in_progress then 'in_progress'
    else 'not_started'
  end as status,
  case
    when policy_grade is not null then policy_grade
    when completion then case when past_due then case when handed_in_by_due > 0 then 100 else 0 end end
    when past_due and not waiting then coalesce(best_pct_before_due, 0)
  end as grade_pct,
  case
    when completion then coalesce(past_due and handed_in_by_due = 0 and handed_in > 0, false)
    else coalesce(past_due and not waiting and best_pct is not null
                  and (best_pct_before_due is null or best_pct > best_pct_before_due), false)
  end as late,
  case
    when not completion and past_due and not waiting and best_pct is not null
         and (best_pct_before_due is null or best_pct > best_pct_before_due) then best_pct
  end as late_pct,
  completion,
  last_handed_in_at,
  case
    when policy_grade is null then 0
    when completion and handed_in_by_due = 0 and handed_in > 0 then 100 - policy_grade
    when not completion and late_adj is not null and late_adj > coalesce(best_pct_before_due, -1)
      then late_raw - late_adj
    else 0
  end as late_deduction,
  waived as late_waived,
  case
    when not coalesce(past_due, false) then 'none'
    when completion then case when handed_in_by_due > 0 then 'none' when handed_in > 0 then 'late' else 'missing' end
    when best_pct_before_due is not null then case when best_pct > best_pct_before_due then 'late' else 'none' end
    when handed_in > 0 then 'late'
    else 'missing'
  end as late_policy_status,
  false as excused,
  false as locked,
  (policy is not null) as policy_on
from graded_cells;

-- Labs (students): as in 20261215120000, plus policy_grade_pct (the grade
-- under the class policy once past the deadline, no score pending; null
-- without one) and late_deduction.
create or replace view public.my_lab_assignments
with (security_invoker = true) as
with mine as (
  select
    la.id as lab_assignment_id,
    la.class_id,
    c.course_id,
    la.activity_id,
    act.unit_id,
    act.position as activity_position,
    la.lab_id,
    la.graded,
    la.completion,
    la.opens_at,
    la.due_at as class_due_at,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) else la.due_at end
      as effective_due_at,
    case when la.graded then private.late_policy(c.course_id) end as policy,
    private.late_waived('lab', la.id, ce.student_id) as waived
  from public.lab_assignments la
  join public.classes c on c.id = la.class_id
  join public.activities act on act.id = la.activity_id
  join public.class_enrollments ce
    on ce.class_id = la.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
  where la.archived_at is null and act.archived_at is null and c.archived_at is null
    and la.opens_at <= now()
), with_work as (
  select mine.*,
         ip.in_progress_attempt_id, ip.trials_done,
         st.best_pct, st.best_pct_before_due, st.last_activity_at, st.pending_by_due, st.pending_after_due,
         st.handed_in, st.handed_in_by_due, st.first_late_at, lb.late_adj, lb.late_raw
  from mine
  left join lateral (
    select lt.id as in_progress_attempt_id, jsonb_array_length(lt.trials) as trials_done
    from public.lab_attempts lt
    where lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
      and lt.status = 'in_progress'
  ) ip on true
  left join lateral (
    select max(s.total) as best_pct,
           max(s.total) filter (where not mine.graded or lt.ended_at <= mine.effective_due_at)
             as best_pct_before_due,
           max(lt.last_saved_at) as last_activity_at,
           -- Handed in by the deadline (or not graded), score not stored yet.
           count(*) filter (where lt.status = 'handed_in' and s.attempt_id is null
                              and (not mine.graded or lt.ended_at <= mine.effective_due_at))::int
             as pending_by_due,
           -- Graded, handed in after the deadline, score not stored yet.
           count(*) filter (where lt.status = 'handed_in' and s.attempt_id is null
                              and mine.graded and lt.ended_at > mine.effective_due_at)::int
             as pending_after_due,
           count(*) filter (where lt.status = 'handed_in')::int as handed_in,
           count(*) filter (where lt.status = 'handed_in'
                              and (not mine.graded or lt.ended_at <= mine.effective_due_at))::int
             as handed_in_by_due,
           min(lt.ended_at) filter (where lt.status = 'handed_in' and mine.graded and lt.ended_at > mine.effective_due_at)
             as first_late_at
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
  ) st on true
  left join lateral (
    select private.late_score(mine.policy, s.total,
             case when mine.waived then 0 else private.late_points(mine.policy, mine.effective_due_at, lt.ended_at) end)
             as late_adj,
           s.total as late_raw
    from public.lab_attempts lt
    join public.lab_attempt_scores s on s.attempt_id = lt.id
    where mine.policy is not null
      and lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
      and lt.status = 'handed_in' and lt.ended_at > mine.effective_due_at
    order by 1 desc, 2 desc
    limit 1
  ) lb on true
), graded_mine as (
  select with_work.*,
         case
           when policy is null or not (now() > effective_due_at) then null
           when completion then
             case when handed_in_by_due > 0 then 100
                  when handed_in > 0 then private.late_score(policy, 100,
                    case when waived then 0 else private.late_points(policy, effective_due_at, first_late_at) end)
                  else private.missing_grade(policy) end
           when pending_by_due > 0 or (best_pct_before_due is null and pending_after_due > 0) then null
           when best_pct_before_due is null and late_adj is null then private.missing_grade(policy)
           else greatest(best_pct_before_due, late_adj)
         end as policy_grade
  from with_work
)
select
  lab_assignment_id, class_id, course_id, activity_id, unit_id, activity_position, lab_id, graded,
  opens_at, class_due_at, effective_due_at, in_progress_attempt_id, trials_done,
  best_pct, best_pct_before_due, last_activity_at,
  case
    when completion then
      case
        when handed_in_by_due > 0 then 'done'
        when handed_in > 0 then 'late'
        when now() > effective_due_at then 'missing'
        when in_progress_attempt_id is not null then 'in_progress'
        else 'not_started'
      end
    when pending_by_due > 0 then 'score_pending'
    when best_pct_before_due is not null then 'done'
    when pending_after_due > 0 then 'late_score_pending'
    when best_pct is not null then 'late'
    when graded and now() > effective_due_at then 'missing'
    when in_progress_attempt_id is not null then 'in_progress'
    else 'not_started'
  end as status,
  completion,
  policy_grade as policy_grade_pct,
  case
    when policy_grade is null then null
    when completion and handed_in_by_due = 0 and handed_in > 0 then 100 - policy_grade
    when not completion and late_adj is not null and late_adj > coalesce(best_pct_before_due, -1)
      then late_raw - late_adj
    else 0
  end as late_deduction
from graded_mine;

-- Assessments (teachers): as in 20261218120000, except:
--   - the score is the counted attempt's after its late deduction
--     (private.test_attempt_graded; the same as before without a policy);
--   - with a policy, Missing (and the grade) starts at the student's Due
--     instead of their close, and Missing gets the missing grade. Own windows
--     still wait for their own close.
-- locked: the period has a grade lock and it has passed for this student.
create or replace view public.test_gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    aa.id as assessment_assignment_id,
    aa.teacher_id,
    c.course_id,
    aa.class_id,
    act.id as activity_id,
    aa.assessment_id,
    act.unit_id,
    act.position as activity_position,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    aa.attempt_counts,
    aa.grade_locks_at,
    (aa.archived_at is null and t.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    private.test_student_close_at(aa.id, ce.student_id) as effective_close_at,
    private.test_student_due_at(aa.id, ce.student_id) as student_due_at,
    case when aa.graded then private.late_policy(c.course_id) end as policy
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  where co.school_year = private.current_school_year()
    and aa.teacher_id = (select auth.uid())
), worked as (
  select cells.*,
         att.attempt_id, att.attempt_status, att.started_at, att.submitted_at, att.deadline_at, att.attempts_used,
         att.paused_at,
         cnt.counted_attempt_id,
         sc.points_earned::numeric(7,2) as points_earned, sc.points_possible::numeric(7,2) as points_possible,
         sc.score_percent::numeric(5,2) as score_percent, sc.overridden, sc.late as counted_late,
         sc.late_deduction as counted_deduction,
         case when cells.policy is not null then least(coalesce(cells.student_due_at, cells.effective_close_at),
                                                       cells.effective_close_at)
              else cells.effective_close_at end as grade_from,
         (select count(*)::int from public.assessment_events ev
           where ev.attempt_id = coalesce(cnt.counted_attempt_id, att.attempt_id) and ev.kind = 'left'
             and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)) as departures
  from cells
  left join lateral (
    select at.id as attempt_id, at.status as attempt_status, at.started_at, at.submitted_at, at.deadline_at,
           at.attempt_number as attempts_used, at.paused_at
      from public.assessment_attempts at
     where at.assignment_id = cells.assessment_assignment_id and at.student_id = cells.student_id
     order by at.attempt_number desc
     limit 1
  ) att on true
  left join lateral (
    select private.test_counted_attempt(cells.assessment_assignment_id, cells.student_id) as counted_attempt_id
  ) cnt on true
  left join lateral private.test_attempt_graded(cnt.counted_attempt_id) sc on true
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = cells.class_id and ev.student_id = cells.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= cells.effective_close_at
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
)
select
  assessment_assignment_id, teacher_id, course_id, class_id, activity_id, assessment_id, unit_id, activity_position,
  graded, opens_at, closes_at, nullif(effective_close_at, 'infinity'::timestamptz) as effective_close_at, live, student_id, enrollment_status,
  attempt_id, attempt_status, started_at, submitted_at, deadline_at,
  points_earned, points_possible, score_percent, coalesce(departures, 0) as departures,
  (now() >= effective_close_at) as past_close,
  case
    when attempt_status = 'in_progress' then 'in_progress'
    when counted_attempt_id is not null then 'submitted'
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'not_started'
  end as status,
  case when graded and now() >= grade_from and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, private.missing_grade(policy)) end as grade_pct,
  coalesce(attempts_used, 0) as attempts_used,
  attempt_counts,
  counted_attempt_id,
  coalesce(overridden, false) as overridden,
  paused_at,
  coalesce(counted_deduction, 0) as late_deduction,
  case when policy is not null then private.late_waived('assessment', assessment_assignment_id, student_id)
       else false end as late_waived,
  case
    when counted_attempt_id is not null then case when coalesce(counted_late, false) then 'late' else 'none' end
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'none'
  end as late_policy_status,
  false as excused,
  (grade_locks_at is not null and now() >= effective_close_at) as locked,
  (policy is not null) as policy_on
from worked;

-- Assessments (students): as in 20261218120000, except the score is the
-- counted attempt's after its late deduction. Added at the end (once results
-- are released): late, late_deduction.
create or replace view public.my_tests
with (security_invoker = true) as
with mine as (
  select
    aa.id as assessment_assignment_id,
    aa.class_id,
    c.course_id,
    act.id as activity_id,
    act.unit_id,
    act.position as activity_position,
    aa.assessment_id,
    t.title,
    t.kind,
    t.time_limit_minutes,
    t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.my_test_multiplier(aa.id))
      as my_time_limit_minutes,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    private.my_test_close_at(aa.id) as my_close_at,
    aa.reference_sheet_ids,
    aa.results_release,
    aa.attempt_counts as period_attempt_counts,
    private.my_test_opens_at(aa.id) as my_opens_at,
    coalesce((select s.attempts_allowed from public.assessment_student_settings s
               where s.assignment_id = aa.id and s.student_id = (select auth.uid())), 1) as my_attempts_allowed
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.class_enrollments ce
    on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  where aa.archived_at is null and t.archived_at is null and c.archived_at is null
)
select mine.assessment_assignment_id, mine.class_id, mine.course_id, mine.activity_id, mine.unit_id,
       mine.activity_position, mine.assessment_id, mine.title, mine.kind, mine.time_limit_minutes,
       mine.my_time_limit_minutes, mine.graded, mine.opens_at, mine.closes_at,
       nullif(mine.my_close_at, 'infinity'::timestamptz) as my_close_at,
       mine.reference_sheet_ids, mine.results_release,
       att.attempt_id, att.submitted_at,
       case
         when att.status = 'in_progress' then 'in_progress'
         when att.status is not null then 'submitted'
         when now() < mine.my_opens_at then 'upcoming'
         when now() < mine.my_close_at then 'open'
         else 'closed'
       end as status,
       coalesce(private.results_released(cnt.id), false) as released,
       case when private.results_released(cnt.id) then sc.points_earned::numeric(7,2) end as points_earned,
       case when private.results_released(cnt.id) then sc.points_possible::numeric(7,2) end as points_possible,
       case when private.results_released(cnt.id) then sc.score_percent::numeric(5,2) end as score_percent,
       private.test_question_count(mine.assessment_id) as question_count,
       coalesce(att.attempt_number, 0) as attempts_used,
       mine.my_attempts_allowed as attempts_allowed,
       (att.status is not null and att.status <> 'in_progress'
        and att.attempt_number < mine.my_attempts_allowed
        and now() >= mine.my_opens_at and now() < mine.my_close_at) as another_attempt,
       mine.period_attempt_counts as attempt_counts,
       -- Which attempt counts would tell (with "highest") whether a retake
       -- scored higher: only once the results are released.
       case when private.results_released(cnt.id) then cnt.id end as counted_attempt_id,
       case when private.results_released(cnt.id) then coalesce(sc.late, false) end as late,
       case when private.results_released(cnt.id) then coalesce(sc.late_deduction, 0) end as late_deduction
from mine
left join lateral (
  select at.id as attempt_id, at.status, at.submitted_at, at.attempt_number
    from public.assessment_attempts at
   where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
   order by at.attempt_number desc
   limit 1
) att on true
left join lateral (
  select private.test_counted_attempt(mine.assessment_assignment_id, (select auth.uid())) as id
) cnt on true
left join lateral private.test_attempt_graded(cnt.id) sc on true;

-- Canvas-ready grade states (for the Canvas grade sync when it's built, and
-- the Grades page): one row per student per graded item in the teacher's
-- classes. score_pct is the grade (null until it has one).
create view public.grade_sync_states
with (security_invoker = true) as
select 'practice'::text as kind, g.assignment_id as item_id, g.activity_id, g.course_id, g.class_id, g.student_id,
       g.grade_pct as score_pct, g.late_policy_status, g.excused, g.locked, g.late_deduction, g.late_waived
  from public.gradebook_cells g where g.mode = 'graded'
union all
select 'lab', l.lab_assignment_id, l.activity_id, l.course_id, l.class_id, l.student_id,
       l.grade_pct, l.late_policy_status, l.excused, l.locked, l.late_deduction, l.late_waived
  from public.lab_gradebook_cells l where l.graded
union all
select 'assessment', x.assessment_assignment_id, x.activity_id, x.course_id, x.class_id, x.student_id,
       x.grade_pct, x.late_policy_status, x.excused, x.locked, x.late_deduction, x.late_waived
  from public.test_gradebook_cells x where x.graded;


-- -----------------------------------------------------------------------------
-- 6. Teacher RPCs
-- -----------------------------------------------------------------------------

-- The policy as the page shows it when there's none yet.
create function private.late_policy_defaults()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('missing_on', false, 'missing_percent', 0, 'late_on', false,
                            'late_percent', 10, 'late_interval', 'day', 'lowest_percent', 0);
$$;

-- Checks a whole policy and returns it cleaned (every key, numbers rounded
-- to hundredths). A bad value is refused so the page shows why.
create function private.clean_late_policy(p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_key text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'mastery_lab: invalid late policy' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if not private.late_policy_defaults() ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  if jsonb_typeof(p -> 'missing_on') is distinct from 'boolean' or jsonb_typeof(p -> 'late_on') is distinct from 'boolean' then
    raise exception 'mastery_lab: invalid late policy' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'missing_percent') is distinct from 'number'
     or (p ->> 'missing_percent')::numeric not between 0 and 100 then
    raise exception 'mastery_lab: the grade for missing work is 0 to 100%%' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'late_percent') is distinct from 'number'
     or (p ->> 'late_percent')::numeric <= 0 or (p ->> 'late_percent')::numeric > 100 then
    raise exception 'mastery_lab: the late deduction is more than 0 and up to 100%%' using errcode = '22023';
  end if;
  if coalesce(p ->> 'late_interval', '') not in ('day', 'hour') or jsonb_typeof(p -> 'late_interval') <> 'string' then
    raise exception 'mastery_lab: late work loses points per day or per hour' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'lowest_percent') is distinct from 'number'
     or (p ->> 'lowest_percent')::numeric not between 0 and 100 then
    raise exception 'mastery_lab: the lowest grade is 0 to 100%%' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'missing_on', (p ->> 'missing_on')::boolean,
    'missing_percent', round((p ->> 'missing_percent')::numeric, 2),
    'late_on', (p ->> 'late_on')::boolean,
    'late_percent', round((p ->> 'late_percent')::numeric, 2),
    'late_interval', p ->> 'late_interval',
    'lowest_percent', round((p ->> 'lowest_percent')::numeric, 2));
end;
$$;

-- How many grades in the class an Apply of the draft would change: every
-- graded item's grade per student (grade_sync_states), once with the applied
-- policy and once with the draft (private.late_policy reads the draft while
-- mastery_lab.policy_preview names the class, for this transaction only).
create function private.late_policy_changes(p_course_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_n      integer;
begin
  select coalesce(jsonb_object_agg(g.kind || ':' || g.item_id || ':' || g.student_id, g.score_pct), '{}'::jsonb)
    into v_before
    from public.grade_sync_states g where g.course_id = p_course_id;
  perform set_config('mastery_lab.policy_preview', p_course_id::text, true);
  select coalesce(jsonb_object_agg(g.kind || ':' || g.item_id || ':' || g.student_id, g.score_pct), '{}'::jsonb)
    into v_after
    from public.grade_sync_states g where g.course_id = p_course_id;
  perform set_config('mastery_lab.policy_preview', '', true);
  select count(*) into v_n from jsonb_each(v_after) a where (v_before -> a.key) is distinct from a.value;
  return v_n;
end;
$$;

-- The class policy for Class settings:
--   {"applied": {...} or null (never applied), "applied_at",
--    "form": what the form shows (the draft, else the applied, else defaults),
--    "pending": true when the form isn't applied yet,
--    "changes": how many grades students already have an Apply would change
--               (null with no draft),
--    "last_apply": {"applied_at", "grades_changed"} or null}
create function public.late_policy_of(p_course_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_lp  public.course_late_policy;
  v_log public.course_late_policy_applies;
begin
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id;
  select * into v_log from public.course_late_policy_applies x where x.course_id = p_course_id order by x.id desc limit 1;
  return jsonb_build_object(
    'applied', case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
    'applied_at', v_lp.applied_at,
    'form', coalesce(v_lp.pending,
                     case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end,
                     private.late_policy_defaults()),
    'pending', v_lp.pending is not null,
    'changes', case when v_lp.pending is not null then private.late_policy_changes(p_course_id) end,
    'last_apply', case when v_log.id is not null
                       then jsonb_build_object('applied_at', v_log.applied_at, 'grades_changed', v_log.grades_changed) end);
end;
$$;

-- Save the form as it's typed (nothing about any grade changes). A form the
-- same as what's applied (or, never applied, both switches off) is no draft.
create function public.save_late_policy_draft(p_course_id uuid, p_policy jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_clean jsonb;
  v_lp    public.course_late_policy;
  v_base  jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  v_clean := private.clean_late_policy(p_policy);
  insert into public.course_late_policy (course_id, teacher_id) values (p_course_id, v_uid)
  on conflict (course_id) do nothing;
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id for update;
  v_base := case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end;
  if v_clean = v_base or (v_base is null and private.late_policy_effective(v_clean) is null) then
    update public.course_late_policy lp set pending = null, pending_at = null where lp.course_id = p_course_id;
  else
    update public.course_late_policy lp set pending = v_clean, pending_at = now() where lp.course_id = p_course_id;
  end if;
  return public.late_policy_of(p_course_id);
end;
$$;

-- "Undo changes": forget the draft.
create function public.discard_late_policy_draft(p_course_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  update public.course_late_policy lp set pending = null, pending_at = null
   where lp.course_id = p_course_id and lp.pending is not null;
  return public.late_policy_of(p_course_id);
end;
$$;

-- "Apply to N grades": the draft becomes the class policy, logged with how
-- many grades it changed.
create function public.apply_late_policy(p_course_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_lp  public.course_late_policy;
  v_n   integer;
  v_new jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  select * into v_lp from public.course_late_policy lp where lp.course_id = p_course_id for update;
  if v_lp.pending is null then
    raise exception 'mastery_lab: there are no changes to apply' using errcode = 'P0001';
  end if;
  v_n := private.late_policy_changes(p_course_id);
  v_new := private.clean_late_policy(v_lp.pending);
  update public.course_late_policy lp
     set missing_on = (v_new ->> 'missing_on')::boolean,
         missing_percent = (v_new ->> 'missing_percent')::numeric,
         late_on = (v_new ->> 'late_on')::boolean,
         late_percent = (v_new ->> 'late_percent')::numeric,
         late_interval = v_new ->> 'late_interval',
         lowest_percent = (v_new ->> 'lowest_percent')::numeric,
         applied_at = now(), applied_by = v_uid, pending = null, pending_at = null
   where lp.course_id = p_course_id;
  insert into public.course_late_policy_applies (course_id, teacher_id, before, after, grades_changed)
  values (p_course_id, v_uid, case when v_lp.applied_at is not null then private.late_policy_json(v_lp) end, v_new, v_n);
  return public.late_policy_of(p_course_id);
end;
$$;

-- Waive (or stop waiving) the late deduction for one student on one item:
-- p_kind 'practice' (an assignments id), 'lab' (lab_assignments) or
-- 'assessment' (assessment_assignments). Logged: each change is a new row.
-- Returns whether it's waived now.
create function public.set_late_waiver(p_kind text, p_item_id uuid, p_student_id uuid, p_waived boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_class uuid;
begin
  if p_kind is null or p_kind not in ('practice', 'lab', 'assessment') or p_waived is null then
    raise exception 'mastery_lab: invalid waiver' using errcode = '22023';
  end if;
  v_class := case p_kind
    when 'practice' then (select a.class_id from public.assignments a where a.id = p_item_id and a.teacher_id = v_uid)
    when 'lab' then (select la.class_id from public.lab_assignments la where la.id = p_item_id and la.teacher_id = v_uid)
    else (select aa.class_id from public.assessment_assignments aa where aa.id = p_item_id and aa.teacher_id = v_uid)
  end;
  if v_class is null
     or not exists (select 1 from public.class_enrollments e where e.class_id = v_class and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if private.late_waived(p_kind, p_item_id, p_student_id) is distinct from p_waived then
    insert into public.late_waivers (teacher_id, student_id, assignment_id, lab_assignment_id, assessment_assignment_id, waived)
    values (v_uid, p_student_id,
            case when p_kind = 'practice' then p_item_id end,
            case when p_kind = 'lab' then p_item_id end,
            case when p_kind = 'assessment' then p_item_id end,
            p_waived);
  end if;
  return p_waived;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.course_late_policy, public.course_late_policy_applies, public.late_waivers
  from anon, authenticated, service_role;
grant select on public.course_late_policy, public.course_late_policy_applies, public.late_waivers to authenticated;

revoke all on public.grade_sync_states from anon, authenticated, service_role;
grant select on public.grade_sync_states to authenticated;

revoke all on function
  private.late_policy_effective(jsonb),
  private.late_policy_json(public.course_late_policy),
  private.late_policy(uuid),
  private.class_late_policy(uuid),
  private.late_points(jsonb, timestamptz, timestamptz),
  private.late_score(jsonb, numeric, numeric),
  private.missing_grade(jsonb),
  private.late_waived(text, uuid, uuid),
  private.practice_policy_grade(jsonb, uuid, uuid, timestamptz, numeric, numeric, numeric, boolean),
  private.test_student_due_at(uuid, uuid),
  private.test_attempt_graded(uuid),
  private.late_policy_defaults(),
  private.clean_late_policy(jsonb),
  private.late_policy_changes(uuid),
  public.late_policy_of(uuid),
  public.save_late_policy_draft(uuid, jsonb),
  public.discard_late_policy_draft(uuid),
  public.apply_late_policy(uuid),
  public.set_late_waiver(text, uuid, uuid, boolean)
from public, anon, authenticated, service_role;

-- View helpers (the grade views run as the caller).
grant execute on function
  private.late_policy(uuid),
  private.class_late_policy(uuid),
  private.late_points(jsonb, timestamptz, timestamptz),
  private.late_score(jsonb, numeric, numeric),
  private.missing_grade(jsonb),
  private.late_waived(text, uuid, uuid),
  private.practice_policy_grade(jsonb, uuid, uuid, timestamptz, numeric, numeric, numeric, boolean),
  private.test_student_due_at(uuid, uuid),
  private.test_attempt_graded(uuid)
to authenticated;

grant execute on function
  public.late_policy_of(uuid),
  public.save_late_policy_draft(uuid, jsonb),
  public.discard_late_policy_draft(uuid),
  public.apply_late_policy(uuid),
  public.set_late_waiver(text, uuid, uuid, boolean)
to authenticated;
