-- =============================================================================
-- Lessons (docs/lessons-design.md)
-- =============================================================================
-- A lesson teaches a topic, practices it, then asks six questions. It's kept
-- as a lab whose lab_id starts with "lesson-", so due dates, late work,
-- excused work, grades, copying a class and observers work as they do for
-- labs. The app shows it as "Lesson" (lib/lessons/catalog.ts).
--
--   1. The first two lessons can be added and started.
--   2. lesson_answers: a student's answer to each of the six questions, once
--      each and in order, and what they wrote at the end. The sixth answer
--      hands the attempt in. The app's server checks the answers and signs
--      the score, as for labs; the answers are kept as the student gave them.
--   3. A lesson's attempt has no titration unknown. An attempt comes back
--      with its answers and how many came before it (which versions of the
--      questions to ask, so a redo is new).
--
-- Nothing the live app reads changes shape.
-- Deploy order: this migration first, then the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Which lessons can be used
-- -----------------------------------------------------------------------------

create or replace function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in ('titration', 'lesson-mole-ratios', 'lesson-balancing-equations');
$$;


-- -----------------------------------------------------------------------------
-- 2. The answers
-- -----------------------------------------------------------------------------

create table public.lesson_answers (
  attempt_id   uuid not null,
  student_id   uuid not null,
  -- 1 to 6: the questions at the end. 7: what they wrote in their own words.
  number       smallint not null check (number between 1 and 7),
  -- Which version was asked (lib/lessons/*/questions.ts).
  question     text not null check (question ~ '^[a-z0-9][a-z0-9.-]{0,59}$'),
  -- Exactly what they gave. Whether it's right is worked out by the app.
  answer       jsonb not null check (jsonb_typeof(answer) = 'object' and octet_length(answer::text) <= 8192),
  answered_at  timestamptz not null default clock_timestamp(),
  primary key (attempt_id, number),
  constraint lesson_answers_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index lesson_answers_attempt_student_idx on public.lesson_answers (attempt_id, student_id);

create trigger lesson_answers_append_only before update or delete on public.lesson_answers
  for each row execute function private.tg_append_only();

alter table public.lesson_answers enable row level security;

create policy lesson_answers_select on public.lesson_answers
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id) or private.is_lab_attempt_teacher(attempt_id));
create policy leave_out_test_student on public.lesson_answers
  as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

revoke all on public.lesson_answers from public, anon, authenticated, service_role;
grant select on public.lesson_answers to authenticated;

-- A lesson is finished by answering its six questions, whichever way it's handed in.
create function private.tg_lesson_hand_in()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.lesson_answers l where l.attempt_id = new.id and l.number <= 6) < 6 then
    raise exception 'mastery_lab: a lesson is finished once its six questions are answered' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger lab_attempts_lesson_hand_in before update of status on public.lab_attempts
  for each row when (new.status = 'handed_in' and new.lab_id like 'lesson-%')
  execute function private.tg_lesson_hand_in();

revoke all on function private.tg_lesson_hand_in() from public, anon, authenticated, service_role;

-- The student's answer to one question. The first answer stays: asked again
-- (a lost reply, a second tab), it gives back the one that's kept.
create function public.answer_lesson_question(p_attempt_id uuid, p_number integer, p_question text, p_answer jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
  v_row public.lesson_answers;
  v_done integer;
begin
  select * into v_attempt from public.lab_attempts a
   where a.id = p_attempt_id and a.student_id = v_uid
   for update;
  if not found then
    perform private.deny();
  end if;
  if v_attempt.lab_id not like 'lesson-%' or p_number is null or p_number not between 1 and 7
     or p_question is null or p_answer is null then
    raise exception 'mastery_lab: invalid lesson answer' using errcode = '22023';
  end if;

  select * into v_row from public.lesson_answers l where l.attempt_id = p_attempt_id and l.number = p_number;
  if not found then
    if v_attempt.assignment_id is not null and not private.is_given(v_attempt.assignment_id, v_uid) then
      raise exception 'mastery_lab: this isn''t assigned to you any more' using errcode = '55000';
    end if;
    if private.row_closed('class', to_jsonb(v_attempt)) then
      raise exception 'mastery_lab: this class is closed' using errcode = '55000';
    end if;
    -- What they write comes after the six, when the attempt is already handed in.
    if v_attempt.status <> (case when p_number = 7 then 'handed_in' else 'in_progress' end)::public.lab_attempt_status then
      raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
    end if;
    select count(*) into v_done from public.lesson_answers l where l.attempt_id = p_attempt_id;
    if p_number <> v_done + 1 then
      raise exception 'mastery_lab: lesson questions are answered in order' using errcode = '22023';
    end if;
    insert into public.lesson_answers (attempt_id, student_id, number, question, answer)
    values (p_attempt_id, v_uid, p_number, p_question, p_answer)
    returning * into v_row;
    if p_number < 6 then
      update public.lab_attempts a set last_saved_at = clock_timestamp() where a.id = p_attempt_id;
    elsif p_number = 6 then
      update public.lab_attempts a set last_saved_at = clock_timestamp(), status = 'handed_in', ended_at = clock_timestamp()
       where a.id = p_attempt_id;
    end if;
  end if;
  return jsonb_build_object('number', v_row.number, 'question', v_row.question, 'answer', v_row.answer);
end;
$$;

revoke all on function public.answer_lesson_question(uuid, integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.answer_lesson_question(uuid, integer, text, jsonb) to authenticated;


-- -----------------------------------------------------------------------------
-- 3. Attempts
-- -----------------------------------------------------------------------------

-- As 20261229120000 (density attempts), and a lesson's answers.
CREATE OR REPLACE FUNCTION private.lab_attempt_payload(p_attempt_id uuid, p_sim boolean, p_unknown boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'attempt_id', a.id,
    'student_id', a.student_id,
    'lab_id', a.lab_id,
    'lab_version', a.lab_version,
    'mode', a.mode,
    'status', a.status,
    'started_at', a.started_at,
    'last_saved_at', a.last_saved_at,
    'ended_at', a.ended_at,
    'revision', a.revision,
    'last_event_seq', a.last_event_seq,
    'trials', a.trials,
    'answers', a.answers,
    'resume_state', a.resume_state,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seq', e.seq, 'at', e.client_at, 'received_at', e.received_at, 'type', e.type, 'detail', e.detail)
             order by e.seq)
      from public.lab_attempt_events e where e.attempt_id = a.id), '[]'::jsonb),
    'sim', case when p_sim then
      case when a.lab_id = 'density' then (
        select jsonb_build_object('start_water_ml', d.start_water_ml, 'samples', d.samples)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('c', s.concentration_m) from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'unknown', case when p_unknown then
      case when a.lab_id = 'density' then (
        select jsonb_build_object('metal', d.metal)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('concentration_m', s.concentration_m, 'seed', s.seed)
        from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'score', (
      select jsonb_build_object('scoring_version', sc.scoring_version, 'total', sc.total, 'areas', sc.areas, 'scored_at', sc.scored_at)
      from public.lab_attempt_scores sc where sc.attempt_id = a.id)
  ) || case when a.lab_id like 'lesson-%' then jsonb_build_object('lesson', jsonb_build_object(
    'draw', (
      select count(*) from public.lab_attempts b
       where b.student_id = a.student_id and b.lab_id = a.lab_id and (b.started_at, b.id) < (a.started_at, a.id)),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('number', l.number, 'question', l.question, 'answer', l.answer, 'at', l.answered_at) order by l.number)
        from public.lesson_answers l where l.attempt_id = a.id), '[]'::jsonb)
  )) else '{}'::jsonb end
  from public.lab_attempts a where a.id = p_attempt_id;
$function$;

-- As 20270802120000 (who gets it), except that a lesson has no unknown to draw.
CREATE OR REPLACE FUNCTION public.start_lab_attempt(p_lab_id text, p_lab_version text, p_mode lab_mode, p_start_new boolean DEFAULT false, p_assignment_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
       and private.open_to(la.id, v_uid, la.opens_at);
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
  elsif p_lab_id not like 'lesson-%' then
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$function$;
