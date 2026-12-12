-- =============================================================================
-- The practice page (docs/one-page-builder-design.md §12, §8.3, §16 step 9).
--
-- Additive. New columns default to today's behavior (no instructions, no
-- calculator, no grade lock, keep practicing after it). Functions and views
-- are replaced with the same arguments and columns (new columns only at the
-- end).
--
--   1. Columns: instructions, calculator and reference sheets on the
--      practice; the grade lock and "after the lock" on each period.
--   2. Course defaults for practice: calculator and "after the lock"; a new
--      draft practice takes them (and its reference sheets).
--   3. The lock in grading: nothing after a student's lock changes their
--      grade; skill levels still move. With "It closes", no new work.
--   4. Teacher RPCs: the practice's settings, a period's lock.
--   5. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------

-- On the practice (every period gets the same, §12): instructions (rich
-- text, sanitized by the app as for assessments), the calculator, and the
-- reference sheets (copied to every period, where students' practice reads
-- them today).
alter table public.reviews
  add column instructions_html text,
  add column calculator text not null default 'off',
  add column reference_sheet_ids text[] not null default '{}';
alter table public.reviews
  add constraint reviews_calculator_check check (calculator in ('off', 'basic', 'scientific')),
  add constraint reviews_instructions_length check (instructions_html is null or length(instructions_html) <= 20000),
  add constraint reviews_reference_sheets_count check (cardinality(reference_sheet_ids) <= 20);

-- On each period: Grade locks (null: never) and what happens after it:
-- 'practice' (they can keep practicing; the grade stays) or 'closed'.
alter table public.assignments
  add column grade_locks_at timestamptz,
  add column after_lock text not null default 'practice';
alter table public.assignments
  add constraint assignments_after_lock_check check (after_lock in ('practice', 'closed')),
  add constraint assignments_lock_after_due check (grade_locks_at is null or due_at is null or grade_locks_at >= due_at),
  add constraint assignments_lock_after_open check (grade_locks_at is null or grade_locks_at > opens_at);


-- -----------------------------------------------------------------------------
-- 2. Course defaults
-- -----------------------------------------------------------------------------

-- As in 20261225120000, plus the practice calculator and "after the lock".
create or replace function private.builtin_course_defaults(p_kind text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'assessment' then jsonb_build_object(
      'category_id', null,
      'time_limit_minutes', 30,
      'shuffle_questions', true,
      'shuffle_choices', true,
      'one_at_a_time', false,
      'allow_back', true,
      'calculator', 'off',
      'reference_sheet_ids', jsonb_build_array('periodic-table'),
      'results_release', 'on_submit',
      'show_answers', false,
      'code_lock_after', null,
      'attempt_counts', 'highest',
      'attempts_allowed', 1,
      'attempt_wait', 'none')
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb,
      'calculator', 'off',
      'after_lock', 'practice')
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
  end;
$$;

-- A list of reference sheet ids, as every setting that takes one checks it:
-- an array of at most 20 strings, each a sheet id (a lowercase letter, then
-- up to 39 lowercase letters, digits or hyphens). Course defaults and
-- save_practice_settings both use it (the assessment settings use the same rule).
create function private.valid_sheet_ids(p_ids jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_ids) = 'array'
     and jsonb_array_length(p_ids) <= 20
     and not exists (select 1 from jsonb_array_elements(p_ids) e
                      where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z][a-z0-9-]{0,39}$');
$$;

-- As in 20261225120000, plus "after the lock" (practice: keep practicing, or
-- it closes); reference sheets checked by private.valid_sheet_ids.
create or replace function private.clean_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_builtin jsonb := private.builtin_course_defaults(p_kind);
  v_out     jsonb := '{}'::jsonb;
  v_key     text;
  v_val     jsonb;
begin
  if v_builtin is null then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if not v_builtin ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
    case v_key
      when 'category_id' then
        if jsonb_typeof(v_val) <> 'null' and not (
             jsonb_typeof(v_val) = 'string'
             and (v_val #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and exists (select 1 from public.gradebook_categories g
                          where g.id = (v_val #>> '{}')::uuid and g.course_id = p_course_id)) then
          raise exception 'mastery_lab: that category isn''t in this class' using errcode = '22023';
        end if;
      when 'time_limit_minutes' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
           or (v_val #>> '{}')::numeric not between 1 and 300 then
          raise exception 'mastery_lab: the time limit is 1 to 300 minutes' using errcode = '22023';
        end if;
      when 'shuffle_questions', 'shuffle_choices', 'show_answers', 'one_at_a_time', 'allow_back' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: invalid %', v_key using errcode = '22023';
        end if;
      when 'calculator' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('off', 'basic', 'scientific') then
          raise exception 'mastery_lab: the calculator is off, basic or scientific' using errcode = '22023';
        end if;
      when 'code_lock_after' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 3 and 20) then
          raise exception 'mastery_lab: lock after 3 to 20 wrong codes' using errcode = '22023';
        end if;
      when 'reference_sheet_ids' then
        if not private.valid_sheet_ids(v_val) then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        -- Same order, no repeats.
        v_val := coalesce((select jsonb_agg(s order by first) from (
                   select s, min(o) as first from jsonb_array_elements_text(v_val) with ordinality as e(s, o) group by s) d),
                 '[]'::jsonb);
      when 'results_release' then
        if coalesce(v_val #>> '{}', '') not in ('on_submit', 'after_close', 'manual') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid results setting' using errcode = '22023';
        end if;
      when 'attempt_counts' then
        if coalesce(v_val #>> '{}', '') not in ('highest', 'latest', 'average') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid attempt setting' using errcode = '22023';
        end if;
      when 'attempts_allowed' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 1 and 10) then
          raise exception 'mastery_lab: attempts are 1 to 10, or unlimited' using errcode = '22023';
        end if;
      when 'attempt_wait' then
        if coalesce(v_val #>> '{}', '') not in ('none', 'hour', 'next_day') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid wait between attempts' using errcode = '22023';
        end if;
      when 'after_lock' then
        if coalesce(v_val #>> '{}', '') not in ('practice', 'closed') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid setting for after the lock' using errcode = '22023';
        end if;
      when 'lab_grading' then
        if coalesce(v_val #>> '{}', '') not in ('score', 'completion') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid lab grading' using errcode = '22023';
        end if;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$$;

-- A new draft practice takes the class's defaults for its calculator and
-- reference sheets (its category comes from activities_default_category).
-- Like activities_test_defaults: only while it's a draft nobody has.
-- Security invoker: activities are only written by the RPCs, which own the rows.
create function private.tg_activities_practice_defaults()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_d jsonb;
begin
  if new.kind = 'practice' and new.review_id is not null
     and exists (select 1 from public.reviews r where r.id = new.review_id and r.status = 'draft')
     and not exists (select 1 from public.assignments a where a.review_id = new.review_id) then
    v_d := private.course_defaults_for(new.course_id, 'practice');
    update public.reviews r
       set calculator = coalesce(v_d ->> 'calculator', 'off'),
           reference_sheet_ids = coalesce(array(select jsonb_array_elements_text(v_d -> 'reference_sheet_ids')), '{}')
     where r.id = new.review_id;
  end if;
  return null;
end;
$$;

create trigger activities_practice_defaults
  after insert on public.activities
  for each row execute function private.tg_activities_practice_defaults();


-- -----------------------------------------------------------------------------
-- 3. The lock in grading
-- -----------------------------------------------------------------------------

-- When a student's practice grade locks: the period's Grade locks, never
-- before their own Due (a student given more time keeps it). Null: no lock.
-- Only for the student or the class's teacher. Security invoker, like the
-- other view helpers: the views and practice_policy_grade call it.
create function private.practice_lock_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$
  select case when a.grade_locks_at is not null then greatest(a.grade_locks_at, a.due_at, d.due_at) end
    from public.assignments a
    left join public.assignment_student_deadlines d on d.assignment_id = a.id and d.student_id = p_student_id
   where a.id = p_assignment_id
     and (p_student_id = (select auth.uid()) or a.teacher_id = (select auth.uid()) or (select auth.uid()) is null);
$$;

-- Where a student's practice stood at their lock (their last answer by
-- then; 0 without one), for "late" and the missing check. Same callers.
create function private.practice_pct_at_lock(p_assignment_id uuid, p_student_id uuid, p_lock timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((
    select ms.overall_pct from public.mastery_snapshots ms
     where ms.assignment_id = p_assignment_id and ms.student_id = p_student_id and ms.answered_at <= p_lock
     order by ms.response_seq desc limit 1), 0)
   where p_student_id = (select auth.uid())
      or exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = (select auth.uid()))
      or (select auth.uid()) is null;
$$;

-- As in 20261224120000 (same arguments, so the three practice views keep
-- calling it), plus the lock: once a student's lock has passed, only
-- answers up to it count, for the late rises and the missing check.
create or replace function private.practice_policy_grade(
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
  v_lock    timestamptz := private.practice_lock_at(p_assignment_id, p_student_id);
begin
  if p is null or p_due is null then
    return;
  end if;
  if p_student_id is distinct from (select auth.uid()) and (select auth.uid()) is not null
     and not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = (select auth.uid())) then
    return;
  end if;
  -- Past the lock, only work up to it counts (§8.3).
  if v_lock is not null and now() >= v_lock then
    p_current := private.practice_pct_at_lock(p_assignment_id, p_student_id, v_lock);
  else
    v_lock := null;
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
       and (v_lock is null or ms.answered_at <= v_lock)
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

-- Practice (teachers): as in 20261224120000, plus the lock: `locked` is
-- true once the student's lock has passed (it was always false), and
-- "late" looks only at work up to the lock (skill levels, current_pct,
-- still move after it).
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
    private.practice_lock_at(a.id, ce.student_id) as lock_at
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
    when past_due and adjusted_pct is null and best_pct_before_due is null and graded_pct > 0 then 'late'
    when past_due and adjusted_pct is null and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when current_pct >= 100 then 'proficient'
    when started then 'in_progress'
    else 'not_started'
  end as status,
  case when past_due then coalesce(adjusted_pct, policy_grade, final_pct, best_pct_before_due, 0) end as grade_pct,
  (past_due and graded_pct > coalesce(best_pct_before_due, 0)) as late,
  case when past_due and graded_pct > coalesce(best_pct_before_due, 0) then graded_pct end as late_pct,
  case when past_due and adjusted_pct is null then coalesce(policy_deduction, 0) else 0 end as late_deduction,
  waived as late_waived,
  case
    when not past_due or adjusted_pct is not null then 'none'
    when best_pct_before_due is null and graded_pct > 0 then 'late'
    when best_pct_before_due is null then 'missing'
    when graded_pct > best_pct_before_due then 'late'
    else 'none'
  end as late_policy_status,
  false as excused,
  locked,
  (policy is not null) as policy_on
from graded;

-- Practice (students): as in 20261224120000, plus their lock, what happens
-- after it, and whether it has passed ("Your grade is locked at 85%").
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
  and a.opens_at <= now();

-- "It closes": once a student's lock has passed, no new practice round, no
-- new question dealt and no new answer. ("Keep practicing" lets both through; the grade ignores them.)
create function private.tg_practice_closed_after_lock()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_lock timestamptz;
begin
  if exists (select 1 from public.assignments a where a.id = new.assignment_id and a.after_lock = 'closed') then
    v_lock := private.practice_lock_at(new.assignment_id, new.student_id);
    if v_lock is not null and now() >= v_lock then
      raise exception 'mastery_lab: this practice has closed' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

create trigger practice_attempts_closed_after_lock
  before insert on public.practice_attempts
  for each row execute function private.tg_practice_closed_after_lock();
create trigger question_responses_closed_after_lock
  before insert on public.question_responses
  for each row execute function private.tg_practice_closed_after_lock();
-- A round still open at the lock resumes, but deals no new question.
create trigger attempt_items_closed_after_lock
  before insert on public.attempt_items
  for each row execute function private.tg_practice_closed_after_lock();


-- -----------------------------------------------------------------------------
-- 4. Teacher RPCs
-- -----------------------------------------------------------------------------

-- The practice's own settings, saved field by field (as
-- save_assessment_settings): title, instructions_html, calculator,
-- reference_sheet_ids. Reference sheets go to every period too, where
-- students' practice reads them. Archived practice can't change.
create function public.save_practice_settings(p_review_id uuid, p_set jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_r   public.reviews;
  v_key text;
  v_val jsonb;
  v_sheets text[];
begin
  select * into v_r from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid for update;
  if v_r.id is null then
    perform private.deny();
  end if;
  if v_r.archived_at is not null then
    raise exception 'mastery_lab: archived practice can''t change' using errcode = '22023';
  end if;
  if jsonb_typeof(p_set) is distinct from 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_set) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: the name is 1 to 200 characters' using errcode = '22023';
        end if;
        update public.reviews set title = btrim(v_val #>> '{}') where id = p_review_id;
      when 'instructions_html' then
        if jsonb_typeof(v_val) not in ('string', 'null') or length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: invalid instructions' using errcode = '22023';
        end if;
        -- The rich text replaces the old plain description (shown until then).
        update public.reviews set instructions_html = nullif(v_val #>> '{}', ''), description = null where id = p_review_id;
      when 'calculator' then
        if coalesce(v_val #>> '{}', '') not in ('off', 'basic', 'scientific') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: the calculator is off, basic or scientific' using errcode = '22023';
        end if;
        update public.reviews set calculator = v_val #>> '{}' where id = p_review_id;
      when 'reference_sheet_ids' then
        if not private.valid_sheet_ids(v_val) then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        v_sheets := array(select x.id from (select e #>> '{}' as id, min(n) as first
                                             from jsonb_array_elements(v_val) with ordinality as t(e, n) group by 1) x
                          order by x.first);
        update public.reviews set reference_sheet_ids = v_sheets where id = p_review_id;
        update public.assignments set reference_sheet_ids = v_sheets where review_id = p_review_id;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
end;
$$;

-- A period's grade lock: when (null: never) and what happens after it.
-- The lock is after Opens and not before Due.
create function public.save_practice_lock(p_assignment_id uuid, p_locks_at timestamptz, p_after_lock text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_a   public.assignments;
begin
  select * into v_a from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid for update;
  if v_a.id is null then
    perform private.deny();
  end if;
  if p_after_lock is null or p_after_lock not in ('practice', 'closed') then
    raise exception 'mastery_lab: invalid setting for after the lock' using errcode = '22023';
  end if;
  if p_locks_at is not null and p_locks_at <= v_a.opens_at then
    raise exception 'mastery_lab: the grade lock is after it opens' using errcode = '22023';
  end if;
  if p_locks_at is not null and v_a.due_at is not null and p_locks_at < v_a.due_at then
    raise exception 'mastery_lab: the grade lock can''t be before Due' using errcode = '22023';
  end if;
  update public.assignments set grade_locks_at = p_locks_at, after_lock = p_after_lock where id = p_assignment_id;
end;
$$;

-- As in 20261208120000, plus the new settings (instructions, calculator, reference sheets).
create or replace function public.duplicate_review(p_review_id uuid)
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
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  select * into v_act from public.activities a where a.review_id = p_review_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.reviews r where r.id = p_review_id for share;                              -- L2 sh

  insert into public.reviews (teacher_id, title, description, instructions_html, calculator, reference_sheet_ids)
  select v_uid, r.title, r.description, r.instructions_html, r.calculator, r.reference_sheet_ids
    from public.reviews r where r.id = p_review_id
  returning id into v_id;

  update public.activities a
     set position = a.position + 1
   where a.course_id = v_act.course_id and a.unit_id is not distinct from v_act.unit_id
     and a.position > v_act.position;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
  values (v_uid, v_act.course_id, v_act.unit_id, v_act.position + 1, 'practice', v_id);
  -- The copy keeps its source's calculator and sheets, not the class defaults
  -- activities_practice_defaults just gave the new draft.
  update public.reviews r set calculator = src.calculator, reference_sheet_ids = src.reference_sheet_ids
    from public.reviews src where r.id = v_id and src.id = p_review_id;

  insert into public.review_objectives (review_id, objective_id, teacher_id, position)
  select v_id, ro.objective_id, v_uid, ro.position
  from public.review_objectives ro where ro.review_id = p_review_id;
  return v_id;
end;
$$;


-- As in 20261222120000, plus a draft practice's calculator and reference sheets.
create or replace function public.apply_course_defaults_to_drafts(p_course_id uuid, p_kind text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_set  jsonb;
  v_cat  uuid;
  v_ids  uuid[];
  v_n    integer;
  v_test uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_kind is null or p_kind not in ('assessment', 'practice', 'lab') then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  v_set := private.course_defaults_for(p_course_id, p_kind);
  v_cat := (v_set ->> 'category_id')::uuid;

  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d);
  -- Lock them, then check again (a period may have been assigned meanwhile).
  perform 1 from public.activities a where a.id = any (v_ids) order by a.id for update;
  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d where d = any (v_ids));
  v_n := cardinality(v_ids);

  update public.activities a set category_id = v_cat
   where a.id = any (v_ids) and a.category_id is distinct from v_cat;
  if p_kind = 'assessment' then
    for v_test in select a.assessment_id from public.activities a where a.id = any (v_ids) order by a.id loop
      perform private.apply_test_defaults(v_test, v_set);
      update public.assessments t set updated_at = now() where t.id = v_test;
    end loop;
  end if;
  if p_kind = 'practice' then
    update public.reviews r
       set calculator = coalesce(v_set ->> 'calculator', 'off'),
           reference_sheet_ids = coalesce(array(select jsonb_array_elements_text(v_set -> 'reference_sheet_ids')), '{}')
      from public.activities a
     where a.id = any (v_ids) and r.id = a.review_id;
  end if;
  return v_n;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Privileges
-- -----------------------------------------------------------------------------

revoke all on function private.valid_sheet_ids(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.practice_lock_at(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.practice_pct_at_lock(uuid, uuid, timestamptz) from public, anon, authenticated, service_role;
grant execute on function private.practice_lock_at(uuid, uuid) to authenticated;
grant execute on function private.practice_pct_at_lock(uuid, uuid, timestamptz) to authenticated;
revoke all on function private.tg_activities_practice_defaults() from public, anon, authenticated, service_role;
revoke all on function private.tg_practice_closed_after_lock() from public, anon, authenticated, service_role;
revoke all on function public.save_practice_settings(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_practice_lock(uuid, timestamptz, text) from public, anon, authenticated, service_role;
grant execute on function public.save_practice_settings(uuid, jsonb) to authenticated;
grant execute on function public.save_practice_lock(uuid, timestamptz, text) to authenticated;
