-- Faster Grades in big classes. Branch faster-big-grades;
-- docs/review/faster-big-grades.md.
--
-- Nothing a teacher or student sees changes: every function keeps its name,
-- arguments, result and rules, and the view keeps its columns. Only how often
-- the same thing is worked out changes, as in 20270218120000:
--
-- 1. Four more small helpers in PL/pgSQL, which keeps their plan for the
--    whole connection (PostgreSQL 17 plans a plain SQL one again each time
--    another function calls it).
-- 2. A student's counted score works out each attempt's score once, not three
--    times (once to choose the attempt, once for the average, once to show).
-- 3. test_gradebook_cells reads each student's own settings by joining the
--    tables, not by calling a function for every student and assessment.
-- 4. When a period's results come out (test_results_close) is one query for
--    the whole period, not one for each student. Test students are left out,
--    as in 20270228120000.
--
-- Stored scores, grades and attempts are only read, never changed.

-- 1. Helpers (unchanged queries).
create or replace function private.test_attempt_score(p_attempt_id uuid)
 returns table(score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  select coalesce(o.score_percent, sc.score_percent),
         case when o.score_percent is null then sc.points_earned
              else round(sc.points_possible * o.score_percent / 100, 2) end,
         sc.points_possible,
         o.score_percent is not null
    from public.assessment_attempt_scores sc
    join public.assessment_attempts at on at.id = sc.attempt_id
    left join lateral (
      select x.score_percent from public.assessment_score_overrides x
       where x.attempt_id = sc.attempt_id order by x.id desc limit 1
    ) o on true
   where sc.attempt_id = p_attempt_id
     and (at.student_id = (select auth.uid()) or at.teacher_id = (select auth.uid())
          or (select auth.uid()) is null);
end;
$function$;
create or replace function private.late_policy(p_course_id uuid)
 returns jsonb language plpgsql stable security definer set search_path to ''
as $function$
begin
  return (
  select private.late_policy_effective(
           case when lp.pending is not null
                     and current_setting('mastery_lab.policy_preview', true) = p_course_id::text
                     and lp.teacher_id = (select auth.uid())
                then lp.pending
                when lp.applied_at is not null then private.late_policy_json(lp)
           end)
    from public.course_late_policy lp
   where lp.course_id = p_course_id
   limit 1);
end;
$function$;
create or replace function private.late_waived(p_kind text, p_item_id uuid, p_student_id uuid)
 returns boolean language plpgsql stable security definer set search_path to ''
as $function$
begin
  return (
  select coalesce((
    select w.waived from public.late_waivers w
     where w.student_id = p_student_id
       and case p_kind when 'practice' then w.assignment_id
                       when 'lab' then w.lab_assignment_id
                       when 'assessment' then w.assessment_assignment_id
                       when 'video' then w.video_assignment_id
                       when 'handin' then w.hand_in_assignment_id end = p_item_id
       and (w.student_id = (select auth.uid()) or w.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
     order by w.id desc
     limit 1), false));
end;
$function$;
create or replace function private.test_attempts_used(p_assignment_id uuid, p_student_id uuid)
 returns integer language plpgsql stable set search_path to ''
as $function$
begin
  return (select count(*)::int from public.assessment_attempts at
           where at.assignment_id = p_assignment_id and at.student_id = p_student_id and not at.practice);
end;
$function$;


-- When a period's results come out: every student's close time in one query,
-- by the rules of private.test_student_close_at, not one call a student.
create or replace function private.test_results_close(p_assignment_id uuid)
 returns timestamptz language plpgsql stable set search_path to ''
as $function$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice
                and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
                and not exists (select 1 from public.assessment_student_settings s
                                 where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                   and s.closes_at is not null)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(coalesce(aa.closes_at, 'infinity'::timestamptz)
                       + make_interval(mins => private.test_extra_minutes(m.time_limit_minutes, m.multiplier)))
              from (select distinct t.time_limit_minutes, coalesce(s.time_multiplier, sa.time_multiplier, 1.00) as multiplier
                      from public.class_enrollments e
                      join public.assessments t on t.id = aa.assessment_id
                      left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = e.student_id
                      left join public.classes c on c.id = aa.class_id
                      left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = e.student_id
                     where e.class_id = aa.class_id and e.status = 'active' and s.closes_at is null
                       and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)) m),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$function$;

-- 2. The score that counts. test_attempt_graded once per attempt.
create or replace function private.test_counted_score(p_assignment_id uuid, p_student_id uuid)
 returns table(counted_attempt_id uuid, score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric, attempts_counted integer)
 language plpgsql stable set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  with graded as materialized (
    select at.id, at.attempt_number, aa.attempt_counts, g.*
      from public.assessment_assignments aa
      join public.assessment_attempts at on at.assignment_id = aa.id
      cross join lateral private.test_attempt_graded(at.id) g
     where aa.id = p_assignment_id and at.student_id = p_student_id
       and at.status <> 'in_progress' and not at.practice
       -- Only for the student or the period's teacher (or the system), as in test_counted_attempt.
       and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
  ), every_one as (
    select round(avg(score_percent), 2) as sp, bool_or(overridden) as ov, bool_or(late) as lt,
           round(avg(late_deduction), 2) as ld, count(*)::int as n
      from graded
  ), cnt as (
    -- The same order as test_counted_attempt.
    select * from graded
     order by case when attempt_counts = 'highest' then score_percent end desc nulls last, attempt_number desc
     limit 1
  )
  select c.id,
         case when c.attempt_counts = 'average' then e.sp else c.score_percent end,
         case when c.attempt_counts = 'average' then round(c.points_possible * e.sp / 100, 2) else c.points_earned end,
         c.points_possible,
         case when c.attempt_counts = 'average' then e.ov else c.overridden end,
         case when c.attempt_counts = 'average' then e.lt else c.late end,
         case when c.attempt_counts = 'average' then e.ld else c.late_deduction end,
         e.n
    from cnt c
    cross join every_one e;
end;
$function$;

-- 3. The view: the same columns and rules.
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
    -- As in private.test_student_close_at and test_student_due_at.
    own.effective_close_at,
    own.student_due_at,
    case when aa.attempts_allowed is null then null
         else greatest(aa.attempts_allowed, coalesce(s.attempts_allowed, 1)) end as attempts_allowed,
    case when aa.graded then private.late_policy(c.course_id) end as policy,
    (aa.graded and ew.student_id is not null) as is_excused
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
  left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = ce.student_id
  left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = ce.student_id
  -- "offset 0": worked out once a row, not again in every place that uses it.
  cross join lateral (
    select make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                   coalesce(s.time_multiplier, sa.time_multiplier, 1.00))) as extra
    offset 0
  ) x
  cross join lateral (
    select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz) + x.extra as effective_close_at,
           case when s.closes_at is null and aa.due_at is not null then aa.due_at + x.extra end as student_due_at
    offset 0
  ) own
  where co.school_year = private.current_school_year()
    and aa.teacher_id = (select auth.uid())
), worked as (
  select cells.*,
         att.attempt_id, att.attempt_status, att.started_at, att.submitted_at, att.deadline_at,
         private.test_attempts_used(cells.assessment_assignment_id, cells.student_id) as attempts_used,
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
           at.paused_at
      from public.assessment_attempts at
     where at.assignment_id = cells.assessment_assignment_id and at.student_id = cells.student_id
       and not at.practice
     order by at.attempt_number desc
     limit 1
  ) att on true
  left join lateral private.test_counted_score(cells.assessment_assignment_id, cells.student_id) sc on true
  left join lateral (select sc.counted_attempt_id) cnt on true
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
    when is_excused then 'excused'
    when attempt_status = 'in_progress' then 'in_progress'
    when counted_attempt_id is not null then 'submitted'
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'not_started'
  end as status,
  case when graded and not is_excused and now() >= grade_from and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, private.missing_grade(policy)) end as grade_pct,
  coalesce(attempts_used, 0) as attempts_used,
  attempt_counts,
  counted_attempt_id,
  coalesce(overridden, false) as overridden,
  paused_at,
  case when is_excused then 0 else coalesce(counted_deduction, 0) end as late_deduction,
  case when policy is not null then private.late_waived('assessment', assessment_assignment_id, student_id)
       else false end as late_waived,
  case
    when is_excused then 'none'
    when counted_attempt_id is not null then case when coalesce(counted_late, false) then 'late' else 'none' end
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'none'
  end as late_policy_status,
  is_excused as excused,
  (grade_locks_at is not null and now() >= effective_close_at) as locked,
  (policy is not null) as policy_on,
  attempts_allowed
from worked;
