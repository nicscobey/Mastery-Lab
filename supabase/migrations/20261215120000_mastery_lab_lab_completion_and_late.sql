-- =============================================================================
-- Lab MVP, item 5 and decision 4 (docs/lab-mvp-plan.md): completion-only
-- labs, and Late instead of Missing for work handed in only after the
-- deadline.
--
-- On screen a `courses` row is a "class" and a `classes` row is a "period".
--
-- What this migration does:
--   1. lab_assignments.completion: a graded lab marked on completion rather
--      than its score (Score / Completion / Not graded on screen). False on
--      every existing row; only true on a graded lab.
--   2. create_lab_assignment and update_lab_assignment take p_completion
--      (dropped and recreated with it as a last argument with a default, so
--      the live app's calls keep working until the app is deployed).
--      Create: default false. Update: default null, which keeps it as it is.
--      Like Graded, it can't change once a student has started.
--   3. gradebook_cells (practice): a new status, late: graded, past the
--      student's deadline, nothing answered by it and no adjusted grade, but
--      answers after it (current_pct > 0). It used to be Missing. The grade
--      is still 0 (until the teacher adjusts it), and late / late_pct are as
--      before, so the cell says "Late: 100%". Columns unchanged.
--   4. lab_gradebook_cells: the same late status for score labs (scored,
--      handed in only after the deadline: grade 0, late_pct the best late
--      score, even 0). Completion labs: status complete once a guided
--      attempt is handed in by the deadline (scored or not, so "score
--      pending" never applies), grade 100 once past the deadline; late
--      (grade 0, no late_pct) if handed in only after it; missing if nothing
--      was handed in. Two new last columns: completion, and
--      last_handed_in_at (the latest hand-in, for "Accept late work" and
--      Needs attention).
--   5. my_lab_assignments: completion labs are done once handed in by the
--      deadline, scored or not; late if only after it. A new last column,
--      completion. Score labs unchanged (they already said late).
--   6. student_missing_work: late work too, with a new last column, late,
--      so Needs attention can say "Late: review grade". A dismissal hides a
--      late row only if it came after the deadline and after the student's
--      latest late work: for practice their latest answer, for a lab their
--      latest hand-in (saving an attempt in progress doesn't count). Missing
--      rows as before.
--
-- Labs have no grade adjustment: "Accept late work" (in the app) extends
-- that student's deadline to just after their latest hand-in
-- (set_lab_student_deadline, unchanged), which makes it on time.
--
-- Deploy order: this migration, then the app. Between the two, the live app
-- shows the new late status as it shows an unknown status (briefly).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Completion
-- -----------------------------------------------------------------------------

alter table public.lab_assignments add column completion boolean not null default false;
alter table public.lab_assignments
  add constraint lab_assignments_completion_graded check (not completion or graded);


-- -----------------------------------------------------------------------------
-- 2. Assigning and changing a lab, with completion
-- -----------------------------------------------------------------------------

drop function public.create_lab_assignment(uuid, uuid, timestamptz, timestamptz, boolean);
create function public.create_lab_assignment(
  p_activity_id uuid,
  p_class_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_graded boolean,
  p_completion boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_id  uuid;
begin
  select * into v_act from public.activities a
   where a.id = p_activity_id and a.teacher_id = v_uid and a.kind = 'lab';
  if v_act.id is null
     or not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_opens_at is null or p_graded is null or p_completion is null then
    raise exception 'mastery_lab: an open date and graded or not are required' using errcode = '22023';
  end if;
  if p_graded and p_due_at is null then
    raise exception 'mastery_lab: a graded lab needs a due date' using errcode = '22023';
  end if;
  if p_completion and not p_graded then
    raise exception 'mastery_lab: only a graded lab can be marked on completion' using errcode = '22023';
  end if;

  perform 1 from public.classes c where c.id = p_class_id for share;
  perform 1 from public.activities a where a.id = p_activity_id for share;

  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.activities a where a.id = p_activity_id and a.archived_at is not null) then
    raise exception 'mastery_lab: that lab is archived' using errcode = '22023';
  end if;
  if not private.lab_is_available(v_act.lab_id) then
    raise exception 'mastery_lab: that lab isn''t available yet' using errcode = '22023';
  end if;
  if exists (select 1 from public.lab_assignments la
              where la.activity_id = p_activity_id and la.class_id = p_class_id) then
    raise exception 'mastery_lab: this lab is already assigned to that period' using errcode = '23505';
  end if;

  insert into public.lab_assignments (teacher_id, activity_id, class_id, lab_id, opens_at, due_at, graded, completion)
  values (v_uid, p_activity_id, p_class_id, v_act.lab_id, p_opens_at, p_due_at, p_graded, p_completion)
  returning id into v_id;
  return v_id;
end;
$$;

-- Change the dates, and Score / Completion / Not graded until the first
-- attempt. p_completion null keeps it as it is (the four-argument call); a
-- lab made not graded is never on completion.
drop function public.update_lab_assignment(uuid, timestamptz, timestamptz, boolean);
create function public.update_lab_assignment(
  p_lab_assignment_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_graded boolean,
  p_completion boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_la  public.lab_assignments;
  v_completion boolean;
begin
  select * into v_la from public.lab_assignments la
   where la.id = p_lab_assignment_id and la.teacher_id = v_uid;
  if v_la.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_la.class_id for share;
  select * into v_la from public.lab_assignments la where la.id = p_lab_assignment_id for no key update;

  if v_la.archived_at is not null
     or exists (select 1 from public.classes c where c.id = v_la.class_id and c.archived_at is not null)
     or exists (select 1 from public.activities a where a.id = v_la.activity_id and a.archived_at is not null) then
    raise exception 'mastery_lab: this lab assignment is archived' using errcode = '22023';
  end if;
  if p_opens_at is null or p_graded is null then
    raise exception 'mastery_lab: an open date and graded or not are required' using errcode = '22023';
  end if;
  if p_graded and p_due_at is null then
    raise exception 'mastery_lab: a graded lab needs a due date' using errcode = '22023';
  end if;
  v_completion := case when not p_graded then false else coalesce(p_completion, v_la.completion) end;
  if p_completion and not p_graded then
    raise exception 'mastery_lab: only a graded lab can be marked on completion' using errcode = '22023';
  end if;
  if (p_graded is distinct from v_la.graded or v_completion is distinct from v_la.completion)
     and exists (select 1 from public.lab_attempts lt where lt.assignment_id = v_la.id) then
    raise exception 'mastery_lab: students have started this lab, so how it''s graded can''t change'
      using errcode = '23514';
  end if;
  -- Not graded: per-student extensions no longer mean anything.
  if not p_graded then
    delete from public.lab_student_deadlines sd where sd.lab_assignment_id = v_la.id;
  end if;

  update public.lab_assignments la
     set opens_at = p_opens_at, due_at = p_due_at, graded = p_graded, completion = v_completion
   where la.id = v_la.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Practice: late instead of missing
-- -----------------------------------------------------------------------------

-- As in migration 20261211120000, except one status:
--   missing      graded, past the student's deadline, nothing answered before
--                it, no adjusted grade, and nothing answered after it either
--   late         the same, but answered after it (current_pct > 0): the grade
--                is 0 until the teacher adjusts it; late_pct is the share now
--   graded       graded and past the student's deadline: grade_pct is the
--                adjusted grade, else the finalized grade, else the best share
--                before the deadline
--   proficient   otherwise, every skill proficient now
--   in_progress  otherwise, started
--   not_started  otherwise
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
      where om.assignment_id = a.id and om.student_id = ce.student_id and om.is_mastered)::int as skills_proficient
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
  case when past_due then coalesce(adjusted_pct, final_pct, best_pct_before_due, 0) end as grade_pct,
  (past_due and current_pct > coalesce(best_pct_before_due, 0)) as late,
  case when past_due and current_pct > coalesce(best_pct_before_due, 0) then current_pct end as late_pct
from timed;


-- -----------------------------------------------------------------------------
-- 4. Labs (teachers): completion, and late instead of missing
-- -----------------------------------------------------------------------------

-- Status, score labs:
--   score_pending       something handed in by the deadline has no stored score yet
--   late_score_pending  graded, past the deadline, nothing scored by it, and a
--                       hand-in after it has no stored score yet
--   late           graded, past the deadline, nothing scored by it, a scored
--                  hand-in after it: grade 0, late_pct its best score
--   missing        graded, past the student's deadline, nothing handed in
--   graded         graded and past the deadline: grade_pct = best score by it
--   handed_in      otherwise, something handed in and scored
--   in_progress    otherwise, an attempt in progress
--   not_started    otherwise
-- Status, completion labs (always graded; the score doesn't matter):
--   complete       a guided attempt handed in by the deadline, scored or not;
--                  grade 100 once past the deadline
--   late           past the deadline, handed in only after it: grade 0, no late_pct
--   missing        past the deadline, nothing handed in
--   in_progress, not_started as above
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
         st.pending_by_due, st.pending_after_due, st.handed_in_by_due, st.last_handed_in_at, rp.report_attempt_id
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
             as pending_after_due,
           -- Handed in by the deadline, scored or not (completion).
           count(*) filter (where lt.status = 'handed_in'
                              and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at))::int
             as handed_in_by_due,
           max(lt.ended_at) filter (where lt.status = 'handed_in') as last_handed_in_at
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
  last_handed_in_at
from timed;


-- -----------------------------------------------------------------------------
-- 5. Labs (the student): completion
-- -----------------------------------------------------------------------------

-- Status: score_pending, then done (handed in; graded: by the deadline;
-- completion: scored or not), late_score_pending (graded, handed in only
-- after the deadline, one of those not scored yet), late (graded, handed in
-- only after the deadline), missing (graded, past the deadline, nothing
-- handed in), in_progress, not_started. Completion labs are never score
-- pending.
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
         st.best_pct, st.best_pct_before_due, st.last_activity_at, st.pending_by_due, st.pending_after_due,
         st.handed_in, st.handed_in_by_due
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
             as handed_in_by_due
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
  completion
from with_work;


-- -----------------------------------------------------------------------------
-- 6. Needs attention: missing and late work
-- -----------------------------------------------------------------------------

-- As in migration 20261213120000, plus late work (handed in only after the
-- deadline), with a new last column, late. A dismissal ("Mark as helped")
-- hides a missing row once it's after the deadline, and a late row once
-- it's also after the student's latest late work: their latest answer
-- (practice) or hand-in (a lab). More late work brings it back.
create or replace view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
       'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id,
       (g.status = 'late') as late
from public.gradebook_cells g
where g.status in ('missing', 'late')
  and g.live
  and g.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = g.teacher_id and d.student_id = g.student_id
      and d.assignment_id = g.assignment_id
      and d.dismissed_at > case when g.status = 'late'
                                then greatest(g.effective_due_at, coalesce(g.last_activity_at, g.effective_due_at))
                                else g.effective_due_at end)
union all
select null::uuid, l.class_id, l.course_id, l.teacher_id, l.student_id, null::uuid, l.effective_due_at,
       'lab'::text, l.lab_assignment_id, l.activity_id,
       (l.status = 'late')
from public.lab_gradebook_cells l
where l.status in ('missing', 'late')
  and l.live
  and l.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = l.teacher_id and d.student_id = l.student_id
      and d.lab_assignment_id = l.lab_assignment_id
      and d.dismissed_at > case when l.status = 'late'
                                then greatest(l.effective_due_at, coalesce(l.last_handed_in_at, l.effective_due_at))
                                else l.effective_due_at end);


-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

-- Replaced views keep their grants; restated so this file reads on its own.
revoke all on public.gradebook_cells, public.lab_gradebook_cells, public.my_lab_assignments, public.student_missing_work
  from anon, authenticated, service_role;
grant select on public.gradebook_cells, public.lab_gradebook_cells, public.my_lab_assignments, public.student_missing_work
  to authenticated;

-- The recreated functions start with the default grants: take them back.
revoke all on function
  public.create_lab_assignment(uuid, uuid, timestamptz, timestamptz, boolean, boolean),
  public.update_lab_assignment(uuid, timestamptz, timestamptz, boolean, boolean)
from public, anon, authenticated, service_role;
grant execute on function
  public.create_lab_assignment(uuid, uuid, timestamptz, timestamptz, boolean, boolean),
  public.update_lab_assignment(uuid, timestamptz, timestamptz, boolean, boolean)
to authenticated;
