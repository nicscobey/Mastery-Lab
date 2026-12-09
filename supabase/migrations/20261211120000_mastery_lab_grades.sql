-- =============================================================================
-- Navigation redesign, phase 5: the Grades tab, missing and inactive
-- (docs/redesign-phase-5-plan.md; docs/navigation-redesign-tech.md §1.5).
--
-- On screen a `courses` row is a "class" and a `classes` row is a "period".
--
-- What this migration does (additions only; nothing existing changes):
--   1. public.attention_dismissals: "Mark as helped" for the two new
--      needs-attention reasons, missing and inactive. A table of its own, so
--      dismissing one of them can't hide a struggling or speed flag (those
--      keep using watch_dismissals, unchanged). Written only through
--      dismiss_attention.
--   2. public.gradebook_cells: one row per assignment and student who was in
--      the period while it was open, with the status the Grades tab shows
--      (not started, in progress, proficient, graded, missing), the grade,
--      and late work. Current school year only (tech doc §1.5), teachers only.
--   3. public.student_missing_work: graded practice that is missing, for
--      Needs attention.
--   4. public.student_inactive: students with no answers in the class for 7
--      days while practice is open in their period, for Needs attention.
--
-- Grading itself doesn't change: the grade is still the adjusted grade, else
-- the finalized grade, else the best share before the student's deadline.
--
-- Deploy order: this migration first, then the app. The live app doesn't
-- read any of this.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Dismissals for missing and inactive
-- -----------------------------------------------------------------------------

-- missing:  per student and assignment. Hidden while dismissed_at is after
--           the student's deadline (an extension past it brings it back).
-- inactive: per student and period. Hidden until they answer again after
--           dismissed_at (then 7 more quiet days bring it back).
create table public.attention_dismissals (
  id             uuid primary key default gen_random_uuid(),
  teacher_id     uuid not null references public.profiles (id) on delete restrict,
  student_id     uuid not null references public.profiles (id) on delete restrict,
  kind           text not null check (kind in ('missing', 'inactive')),
  assignment_id  uuid references public.assignments (id) on delete restrict,
  class_id       uuid references public.classes (id) on delete restrict,
  dismissed_at   timestamptz not null default clock_timestamp(),
  constraint attention_dismissals_target check (
    (kind = 'missing' and assignment_id is not null and class_id is null)
    or (kind = 'inactive' and class_id is not null and assignment_id is null)
  )
);
create index attention_dismissals_missing_idx
  on public.attention_dismissals (teacher_id, student_id, assignment_id, dismissed_at) where kind = 'missing';
create index attention_dismissals_inactive_idx
  on public.attention_dismissals (teacher_id, student_id, class_id, dismissed_at) where kind = 'inactive';

create trigger attention_dismissals_append_only
  before update or delete on public.attention_dismissals
  for each row execute function private.tg_append_only();

-- The teacher's own assignment (missing) or period (inactive), for a student
-- who is or was in that period. Same checks as dismiss_watch.
create function public.dismiss_attention(p_student_id uuid, p_kind text, p_assignment_id uuid, p_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_kind = 'missing' and p_assignment_id is not null and p_class_id is null then
    if not exists (
      select 1 from public.assignments a
      join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
      where a.id = p_assignment_id and a.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif p_kind = 'inactive' and p_class_id is not null and p_assignment_id is null then
    if not exists (
      select 1 from public.classes c
      join public.class_enrollments e on e.class_id = c.id and e.student_id = p_student_id
      where c.id = p_class_id and c.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  else
    raise exception 'mastery_lab: dismiss missing with a practice, or inactive with a period' using errcode = '22023';
  end if;

  insert into public.attention_dismissals (teacher_id, student_id, kind, assignment_id, class_id)
  values (v_uid, p_student_id, p_kind, p_assignment_id, p_class_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Gradebook
-- -----------------------------------------------------------------------------

-- One row per (assignment, student) where the student was in the period at
-- some time between opens_at and their deadline (no deadline: any time after
-- opens_at), the same overlap rule as assignment_summary. Removed students
-- keep their rows (enrollment_status says so); a student moved between
-- periods has a row in each period they were in while it was open.
--
-- status:
--   missing      graded, past the student's deadline, nothing answered before
--                it, and no adjusted grade
--   graded       graded and past the student's deadline: grade_pct is the
--                adjusted grade, else the finalized grade, else the best share
--                before the deadline
--   proficient   otherwise, every skill proficient now
--   in_progress  otherwise, started
--   not_started  otherwise
-- late: graded, past the deadline, and answers after it raised the share
-- (current_pct > best before the deadline); late_pct is that share. The grade
-- doesn't change.
create view public.gradebook_cells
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
-- 3. Missing (Needs attention)
-- -----------------------------------------------------------------------------

-- Missing graded practice for students still in the period, while the
-- practice and period are live, unless the teacher dismissed it after the
-- student's deadline.
create view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at
from public.gradebook_cells g
where g.status = 'missing'
  and g.live
  and g.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = g.teacher_id and d.student_id = g.student_id
      and d.assignment_id = g.assignment_id and d.dismissed_at > g.effective_due_at);


-- -----------------------------------------------------------------------------
-- 4. Inactive (Needs attention)
-- -----------------------------------------------------------------------------

-- A student active in a live period of a current-year class, where practice
-- is open now (not archived, opened, and not past its period due date), who
-- has answered nothing in the whole class for 7 days. The 7 days count from
-- the latest of: their last answer in the class, when they joined (or were
-- added back to) the period, and when the earliest open practice opened. So
-- a new student or a newly opened practice gets a full week. A dismissal
-- hides it until they answer again.
create view public.student_inactive
with (security_invoker = true) as
with enrolled as (
  select ce.class_id, c.course_id, c.teacher_id, ce.student_id,
         (select max(ev.occurred_at) from public.class_enrollment_events ev
           where ev.class_id = ce.class_id and ev.student_id = ce.student_id
             and ev.event in ('joined', 'restored')) as active_since
  from public.class_enrollments ce
  join public.classes c on c.id = ce.class_id
  join public.courses co on co.id = c.course_id
  where ce.status = 'active'
    and c.archived_at is null
    and co.school_year = private.current_school_year()
    and private.is_class_teacher(c.id)
), open_practice as (
  select a.class_id, min(a.opens_at) as first_open_at
  from public.assignments a
  where a.archived_at is null
    and a.opens_at <= now()
    and (a.due_at is null or a.due_at > now())
  group by a.class_id
), quiet as (
  select e.class_id, e.course_id, e.teacher_id, e.student_id, e.active_since,
         la.last_answered_at,
         greatest(coalesce(la.last_answered_at, '-infinity'::timestamptz),
                  coalesce(e.active_since, '-infinity'::timestamptz),
                  o.first_open_at) as quiet_since
  from enrolled e
  join open_practice o on o.class_id = e.class_id
  left join lateral (
    select max(qr.answered_at) as last_answered_at
    from public.question_responses qr
    join public.assignments a2 on a2.id = qr.assignment_id
    join public.classes c2 on c2.id = a2.class_id
    where c2.course_id = e.course_id and qr.student_id = e.student_id
  ) la on true
)
select q.class_id, q.course_id, q.teacher_id, q.student_id, q.last_answered_at, q.active_since, q.quiet_since
from quiet q
where q.quiet_since <= now() - interval '7 days'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'inactive' and d.teacher_id = q.teacher_id and d.student_id = q.student_id
      and d.class_id = q.class_id
      and d.dismissed_at > coalesce(q.last_answered_at, '-infinity'::timestamptz));


-- -----------------------------------------------------------------------------
-- RLS and privileges
-- -----------------------------------------------------------------------------

alter table public.attention_dismissals enable row level security;

create policy attention_dismissals_select on public.attention_dismissals
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.attention_dismissals from anon, authenticated, service_role;
grant select on public.attention_dismissals to authenticated;

revoke all on public.gradebook_cells, public.student_missing_work, public.student_inactive
  from anon, authenticated, service_role;
grant select on public.gradebook_cells, public.student_missing_work, public.student_inactive to authenticated;

revoke all on function public.dismiss_attention(uuid, text, uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.dismiss_attention(uuid, text, uuid, uuid) to authenticated;
