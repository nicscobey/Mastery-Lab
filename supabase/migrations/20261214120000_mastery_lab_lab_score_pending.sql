-- =============================================================================
-- Phase 7 follow-up: a lab handed in, its score not stored yet
-- (docs/redesign-phase-7-plan.md, "Open finding").
--
-- A guided lab's score is signed by the app and stored at hand-in. If that
-- fails, the attempt is handed in with no score until someone opens its
-- report (the app then signs and stores it). Migration 7 decided everything
-- from the stored score, so such an attempt showed as Not started, and as
-- Missing after the deadline.
--
-- What this migration does (both views keep their columns):
--   1. lab_gradebook_cells: a new status, score_pending: a guided attempt
--      handed in by the student's deadline (or any time, if the lab isn't
--      graded) has no stored score. It wins over every other status, so it's
--      never Missing; grade_pct is null (left out of averages) and late is
--      false until the score exists. "View report" opens that attempt first,
--      so opening it stores the score.
--      A second status, late_score_pending: graded, past the deadline,
--      nothing scored by it, and a hand-in after it has no stored score.
--      It's not Missing either: grade_pct is null (out of averages) and late
--      is false. Once scored it's Missing with Late, as before.
--   2. my_lab_assignments: the same two statuses, for the student.
--   3. Needs attention: student_missing_work flags lab rows whose status is
--      'missing' only, so neither is ever flagged (no change needed).
-- =============================================================================

-- Status (teachers):
--   score_pending       something handed in by the deadline has no stored score yet
--   late_score_pending  graded, past the deadline, nothing scored by it, and a
--                       hand-in after it has no stored score yet
--   missing        graded, past the student's deadline, nothing handed in by it
--   graded         graded and past the deadline: grade_pct = best score by it
--   handed_in      otherwise, something handed in and scored
--   in_progress    otherwise, an attempt in progress
--   not_started    otherwise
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
    la.opens_at,
    la.due_at as class_due_at,
    (la.archived_at is null and act.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) end as effective_due_at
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
         st.pending_by_due, st.pending_after_due, rp.report_attempt_id
  from cells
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
             as pending_after_due
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
  ) st on true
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
         -- A score is pending: by the deadline, or (nothing scored by it) after it.
         (pending_by_due > 0
           or (graded and now() > effective_due_at and best_pct_before_due is null and pending_after_due > 0))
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
)
select
  lab_assignment_id, teacher_id, course_id, class_id, activity_id, lab_id, unit_id, activity_position,
  graded, opens_at, class_due_at, effective_due_at, live, student_id, enrollment_status,
  attempts, handed_in, in_progress, best_pct, best_pct_before_due, last_activity_at, report_attempt_id,
  past_due,
  case
    when pending_by_due > 0 then 'score_pending'
    when waiting then 'late_score_pending'
    when past_due and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when best_pct is not null then 'handed_in'
    when in_progress then 'in_progress'
    else 'not_started'
  end as status,
  case when past_due and not waiting then coalesce(best_pct_before_due, 0) end as grade_pct,
  coalesce(past_due and not waiting and best_pct > coalesce(best_pct_before_due, 0), false) as late,
  case when past_due and not waiting and best_pct > coalesce(best_pct_before_due, 0) then best_pct end
    as late_pct
from timed;


-- Status (the student): score_pending, then done (handed in; graded: by the
-- deadline), late_score_pending (graded, handed in only after the deadline,
-- one of those not scored yet), late (graded, handed in only after the
-- deadline), missing (graded, past the deadline, nothing handed in), in_progress,
-- not_started.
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
    la.opens_at,
    la.due_at as class_due_at,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) else la.due_at end
      as effective_due_at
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
         st.best_pct, st.best_pct_before_due, st.last_activity_at, st.pending_by_due, st.pending_after_due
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
             as pending_after_due
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
  ) st on true
)
select
  lab_assignment_id, class_id, course_id, activity_id, unit_id, activity_position, lab_id, graded,
  opens_at, class_due_at, effective_due_at, in_progress_attempt_id, trials_done,
  best_pct, best_pct_before_due, last_activity_at,
  case
    when pending_by_due > 0 then 'score_pending'
    when best_pct_before_due is not null then 'done'
    when pending_after_due > 0 then 'late_score_pending'
    when best_pct is not null then 'late'
    when graded and now() > effective_due_at then 'missing'
    when in_progress_attempt_id is not null then 'in_progress'
    else 'not_started'
  end as status
from with_work;


-- Replaced views keep their grants; restated so this file reads on its own.
revoke all on public.lab_gradebook_cells, public.my_lab_assignments from anon, authenticated, service_role;
grant select on public.lab_gradebook_cells, public.my_lab_assignments to authenticated;
