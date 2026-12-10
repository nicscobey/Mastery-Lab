-- Phase 8c: teacher controls for tests (docs/redesign-phase-8-plan.md §8c).
--
-- Additive. Every function the 8a/8b app calls keeps its signature, so the
-- app that's live keeps working once this is applied; the new RPCs are only
-- called by the 8c app.
--
--   1. Pause, added time, submitted by the teacher: columns and statuses
--   2. Per-student settings for one test (extra time, attempts, own window)
--   3. Which attempt counts; score overrides
--   4. The time rules, with per-student settings and pauses
--   5. The sitting, replaced (same signatures): start, save, events, submit,
--      heartbeat, grading and closing
--   6. Teacher controls (RPCs)
--   7. The student's own channel (pause and added time arrive at once)
--   8. Live view, Grades and the student's tests (same names, columns added
--      at the end)
--   9. When results and answers release
--  10. A paused attempt never stays open forever (Needs attention; the
--      timer job submits it 24 hours after the student's close time)
--  11. A reload isn't leaving: a "left" from the page unloading, followed
--      within 5 seconds by the same attempt opening again, is excused by a
--      'reloaded' event (not counted, not alerted)
--  12. A test without a close time: open until the teacher clicks "Close
--      now" (no Missing, and everything "after it closes" waits for it)
--  13. Privileges


-- -----------------------------------------------------------------------------
-- 1. Pause, added time, submitted by the teacher
-- -----------------------------------------------------------------------------

-- paused_at: set while the teacher has paused the attempt (its clock is
-- stopped; resuming moves the deadline later by exactly the paused time).
-- paused_seconds: the total paused so far.
alter table public.assessment_attempts
  add column paused_at timestamptz,
  add column paused_seconds integer not null default 0 check (paused_seconds >= 0);
alter table public.assessment_attempts drop constraint assessment_attempts_status_check;
alter table public.assessment_attempts add constraint assessment_attempts_status_check
  check (status in ('in_progress', 'submitted', 'submitted_by_timer', 'submitted_by_teacher'));
alter table public.assessment_attempts add constraint assessment_attempts_paused
  check (paused_at is null or status = 'in_progress');

alter table public.assessment_events drop constraint assessment_events_kind_check;
alter table public.assessment_events add constraint assessment_events_kind_check check (kind in (
  'started', 'resumed', 'answered', 'left', 'returned', 'reference_opened', 'reference_closed', 'copy_blocked',
  'page_modified', 'fullscreen_unavailable', 'submitted', 'connection_lost',
  'time_added', 'paused', 'unpaused', 'reloaded'));

-- Per-student changes to a period's test are audited here too.
alter table public.assessment_assignment_changes drop constraint assessment_assignment_changes_kind_check;
alter table public.assessment_assignment_changes add constraint assessment_assignment_changes_kind_check
  check (kind in ('settings', 'closes_at', 'released', 'student_time', 'another_attempt'));


-- -----------------------------------------------------------------------------
-- 2. One student's settings for one test in a period
-- -----------------------------------------------------------------------------

-- time_multiplier: this test's extra time for the student (null = their
-- standing extra time from the Students tab; 1.00 = none on this test).
-- attempts_allowed: how many attempts they may start (1 unless the teacher
-- allowed another). opens_at/closes_at: their own window (both or neither;
-- null = the period's).
create table public.assessment_student_settings (
  assignment_id     uuid not null,
  class_id          uuid not null,
  teacher_id        uuid not null,
  student_id        uuid not null,
  time_multiplier   numeric(3,2)
    check (time_multiplier is null
           or (time_multiplier between 1.00 and 3.00 and time_multiplier * 4 = trunc(time_multiplier * 4))),
  attempts_allowed  integer not null default 1 check (attempts_allowed between 1 and 10),
  opens_at          timestamptz,
  closes_at         timestamptz,
  updated_at        timestamptz not null default now(),
  primary key (assignment_id, student_id),
  constraint assessment_student_settings_window check ((opens_at is null) = (closes_at is null) and (closes_at is null or closes_at > opens_at)),
  constraint assessment_student_settings_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.assessment_assignments (id, class_id, teacher_id) on delete restrict,
  constraint assessment_student_settings_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index assessment_student_settings_student_idx on public.assessment_student_settings (student_id);

create trigger assessment_student_settings_immutable
  before update on public.assessment_student_settings
  for each row execute function private.tg_immutable_columns('assignment_id', 'class_id', 'teacher_id', 'student_id');
create trigger assessment_student_settings_no_delete
  before delete on public.assessment_student_settings
  for each row execute function private.tg_no_delete();


-- -----------------------------------------------------------------------------
-- 3. Which attempt counts; score overrides
-- -----------------------------------------------------------------------------

-- Set on the test and copied to each period when it's assigned.
alter table public.assessments
  add column attempt_counts text not null default 'highest' check (attempt_counts in ('highest', 'latest'));
alter table public.assessment_assignments
  add column attempt_counts text not null default 'highest' check (attempt_counts in ('highest', 'latest'));

create function private.tg_assessment_assignments_attempt_counts()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.attempt_counts := (select t.attempt_counts from public.assessments t where t.id = new.assessment_id);
  return new;
end;
$$;

create trigger assessment_assignments_attempt_counts
  before insert on public.assessment_assignments
  for each row execute function private.tg_assessment_assignments_attempt_counts();

-- A teacher's score for an attempt (a wrong key, partial credit).
-- Append-only; the newest row wins. score_percent null puts the computed
-- score back.
create table public.assessment_score_overrides (
  id             bigint generated always as identity primary key,
  attempt_id     uuid not null,
  student_id     uuid not null,
  teacher_id     uuid not null references public.profiles (id) on delete restrict,
  score_percent  numeric(5,2) check (score_percent is null or score_percent between 0 and 100),
  note           text not null check (char_length(btrim(note)) between 1 and 500),
  created_at     timestamptz not null default now(),
  constraint assessment_score_overrides_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict
);
create index assessment_score_overrides_attempt_idx on public.assessment_score_overrides (attempt_id, id);

create trigger assessment_score_overrides_append_only
  before update or delete on public.assessment_score_overrides
  for each row execute function private.tg_append_only();

-- An attempt's score with the newest override applied: the percent, points
-- (the percent of the points possible), and whether it was overridden.
-- Only for the attempt's student or teacher; null for anyone else.
create function private.test_attempt_score(p_attempt_id uuid)
returns table (score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean)
language sql
stable
security definer
set search_path = ''
as $$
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
$$;

-- The attempt that counts for a student in a period: their highest score
-- (ties: the later attempt) or their latest, among submitted attempts, as
-- the period says. Null before anything is submitted. Only for the student
-- or the period's teacher.
create function private.test_counted_attempt(p_assignment_id uuid, p_student_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select at.id
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    cross join lateral private.test_attempt_score(at.id) s
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status <> 'in_progress'
     and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
   order by case when aa.attempt_counts = 'highest' then s.score_percent end desc nulls last, at.attempt_number desc
   limit 1;
$$;


-- -----------------------------------------------------------------------------
-- 4. The time rules
-- -----------------------------------------------------------------------------

-- The student's extra-time multiplier on this test: this test's setting,
-- else their standing one, else none.
create function private.test_student_multiplier(p_assignment_id uuid, p_student_id uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select s.time_multiplier from public.assessment_student_settings s
      where s.assignment_id = p_assignment_id and s.student_id = p_student_id),
    (select sa.time_multiplier
       from public.assessment_assignments aa
       join public.classes c on c.id = aa.class_id
       join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = p_student_id
      where aa.id = p_assignment_id),
    1.00);
$$;

-- The student's own window: theirs if the teacher set one, else the period's.
create function private.test_student_opens_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select coalesce(s.opens_at, aa.opens_at)
    from public.assessment_assignments aa
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;

-- As in 20261216120000, with the student's own window and this test's
-- extra time: the window's close plus their extra minutes. A period with no
-- close time (section 12) closes at 'infinity' until the teacher closes it;
-- views turn that back into null.
create or replace function private.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz)
         + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                   private.test_student_multiplier(aa.id, p_student_id)))
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;

-- As in 20261216120000, now with every student's own close (their window and
-- this test's extra time), and never while an attempt is paused (a paused
-- attempt hasn't ended).
create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress'))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. The sitting
-- -----------------------------------------------------------------------------

-- Answers can't change while the teacher has the attempt paused.
create or replace function private.tg_assessment_answers_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'mastery_lab: answers are never deleted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.assessment_attempts at
                  where at.id = new.attempt_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if exists (select 1 from public.assessment_attempts at
              where at.id = new.attempt_id and at.paused_at is not null) then
    raise exception 'mastery_lab: your teacher has paused this test' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and (new.attempt_id, new.student_id, new.question_id)
                          is distinct from (old.attempt_id, old.student_id, old.question_id) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- As in 20261216120000, plus 'submitted_by_teacher', a paused attempt is
-- unpaused as it ends (the paused time counted, and it ends now), and extra
-- detail for its 'submitted' event (why the timer ended it). One more
-- argument, so the old one is dropped.
drop function private.grade_assessment_attempt(uuid, text);
create function private.grade_assessment_attempt(p_attempt_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at       public.assessment_attempts;
  v_results  jsonb;
  v_earned   numeric;
  v_possible numeric;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  if v_at.status <> 'in_progress' then
    return;
  end if;
  if p_status not in ('submitted', 'submitted_by_timer', 'submitted_by_teacher') then
    raise exception 'mastery_lab: unknown way to end an attempt' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'question_id', i.question_id,
           'choice_id', an.choice_id,
           'correct', coalesce(an.choice_id = k.correct_choice_id, false),
           'points', case when an.choice_id = k.correct_choice_id then i.points else 0 end)
           order by i.position), '[]'::jsonb),
         coalesce(sum(case when an.choice_id = k.correct_choice_id then i.points else 0 end), 0),
         coalesce(sum(i.points), 0)
    into v_results, v_earned, v_possible
    from public.assessment_attempt_items i
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
    left join public.question_answer_keys k on k.question_id = i.question_id
   where i.attempt_id = p_attempt_id;

  update public.assessment_attempts at
     set status = p_status,
         submitted_at = case when p_status = 'submitted_by_timer' and at.paused_at is null
                             then least(at.deadline_at, now()) else now() end,
         paused_seconds = at.paused_seconds
                          + coalesce(ceil(extract(epoch from now() - at.paused_at))::int, 0),
         paused_at = null
   where at.id = p_attempt_id;

  insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results)
  values (p_attempt_id, v_at.student_id, v_earned, v_possible,
          round(100 * v_earned / v_possible, 2), v_results);

  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (p_attempt_id, v_at.assignment_id, v_at.student_id, 'submitted',
          jsonb_build_object('by', case p_status when 'submitted_by_timer' then 'timer'
                                                 when 'submitted_by_teacher' then 'teacher'
                                                 else 'student' end)
          || case when p_status = 'submitted_by_teacher'
                  then jsonb_build_object('teacher_id', (select auth.uid())) else '{}'::jsonb end
          || coalesce(p_detail, '{}'::jsonb));
end;
$$;

-- As in 20261216120000, except a paused attempt isn't closed at its
-- deadline: only once it has stayed paused 24 hours past the student's own
-- close time (a safety net; Needs attention asks the teacher well before),
-- logged as the timer's, with the reason.
create or replace function private.close_expired_assessment_attempts(p_assignment_id uuid default null)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_id     uuid;
  v_paused boolean;
  v_n      integer := 0;
begin
  for v_id, v_paused in
    select at.id, at.paused_at is not null from public.assessment_attempts at
     where at.status = 'in_progress'
       and (p_assignment_id is null or at.assignment_id = p_assignment_id)
       and ((at.paused_at is null and at.deadline_at + interval '10 seconds' < now())
            or (at.paused_at is not null
                and now() > private.test_student_close_at(at.assignment_id, at.student_id) + interval '24 hours'))
     order by at.deadline_at
     for update skip locked
  loop
    perform private.grade_assessment_attempt(
      v_id, 'submitted_by_timer',
      case when v_paused then jsonb_build_object('reason', 'still_paused') else '{}'::jsonb end);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- As in 20261216120000, plus the pause, the attempt number and how many
-- attempts the student may start.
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
           'reference_sheet_ids', to_jsonb(aa.reference_sheet_ids),
           'paper', case when p_with_paper and at.status = 'in_progress' then private.assessment_paper(at.id) end,
           'paused_at', at.paused_at,
           'paused_seconds', at.paused_seconds,
           'attempt_number', at.attempt_number,
           'attempts_allowed', coalesce((select s.attempts_allowed from public.assessment_student_settings s
                                          where s.assignment_id = at.assignment_id and s.student_id = at.student_id), 1))
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where at.id = p_attempt_id;
$$;

-- As in 20261216120000, plus another attempt when the teacher allowed one
-- (a new paper: new draw and shuffle), the student's own window, and this
-- test's extra time.
create or replace function public.start_assessment_attempt(p_assignment_id uuid)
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
begin
  select aa.* into v_aa
    from public.assessment_assignments aa
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
   where aa.id = p_assignment_id;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_aa.id);
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa.id || ':' || v_uid, 0));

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
  v_allowed := coalesce((select s.attempts_allowed from public.assessment_student_settings s
                          where s.assignment_id = v_aa.id and s.student_id = v_uid), 1);
  if v_at.id is not null and v_at.attempt_number >= v_allowed then
    return private.attempt_state(v_at.id, false);
  end if;

  select * into v_test from public.assessments t where t.id = v_aa.assessment_id;
  if v_aa.archived_at is not null or v_test.archived_at is not null or v_test.status <> 'published'
     or exists (select 1 from public.classes c where c.id = v_aa.class_id and c.archived_at is not null) then
    perform private.deny();
  end if;
  if now() < private.test_student_opens_at(v_aa.id, v_uid) then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '22023';
  end if;
  v_close := private.test_student_close_at(v_aa.id, v_uid);
  if now() >= v_close then
    raise exception 'mastery_lab: this test has closed' using errcode = '22023';
  end if;

  v_mult := private.test_student_multiplier(v_aa.id, v_uid);
  v_limit := v_test.time_limit_minutes + private.test_extra_minutes(v_test.time_limit_minutes, v_mult);

  insert into public.assessment_attempts (
    assignment_id, class_id, teacher_id, student_id, attempt_number, deadline_at, time_multiplier)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, v_uid, coalesce(v_at.attempt_number, 0) + 1,
          least(now() + make_interval(mins => v_limit), v_close), v_mult)
  returning * into v_at;

  perform private.build_assessment_paper(v_at.id, v_uid, v_test);
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_aa.id, v_uid, 'started',
          case when v_at.attempt_number > 1 then jsonb_build_object('attempt_number', v_at.attempt_number)
               else '{}'::jsonb end);
  return private.attempt_state(v_at.id, true);
end;
$$;

-- As in 20261216120000, except nothing is saved while paused ("saved":
-- false, "paused_at" set), and a paused attempt isn't closed by its deadline.
create or replace function public.save_assessment_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_choice_id uuid,
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_old uuid;
  v_had boolean;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null
     or not exists (select 1 from public.assessment_attempt_items i
                     where i.attempt_id = v_at.id and i.question_id = p_question_id) then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and v_at.paused_at is not null then
    return jsonb_build_object('saved', false, 'server_now', now(), 'deadline_at', v_at.deadline_at, 'status', v_at.status,
                              'paused_at', v_at.paused_at);
  end if;
  if v_at.status = 'in_progress' and now() > v_at.deadline_at + interval '10 seconds' then
    perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer');
    select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  end if;
  if v_at.status <> 'in_progress' then
    return jsonb_build_object('saved', false, 'server_now', now(), 'deadline_at', v_at.deadline_at, 'status', v_at.status);
  end if;

  select an.choice_id, true into v_old, v_had from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if p_choice_id is distinct from v_old and (v_had or p_choice_id is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

-- As in 20261217120000, except nothing is recorded while paused (the test
-- isn't running, so leaving then isn't leaving the test).
create or replace function public.record_assessment_event(
  p_attempt_id uuid,
  p_kind text,
  p_client_at timestamptz,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $f$
declare
  v_uid  uuid := private.require_role('student');
  v_at   public.assessment_attempts;
  v_last public.assessment_events;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  if p_kind = 'left' and p_detail->>'reason' = 'page_left' then
    -- The page unloading and the reloaded page's start (resume) can arrive
    -- in either order: the same lock as start_assessment_attempt.
    perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_at.assignment_id || ':' || v_uid, 0));
  end if;
  if p_kind is null or p_kind not in ('left', 'returned', 'reference_opened', 'reference_closed', 'copy_blocked',
                                      'page_modified', 'fullscreen_unavailable') then
    raise exception 'mastery_lab: unknown event' using errcode = '22023';
  end if;
  if octet_length(coalesce(p_detail, '{}'::jsonb)::text) > 2048 then
    raise exception 'mastery_lab: event detail is too large (at most 2 KB)' using errcode = '22023';
  end if;
  if v_at.status <> 'in_progress' or v_at.paused_at is not null or now() > v_at.deadline_at + interval '10 seconds' then
    return;
  end if;
  if (select count(*) from public.assessment_events ev
       where ev.attempt_id = v_at.id and ev.kind not in ('started', 'resumed', 'answered', 'submitted')) >= 500 then
    return;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
  values (v_at.id, v_at.assignment_id, v_uid, p_kind, p_client_at, coalesce(p_detail, '{}'::jsonb) - 'excused');
  -- The reloaded page opened the attempt first (within 5 seconds, nothing
  -- since): this "left" was its reload (section 11).
  if p_kind = 'left' and p_detail->>'reason' = 'page_left' then
    select * into v_last from public.assessment_events ev
     where ev.attempt_id = v_at.id and ev.kind in ('left', 'returned', 'resumed', 'reloaded')
     order by ev.id desc offset 1 limit 1;
    if v_last.kind = 'resumed' and v_last.occurred_at >= now() - interval '5 seconds' then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
      values (v_at.id, v_at.assignment_id, v_uid, 'reloaded');
    end if;
  end if;
end;
$f$;

-- As in 20261216120000, except a paused attempt can't be submitted by the
-- student (the state comes back unchanged, paused).
create or replace function public.submit_assessment_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and v_at.paused_at is null then
    perform private.grade_assessment_attempt(
      v_at.id, case when now() > v_at.deadline_at + interval '10 seconds' then 'submitted_by_timer' else 'submitted' end);
  end if;
  return private.attempt_state(v_at.id, false);
end;
$$;

-- As in 20261217120000, plus the pause; a paused student is still seen.
create or replace function public.assessment_heartbeat(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and (v_at.paused_at is not null or now() <= v_at.deadline_at + interval '10 seconds') then
    update public.assessment_attempts at set last_seen_at = now() where at.id = v_at.id;
    perform private.send_assessment_live(v_at.assignment_id, jsonb_build_object(
      'attempt_id', v_at.id, 'student_id', v_uid, 'kind', 'seen', 'at', now()));
  end if;
  return jsonb_build_object('status', v_at.status, 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'paused_at', v_at.paused_at);
end;
$$;

-- As in 20261217120000, except never while paused (a student may well step
-- away while their test is paused).
create or replace function public.record_connection_lost(p_attempt_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.teacher_id = v_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status <> 'in_progress'
     or v_at.paused_at is not null
     or now() > v_at.deadline_at + interval '10 seconds'
     or now() - coalesce(v_at.last_seen_at, v_at.started_at) < interval '40 seconds'
     or exists (select 1 from public.assessment_events ev
                 where ev.attempt_id = v_at.id and ev.kind = 'connection_lost'
                   and ev.occurred_at >= coalesce(v_at.last_seen_at, v_at.started_at)) then
    return false;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_at.assignment_id, v_at.student_id, 'connection_lost',
          jsonb_build_object('last_seen_at', coalesce(v_at.last_seen_at, v_at.started_at)));
  return true;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Teacher controls
-- -----------------------------------------------------------------------------

-- The teacher's attempt, locked; closes it first if its time ran out.
create function private.lock_teacher_attempt(p_attempt_id uuid, p_uid uuid)
returns public.assessment_attempts
language plpgsql
set search_path = ''
as $$
declare
  v_at public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.teacher_id = p_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and v_at.paused_at is null and now() > v_at.deadline_at + interval '10 seconds' then
    perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer');
    select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  end if;
  return v_at;
end;
$$;

-- What the teacher's controls return: the attempt's clock now.
create function private.attempt_clock(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('attempt_id', at.id, 'status', at.status, 'deadline_at', at.deadline_at,
                            'paused_at', at.paused_at, 'paused_seconds', at.paused_seconds, 'server_now', now())
    from public.assessment_attempts at where at.id = p_attempt_id;
$$;

-- Add time for one student: 1 to 120 minutes on their attempt in progress
-- (past their close time too). Paused or not.
create function public.add_student_time(p_attempt_id uuid, p_minutes integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  if p_minutes is null or p_minutes not between 1 and 120 then
    raise exception 'mastery_lab: add between 1 and 120 minutes' using errcode = '22023';
  end if;
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  if v_at.status <> 'in_progress' then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  update public.assessment_attempts at
     set deadline_at = at.deadline_at + make_interval(mins => p_minutes)
   where at.id = v_at.id;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (v_at.id, v_at.assignment_id, v_at.student_id, 'time_added',
          jsonb_build_object('by', 'teacher', 'teacher_id', v_uid, 'minutes', p_minutes));
  return private.attempt_clock(v_at.id);
end;
$$;

-- Pause one student: their clock stops and nothing is saved until Resume.
-- Pausing again does nothing.
create function public.pause_student(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  if v_at.status <> 'in_progress' then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if v_at.paused_at is null then
    update public.assessment_attempts at set paused_at = now() where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'paused',
            jsonb_build_object('by', 'teacher', 'teacher_id', v_uid,
                               'seconds_left', greatest(0, ceil(extract(epoch from v_at.deadline_at - now())))::int));
  end if;
  return private.attempt_clock(v_at.id);
end;
$$;

-- Resume: the deadline moves later by exactly the time paused. Resuming an
-- attempt that isn't paused does nothing.
create function public.unpause_student(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_at      public.assessment_attempts;
  v_paused  interval;
begin
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  if v_at.status <> 'in_progress' then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if v_at.paused_at is not null then
    v_paused := now() - v_at.paused_at;
    update public.assessment_attempts at
       set deadline_at = at.deadline_at + v_paused,
           paused_seconds = at.paused_seconds + ceil(extract(epoch from v_paused))::int,
           paused_at = null
     where at.id = v_at.id;
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
    values (v_at.id, v_at.assignment_id, v_at.student_id, 'unpaused',
            jsonb_build_object('by', 'teacher', 'teacher_id', v_uid,
                               'paused_seconds', ceil(extract(epoch from v_paused))::int));
  end if;
  return private.attempt_clock(v_at.id);
end;
$$;

-- Submit for student (the bell rang): ends it now, graded as usual.
create function public.submit_for_student(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  if v_at.status = 'in_progress' then
    perform private.grade_assessment_attempt(v_at.id, 'submitted_by_teacher');
  end if;
  return private.attempt_clock(v_at.id);
end;
$$;

-- The teacher's settings row for a student in a period, locked (made if
-- missing). The student must be in the period.
create function private.lock_student_settings(p_assignment_id uuid, p_student_id uuid, p_uid uuid)
returns public.assessment_student_settings
language plpgsql
set search_path = ''
as $$
declare
  v_aa public.assessment_assignments;
  v_s  public.assessment_student_settings;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = p_uid;
  if v_aa.id is null
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = v_aa.class_id and e.student_id = p_student_id and e.status = 'active') then
    perform private.deny();
  end if;
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  insert into public.assessment_student_settings (assignment_id, class_id, teacher_id, student_id)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, p_student_id)
  on conflict (assignment_id, student_id) do nothing;
  select * into v_s from public.assessment_student_settings s
   where s.assignment_id = v_aa.id and s.student_id = p_student_id
   for no key update;
  return v_s;
end;
$$;

-- Extra time on this test for one student: a multiplier (1.00 = none on this
-- test; 1.25 to 3.00 in quarters), or null to use their standing extra time.
-- Applies when they start, so not while an attempt is in progress (Add time
-- does that). Audited.
create function public.set_test_student_time(p_assignment_id uuid, p_student_id uuid, p_multiplier numeric)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_s   public.assessment_student_settings;
begin
  if p_multiplier is not null
     and not (p_multiplier between 1.00 and 3.00 and p_multiplier * 4 = trunc(p_multiplier * 4)) then
    raise exception 'mastery_lab: extra time is none, or 1.25× to 3× in quarters' using errcode = '22023';
  end if;
  v_s := private.lock_student_settings(p_assignment_id, p_student_id, v_uid);
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this student is taking the test now: use Add time' using errcode = '23514';
  end if;
  if v_s.time_multiplier is not distinct from p_multiplier then
    return;
  end if;
  update public.assessment_student_settings s set time_multiplier = p_multiplier, updated_at = now()
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, student_id, kind, before, after, changed_by)
  values (p_assignment_id, v_uid, p_student_id, 'student_time',
          jsonb_build_object('time_multiplier', v_s.time_multiplier),
          jsonb_build_object('time_multiplier', p_multiplier), v_uid);
end;
$$;

-- Another attempt for a student who has submitted: one more start, with a
-- fresh paper. Optionally their own window (both times, closing in the
-- future); without one, the period's window (or their own already set) must
-- still be open for them. Audited.
create function public.allow_another_attempt(
  p_assignment_id uuid,
  p_student_id uuid,
  p_opens_at timestamptz default null,
  p_closes_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_s     public.assessment_student_settings;
  v_used  integer;
begin
  if (p_opens_at is null) <> (p_closes_at is null) then
    raise exception 'mastery_lab: give both the open and close time, or neither' using errcode = '22023';
  end if;
  if p_closes_at is not null and (p_closes_at <= p_opens_at or p_closes_at <= now()) then
    raise exception 'mastery_lab: the window must close after it opens, and in the future' using errcode = '22023';
  end if;
  v_s := private.lock_student_settings(p_assignment_id, p_student_id, v_uid);
  perform private.close_expired_assessment_attempts(p_assignment_id);
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this student is still taking the test' using errcode = '23514';
  end if;
  select coalesce(max(at.attempt_number), 0) into v_used from public.assessment_attempts at
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id;
  if v_used = 0 then
    raise exception 'mastery_lab: this student hasn''t taken the test yet' using errcode = '23514';
  end if;
  if v_used >= 10 then
    raise exception 'mastery_lab: at most 10 attempts' using errcode = '23514';
  end if;

  update public.assessment_student_settings s
     set attempts_allowed = v_used + 1,
         opens_at = coalesce(p_opens_at, s.opens_at),
         closes_at = coalesce(p_closes_at, s.closes_at),
         updated_at = now()
   where s.assignment_id = p_assignment_id and s.student_id = p_student_id;
  if now() >= private.test_student_close_at(p_assignment_id, p_student_id) then
    raise exception 'mastery_lab: the test has closed for this student: set a window for the new attempt'
      using errcode = '22023';
  end if;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, student_id, kind, before, after, changed_by)
  values (p_assignment_id, v_uid, p_student_id, 'another_attempt',
          jsonb_build_object('attempts_allowed', v_s.attempts_allowed, 'opens_at', v_s.opens_at, 'closes_at', v_s.closes_at),
          jsonb_build_object('attempts_allowed', v_used + 1, 'opens_at', coalesce(p_opens_at, v_s.opens_at),
                             'closes_at', coalesce(p_closes_at, v_s.closes_at)),
          v_uid);
end;
$$;

-- Which attempt counts, on the test and every period it's assigned to.
-- Audited for periods that have opened.
create function public.set_test_attempt_counts(p_assessment_id uuid, p_attempt_counts text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  if p_attempt_counts is null or p_attempt_counts not in ('highest', 'latest') then
    raise exception 'mastery_lab: the attempt that counts is the highest or the latest' using errcode = '22023';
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

-- A teacher's score for a submitted attempt (0 to 100), with a note; null
-- puts the computed score back. Appended; the newest wins.
create function public.override_test_score(p_attempt_id uuid, p_score_percent numeric, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  public.assessment_attempts;
begin
  if p_score_percent is not null and p_score_percent not between 0 and 100 then
    raise exception 'mastery_lab: a score is from 0 to 100 percent' using errcode = '22023';
  end if;
  if p_note is null or char_length(btrim(p_note)) not between 1 and 500 then
    raise exception 'mastery_lab: say why (up to 500 characters)' using errcode = '22023';
  end if;
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  if v_at.status = 'in_progress' then
    raise exception 'mastery_lab: the attempt hasn''t been submitted' using errcode = '23514';
  end if;
  insert into public.assessment_score_overrides (attempt_id, student_id, teacher_id, score_percent, note)
  values (v_at.id, v_at.student_id, v_uid, round(p_score_percent, 2), btrim(p_note));
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. The student's own channel
-- -----------------------------------------------------------------------------

-- A pause, added time or the teacher's submit reach the student's page at
-- once on 'attempt:<attempt id>' (their 20-second heartbeat is the backup).
create function private.tg_assessment_attempts_student_live()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform realtime.send(
    jsonb_build_object('attempt_id', new.id, 'status', new.status, 'deadline_at', new.deadline_at,
                       'paused_at', new.paused_at, 'paused_seconds', new.paused_seconds, 'server_at', now()),
    'attempt', 'attempt:' || new.id::text, true);
  return null;
exception when others then
  raise warning 'mastery_lab: attempt message not sent: %', sqlerrm;
  return null;
end;
$$;

create trigger assessment_attempts_student_live
  after update on public.assessment_attempts
  for each row
  when (old.paused_at is distinct from new.paused_at
        or old.deadline_at is distinct from new.deadline_at
        or old.status is distinct from new.status)
  execute function private.tg_assessment_attempts_student_live();

-- True only for the student whose attempt 'attempt:<attempt id>' is.
create function private.can_follow_attempt(p_topic text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_topic is null
     or p_topic !~ '^attempt:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return exists (select 1 from public.assessment_attempts at
                  where at.id = substr(p_topic, 9)::uuid and at.student_id = (select auth.uid()));
end;
$$;

create policy mastery_lab_attempt_follow_select on realtime.messages
  for select to authenticated
  using (realtime.messages.extension = 'broadcast' and private.can_follow_attempt((select realtime.topic())));


-- -----------------------------------------------------------------------------
-- 8. Live view, Grades and the student's tests
-- -----------------------------------------------------------------------------

-- As in 20261217120000, plus each student's pause, attempt number, attempts
-- allowed and this test's extra time; and the controls' events in the log.
create or replace function public.get_assessment_live(p_assessment_id uuid, p_assignment_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_aa   uuid;
  v_ids  uuid[];
begin
  select * into v_test from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if v_test.id is null then
    perform private.deny();
  end if;
  select coalesce(array_agg(aa.id), '{}') into v_ids
    from public.assessment_assignments aa
   where aa.assessment_id = v_test.id and aa.teacher_id = v_uid and aa.archived_at is null
     and (p_assignment_ids is null or aa.id = any (p_assignment_ids));
  foreach v_aa in array v_ids loop
    perform private.close_expired_assessment_attempts(v_aa);
  end loop;

  return jsonb_build_object(
    'server_now', now(),
    'test', jsonb_build_object('id', v_test.id, 'title', v_test.title, 'kind', v_test.kind,
                               'time_limit_minutes', v_test.time_limit_minutes),
    'periods', coalesce((
      select jsonb_agg(jsonb_build_object('id', aa.id, 'class_id', aa.class_id, 'opens_at', aa.opens_at,
                                          'closes_at', aa.closes_at) order by aa.opens_at)
        from public.assessment_assignments aa where aa.id = any (v_ids)), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(s order by s->>'name')
        from (
          select jsonb_build_object(
                   'student_id', e.student_id,
                   'name', p.display_name,
                   'assignment_id', aa.id,
                   'class_id', aa.class_id,
                   'attempt_id', at.id,
                   'status', coalesce(at.status, 'not_started'),
                   'started_at', at.started_at,
                   'deadline_at', at.deadline_at,
                   'submitted_at', at.submitted_at,
                   'last_seen_at', at.last_seen_at,
                   'extra_minutes', private.test_extra_minutes(v_test.time_limit_minutes,
                                      coalesce(at.time_multiplier, private.test_student_multiplier(aa.id, e.student_id))),
                   'answered', (select count(*) from public.assessment_answers an
                                 where an.attempt_id = at.id and an.choice_id is not null),
                   'questions', (select count(*) from public.assessment_attempt_items i where i.attempt_id = at.id),
                   'departures', (select count(*) from public.assessment_events ev
                                   where ev.attempt_id = at.id and ev.kind = 'left'
                                     and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)),
                   'away', aw.away,
                   'lost_at', lost.occurred_at,
                   'paused_at', at.paused_at,
                   'paused_seconds', coalesce(at.paused_seconds, 0),
                   'attempt_number', at.attempt_number,
                   'attempts_allowed', coalesce(ss.attempts_allowed, 1)) as s
            from public.assessment_assignments aa
            join public.class_enrollments e on e.class_id = aa.class_id and e.status = 'active'
            join public.profiles p on p.id = e.student_id
            left join public.assessment_student_settings ss on ss.assignment_id = aa.id and ss.student_id = e.student_id
            left join lateral (
              select a2.* from public.assessment_attempts a2
               where a2.assignment_id = aa.id and a2.student_id = e.student_id
               order by a2.attempt_number desc limit 1
            ) at on true
            left join lateral (
              select jsonb_build_object('since', l.occurred_at, 'reason', l.detail->>'reason') as away
                from public.assessment_events l
               where l.attempt_id = at.id and at.status = 'in_progress' and l.kind = 'left'
                 and not exists (select 1 from public.assessment_events x where x.excuses_event_id = l.id)
                 and not exists (select 1 from public.assessment_events r
                                  where r.attempt_id = l.attempt_id and r.kind in ('returned', 'reloaded') and r.id > l.id)
               order by l.id desc limit 1
            ) aw on true
            left join lateral (
              select cl.occurred_at from public.assessment_events cl
               where cl.attempt_id = at.id and at.status = 'in_progress' and cl.kind = 'connection_lost'
                 and cl.occurred_at >= coalesce(at.last_seen_at, at.started_at)
               order by cl.id desc limit 1
            ) lost on true
           where aa.id = any (v_ids)
        ) rows(s)), '[]'::jsonb),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('id', ev.id, 'attempt_id', ev.attempt_id, 'student_id', ev.student_id,
                                          'assignment_id', ev.assignment_id, 'kind', ev.kind,
                                          'reason', ev.detail->>'reason',
                                          'excused', exists (select 1 from public.assessment_events x
                                                              where x.excuses_event_id = ev.id),
                                          'excuses_event_id', ev.excuses_event_id,
                                          'by', ev.detail->>'by', 'at', ev.occurred_at,
                                          'minutes', (ev.detail->>'minutes')::int) order by ev.id desc)
        from (select * from public.assessment_events ev
               where ev.assignment_id = any (v_ids)
                 and ev.kind in ('started', 'resumed', 'left', 'returned', 'connection_lost', 'submitted', 'reference_opened',
                                 'copy_blocked', 'page_modified', 'fullscreen_unavailable',
                                 'time_added', 'paused', 'unpaused', 'reloaded')
               order by ev.id desc limit 200) ev), '[]'::jsonb)
  );
end;
$$;

-- As in 20261217120000, except: each student's own close time (their window
-- and this test's extra time); the score is the attempt that counts (with
-- any override); 'submitted_by_teacher' is submitted. Added at the end:
-- attempts_used, attempt_counts, counted_attempt_id, overridden, paused_at.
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
    (aa.archived_at is null and t.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    private.test_student_close_at(aa.id, ce.student_id) as effective_close_at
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
         sc.score_percent::numeric(5,2) as score_percent, sc.overridden,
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
  left join lateral private.test_attempt_score(cnt.counted_attempt_id) sc on true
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
    when graded and now() >= effective_close_at and attempt_status is null then 'missing'
    else 'not_started'
  end as status,
  case when graded and now() >= effective_close_at and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, 0) end as grade_pct,
  coalesce(attempts_used, 0) as attempts_used,
  attempt_counts,
  counted_attempt_id,
  coalesce(overridden, false) as overridden,
  paused_at
from worked;

-- The signed-in student's settings on a test in a period (a definer helper:
-- the standing extra time isn't theirs to read directly).
create function private.my_test_multiplier(p_assignment_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.test_student_multiplier(p_assignment_id, (select auth.uid()));
$$;

create function private.my_test_close_at(p_assignment_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select private.test_student_close_at(p_assignment_id, (select auth.uid()));
$$;

create function private.my_test_opens_at(p_assignment_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select private.test_student_opens_at(p_assignment_id, (select auth.uid()));
$$;

-- As in 20261217120000, except: the student's own window and this test's
-- extra time; the score is the attempt that counts (with any override);
-- "upcoming"/"open" use their own window. Added at the end: attempts_used,
-- attempts_allowed, another_attempt (they may start one now),
-- attempt_counts, counted_attempt_id.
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
       case when private.results_released(cnt.id) then cnt.id end as counted_attempt_id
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
left join lateral private.test_attempt_score(cnt.id) sc on true;

-- As in 20261216120000, except the score has any override applied, and
-- "show answers" waits until the test has closed for every student
-- (private.test_answers_open, defined below; plpgsql resolves it when run),
-- unless results are released by hand ("Release results"): releasing shows
-- the answers too, at once (the teacher was told who can still take it).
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
    'answers', case when v_aa.show_answers
                     and (private.test_answers_open(v_aa.id)
                          or (v_aa.results_release = 'manual' and v_aa.results_released_at is not null)) then (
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
-- 9. When results and answers release
-- -----------------------------------------------------------------------------

-- The period's normal close for results: its close plus every student's
-- extra time, and anyone still working, but leaving out students the
-- teacher gave their own window (a retake or make-up). A paused attempt
-- (outside an own window) holds it open.
create function private.test_results_close(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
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
             where at.assignment_id = aa.id and at.status = 'in_progress'
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

-- One student's own hold on their results: their close (own window and
-- extra time), an attempt still in progress, or a pause.
create function private.test_student_results_close(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.student_id = p_student_id
                and at.status = 'in_progress' and at.paused_at is not null) then
    return 'infinity'::timestamptz;
  end if;
  return greatest(
    private.test_student_close_at(p_assignment_id, p_student_id),
    (select max(at.deadline_at) from public.assessment_attempts at
      where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status = 'in_progress'));
end;
$$;

-- As in 20261216120000, except "after the window closes" is per student: the
-- period's normal close (students with their own window left out) and this
-- student's own close. A retake in a later window only holds back that
-- student's result.
create or replace function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select at.status <> 'in_progress'
           and (aa.results_released_at is not null
                or (aa.results_release = 'on_submit')
                or (aa.results_release = 'after_close'
                    and now() >= private.test_results_close(aa.id)
                    and now() >= private.test_student_results_close(aa.id, at.student_id)))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$$;

-- "Show answers" waits until the test has closed for every student: every
-- window, retakes and extra time included, and nobody paused or still
-- working. Whatever the results setting.
create function private.test_answers_open(p_assignment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select now() >= private.test_period_closes_for_all(p_assignment_id);
$$;


-- -----------------------------------------------------------------------------
-- 10. A paused attempt never stays open forever: Needs attention
-- -----------------------------------------------------------------------------

-- As in 20261216120000, plus a paused test past the student's close time
-- ("Paused: resume or submit"; it can't be dismissed: it goes once the
-- teacher resumes or submits). Added at the end: paused.
create or replace view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
       'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id,
       (g.status = 'late') as late, null::uuid as assessment_assignment_id, false as paused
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
       (l.status = 'late'), null::uuid, false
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
                                else l.effective_due_at end)
union all
select null::uuid, x.class_id, x.course_id, x.teacher_id, x.student_id, null::uuid, x.effective_close_at,
       'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id, false
from public.test_gradebook_cells x
where x.status = 'missing'
  and x.live
  and x.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = x.teacher_id and d.student_id = x.student_id
      and d.assessment_assignment_id = x.assessment_assignment_id
      and d.dismissed_at > x.effective_close_at)
union all
select null::uuid, x.class_id, x.course_id, x.teacher_id, x.student_id, null::uuid, x.effective_close_at,
       'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id, true
from public.test_gradebook_cells x
where x.status = 'in_progress'
  and x.paused_at is not null
  and now() >= x.effective_close_at
  and x.live
  and x.enrollment_status = 'active';


-- -----------------------------------------------------------------------------
-- 11. A reload isn't leaving
-- -----------------------------------------------------------------------------
-- A reload unloads the page (its "left", reason page_left, sent as it
-- closes) and opens the attempt again (start_assessment_attempt). When the
-- two come within 5 seconds of each other, in either order, a 'reloaded'
-- event is written and excuses that "left" (excuses_event_id, as a
-- reference-sheet blip's "returned" does): never counted, and the live view
-- holds a page_left "left" for its usual 5.5 seconds, so it never alerts.
-- Every other "left" (switching tabs, windows or spaces, leaving full screen)
-- counts at once, however short.

-- The attempt's latest "left" that a reload opening the attempt now would
-- excuse: page_left, within 5 seconds, nothing returned or opened since.
create function private.assessment_reload_left(p_attempt_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select l.id from (
    select ev.* from public.assessment_events ev
     where ev.attempt_id = p_attempt_id and ev.kind in ('left', 'returned', 'resumed', 'reloaded')
     order by ev.id desc limit 1
  ) l
  where l.kind = 'left' and l.detail->>'reason' = 'page_left'
    and l.occurred_at >= now() - interval '5 seconds';
$$;

-- As in 20261217120000, plus: a 'reloaded' excuses the attempt's latest
-- "left" when that was the page unloading within 5 seconds of it.
create or replace function private.tg_assessment_events_excuse()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_left public.assessment_events;
begin
  new.excuses_event_id := null;
  if new.kind in ('returned', 'reloaded') then
    select * into v_left from public.assessment_events l
     where l.attempt_id = new.attempt_id and l.kind in ('left', 'returned', 'reloaded') and l.id < new.id
     order by l.id desc limit 1;
    if v_left.kind = 'left' and new.occurred_at - v_left.occurred_at <= interval '5 seconds' then
      if new.kind = 'returned' and private.assessment_left_excusable(v_left.id) then
        new.excuses_event_id := v_left.id;
      elsif new.kind = 'reloaded' and v_left.detail->>'reason' = 'page_left' then
        new.excuses_event_id := v_left.id;
      end if;
    end if;
  end if;
  return new;
end;
$$;

-- As in 20261217120000, except a page_left "left" may be excused too (by a
-- reload), so the live view holds it before alerting.
create or replace function private.tg_assessment_events_live()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.kind <> 'connection_lost' then
    update public.assessment_attempts at set last_seen_at = greatest(at.last_seen_at, new.occurred_at)
     where at.id = new.attempt_id;
  end if;
  perform private.send_assessment_live(new.assignment_id, jsonb_build_object(
    'event_id', new.id,
    'attempt_id', new.attempt_id,
    'student_id', new.student_id,
    'kind', new.kind,
    'reason', new.detail->>'reason',
    -- A left the live view should hold for 5 seconds before alerting (it may
    -- yet be excused), and on a returned or reloaded, the left it excused.
    'may_be_excused', new.kind = 'left'
                      and (new.detail->>'reason' = 'page_left' or private.assessment_left_excusable(new.id)),
    'excuses_event_id', new.excuses_event_id,
    'by', new.detail->>'by',
    'at', new.occurred_at));
  return null;
end;
$$;


-- -----------------------------------------------------------------------------
-- 12. A test without a close time
-- -----------------------------------------------------------------------------
-- A period's close time is optional. With none, the test stays open until the
-- teacher clicks "Close now" (close_test_period_now), which sets the close to
-- now. Until then there's no Missing, and everything that waits for the close
-- waits for that: results "after it closes", show answers, held questions,
-- and a graded test's place in Grades (grade_pct). Inside the database "no
-- close" is 'infinity' (private.test_student_close_at), so every "has it
-- closed?" check stays the same; the views give null.
--
-- Extra time is unchanged: a student's own close is the period's close plus
-- their extra minutes. So "Close now" (like a scheduled close) ends attempts
-- in progress at once for students without extra time (submitted by the
-- timer), and shortens the others' to their extra minutes after the close.
-- A paused attempt stays paused (Needs attention, then the 24-hour safety
-- net, as with a scheduled close). A student's own window isn't affected.

alter table public.assessment_assignments alter column closes_at drop not null;

-- As in 20261216120000, except the close time may be left out (null).
create or replace function private.check_test_period_settings(
  p_opens_at timestamptz, p_closes_at timestamptz, p_graded boolean,
  p_sheets text[], p_release text, p_show_answers boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_opens_at is null or p_graded is null or p_release is null or p_show_answers is null then
    raise exception 'mastery_lab: opens, graded and when students see results are required' using errcode = '22023';
  end if;
  if p_closes_at <= p_opens_at then
    raise exception 'mastery_lab: a test must close after it opens' using errcode = '22023';
  end if;
  if p_release not in ('on_submit', 'after_close', 'manual') then
    raise exception 'mastery_lab: unknown results setting' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_sheets, '{}')) s where s is null or s !~ '^[a-z0-9-]{1,40}$')
     or cardinality(coalesce(p_sheets, '{}')) > 20 then
    raise exception 'mastery_lab: unknown reference sheet' using errcode = '22023';
  end if;
end;
$$;

-- Attempts in progress (not paused, no window of their own) end at the
-- student's close: shortened to it, or submitted by the timer when it has
-- passed. Returns how many were submitted.
create function private.end_attempts_at_close(p_assignment_id uuid)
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

-- As in 20261216120000, except: the close time may be left out (open until
-- "Close now"); once open, it still only moves later, and "no close time" is
-- the latest. Setting one where there was none needs a time in the future,
-- and attempts in progress end at it.
create or replace function public.update_test_period(
  p_assignment_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_aa   public.assessment_assignments;
  v_open boolean;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  v_open := v_aa.opens_at <= now();
  if v_open and (p_opens_at is distinct from v_aa.opens_at
                 or coalesce(p_reference_sheet_ids, '{}') is distinct from v_aa.reference_sheet_ids) then
    raise exception 'mastery_lab: the test has opened, so only its close time and results settings can change'
      using errcode = '23514';
  end if;
  if v_open and p_closes_at < v_aa.closes_at then
    raise exception 'mastery_lab: the test has opened, so its close time can only move later' using errcode = '23514';
  end if;
  if v_open and v_aa.closes_at is null and p_closes_at <= now() then
    raise exception 'mastery_lab: the close time has passed (use Close now to close it now)' using errcode = '23514';
  end if;
  if p_graded is distinct from v_aa.graded
     and exists (select 1 from public.assessment_attempts at where at.assignment_id = v_aa.id) then
    raise exception 'mastery_lab: students have started this test, so graded or not can''t change'
      using errcode = '23514';
  end if;

  if v_open and p_closes_at is distinct from v_aa.closes_at then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at), to_jsonb(p_closes_at), v_uid);
  end if;
  if v_open and (p_graded, p_results_release, p_show_answers)
                is distinct from (v_aa.graded, v_aa.results_release, v_aa.show_answers) then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'settings',
            jsonb_build_object('graded', v_aa.graded, 'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers),
            jsonb_build_object('graded', p_graded, 'results_release', p_results_release, 'show_answers', p_show_answers),
            v_uid);
  end if;

  update public.assessment_assignments aa
     set opens_at = p_opens_at, closes_at = p_closes_at, graded = p_graded,
         reference_sheet_ids = coalesce(p_reference_sheet_ids, '{}'),
         results_release = p_results_release, show_answers = p_show_answers
   where aa.id = v_aa.id;
  if v_open and v_aa.closes_at is null and p_closes_at is not null then
    perform private.end_attempts_at_close(v_aa.id);
  end if;
end;
$$;

-- "Close now": the period's close becomes now (with or without a close time
-- before). Only once it has opened and while it's still open. Audited.
-- Returns the close time and how many attempts were submitted.
create function public.close_test_period_now(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
  v_n   integer;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  if v_aa.opens_at >= now() then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '23514';
  end if;
  if v_aa.closes_at <= now() then
    raise exception 'mastery_lab: this test has already closed' using errcode = '23514';
  end if;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
  values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at),
          jsonb_build_object('closes_at', now(), 'closed_now', true), v_uid);
  update public.assessment_assignments aa set closes_at = now() where aa.id = v_aa.id;
  v_n := private.end_attempts_at_close(v_aa.id);
  return jsonb_build_object('closes_at', now(), 'submitted', v_n);
end;
$$;

-- As in 20261216120000, except a deadline may move earlier to exactly the
-- student's close (a close time set where there was none, or "Close now").
create or replace function private.tg_assessment_attempts_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.assignment_id, new.class_id, new.teacher_id, new.student_id, new.attempt_number,
      new.started_at, new.time_multiplier)
     is distinct from
     (old.id, old.assignment_id, old.class_id, old.teacher_id, old.student_id, old.attempt_number,
      old.started_at, old.time_multiplier) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  if new.deadline_at < old.deadline_at
     and new.deadline_at is distinct from private.test_student_close_at(new.assignment_id, new.student_id) then
    raise exception 'mastery_lab: a deadline only moves later' using errcode = '23514';
  end if;
  if old.status <> 'in_progress' and (new.status, new.submitted_at) is distinct from (old.status, old.submitted_at) then
    raise exception 'mastery_lab: a submitted attempt is final' using errcode = '23514';
  end if;
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 13. Read rules and privileges
-- -----------------------------------------------------------------------------

alter table public.assessment_student_settings enable row level security;
alter table public.assessment_score_overrides enable row level security;

-- The teacher's; a student reads their own row (attempts allowed, own window).
create policy assessment_student_settings_select on public.assessment_student_settings
  for select to authenticated
  using (teacher_id = (select auth.uid()) or student_id = (select auth.uid()));
-- Teachers only: students see the overridden score through their views.
create policy assessment_score_overrides_select on public.assessment_score_overrides
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.assessment_student_settings, public.assessment_score_overrides
  from anon, authenticated, service_role;
grant select on public.assessment_student_settings, public.assessment_score_overrides to authenticated;

revoke all on function
  private.assessment_reload_left(uuid),
  private.end_attempts_at_close(uuid),
  public.close_test_period_now(uuid),
  private.grade_assessment_attempt(uuid, text, jsonb),
  private.test_results_close(uuid),
  private.test_student_results_close(uuid, uuid),
  private.test_answers_open(uuid),
  private.tg_assessment_assignments_attempt_counts(),
  private.test_attempt_score(uuid),
  private.test_counted_attempt(uuid, uuid),
  private.test_student_multiplier(uuid, uuid),
  private.test_student_opens_at(uuid, uuid),
  private.lock_teacher_attempt(uuid, uuid),
  private.attempt_clock(uuid),
  private.lock_student_settings(uuid, uuid, uuid),
  private.tg_assessment_attempts_student_live(),
  private.can_follow_attempt(text),
  private.my_test_multiplier(uuid),
  private.my_test_close_at(uuid),
  private.my_test_opens_at(uuid),
  public.add_student_time(uuid, integer),
  public.pause_student(uuid),
  public.unpause_student(uuid),
  public.submit_for_student(uuid),
  public.set_test_student_time(uuid, uuid, numeric),
  public.allow_another_attempt(uuid, uuid, timestamptz, timestamptz),
  public.set_test_attempt_counts(uuid, text),
  public.override_test_score(uuid, numeric, text)
from public, anon, authenticated, service_role;

-- RLS helper (realtime.messages) and view helpers (Grades, my_tests).
-- test_student_close_at and test_student_multiplier run as the caller
-- (Grades, as the teacher, under the read rules).
grant execute on function
  private.test_student_close_at(uuid, uuid),
  private.test_student_multiplier(uuid, uuid),
  private.can_follow_attempt(text),
  private.test_attempt_score(uuid),
  private.test_counted_attempt(uuid, uuid),
  private.my_test_multiplier(uuid),
  private.my_test_close_at(uuid),
  private.my_test_opens_at(uuid)
to authenticated;

grant execute on function
  public.close_test_period_now(uuid),
  public.add_student_time(uuid, integer),
  public.pause_student(uuid),
  public.unpause_student(uuid),
  public.submit_for_student(uuid),
  public.set_test_student_time(uuid, uuid, numeric),
  public.allow_another_attempt(uuid, uuid, timestamptz, timestamptz),
  public.set_test_attempt_counts(uuid, text),
  public.override_test_score(uuid, numeric, text)
to authenticated;

revoke all on public.test_gradebook_cells, public.my_tests, public.student_missing_work from anon, authenticated, service_role;
grant select on public.test_gradebook_cells, public.my_tests, public.student_missing_work to authenticated;
