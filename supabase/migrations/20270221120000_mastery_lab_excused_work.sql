-- =============================================================================
-- STEMwise: excused work (docs/letter-grades-semesters-design.md, step 1).
--
-- A teacher can excuse a student from any graded item. It then counts for
-- nothing: no grade, never Missing or Late. The score, if there is one, is
-- kept and comes back when the teacher stops excusing. Nothing stored is
-- changed or deleted here, and nobody starts excused.
--
--   public.excused_work        one row per student and item (videos keep their
--                              own setting, video_student_settings.excused)
--   private.is_excused         the one rule, for what refuses and for lists
--   public.set_work_excused    excuse, or stop excusing (the class's teacher)
--   the gradebook views        status 'excused' and no grade, as videos have
--   the student's views        a new last column, excused
--   handing in, starting       refused for excused hand-ins, labs, assessments
--
-- Can (and must) go live before the code.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The table
-- -----------------------------------------------------------------------------

create table public.excused_work (
  activity_id uuid not null references public.activities (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  excused_at  timestamptz not null default now(),
  primary key (activity_id, student_id)
);
create index excused_work_student_idx on public.excused_work (student_id);
create index excused_work_teacher_idx on public.excused_work (teacher_id);
comment on table public.excused_work is
  'A student excused from a practice, lab, assessment or hand-in. Counts only while the item is graded for them.';

alter table public.excused_work enable row level security;
create policy excused_work_select on public.excused_work
  for select to authenticated
  using (teacher_id = (select auth.uid()) or student_id = (select auth.uid()));
revoke all on public.excused_work from public, anon, authenticated, service_role;
grant select on public.excused_work to authenticated;

-- -----------------------------------------------------------------------------
-- 2. The rule, and the teacher's switch
-- -----------------------------------------------------------------------------

-- Whether a student is excused from an item in their period. Only graded work
-- can be: an item turned ungraded has nothing to be excused from.
create function private.is_excused(p_kind text, p_item_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_kind
    when 'practice' then exists (
      select 1 from public.assignments a
        join public.activities act on act.review_id = a.review_id
        join public.excused_work ew on ew.activity_id = act.id
       where a.id = p_item_id and a.mode = 'graded' and ew.student_id = p_student_id)
    when 'lab' then exists (
      select 1 from public.lab_assignments la
        join public.excused_work ew on ew.activity_id = la.activity_id
       where la.id = p_item_id and la.graded and ew.student_id = p_student_id)
    when 'test' then exists (
      select 1 from public.assessment_assignments aa
        join public.activities act on act.assessment_id = aa.assessment_id
        join public.excused_work ew on ew.activity_id = act.id
       where aa.id = p_item_id and aa.graded and ew.student_id = p_student_id)
    when 'handin' then exists (
      select 1 from public.hand_in_assignments ha
        join public.activities act on act.hand_in_id = ha.hand_in_id
        join public.excused_work ew on ew.activity_id = act.id
       where ha.id = p_item_id and ew.student_id = p_student_id)
    when 'video' then exists (
      select 1 from public.video_assignments va
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = p_student_id
       where va.id = p_item_id
         and (coalesce(ss.excused, false)
              or (va.excused_at is not null
                  and (select v.finished_at from private.video_scores(va.id, p_student_id, null) v) is null)))
    else false end;
$$;

-- Excuse a student from an item, or stop. Partway through an assessment it
-- saves nothing and answers {"in_progress": true}, until the teacher says to
-- hand in what the student has done (p_hand_in).
create function public.set_work_excused(
  p_activity_id uuid, p_student_id uuid, p_excused boolean, p_hand_in boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_act    public.activities;
  v_graded boolean;
  v_aa     uuid;
  v_at     uuid;
  v_open   uuid[] := '{}';
begin
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_act.id is null or v_act.kind not in ('practice', 'lab', 'test', 'video', 'handin')
     or not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                     where c.course_id = v_act.course_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if p_excused is null then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;

  -- Videos have had their own switch since unit videos.
  if v_act.kind = 'video' then
    if not exists (select 1 from public.video_assignments va
                     join public.class_enrollments e on e.class_id = va.class_id and e.student_id = p_student_id
                    where va.video_id = v_act.video_id) then
      raise exception 'mastery_lab: this isn''t assigned to this student' using errcode = '22023';
    end if;
    perform public.set_video_student_excused(va.id, p_student_id, p_excused)
       from public.video_assignments va
       join public.class_enrollments e on e.class_id = va.class_id and e.student_id = p_student_id
      where va.video_id = v_act.video_id;
    if not p_excused and exists (
         select 1 from public.video_assignments va
           join public.class_enrollments e on e.class_id = va.class_id and e.student_id = p_student_id
          where va.video_id = v_act.video_id and private.is_excused('video', va.id, p_student_id)) then
      raise exception 'mastery_lab: this video is excused for everyone who hadn''t finished it. Stop that on the video''s page.'
        using errcode = '22023';
    end if;
    return jsonb_build_object('excused', p_excused);
  end if;

  if not p_excused then
    delete from public.excused_work ew where ew.activity_id = v_act.id and ew.student_id = p_student_id;
    return jsonb_build_object('excused', false);
  end if;

  v_graded := case v_act.kind
    when 'practice' then exists (
      select 1 from public.assignments a join public.class_enrollments e on e.class_id = a.class_id
       where a.review_id = v_act.review_id and e.student_id = p_student_id and a.mode = 'graded')
    when 'lab' then exists (
      select 1 from public.lab_assignments a join public.class_enrollments e on e.class_id = a.class_id
       where a.activity_id = v_act.id and e.student_id = p_student_id and a.graded)
    when 'test' then exists (
      select 1 from public.assessment_assignments a join public.class_enrollments e on e.class_id = a.class_id
       where a.assessment_id = v_act.assessment_id and e.student_id = p_student_id and a.graded)
    else exists (
      select 1 from public.hand_in_assignments a join public.class_enrollments e on e.class_id = a.class_id
       where a.hand_in_id = v_act.hand_in_id and e.student_id = p_student_id) end;
  if not v_graded then
    raise exception 'mastery_lab: this isn''t graded for this student, so there''s nothing to excuse' using errcode = '22023';
  end if;

  if v_act.kind = 'test' then
    -- The lock starting an attempt takes, so one can't start in between.
    for v_aa in
      select a.id from public.assessment_assignments a join public.class_enrollments e on e.class_id = a.class_id
       where a.assessment_id = v_act.assessment_id and e.student_id = p_student_id and a.graded order by a.id
    loop
      perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa || ':' || p_student_id, 0));
      select at.id into v_at from public.assessment_attempts at
       where at.assignment_id = v_aa and at.student_id = p_student_id and at.status = 'in_progress' and not at.practice;
      if v_at is not null then
        -- One whose time has run out is handed in here, as anywhere else.
        if (private.lock_teacher_attempt(v_at, v_uid)).status = 'in_progress' then
          v_open := v_open || v_at;
        end if;
      end if;
    end loop;
    if cardinality(v_open) > 0 then
      if not coalesce(p_hand_in, false) then
        return jsonb_build_object('excused', false, 'in_progress', true);
      end if;
      foreach v_at in array v_open loop
        perform private.grade_assessment_attempt(v_at, 'submitted_by_teacher');
      end loop;
    end if;
  end if;

  insert into public.excused_work (activity_id, student_id, teacher_id)
  values (v_act.id, p_student_id, v_uid)
  on conflict (activity_id, student_id) do nothing;
  return jsonb_build_object('excused', true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. The gradebook views: status excused, no grade, never late or Missing
-- -----------------------------------------------------------------------------

-- Practice. As in 20261227120000, plus excused.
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
    case when a.mode = 'graded' then private.late_policy(c.course_id) end as policy,
    private.practice_lock_at(a.id, ce.student_id) as lock_at,
    (a.mode = 'graded' and ew.student_id is not null) as is_excused
  from public.assignments a
  join public.classes c on c.id = a.class_id
  join public.courses co on co.id = c.course_id
  join public.activities act on act.review_id = a.review_id
  join public.class_enrollments ce on ce.class_id = a.class_id
  left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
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
         (mode = 'graded' and now() > effective_due_at) as past_due,
         coalesce(now() >= lock_at, false) as locked,
         case when now() >= lock_at then private.practice_pct_at_lock(assignment_id, student_id, lock_at)
              else current_pct end as graded_pct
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
    timed.final_pct, timed.best_pct_before_due, timed.graded_pct, w.waived) pg on true
)
select
  assignment_id, teacher_id, course_id, class_id, review_id, activity_id, unit_id, activity_position,
  mode, opens_at, class_due_at, effective_due_at, live, student_id, enrollment_status,
  started, current_pct, best_pct_before_due, final_pct, adjusted_pct, skills_total, skills_proficient,
  last_activity_at, past_due,
  case
    when is_excused then 'excused'
    when past_due and adjusted_pct is null and best_pct_before_due is null and graded_pct > 0 then 'late'
    when past_due and adjusted_pct is null and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when current_pct >= 100 then 'proficient'
    when started then 'in_progress'
    else 'not_started'
  end as status,
  case when past_due and not is_excused then coalesce(adjusted_pct, policy_grade, final_pct, best_pct_before_due, 0) end as grade_pct,
  (past_due and not is_excused and graded_pct > coalesce(best_pct_before_due, 0)) as late,
  case when past_due and not is_excused and graded_pct > coalesce(best_pct_before_due, 0) then graded_pct end as late_pct,
  case when past_due and not is_excused and adjusted_pct is null then coalesce(policy_deduction, 0) else 0 end as late_deduction,
  waived as late_waived,
  case
    when is_excused or not past_due or adjusted_pct is not null then 'none'
    when best_pct_before_due is null and graded_pct > 0 then 'late'
    when best_pct_before_due is null then 'missing'
    when graded_pct > best_pct_before_due then 'late'
    else 'none'
  end as late_policy_status,
  is_excused as excused,
  locked,
  (policy is not null) as policy_on
from graded;

-- Labs. As in 20261224120000, plus excused.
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
    case when la.graded then private.late_policy(c.course_id) end as policy,
    (la.graded and ew.student_id is not null) as is_excused
  from public.lab_assignments la
  join public.classes c on c.id = la.class_id
  join public.courses co on co.id = c.course_id
  join public.activities act on act.id = la.activity_id
  join public.class_enrollments ce on ce.class_id = la.class_id
  left join public.excused_work ew on ew.activity_id = la.activity_id and ew.student_id = ce.student_id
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
    when is_excused then 'excused'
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
    when is_excused then null
    when policy_grade is not null then policy_grade
    when completion then case when past_due then case when handed_in_by_due > 0 then 100 else 0 end end
    when past_due and not waiting then coalesce(best_pct_before_due, 0)
  end as grade_pct,
  case
    when is_excused then false
    when completion then coalesce(past_due and handed_in_by_due = 0 and handed_in > 0, false)
    else coalesce(past_due and not waiting and best_pct is not null
                  and (best_pct_before_due is null or best_pct > best_pct_before_due), false)
  end as late,
  case
    when not is_excused and not completion and past_due and not waiting and best_pct is not null
         and (best_pct_before_due is null or best_pct > best_pct_before_due) then best_pct
  end as late_pct,
  completion,
  last_handed_in_at,
  case
    when is_excused or policy_grade is null then 0
    when completion and handed_in_by_due = 0 and handed_in > 0 then 100 - policy_grade
    when not completion and late_adj is not null and late_adj > coalesce(best_pct_before_due, -1)
      then late_raw - late_adj
    else 0
  end as late_deduction,
  waived as late_waived,
  case
    when is_excused or not coalesce(past_due, false) then 'none'
    when completion then case when handed_in_by_due > 0 then 'none' when handed_in > 0 then 'late' else 'missing' end
    when best_pct_before_due is not null then case when best_pct > best_pct_before_due then 'late' else 'none' end
    when handed_in > 0 then 'late'
    else 'missing'
  end as late_policy_status,
  is_excused as excused,
  false as locked,
  (policy is not null) as policy_on
from graded_cells;

-- Assessments. As in 20261225120000, plus excused.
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
    case when aa.graded then private.late_policy(c.course_id) end as policy,
    (aa.graded and ew.student_id is not null) as is_excused
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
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
  private.test_attempts_allowed(assessment_assignment_id, student_id) as attempts_allowed
from worked;

-- Hand-ins. As in 20270116120000, plus excused: nothing waits to be graded.
create or replace view public.hand_in_gradebook_cells
with (security_invoker = true) as
with cells as (
  select ha.id as hand_in_assignment_id,
         ha.teacher_id,
         c.course_id,
         ha.class_id,
         act.id as activity_id,
         ha.hand_in_id,
         act.unit_id,
         act.position as activity_position,
         h.points,
         ha.opens_at,
         ha.due_at as class_due_at,
         private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
         (ha.archived_at is null and h.archived_at is null and c.archived_at is null) as live,
         ce.student_id,
         ce.status as enrollment_status,
         private.late_policy(c.course_id) as policy,
         ew.student_id is not null as is_excused
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id
    join public.courses co on co.id = c.course_id
    join public.hand_ins h on h.id = ha.hand_in_id
    join public.activities act on act.hand_in_id = h.id
    join public.class_enrollments ce on ce.class_id = ha.class_id
    left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
   where co.school_year = private.current_school_year() and ha.teacher_id = (select auth.uid())
), versions as (
  select cells.*,
         lv.id as version_id, lv.version, lv.handed_in_at, lv.late as latest_late,
         gv.id as graded_version_id, gv.version as graded_version, gv.handed_in_at as graded_handed_in_at,
         gv.late as graded_late, gv.due_at as graded_due_at, gv.total,
         cells.effective_due_at is not null and now() > cells.effective_due_at as past_due
    from cells
    left join lateral (
      select v.* from public.hand_in_versions v
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) lv on true
    left join lateral (
      select v.id, v.version, v.handed_in_at, v.late, v.due_at, g.total from public.hand_in_versions v
        join public.hand_in_grades g on g.version_id = v.id and g.total is not null
       where v.assignment_id = cells.hand_in_assignment_id and v.student_id = cells.student_id
       order by v.version desc limit 1) gv on true
   where exists (
     select 1 from public.class_enrollment_events ev
      where ev.class_id = cells.class_id and ev.student_id = cells.student_id
        and ev.event in ('joined', 'restored')
        and ev.occurred_at <= coalesce(cells.effective_due_at, 'infinity'::timestamptz)
        and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                       where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                         and rm.event = 'removed' and rm.id > ev.id
                       order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
), pct as (
  select versions.*,
         case when graded_version_id is not null then round(total * 100 / points, 2) end as score_pct,
         case when policy is not null and graded_late
              then private.late_waived('handin', hand_in_assignment_id, student_id) else false end as waived
    from versions
), adjusted as (
  select pct.*,
         case when graded_late and policy is not null
              then private.late_score(policy, score_pct,
                     case when waived then 0 else private.late_points(policy, graded_due_at, graded_handed_in_at) end)
              else score_pct end as late_adj
    from pct
)
select hand_in_assignment_id,
       teacher_id,
       course_id,
       class_id,
       activity_id,
       hand_in_id,
       unit_id,
       activity_position,
       true as graded,
       opens_at,
       class_due_at,
       effective_due_at,
       live,
       student_id,
       enrollment_status,
       version_id,
       version,
       handed_in_at,
       graded_version_id,
       graded_version,
       total as points_earned,
       points as points_possible,
       score_pct,
       past_due,
       not is_excused and version_id is not null and version_id is distinct from graded_version_id as to_grade,
       case
         when is_excused then 'excused'
         when graded_version_id is not null then case when graded_late then 'late' else 'graded' end
         when version_id is not null then case when latest_late then 'late_score_pending' else 'score_pending' end
         when past_due then 'missing'
         else 'not_started'
       end as status,
       case
         when is_excused then null
         when graded_version_id is not null then late_adj
         when version_id is null and past_due then private.missing_grade(policy)
       end as grade_pct,
       case when not is_excused and policy is null and graded_late then score_pct end as late_pct,
       not is_excused and coalesce(graded_late, false) as late,
       case when not is_excused and graded_version_id is not null and policy is not null then score_pct - late_adj else 0 end as late_deduction,
       waived as late_waived,
       is_excused as excused,
       policy is not null as policy_on,
       case
         when is_excused then 'none'
         when graded_version_id is not null then case when graded_late then 'late' else 'none' end
         when version_id is null and past_due then 'missing'
         else 'none'
       end as late_policy_status,
       false as locked
  from adjusted;

-- Who has handed in (Missing in Needs attention reads this one).
create or replace view public.hand_in_cells
with (security_invoker = true) as
select
  ha.id as hand_in_assignment_id,
  ha.hand_in_id,
  ha.class_id,
  c.course_id,
  ha.teacher_id,
  ce.student_id,
  act.id as activity_id,
  ce.status as enrollment_status,
  (ha.archived_at is null and h.archived_at is null and c.archived_at is null) as live,
  private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
  lv.id as version_id,
  lv.version,
  lv.handed_in_at,
  lv.late,
  lv.page_count,
  lv.stitch_status,
  case when ew.student_id is not null then 'excused'
       when lv.id is not null then case when lv.late then 'late' else 'handed_in' end
       when private.hand_in_due_at(ha.id, ce.student_id) < now() then 'missing'
       else 'not_yet' end as status
from public.hand_in_assignments ha
join public.classes c on c.id = ha.class_id
join public.courses co on co.id = c.course_id
join public.hand_ins h on h.id = ha.hand_in_id
join public.activities act on act.hand_in_id = h.id
join public.class_enrollments ce on ce.class_id = ha.class_id
left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
left join lateral (
  select v.* from public.hand_in_versions v
   where v.assignment_id = ha.id and v.student_id = ce.student_id
   order by v.version desc limit 1) lv on true
where co.school_year = private.current_school_year()
  and ha.opens_at <= now();

-- A practice's results page.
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
  w.waived as late_waived,
  a.mode = 'graded' and exists (
    select 1 from public.excused_work ew join public.activities act on act.id = ew.activity_id
     where act.review_id = a.review_id and ew.student_id = ce.student_id) as excused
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

-- -----------------------------------------------------------------------------
-- 4. What the student reads: one new column, excused
-- -----------------------------------------------------------------------------

-- Practice.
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
  coalesce(now() >= lk.lock_at, false) as grade_locked,
  a.mode = 'graded' and exists (
    select 1 from public.excused_work ew join public.activities act on act.id = ew.activity_id
     where act.review_id = a.review_id and ew.student_id = ce.student_id) as excused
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

-- Labs.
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
    private.late_waived('lab', la.id, ce.student_id) as waived,
    la.graded and exists (select 1 from public.excused_work ew
                           where ew.activity_id = la.activity_id and ew.student_id = ce.student_id) as excused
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
  end as late_deduction,
  excused
from graded_mine;

-- Assessments. Excused: no other attempt.
create or replace view public.my_tests with (security_invoker = true) as
 with mine as (
   select aa.id as assessment_assignment_id, aa.class_id, c.course_id, act.id as activity_id, act.unit_id,
          act."position" as activity_position, aa.assessment_id, t.title, t.kind, t.time_limit_minutes,
          t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, f.my_multiplier) as my_time_limit_minutes,
          aa.graded, aa.opens_at, aa.closes_at, f.my_close_at, aa.reference_sheet_ids, aa.results_release,
          aa.attempt_counts as period_attempt_counts, f.my_opens_at, aa.attempt_wait,
          f.my_attempts_allowed, f.my_attempts_used,
          aa.graded and exists (select 1 from public.excused_work ew
                                 where ew.activity_id = act.id and ew.student_id = ce.student_id) as excused
     from public.assessment_assignments aa
     join public.assessments t on t.id = aa.assessment_id
     join public.activities act on act.assessment_id = aa.assessment_id
     join public.classes c on c.id = aa.class_id
     join public.class_enrollments ce on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
     -- Worked out once per row ("offset 0"), not again in every column that uses it.
     cross join lateral (
       select private.my_test_multiplier(aa.id) as my_multiplier,
              private.my_test_close_at(aa.id) as my_close_at,
              private.my_test_opens_at(aa.id) as my_opens_at,
              private.test_attempts_allowed(aa.id, (select auth.uid())) as my_attempts_allowed,
              private.test_attempts_used(aa.id, (select auth.uid())) as my_attempts_used
       offset 0
     ) f
    where aa.archived_at is null and t.archived_at is null and c.archived_at is null
 )
 select mine.assessment_assignment_id, mine.class_id, mine.course_id, mine.activity_id, mine.unit_id, mine.activity_position,
        mine.assessment_id, mine.title, mine.kind, mine.time_limit_minutes, mine.my_time_limit_minutes, mine.graded,
        mine.opens_at, mine.closes_at,
        nullif(mine.my_close_at, 'infinity'::timestamptz) as my_close_at,
        mine.reference_sheet_ids, mine.results_release,
        att.attempt_id, att.submitted_at,
        case when att.status = 'in_progress' then 'in_progress'
             when att.status is not null then 'submitted'
             when now() < mine.my_opens_at then 'upcoming'
             when now() < mine.my_close_at then 'open'
             else 'closed' end as status,
        coalesce(rel.released, false) as released,
        case when rel.released then sc.points_earned::numeric(7,2) else null::numeric end as points_earned,
        case when rel.released then sc.points_possible::numeric(7,2) else null::numeric end as points_possible,
        case when rel.released then sc.score_percent::numeric(5,2) else null::numeric end as score_percent,
        private.test_question_count(mine.assessment_id) as question_count,
        mine.my_attempts_used as attempts_used,
        mine.my_attempts_allowed as attempts_allowed,
        not mine.excused and att.status is not null and att.status <> 'in_progress'
          and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
          and now() >= mine.my_opens_at and now() < mine.my_close_at as another_attempt,
        mine.period_attempt_counts as attempt_counts,
        case when rel.released then cnt.id else null::uuid end as counted_attempt_id,
        case when rel.released then coalesce(sc.late, false) else null::boolean end as late,
        case when rel.released then coalesce(sc.late_deduction, 0::numeric) else null::numeric end as late_deduction,
        case when att.status is not null and att.status <> 'in_progress'
                  and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
             then private.test_next_attempt_at(mine.assessment_assignment_id, (select auth.uid()))
             else null::timestamptz end as next_attempt_at,
        mine.my_attempts_used > 0 and coalesce(att.status, '') <> 'in_progress'
          and (mine.my_attempts_allowed is not null and mine.my_attempts_used >= mine.my_attempts_allowed or now() >= mine.my_close_at)
          and private.test_practice_open(mine.assessment_assignment_id) as practice_retake,
        coalesce(att.practice, false) as practice,
        mine.attempt_wait,
        mine.excused
   from mine
   left join lateral (
     select at.id as attempt_id, at.status, at.submitted_at, at.attempt_number, at.practice
       from public.assessment_attempts at
      where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
      order by at.attempt_number desc
      limit 1
   ) att on true
   left join lateral private.test_counted_score(mine.assessment_assignment_id, (select auth.uid()))
          sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) on true
   left join lateral (select sc.counted_attempt_id as id) cnt on true
   left join lateral (select private.results_released(cnt.id) as released offset 0) rel on true;

-- Hand-ins.
create or replace view public.my_hand_ins
with (security_invoker = true) as
select
  ha.id as hand_in_assignment_id,
  ha.class_id,
  c.course_id,
  act.id as activity_id,
  act.unit_id,
  act.position as activity_position,
  h.id as hand_in_id,
  h.title,
  h.instructions,
  h.points,
  h.rubric,
  coalesce(h.photo_sharpness, co.photo_sharpness) as photo_sharpness,
  ha.opens_at,
  ha.due_at as class_due_at,
  private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
  private.hand_in_close_at(ha.id, ce.student_id) as close_at,
  lv.id as version_id,
  lv.version,
  lv.handed_in_at,
  lv.late,
  lv.page_count,
  (select count(*)::int from public.hand_in_pages p
    where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) as draft_pages,
  case when lv.id is not null then 'handed_in'
       when exists (select 1 from public.hand_in_pages p
                     where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) then 'draft'
       else 'not_started' end as status,
  h.instructions_html,
  exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = ce.student_id) as excused
from public.hand_in_assignments ha
join public.classes c on c.id = ha.class_id and c.archived_at is null
join public.courses co on co.id = c.course_id
join public.class_enrollments ce
  on ce.class_id = ha.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
join public.activities act on act.hand_in_id = h.id
left join lateral (
  select v.* from public.hand_in_versions v
   where v.assignment_id = ha.id and v.student_id = ce.student_id
   order by v.version desc limit 1) lv on true
where ha.archived_at is null and ha.opens_at <= now();

-- The student's class grade: excused work says so whether or not a score is shared.
create or replace function public.my_class_grade(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v     jsonb;
begin
  if not exists (select 1 from public.class_enrollments e join public.classes c on c.id = e.class_id
                  where c.course_id = p_course_id and e.student_id = v_uid and e.status = 'active' and c.archived_at is null) then
    perform private.deny();
  end if;
  v := private.class_grade_of(p_course_id, v_uid);
  return jsonb_set(v, '{items}', (
    select coalesce(jsonb_agg(
             case when (i -> 'released') = 'true'::jsonb then i
                  else i || jsonb_build_object(
                    'released', false, 'grade_pct', null, 'score_pct', null, 'earned', null, 'possible', null, 'late_deduction', 0,
                    'status', case when i ->> 'status' = 'excused' then 'excused'
                                   when i ->> 'kind' <> 'handin' then 'score_hidden'
                                   when i ->> 'status' in ('late', 'late_score_pending') then 'late_score_pending'
                                   else 'score_pending' end) end order by n), '[]'::jsonb)
      from jsonb_array_elements(v -> 'items') with ordinality x(i, n)
     -- Work in a unit that isn't shown, or that hasn't opened, is listed only once it counts.
     where ((i -> 'shown') = 'true'::jsonb and (i ->> 'opens_at')::timestamptz <= now())
        or ((i -> 'released') = 'true'::jsonb
            and (jsonb_typeof(i -> 'grade_pct') = 'number' or i ->> 'status' in ('submitted', 'handed_in', 'complete', 'proficient')))));
end;
$$;

-- What's due, for the family page: excused work is marked.
create or replace function private.student_due_events(p_student_id uuid, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(e order by e->>'starts_at', e->>'id'), '[]'::jsonb) from (
    select jsonb_build_object(
             'kind', t.kind, 'id', aa.id, 'excused', private.is_excused('test', aa.id, ce.student_id), 'title', t.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
             'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
     where ce.student_id = p_student_id and ce.status = 'active'
       and private.test_student_opens_at(aa.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'practice', 'id', a.id, 'excused', private.is_excused('practice', a.id, ce.student_id), 'title', r.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.assignments a on a.class_id = c.id and a.archived_at is null and a.opens_at <= now()
      join public.reviews r on r.id = a.review_id
      left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between p_from and p_to
       and private.practice_unit_shown(c.course_id, a.review_id)
    union all
    select jsonb_build_object(
             'kind', 'lab', 'id', la.id, 'excused', private.is_excused('lab', la.id, ce.student_id), 'title', null, 'lab_id', la.lab_id, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and la.opens_at <= now()
      join public.activities act on act.id = la.activity_id and act.archived_at is null
      left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between p_from and p_to
       and private.unit_shown(act.unit_id)
    union all
    select jsonb_build_object(
             'kind', 'video', 'id', va.id, 'excused', private.is_excused('video', va.id, ce.student_id), 'title', v.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.video_assignments va on va.class_id = c.id and va.archived_at is null and va.opens_at <= now()
      join public.videos v on v.id = va.video_id and v.archived_at is null
      left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
     where ce.student_id = p_student_id and ce.status = 'active'
       and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act
                                where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
    union all
    select jsonb_build_object(
             'kind', 'handin', 'id', ha.id, 'excused', private.is_excused('handin', ha.id, ce.student_id), 'title', h.title, 'course_id', co.id, 'class', co.name, 'period', c.section,
             'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and ha.opens_at <= now()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ce.student_id = p_student_id and ce.status = 'active'
       and private.hand_in_due_at(ha.id, ce.student_id) between p_from and p_to
       and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
  ) x;
$$;

-- The student's calendar link: excused work isn't on it.
create or replace function public.calendar_feed(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feed public.calendar_feeds;
  v_from timestamptz := now() - interval '14 days';
  v_to   timestamptz := now() + interval '60 days';
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v_feed from public.calendar_feeds f
   where f.token_hash = private.calendar_token_hash(p_token) and f.revoked_at is null;
  if v_feed.student_id is null then
    return null;
  end if;
  if v_feed.last_fetched_at is null or v_feed.last_fetched_at < now() - interval '5 minutes' then
    update public.calendar_feeds f set last_fetched_at = now() where f.student_id = v_feed.student_id;
  end if;

  return jsonb_build_object('generated_at', now(), 'events', coalesce((
    select jsonb_agg(e order by e->>'starts_at', e->>'id') from (
      -- Quizzes and tests: the student's own window and extra time.
      select jsonb_build_object(
               'kind', t.kind, 'id', aa.id, 'title', t.title, 'class', co.name, 'period', c.section,
               'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
               'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('test', aa.id, ce.student_id)
         and private.test_student_opens_at(aa.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.assessment_id = aa.assessment_id limit 1))
      union all
      -- Practice with a due time, once it has opened.
      select jsonb_build_object(
               'kind', 'practice', 'id', a.id, 'title', r.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assignments a on a.class_id = c.id and a.archived_at is null and a.opens_at <= now()
        join public.reviews r on r.id = a.review_id
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('practice', a.id, ce.student_id)
         and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between v_from and v_to
         and private.practice_unit_shown(c.course_id, a.review_id)
      union all
      -- Labs with a due time, once opened (the app names the lab from lab_id).
      select jsonb_build_object(
               'kind', 'lab', 'id', la.id, 'title', null, 'lab_id', la.lab_id, 'class', co.name, 'period', c.section,
               'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and la.opens_at <= now()
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('lab', la.id, ce.student_id)
         and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between v_from and v_to
         and private.unit_shown(act.unit_id)
      union all
      -- Videos with a due time, once opened.
      select jsonb_build_object(
               'kind', 'video', 'id', va.id, 'title', v.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.video_assignments va on va.class_id = c.id and va.archived_at is null and va.opens_at <= now()
        join public.videos v on v.id = va.video_id and v.archived_at is null
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('video', va.id, ce.student_id)
         and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act
                                  where act.course_id = c.course_id and act.video_id = va.video_id limit 1))
      union all
      -- Hand-ins with a due time, once opened.
      select jsonb_build_object(
               'kind', 'handin', 'id', ha.id, 'title', h.title, 'class', co.name, 'period', c.section,
               'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and ha.opens_at <= now()
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and not private.is_excused('handin', ha.id, ce.student_id)
         and private.hand_in_due_at(ha.id, ce.student_id) between v_from and v_to
         and private.unit_shown((select act.unit_id from public.activities act where act.hand_in_id = h.id))
    ) x), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Handing in and starting are refused
-- -----------------------------------------------------------------------------

-- Every hand-in step goes through here (adding, arranging, handing in, the phone).
create or replace function private.lock_my_hand_in(p_assignment_id uuid, p_student_id uuid)
returns public.hand_in_assignments
language plpgsql
set search_path = ''
as $$
declare
  v_ha public.hand_in_assignments;
begin
  select ha.* into v_ha
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
   where ha.id = p_assignment_id and ha.archived_at is null and ha.opens_at <= now();
  if v_ha.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || p_assignment_id::text || ':' || p_student_id::text, 0));
  if private.is_excused('handin', v_ha.id, p_student_id) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
  end if;
  if private.hand_in_close_at(v_ha.id, p_student_id) <= now() then
    raise exception 'mastery_lab: hand-ins for this are closed' using errcode = '55000';
  end if;
  return v_ha;
end;
$$;

-- A photo upload.
create or replace function private.can_upload_hand_in(p_name text)
returns boolean
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_parts text[] := string_to_array(p_name, '/');
  v_aid   uuid := private.hand_in_path_assignment(p_name);
  v_close timestamptz;
begin
  if v_uid is null or v_aid is null or cardinality(v_parts) <> 4 then
    return false;
  end if;
  if v_parts[3] = 'draft' then
    if v_parts[1] <> v_uid::text
       or v_parts[4] !~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.thumb\.jpg)$' then
      return false;
    end if;
    if not exists (
      select 1 from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ha.id = v_aid and ha.archived_at is null and ha.opens_at <= now()) then
      return false;
    end if;
    if private.is_excused('handin', v_aid, v_uid) then
      return false;
    end if;
    v_close := private.hand_in_close_at(v_aid, v_uid);
    return v_close is null or now() < v_close;
  end if;
  if v_parts[3] ~ '^v[0-9]{1,3}$' and v_parts[4] ~ '^handin-[0-9]+\.pdf$' then
    return exists (
      select 1 from public.hand_in_versions v
       where v.assignment_id = v_aid and v.student_id::text = v_parts[1]
         and v.version = substr(v_parts[3], 2)::int and v.stitch_status <> 'done'
         and (v.student_id = v_uid or v.teacher_id = v_uid));
  end if;
  return false;
end;
$$;

-- A phone that was already adding photos.
create or replace function private.live_hand_in_phone_code(p_token text)
returns public.hand_in_phone_codes
language plpgsql
stable
set search_path = ''
as $$
declare
  v public.hand_in_phone_codes;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v from public.hand_in_phone_codes c
   where c.token_hash = private.hand_in_code_hash(p_token)
     and c.stopped_at is null and c.expires_at > now();
  if v.id is null then
    return null;
  end if;
  if exists (select 1 from public.hand_in_versions x
              where x.assignment_id = v.assignment_id and x.student_id = v.student_id and x.handed_in_at >= v.created_at) then
    return null;
  end if;
  if private.is_excused('handin', v.assignment_id, v.student_id) then
    return null;
  end if;
  if not exists (
    select 1 from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ha.id = v.assignment_id and ha.archived_at is null and ha.opens_at <= now()
       and (private.hand_in_close_at(ha.id, v.student_id) is null or private.hand_in_close_at(ha.id, v.student_id) > now())) then
    return null;
  end if;
  return v;
end;
$$;

-- A lab: not started, and not handed in. Work under way is still saved.
create or replace function public.start_lab_attempt(
  p_lab_id text,
  p_lab_version text,
  p_mode public.lab_mode,
  p_start_new boolean default false,
  p_assignment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt public.lab_attempts;
  v_class uuid;
  v_draw jsonb;
begin
  if not coalesce(private.lab_is_available(p_lab_id), false) then
    raise exception 'mastery_lab: unknown lab' using errcode = '22023';
  end if;
  if p_mode is null or p_lab_version is null or p_lab_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'mastery_lab: invalid lab attempt' using errcode = '22023';
  end if;

  if p_assignment_id is not null then
    select la.class_id into v_class
      from public.lab_assignments la
      join public.classes c on c.id = la.class_id
      join public.activities act on act.id = la.activity_id
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = v_uid and e.status = 'active'
     where la.id = p_assignment_id
       and la.archived_at is null and c.archived_at is null and act.archived_at is null
       and la.opens_at <= now();
    if v_class is null then
      perform private.deny();
    end if;
    if p_lab_id is distinct from (select la.lab_id from public.lab_assignments la where la.id = p_assignment_id) then
      raise exception 'mastery_lab: that assignment is a different lab' using errcode = '22023';
    end if;
    if private.is_excused('lab', p_assignment_id, v_uid) then
      raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
    end if;
    if p_mode <> 'guided' then
      raise exception 'mastery_lab: an assigned lab is done in guided mode' using errcode = '22023';
    end if;
  end if;

  -- One start at a time per student, lab, mode and assignment (two tabs
  -- pressing Enter together).
  perform pg_advisory_xact_lock(hashtextextended(
    'mastery_lab:lab:' || v_uid::text || ':' || p_lab_id || ':' || p_mode::text
      || ':' || coalesce(p_assignment_id::text, 'free'), 0));

  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.lab_id = p_lab_id and a.mode = p_mode and a.status = 'in_progress'
     and a.assignment_id is not distinct from p_assignment_id
   for update;
  if found and not coalesce(p_start_new, false) then
    return private.lab_attempt_payload(v_attempt.id, true, false);
  end if;
  if found then
    update public.lab_attempts a set status = 'abandoned', ended_at = clock_timestamp() where a.id = v_attempt.id;
  end if;

  insert into public.lab_attempts (student_id, lab_id, lab_version, mode, assignment_id, class_id)
  values (v_uid, p_lab_id, p_lab_version, p_mode, p_assignment_id, v_class)
  returning * into v_attempt;
  if p_lab_id = 'density' then
    v_draw := private.density_draw();
    insert into private.density_secrets (attempt_id, student_id, metal, samples, start_water_ml)
    values (v_attempt.id, v_uid, v_draw ->> 'metal', v_draw -> 'samples', (v_draw ->> 'start_water_ml')::numeric);
  else
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$$;

create or replace function public.hand_in_lab_attempt(
  p_attempt_id uuid,
  p_revision integer,
  p_tab_id uuid,
  p_events jsonb,
  p_trials jsonb,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
begin
  select * into v_attempt from public.lab_attempts a
   where a.id = p_attempt_id and a.student_id = v_uid
   for update;
  if not found then
    perform private.deny();
  end if;
  if v_attempt.status <> 'in_progress' then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  if v_attempt.assignment_id is not null and private.is_excused('lab', v_attempt.assignment_id, v_uid) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
  end if;
  perform private.save_lab_attempt(v_attempt, p_revision, p_tab_id, p_events, p_trials, p_answers, null);
  update public.lab_attempts a set status = 'handed_in', ended_at = clock_timestamp() where a.id = p_attempt_id;
  return private.lab_attempt_payload(p_attempt_id, false, true);
end;
$$;

-- An assessment: no new attempt that counts. (A practice retake after it closes doesn't count, so it stays.)
create or replace function public.start_assessment_attempt(p_assignment_id uuid, p_access_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_aa      public.assessment_assignments;
  v_test    public.assessments;
  v_at      public.assessment_attempts;
  v_allowed integer;
  v_mult    numeric;
  v_limit   integer;
  v_close   timestamptz;
  v_code    text;
  v_tries   integer;
  v_used    integer;
  v_last    public.assessment_attempts;
  v_next    timestamptz;
  v_practice boolean := false;
begin
  select aa.* into v_aa
    from public.assessment_assignments aa
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
   where aa.id = p_assignment_id;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa.id || ':' || v_uid, 0));
  perform private.close_expired_assessment_attempts(v_aa.id);

  select * into v_at from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid
   order by at.attempt_number desc limit 1;
  if v_at.id is not null and v_at.status = 'in_progress' then
    -- A reload (section 11): the page's "left" as it unloaded came within
    -- the last 5 seconds. Otherwise they opened it again.
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
    values (v_at.id, v_aa.id, v_uid,
            case when private.assessment_reload_left(v_at.id) is not null then 'reloaded' else 'resumed' end);
    return private.attempt_state(v_at.id, true);
  end if;
  v_allowed := private.test_attempts_allowed(v_aa.id, v_uid);
  v_used := private.test_attempts_used(v_aa.id, v_uid);
  select * into v_last from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid and not at.practice
   order by at.attempt_number desc limit 1;
  v_close := private.test_student_close_at(v_aa.id, v_uid);
  -- Used up, or closed for them: a practice retake once the assessment has
  -- closed for every period and the period allows it; otherwise as before.
  if v_used > 0 and ((v_allowed is not null and v_used >= v_allowed) or now() >= v_close)
     and private.test_practice_open(v_aa.id) then
    v_practice := true;
  elsif v_at.id is not null and v_allowed is not null and v_used >= v_allowed then
    return private.attempt_state(v_at.id, false);
  end if;
  if not v_practice and private.is_excused('test', v_aa.id, v_uid) then
    raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to take' using errcode = '55000';
  end if;
  -- The wait between attempts (nothing to type yet).
  v_next := private.test_next_attempt_at(v_aa.id, v_uid);
  if not v_practice and v_last.id is not null and v_next is not null and now() < v_next then
    return jsonb_build_object('attempt_wait_until', v_next, 'attempt_number', v_used + 1,
                              'attempts_allowed', v_allowed, 'attempt_id', v_last.id);
  end if;

  select * into v_test from public.assessments t where t.id = v_aa.assessment_id;
  if v_aa.archived_at is not null or v_test.archived_at is not null or v_test.status <> 'published'
     or exists (select 1 from public.classes c where c.id = v_aa.class_id and c.archived_at is not null) then
    perform private.deny();
  end if;
  if now() < private.test_student_opens_at(v_aa.id, v_uid) then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '22023';
  end if;
  if now() >= v_close and not v_practice then
    raise exception 'mastery_lab: this test has closed' using errcode = '22023';
  end if;
  -- Every counted attempt needs the code (retakes stay in the room); a
  -- practice retake after everyone's closed doesn't.
  select c.code into v_code from public.assessment_access_codes c where c.assessment_id = v_test.id;
  if v_code is not null and not v_practice then
    v_tries := private.code_tries(v_aa.id, v_uid);
    if v_aa.code_lock_after is not null and v_tries >= v_aa.code_lock_after then
      return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
    end if;
    if nullif(btrim(coalesce(p_access_code, '')), '') is null then
      return jsonb_build_object('code_error', 'Enter the access code your teacher gives you.', 'code_locked', false);
    end if;
    -- Lock setting off: 2 seconds between a wrong code and the next try.
    -- The previous try's occurred_at is its transaction's start, so a try
    -- that queued behind it on the advisory lock is refused too.
    if v_aa.code_lock_after is null
       and exists (select 1 from public.assessment_events ev
                    where ev.assignment_id = v_aa.id and ev.student_id = v_uid and ev.kind = 'code_wrong'
                      and ev.occurred_at > clock_timestamp() - interval '2 seconds') then
      return jsonb_build_object('code_error', 'Wait a moment and try again.', 'code_locked', false, 'code_wait', true);
    end if;
    if btrim(p_access_code) is distinct from v_code then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
      values (null, v_aa.id, v_uid, 'code_wrong',
              case when v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after
                   then jsonb_build_object('reason', 'locked') else '{}'::jsonb end);
      if v_aa.code_lock_after is not null and v_tries + 1 >= v_aa.code_lock_after then
        return jsonb_build_object('code_error', 'Ask your teacher to let you in.', 'code_locked', true);
      end if;
      return jsonb_build_object('code_error', 'That access code isn''t right.', 'code_locked', false);
    end if;
  end if;

  v_mult := private.test_student_multiplier(v_aa.id, v_uid);
  v_limit := v_test.time_limit_minutes + private.test_extra_minutes(v_test.time_limit_minutes, v_mult);

  insert into public.assessment_attempts (
    assignment_id, class_id, teacher_id, student_id, attempt_number, deadline_at, time_multiplier, practice)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, v_uid, coalesce(v_at.attempt_number, 0) + 1,
          case when v_practice then now() + make_interval(mins => v_limit)
               else least(now() + make_interval(mins => v_limit), v_close) end,
          v_mult, v_practice)
  returning * into v_at;

  perform private.build_assessment_paper(v_at.id, v_uid, v_test);
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_aa.id, v_uid, 'started',
          case when v_at.attempt_number > 1 then jsonb_build_object('attempt_number', v_at.attempt_number)
               else '{}'::jsonb end
          || case when v_practice then jsonb_build_object('practice', true) else '{}'::jsonb end);
  return private.attempt_state(v_at.id, true);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Privileges ("create or replace" keeps the rest as they were)
-- -----------------------------------------------------------------------------

revoke all on function private.is_excused(text, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_work_excused(uuid, uuid, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_work_excused(uuid, uuid, boolean, boolean) to authenticated;
