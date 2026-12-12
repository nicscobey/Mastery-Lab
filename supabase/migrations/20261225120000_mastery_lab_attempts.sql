-- =============================================================================
-- Attempts, class-wide (docs/one-page-builder-design.md §7, §8.3, §16 step 7).
--
-- Additive. New columns with today's behavior as their defaults (one
-- attempt, no wait, not practice); 'average' joins the "which attempt
-- counts" choices. Functions and views are replaced with the same arguments
-- and columns (new columns only at the end).
--
--   1. Columns: attempts allowed and the wait between attempts (on the
--      assessment, copied to each period), 'average', practice attempts.
--   2. The rules: attempts allowed for a student, the wait (the next school
--      day uses the school calendar), practice retakes after the lock.
--   3. The score that counts: highest, latest or average, never a practice
--      retake, each attempt after its late deduction (step 6).
--   4. Starting an attempt; the attempt's state; results and answers.
--   5. Practice retakes never hold anyone's close, results or answers.
--   6. The grade views (assessments).
--   7. Teacher RPCs and course defaults.
--   8. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------

-- attempts_allowed: 1 to 10, or null for unlimited. attempt_wait: none, an
-- hour after the last attempt, or the next (school) day. Set on the
-- assessment and copied to every period (as attempt_counts is).
alter table public.assessments
  add column attempts_allowed integer default 1 check (attempts_allowed is null or attempts_allowed between 1 and 10),
  add column attempt_wait text not null default 'none' check (attempt_wait in ('none', 'hour', 'next_day'));
alter table public.assessment_assignments
  add column attempts_allowed integer default 1 check (attempts_allowed is null or attempts_allowed between 1 and 10),
  add column attempt_wait text not null default 'none' check (attempt_wait in ('none', 'hour', 'next_day'));

-- Average: the mean of every counted attempt's score.
alter table public.assessments drop constraint assessments_attempt_counts_check;
alter table public.assessments add constraint assessments_attempt_counts_check
  check (attempt_counts in ('highest', 'latest', 'average'));
alter table public.assessment_assignments drop constraint assessment_assignments_attempt_counts_check;
alter table public.assessment_assignments add constraint assessment_assignments_attempt_counts_check
  check (attempt_counts in ('highest', 'latest', 'average'));

-- A retake for practice after the grade lock (§8.3): never counted.
alter table public.assessment_attempts add column practice boolean not null default false;

-- As in 20261218120000, plus attempts allowed and the wait.
create or replace function private.tg_assessment_assignments_attempt_counts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select t.attempt_counts, t.attempts_allowed, t.attempt_wait
    into new.attempt_counts, new.attempts_allowed, new.attempt_wait
    from public.assessments t where t.id = new.assessment_id;
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. The rules
-- -----------------------------------------------------------------------------

-- How many attempts a student may make (null: unlimited): the period's, or
-- more when the teacher allowed this student another (8c sets theirs to
-- one more than they've used).
create function private.test_attempts_allowed(p_assignment_id uuid, p_student_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select case when aa.attempts_allowed is null then null
              else greatest(aa.attempts_allowed, coalesce(s.attempts_allowed, 1)) end
    from public.assessment_assignments aa
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;

-- Attempts that count toward the allowance (not practice retakes).
create function private.test_attempts_used(p_assignment_id uuid, p_student_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::int from public.assessment_attempts at
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and not at.practice;
$$;

-- When the student may start their next attempt (null: no wait): an hour
-- after their last one was submitted, or the start of the next school day
-- (the period's school calendar, in its time zone; with no calendar, or
-- none of the next 60 days marked, the next day in the teacher's calendar
-- time zone, else America/Los_Angeles). Only for the student or the teacher.
create function private.test_next_attempt_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_aa   public.assessment_assignments;
  v_last timestamptz;
  v_cal  uuid;
  v_tz   text;
  v_day  date;
  v_next date;
begin
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id;
  if v_aa.id is null or v_aa.attempt_wait = 'none'
     or (p_student_id is distinct from (select auth.uid()) and v_aa.teacher_id is distinct from (select auth.uid())
         and (select auth.uid()) is not null) then
    return null;
  end if;
  select max(at.submitted_at) into v_last from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = p_student_id and not at.practice and at.status <> 'in_progress';
  if v_last is null then
    return null;
  end if;
  if v_aa.attempt_wait = 'hour' then
    return v_last + interval '1 hour';
  end if;
  v_cal := private.class_calendar(v_aa.class_id);
  v_tz := coalesce((select sc.time_zone from public.school_calendars sc where sc.id = v_cal),
                   (select sc.time_zone from public.school_calendars sc where sc.teacher_id = v_aa.teacher_id
                     order by sc.school_year desc limit 1),
                   'America/Los_Angeles');
  v_day := (v_last at time zone v_tz)::date + 1;
  if v_cal is not null then
    select min(d::date) into v_next
      from generate_series(v_day, v_day + 60, interval '1 day') d
     where private.school_day_type(v_cal, d::date) is not null;
    v_day := coalesce(v_next, v_day);
  end if;
  return v_day::timestamp at time zone v_tz;
end;
$$;

-- "Students can retake it for practice" after the grade lock (§8.3): only
-- once the assessment has closed for every period (practice retakes can
-- show answers).
create function private.test_practice_open(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select aa.after_lock = 'practice'
           and not exists (select 1 from public.assessment_assignments o
                            where o.assessment_id = aa.assessment_id and o.archived_at is null
                              and now() < private.test_period_closes_for_all(o.id))
      from public.assessment_assignments aa
     where aa.id = p_assignment_id), false);
$$;


-- -----------------------------------------------------------------------------
-- 3. The score that counts
-- -----------------------------------------------------------------------------

-- As in 20261224120000, never a practice retake; with "average" (no attempt
-- is picked), the latest (the paper "View paper" opens).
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
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status <> 'in_progress' and not at.practice
     and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
   order by case when aa.attempt_counts = 'highest' then s.score_percent end desc nulls last, at.attempt_number desc
   limit 1;
$$;

-- The score that counts for a student in a period: the counted attempt's
-- (highest or latest), or with "average" the mean of every submitted attempt
-- that counts, each after its late deduction (step 6). Points with average
-- are the mean percent of the latest paper's points. late: the counted
-- attempt was late (average: any was); late_deduction: its points off
-- (average: the mean). No row before anything is submitted. Runs as the
-- caller: row security keeps it to the student's own or the teacher's.
create function private.test_counted_score(p_assignment_id uuid, p_student_id uuid)
returns table (counted_attempt_id uuid, score_percent numeric, points_earned numeric, points_possible numeric,
               overridden boolean, late boolean, late_deduction numeric, attempts_counted integer)
language sql
stable
set search_path = ''
as $$
  with cnt as (
    select private.test_counted_attempt(p_assignment_id, p_student_id) as id
  ), every_one as (
    select round(avg(g.score_percent), 2) as sp, bool_or(g.overridden) as ov, bool_or(g.late) as lt,
           round(avg(g.late_deduction), 2) as ld, count(*)::int as n
      from public.assessment_attempts at
      cross join lateral private.test_attempt_graded(at.id) g
     where at.assignment_id = p_assignment_id and at.student_id = p_student_id
       and at.status <> 'in_progress' and not at.practice
  )
  select cnt.id,
         case when aa.attempt_counts = 'average' then e.sp else g.score_percent end,
         case when aa.attempt_counts = 'average' then round(g.points_possible * e.sp / 100, 2) else g.points_earned end,
         g.points_possible,
         case when aa.attempt_counts = 'average' then e.ov else g.overridden end,
         case when aa.attempt_counts = 'average' then e.lt else g.late end,
         case when aa.attempt_counts = 'average' then e.ld else g.late_deduction end,
         e.n
    from cnt
    join public.assessment_assignments aa on aa.id = p_assignment_id
    cross join every_one e
    cross join lateral private.test_attempt_graded(cnt.id) g
   where cnt.id is not null;
$$;


-- -----------------------------------------------------------------------------
-- 4. Starting an attempt, its state, results and answers
-- -----------------------------------------------------------------------------

-- As in 20261222120000, plus (§7):
--   - attempts allowed for the period (null: unlimited), or more for a
--     student the teacher allowed another;
--   - the wait between attempts: before it's over, returns
--     {"attempt_wait_until", "attempt_number", "attempts_allowed",
--     "attempt_id"} instead of starting (nothing is checked or logged);
--   - every counted attempt needs the access code (as before) and gets a
--     new paper (new draw and shuffle, as before);
--   - a practice retake (§8.3) once the student has used every attempt or
--     their window has closed, if the period says "Students can retake it
--     for practice" and the assessment has closed for every period: marked
--     practice, no access code, the full time limit (the close doesn't cut
--     it short), never counted.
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

-- As in 20261222120000, with attempts allowed from the period (null:
-- unlimited), attempts used (not practice), which attempt counts and
-- whether this is a practice retake.
create or replace function private.attempt_state(p_attempt_id uuid, p_with_paper boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'attempt_id', at.id,
           'status', at.status,
           'started_at', at.started_at,
           'deadline_at', at.deadline_at,
           'submitted_at', at.submitted_at,
           'time_multiplier', at.time_multiplier,
           'server_now', now(),
           'title', t.title,
           'kind', t.kind,
           'instructions', t.instructions,
           'instructions_html', t.instructions_html,
           'reference_sheet_ids', to_jsonb(aa.reference_sheet_ids),
           'calculator', aa.calculator,
           'one_at_a_time', t.one_at_a_time,
           'allow_back', t.allow_back,
           'furthest_position', at.furthest_position,
           'paper', case when p_with_paper and at.status = 'in_progress' then private.assessment_paper(at.id) end,
           'paused_at', at.paused_at,
           'paused_seconds', at.paused_seconds,
           'attempt_number', at.attempt_number,
           'attempts_allowed', private.test_attempts_allowed(at.assignment_id, at.student_id),
           'attempts_used', private.test_attempts_used(at.assignment_id, at.student_id),
           'attempt_counts', aa.attempt_counts,
           'practice', at.practice)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where at.id = p_attempt_id;
$$;

-- As in 20261218120000, plus a practice retake's result is shown at once
-- (it comes after the assessment has closed for everyone).
create or replace function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select at.status <> 'in_progress'
           and (at.practice
                or aa.results_released_at is not null
                or (aa.results_release = 'on_submit')
                or (aa.results_release = 'after_close'
                    and now() >= private.test_results_close(aa.id)
                    and now() >= private.test_student_results_close(aa.id, at.student_id)))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$$;

-- As in 20261218120000, plus "practice" and "attempt_number", and (§7) the
-- right answers wait until the student has used the period's attempts or
-- the assessment has closed for them, as well as 8c's rule (closed for
-- everyone, or released by hand). A practice retake shows its answers when
-- the assessment shows answers.
create or replace function public.get_assessment_result(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_aa  public.assessment_assignments;
  v_sc  public.assessment_attempt_scores;
  v_eff record;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  select * into v_aa from public.assessment_assignments aa where aa.id = v_at.assignment_id;
  if not private.results_released(v_at.id) then
    return jsonb_build_object('status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', false,
                              'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    'answers', case when v_aa.show_answers
                     and (v_at.practice
                          or ((private.test_answers_open(v_aa.id)
                               or (v_aa.results_release = 'manual' and v_aa.results_released_at is not null))
                              -- §7: right answers only after the class's last attempt (or once it has
                              -- closed for them). An extra attempt a teacher allows one student (8c)
                              -- doesn't hide answers they've seen; a practice retake shows them.
                              and ((v_aa.attempts_allowed is not null
                                    and private.test_attempts_used(v_aa.id, v_uid) >= v_aa.attempts_allowed)
                                   or now() >= private.test_student_close_at(v_aa.id, v_uid)))) then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt,
               'points', i.points,
               'choices', (select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body) order by o.n)
                             from unnest(i.choice_order) with ordinality o(choice_id, n)
                             join public.question_choices ch on ch.id = o.choice_id),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end);
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Practice retakes never hold anyone's close, results or answers
-- -----------------------------------------------------------------------------

-- As in 20261218120000, leaving out practice retakes.
create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

-- As in 20261218120000, leaving out practice retakes.
create or replace function private.test_results_close(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice
                and not exists (select 1 from public.assessment_student_settings s
                                 where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                   and s.closes_at is not null)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = aa.id and s.student_id = e.student_id and s.closes_at is not null)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

-- As in 20261218120000, leaving out practice retakes.
create or replace function private.test_student_results_close(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id
                and at.status = 'in_progress' and at.paused_at is not null and not at.practice) then
    return 'infinity'::timestamptz;
  end if;
  return greatest(
    private.test_student_close_at(p_assignment_id, p_student_id),
    (select max(at.deadline_at) from public.assessment_attempts at
      where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress'
        and not at.practice));
end;
$$;

-- As in 20261218120000; a practice retake keeps its own time limit.
create or replace function private.end_attempts_at_close(p_assignment_id uuid)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_at    public.assessment_attempts;
  v_close timestamptz;
  v_n     integer := 0;
begin
  for v_at in
    select * from public.assessment_attempts at
     where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is null
       and not at.practice
     order by at.id
     for update
  loop
    v_close := private.test_student_close_at(v_at.assignment_id, v_at.student_id);
    continue when v_close >= v_at.deadline_at;
    if v_close <= now() then
      perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer', jsonb_build_object('reason', 'closed'));
      v_n := v_n + 1;
    else
      update public.assessment_attempts at set deadline_at = v_close where at.id = v_at.id;
    end if;
  end loop;
  return v_n;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. The grade views (assessments)
-- -----------------------------------------------------------------------------

-- As in 20261224120000, except practice retakes are left out, and the score
-- is the one that counts (private.test_counted_score: highest, latest or
-- average). Added at the end: attempts_allowed (null: unlimited).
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
  (policy is not null) as policy_on,
  private.test_attempts_allowed(assessment_assignment_id, student_id) as attempts_allowed
from worked;

-- As in 20261224120000, except attempts used leave out practice retakes,
-- attempts allowed is the period's (or more for this student; null:
-- unlimited), and the score is the one that counts (highest, latest or
-- average). attempt_id and status are the latest attempt, practice or not.
-- Added at the end: next_attempt_at (the wait between attempts),
-- practice_retake (may start a practice retake), practice (the latest
-- attempt is one), attempt_wait.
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
    aa.attempt_wait,
    private.test_attempts_allowed(aa.id, (select auth.uid())) as my_attempts_allowed,
    private.test_attempts_used(aa.id, (select auth.uid())) as my_attempts_used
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
       mine.my_attempts_used as attempts_used,
       mine.my_attempts_allowed as attempts_allowed,
       (att.status is not null and att.status <> 'in_progress'
        and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
        and now() >= mine.my_opens_at and now() < mine.my_close_at) as another_attempt,
       mine.period_attempt_counts as attempt_counts,
       -- Which attempt counts would tell (with "highest") whether a retake
       -- scored higher: only once the results are released.
       case when private.results_released(cnt.id) then cnt.id end as counted_attempt_id,
       case when private.results_released(cnt.id) then coalesce(sc.late, false) end as late,
       case when private.results_released(cnt.id) then coalesce(sc.late_deduction, 0) end as late_deduction,
       case when att.status is not null and att.status <> 'in_progress'
                 and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
            then private.test_next_attempt_at(mine.assessment_assignment_id, (select auth.uid())) end as next_attempt_at,
       (mine.my_attempts_used > 0 and coalesce(att.status, '') <> 'in_progress'
        and ((mine.my_attempts_allowed is not null and mine.my_attempts_used >= mine.my_attempts_allowed)
             or now() >= mine.my_close_at)
        and private.test_practice_open(mine.assessment_assignment_id)) as practice_retake,
       coalesce(att.practice, false) as practice,
       mine.attempt_wait
from mine
left join lateral (
  select at.id as attempt_id, at.status, at.submitted_at, at.attempt_number, at.practice
    from public.assessment_attempts at
   where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
   order by at.attempt_number desc
   limit 1
) att on true
left join lateral private.test_counted_score(mine.assessment_assignment_id, (select auth.uid())) sc on true
left join lateral (select sc.counted_attempt_id as id) cnt on true;


-- -----------------------------------------------------------------------------
-- 7. Teacher RPCs and course defaults
-- -----------------------------------------------------------------------------

-- As in 20261218120000, plus 'average'.
create or replace function public.set_test_attempt_counts(p_assessment_id uuid, p_attempt_counts text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  if p_attempt_counts is null or p_attempt_counts not in ('highest', 'latest', 'average') then
    raise exception 'mastery_lab: the attempt that counts is the highest, the latest or the average' using errcode = '22023';
  end if;
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  update public.assessments t set attempt_counts = p_attempt_counts, updated_at = now() where t.id = v_test.id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
  select aa.id, v_uid, 'settings', jsonb_build_object('attempt_counts', aa.attempt_counts),
         jsonb_build_object('attempt_counts', p_attempt_counts), v_uid
    from public.assessment_assignments aa
   where aa.assessment_id = v_test.id and aa.opens_at <= now() and aa.attempt_counts <> p_attempt_counts;
  update public.assessment_assignments aa set attempt_counts = p_attempt_counts
   where aa.assessment_id = v_test.id and aa.attempt_counts <> p_attempt_counts;
end;
$$;

-- Attempts allowed (1 to 10, null: unlimited) and the wait between them
-- (none, hour, next_day), on the assessment and every period it's assigned
-- to. Audited for periods that have opened. A student the teacher allowed
-- another attempt (8c) keeps theirs when it's more.
create function public.set_test_attempts(p_assessment_id uuid, p_attempts_allowed integer, p_attempt_wait text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  if p_attempts_allowed is not null and p_attempts_allowed not between 1 and 10 then
    raise exception 'mastery_lab: attempts are 1 to 10, or unlimited' using errcode = '22023';
  end if;
  if p_attempt_wait is null or p_attempt_wait not in ('none', 'hour', 'next_day') then
    raise exception 'mastery_lab: the wait is none, an hour or the next school day' using errcode = '22023';
  end if;
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  update public.assessments t
     set attempts_allowed = p_attempts_allowed, attempt_wait = p_attempt_wait, updated_at = now()
   where t.id = v_test.id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
  select aa.id, v_uid, 'settings',
         jsonb_build_object('attempts_allowed', aa.attempts_allowed, 'attempt_wait', aa.attempt_wait),
         jsonb_build_object('attempts_allowed', p_attempts_allowed, 'attempt_wait', p_attempt_wait), v_uid
    from public.assessment_assignments aa
   where aa.assessment_id = v_test.id and aa.opens_at <= now()
     and (aa.attempts_allowed is distinct from p_attempts_allowed or aa.attempt_wait <> p_attempt_wait);
  update public.assessment_assignments aa
     set attempts_allowed = p_attempts_allowed, attempt_wait = p_attempt_wait
   where aa.assessment_id = v_test.id
     and (aa.attempts_allowed is distinct from p_attempts_allowed or aa.attempt_wait <> p_attempt_wait);
end;
$$;

-- As in 20261222120000, plus attempts allowed (1) and the wait (none).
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
      'reference_sheet_ids', '[]'::jsonb)
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
  end;
$$;

-- As in 20261222120000, plus 'average', attempts_allowed (null = unlimited,
-- or 1 to 10) and attempt_wait (none, hour, next_day).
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
  v_sheet   text;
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
        if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) > 20 then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        for v_sheet in select jsonb_array_elements_text(v_val) loop
          if v_sheet !~ '^[a-z][a-z0-9-]{0,39}$' then
            raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
          end if;
        end loop;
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

-- As in 20261222120000, plus attempts allowed and the wait.
create or replace function private.apply_test_defaults(p_assessment_id uuid, p_set jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.assessments t
     set time_limit_minutes  = (p_set ->> 'time_limit_minutes')::integer,
         shuffle_questions   = (p_set ->> 'shuffle_questions')::boolean,
         shuffle_choices     = (p_set ->> 'shuffle_choices')::boolean,
         one_at_a_time       = (p_set ->> 'one_at_a_time')::boolean,
         allow_back          = (p_set ->> 'allow_back')::boolean,
         calculator          = p_set ->> 'calculator',
         reference_sheet_ids = array(select jsonb_array_elements_text(p_set -> 'reference_sheet_ids')),
         results_release     = p_set ->> 'results_release',
         show_answers        = (p_set ->> 'show_answers')::boolean,
         code_lock_after     = (p_set ->> 'code_lock_after')::smallint,
         attempt_counts      = p_set ->> 'attempt_counts',
         attempts_allowed    = (p_set ->> 'attempts_allowed')::integer,
         attempt_wait        = coalesce(p_set ->> 'attempt_wait', 'none')
   where t.id = p_assessment_id;
$$;

-- As in 20261223120000, copying attempts allowed and the wait too.
create or replace function public.duplicate_assessment(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_src   public.assessments;
  v_act   public.activities;
  v_id    uuid;
  v_skill uuid;
  v_item  public.assessment_items;
  v_q     public.questions;
  v_new_q uuid;
  v_title text;
begin
  select * into v_src from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  v_act := private.test_activity(v_src.id);
  v_title := left('Copy of ' || v_src.title, 200);
  v_id := public.create_test(v_act.course_id, v_act.unit_id, v_title, v_src.kind);

  perform private.allow_test_writes();
  update public.assessments t set
    instructions = v_src.instructions,
    instructions_html = v_src.instructions_html,
    time_limit_minutes = v_src.time_limit_minutes,
    shuffle_questions = v_src.shuffle_questions,
    shuffle_choices = v_src.shuffle_choices,
    one_at_a_time = v_src.one_at_a_time,
    allow_back = v_src.allow_back,
    calculator = v_src.calculator,
    reference_sheet_ids = v_src.reference_sheet_ids,
    results_release = v_src.results_release,
    show_answers = v_src.show_answers,
    attempt_counts = v_src.attempt_counts,
    attempts_allowed = v_src.attempts_allowed,
    attempt_wait = v_src.attempt_wait,
    code_lock_after = v_src.code_lock_after,
    updated_at = now()
   where t.id = v_id
  returning t.test_only_objective_id into v_skill;
  update public.activities a set category_id = v_act.category_id where a.assessment_id = v_id;

  for v_item in select * from public.assessment_items i where i.assessment_id = v_src.id order by i.position loop
    if v_item.kind = 'random' then
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, objective_id, draw_count, points)
      values (v_id, v_uid, v_item.position, 'random', v_item.objective_id, v_item.draw_count, v_item.points);
      continue;
    end if;
    select * into v_q from public.questions q where q.id = v_item.question_id;
    if v_q.objective_id = v_src.test_only_objective_id then
      insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id)
      values (v_uid, v_skill, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id)
      returning id into v_new_q;
      insert into public.question_choices (question_id, body, position)
      select v_new_q, ch.body, ch.position from public.question_choices ch where ch.question_id = v_q.id;
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_new_q, nc.id, k.explanation
        from public.question_answer_keys k
        join public.question_choices oc on oc.id = k.correct_choice_id
        join public.question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
       where k.question_id = v_q.id;
    else
      v_new_q := v_q.id;
    end if;
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_id, v_uid, v_item.position, 'question', v_new_q, v_item.points);
  end loop;
  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Privileges
-- -----------------------------------------------------------------------------

revoke all on function private.test_attempts_allowed(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.test_attempts_used(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.test_next_attempt_at(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.test_practice_open(uuid) from public, anon, authenticated, service_role;
revoke all on function private.test_counted_score(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.test_attempts_allowed(uuid, uuid) to authenticated;
grant execute on function private.test_attempts_used(uuid, uuid) to authenticated;
grant execute on function private.test_next_attempt_at(uuid, uuid) to authenticated;
grant execute on function private.test_practice_open(uuid) to authenticated;
grant execute on function private.test_counted_score(uuid, uuid) to authenticated;

revoke all on function public.set_test_attempts(uuid, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.set_test_attempts(uuid, integer, text) to authenticated;
