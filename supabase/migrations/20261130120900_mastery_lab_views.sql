-- =============================================================================
-- Mastery Lab — 10: dashboard views (security_invoker = true)
-- Views run with the caller's privileges, so RLS on every underlying table
-- applies. Teacher-only columns (internal reason, discrepancy counts) come
-- from teacher-only tables and are therefore NULL / 0 for students.
-- =============================================================================

-- Per class. "Fully mastered" = an active student at 100% current mastery on
-- every live assignment in the class. Average = mean current_pct over active
-- students x live assignments (a student with no progress counts as 0).
create view public.class_progress_summary
with (security_invoker = true) as
select
  c.id as class_id,
  c.teacher_id,
  c.name,
  c.section,
  c.school_year,
  (c.archived_at is not null) as archived,
  (select count(*) from public.class_enrollments e
    where e.class_id = c.id and e.status = 'active') as active_students,
  (select count(*) from public.assignments a
    where a.class_id = c.id and a.archived_at is null) as live_assignments,
  (select count(*) from public.class_enrollments e
    where e.class_id = c.id and e.status = 'active'
      and exists (select 1 from public.assignments a where a.class_id = c.id and a.archived_at is null)
      and not exists (
        select 1 from public.assignments a
        where a.class_id = c.id and a.archived_at is null
          and not exists (select 1 from public.assignment_progress p
                          where p.assignment_id = a.id and p.student_id = e.student_id and p.current_pct = 100))
  ) as students_fully_mastered,
  (select round(avg(coalesce(p.current_pct, 0)), 2)
     from public.class_enrollments e
     join public.assignments a on a.class_id = e.class_id and a.archived_at is null
     left join public.assignment_progress p on p.assignment_id = a.id and p.student_id = e.student_id
    where e.class_id = c.id and e.status = 'active') as average_current_pct
from public.classes c;

-- Per assignment. Eligibility mirrors private.was_enrolled_during(): an
-- active enrollment period (joined/restored until the next removal) that
-- overlaps [opens_at, effective deadline]. pending = eligible without a result.
create view public.assignment_summary
with (security_invoker = true) as
select
  a.id as assignment_id,
  a.teacher_id,
  a.class_id,
  c.name as class_name,
  c.section as class_section,
  a.review_id,
  r.title as review_title,
  a.mode,
  (a.archived_at is null and c.archived_at is null) as live,
  a.archived_at,
  a.opens_at,
  a.original_due_at,
  a.due_at as class_due_at,
  a.first_finalized_at,
  (select count(*) from public.assignment_objectives ao where ao.assignment_id = a.id) as objective_count,
  (select count(*) from public.assignment_objectives ao
     join public.questions q on q.objective_id = ao.objective_id and q.status = 'active'
    where ao.assignment_id = a.id) as active_pool_size,
  (select count(*) from public.assignment_deadline_changes d
    where d.assignment_id = a.id and d.student_id is null) as class_extension_count,
  (select count(*) from public.assignment_deadline_changes d
    where d.assignment_id = a.id and d.student_id is not null) as individual_extension_count,
  elig.eligible_count,
  (select count(*) from public.assignment_results ar where ar.assignment_id = a.id) as finalized_count,
  elig.pending_count,
  (select count(*) from public.assignment_results ar
    where ar.assignment_id = a.id and ar.verification_mismatch) as mismatch_count,
  (select round(100.0 * count(*) filter (where p.current_pct = 100) / nullif(count(*), 0), 2)
     from public.class_enrollments e
     left join public.assignment_progress p on p.assignment_id = a.id and p.student_id = e.student_id
    where e.class_id = a.class_id and e.status = 'active') as pct_students_fully_mastered
from public.assignments a
join public.classes c on c.id = a.class_id
join public.reviews r on r.id = a.review_id
left join lateral (
  select
    count(*) as eligible_count,
    count(*) filter (where not exists (select 1 from public.assignment_results ar
                                       where ar.assignment_id = a.id and ar.student_id = s.student_id)) as pending_count
  from (
    select ce.student_id,
           greatest(a.due_at, coalesce(sd.due_at, a.due_at)) as eff
    from public.class_enrollments ce
    left join public.assignment_student_deadlines sd
      on sd.assignment_id = a.id and sd.student_id = ce.student_id
    where ce.class_id = a.class_id
  ) s
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = a.class_id and ev.student_id = s.student_id
      and ev.event in ('joined', 'restored') and ev.occurred_at <= s.eff
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= a.opens_at)
) elig on a.mode = 'graded';

-- Per (assignment, student ever enrolled in its class): the four grade
-- concepts kept distinct, plus the effective grade.
create view public.student_assignment_grades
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
  dc.discrepancy_rows                   -- 0 for students (teacher-only table)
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
) dc on true;

create view public.student_objective_progress
with (security_invoker = true) as
select
  om.assignment_id,
  om.student_id,
  om.objective_id,
  ao.position,
  lo.code as objective_code,
  lo.title as objective_title,
  om.distinct_answered,
  om.window_correct,
  om.recent5_correct,
  om.is_mastered,
  om.updated_at
from public.objective_mastery om
join public.assignment_objectives ao on ao.assignment_id = om.assignment_id and ao.objective_id = om.objective_id
left join public.learning_objectives lo on lo.id = om.objective_id;

-- Student: practice-available assignments only.
create view public.my_assignments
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
  case when ar.assignment_id is not null then coalesce(lo.override_pct, ar.final_pct) end as effective_pct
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
where ce.student_id = (select auth.uid())
  and ce.status = 'active'
  and a.archived_at is null
  and c.archived_at is null
  and a.opens_at <= now();

-- Student: every result, including from classes they were removed from.
create view public.my_grade_history
with (security_invoker = true) as
select
  ar.assignment_id,
  ar.class_id,
  c.name as class_name,
  r.title as review_title,
  ar.final_pct,
  lo.override_pct as adjusted_pct,
  coalesce(lo.override_pct, ar.final_pct) as effective_pct,
  lo.student_explanation,
  ar.effective_due_at_used,
  ar.finalized_at
from public.assignment_results ar
join public.assignments a on a.id = ar.assignment_id
left join public.classes c on c.id = ar.class_id
left join public.reviews r on r.id = a.review_id
left join lateral (
  select go.override_pct, go.student_explanation from public.grade_overrides go
  where go.assignment_id = ar.assignment_id and go.student_id = ar.student_id
  order by go.created_at desc, go.id desc limit 1
) lo on true
where ar.student_id = (select auth.uid());

-- Student: every attempt, including attempts with zero responses.
create view public.my_attempt_history
with (security_invoker = true) as
select
  pa.id as attempt_id,
  pa.assignment_id,
  pa.class_id,
  c.name as class_name,
  r.title as review_title,
  pa.status,
  pa.ended_reason,
  pa.started_at,
  pa.ended_at,
  (select count(*) from public.question_responses qr where qr.attempt_id = pa.id) as answered_count,
  (select count(*) from public.attempt_items ai where ai.attempt_id = pa.id) as item_count
from public.practice_attempts pa
left join public.assignments a on a.id = pa.assignment_id
left join public.classes c on c.id = pa.class_id
left join public.reviews r on r.id = a.review_id
where pa.student_id = (select auth.uid());
