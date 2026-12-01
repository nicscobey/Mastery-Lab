-- =============================================================================
-- Mastery Lab — 15: practice loop, integrity events, timing, fluency, watch list
--
-- Approved change (2026-12-01); full design in docs/practice-integrity-design.md.
--
--   * Practice is a continuous loop: start_attempt deals no cards;
--     next_card deals one at a time (private.deal_card: interleaving, every
--     4th card from a mastered objective, no repeat within 5 cards).
--     A session ends with complete_attempt, or is closed when the student
--     returns after 30 minutes without activity (ended_at = last activity).
--   * Cards can be voided (left the page while a card was on screen); voided
--     cards can't be answered and never count.
--   * practice_events is an append-only activity log.
--   * question_responses.response_ms: server-measured answer time.
--   * Views: student_objective_fluency, student_watch_list,
--     student_speed_flags. watch_dismissals + dismiss_watch.
--
-- Unchanged: the mastery rule, replay, finalization and grading.
-- RPCs: 47 -> 50 (next_card, record_practice_event, dismiss_watch).
-- assignments.questions_per_attempt is kept for history and no longer used.
-- An idle session is closed as status 'completed' with ended_reason
-- 'completed_by_student' (existing values; adding an enum value can't be
-- used in the same transaction); its session_ended event records
-- {"reason": "inactive"}.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------
create type public.practice_event_kind as enum (
  'session_started', 'session_resumed', 'card_dealt', 'answered', 'card_voided',
  'left', 'returned', 'copy_blocked', 'page_modified', 'fullscreen_unavailable', 'session_ended'
);

create type public.card_void_reason as enum ('tab_hidden', 'window_blur', 'fullscreen_exit', 'page_left');

-- -----------------------------------------------------------------------------
-- Existing tables
-- -----------------------------------------------------------------------------

-- A question legitimately returns within one session in the loop.
alter table public.attempt_items drop constraint attempt_items_attempt_question_key;
-- Lets voids and events reference (item, attempt) consistently.
alter table public.attempt_items add constraint attempt_items_id_attempt_key unique (id, attempt_id);
create index attempt_items_assignment_student_issued_idx
  on public.attempt_items (assignment_id, student_id, issued_at desc, position desc);

alter table public.question_responses
  add column response_ms integer check (response_ms is null or response_ms >= 0);

-- Sessions started before this migration used fixed-size batches: their
-- cards have no meaningful "shown at" time, so their response_ms stays null.
do $$
begin
  execute format(
    'create function private.loop_epoch() returns timestamptz language sql immutable set search_path = %L as $f$ select %L::timestamptz $f$',
    '', clock_timestamp());
end;
$$;

-- -----------------------------------------------------------------------------
-- New tables (append-only, RLS, SELECT policies only)
-- -----------------------------------------------------------------------------
create table public.attempt_item_voids (
  attempt_item_id  uuid primary key,
  attempt_id       uuid not null,
  assignment_id    uuid not null,
  class_id         uuid not null,
  student_id       uuid not null,
  reason           public.card_void_reason not null,
  voided_at        timestamptz not null default clock_timestamp(),
  constraint attempt_item_voids_item_fk foreign key (attempt_item_id, attempt_id)
    references public.attempt_items (id, attempt_id) on delete restrict,
  constraint attempt_item_voids_attempt_fk foreign key (attempt_id, assignment_id, student_id)
    references public.practice_attempts (id, assignment_id, student_id) on delete restrict,
  constraint attempt_item_voids_class_fk foreign key (assignment_id, class_id)
    references public.assignments (id, class_id) on delete restrict
);
create index attempt_item_voids_attempt_idx on public.attempt_item_voids (attempt_id);

create table public.practice_events (
  id               bigint generated always as identity primary key,
  attempt_id       uuid not null,
  assignment_id    uuid not null,
  class_id         uuid not null,
  student_id       uuid not null,
  attempt_item_id  uuid,
  kind             public.practice_event_kind not null,
  occurred_at      timestamptz not null default clock_timestamp(),
  detail           jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 1024),
  constraint practice_events_attempt_fk foreign key (attempt_id, assignment_id, student_id)
    references public.practice_attempts (id, assignment_id, student_id) on delete restrict,
  constraint practice_events_class_fk foreign key (assignment_id, class_id)
    references public.assignments (id, class_id) on delete restrict,
  -- MATCH SIMPLE: checked only when attempt_item_id is set.
  constraint practice_events_item_fk foreign key (attempt_item_id, attempt_id)
    references public.attempt_items (id, attempt_id) on delete restrict
);
create index practice_events_attempt_idx on public.practice_events (attempt_id, id);
create index practice_events_watch_idx on public.practice_events (assignment_id, student_id, kind, occurred_at);
create index practice_events_class_idx on public.practice_events (class_id);

create table public.watch_dismissals (
  id             uuid primary key default gen_random_uuid(),
  teacher_id     uuid not null references public.profiles (id) on delete restrict,
  student_id     uuid not null references public.profiles (id) on delete restrict,
  -- Null: the cross-review "consistently fast" flag.
  assignment_id  uuid references public.assignments (id) on delete restrict,
  dismissed_at   timestamptz not null default clock_timestamp()
);
create index watch_dismissals_lookup_idx on public.watch_dismissals (teacher_id, student_id, assignment_id, dismissed_at);

create trigger attempt_item_voids_append_only
  before update or delete on public.attempt_item_voids
  for each row execute function private.tg_append_only();
create trigger practice_events_append_only
  before update or delete on public.practice_events
  for each row execute function private.tg_append_only();
create trigger watch_dismissals_append_only
  before update or delete on public.watch_dismissals
  for each row execute function private.tg_append_only();

alter table public.attempt_item_voids enable row level security;
alter table public.practice_events enable row level security;
alter table public.watch_dismissals enable row level security;

create policy attempt_item_voids_select on public.attempt_item_voids
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));
create policy practice_events_select on public.practice_events
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));
create policy watch_dismissals_select on public.watch_dismissals
  for select to authenticated
  using (teacher_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Internal helpers
-- -----------------------------------------------------------------------------

-- The session's open card: dealt, not answered, not voided (lowest position;
-- sessions from before this migration may hold several pre-issued cards).
create function private.current_card(p_attempt_id uuid)
returns uuid
language sql
volatile
set search_path = ''
as $$
  select ai.id
  from public.attempt_items ai
  where ai.attempt_id = p_attempt_id
    and not exists (select 1 from public.question_responses qr where qr.attempt_item_id = ai.id)
    and not exists (select 1 from public.attempt_item_voids v where v.attempt_item_id = ai.id)
  order by ai.position
  limit 1;
$$;

-- Latest of: session start, card dealt, answer, logged event.
create function private.last_activity(p_attempt_id uuid)
returns timestamptz
language sql
volatile
set search_path = ''
as $$
  select greatest(
           pa.started_at,
           (select max(ai.issued_at) from public.attempt_items ai where ai.attempt_id = pa.id),
           (select max(qr.answered_at) from public.question_responses qr where qr.attempt_id = pa.id),
           (select max(e.occurred_at) from public.practice_events e where e.attempt_id = pa.id))
  from public.practice_attempts pa
  where pa.id = p_attempt_id;
$$;

create function private.log_practice_event(
  p_attempt_id uuid,
  p_item uuid,
  p_kind public.practice_event_kind,
  p_detail jsonb default '{}'::jsonb,
  p_at timestamptz default null
)
returns void
language sql
volatile
set search_path = ''
as $$
  insert into public.practice_events (attempt_id, assignment_id, class_id, student_id, attempt_item_id, kind, detail, occurred_at)
  select pa.id, pa.assignment_id, pa.class_id, pa.student_id, p_item, p_kind,
         coalesce(p_detail, '{}'::jsonb), coalesce(p_at, clock_timestamp())
  from public.practice_attempts pa
  where pa.id = p_attempt_id;
$$;

-- A dealt card's content for the student (never the answer).
create function private.card_payload(p_item_id uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'item_id', ai.id,
    'position', ai.position,
    'objective_id', ai.objective_id,
    'dealt_at', ai.issued_at,
    'prompt', q.prompt,
    'choices', (
      select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body)
                       order by array_position(ai.choice_order, ch.id))
      from public.question_choices ch where ch.question_id = ai.question_id))
  from public.attempt_items ai
  join public.questions q on q.id = ai.question_id
  where ai.id = p_item_id;
$$;

-- Deals one card (design §4.1). Caller holds L1 sh, L3 sh and L5.
create function private.deal_card(p_attempt_id uuid, p_assignment_id uuid, p_student_id uuid)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_dealt     int;
  v_objective uuid;
  v_question  uuid;
  v_shuffle   boolean;
  v_item      uuid;
  v_try       int := 0;
begin
  select count(*) into v_dealt from public.attempt_items ai where ai.attempt_id = p_attempt_id;

  loop
    v_try := v_try + 1;

    -- 1. Objective: every 4th card from a mastered objective (when there are
    --    both kinds); otherwise unmastered. Least recently dealt in this
    --    session first, then review order.
    with obj as (
      select ao.objective_id, ao.position,
             coalesce(om.is_mastered, false) as mastered,
             (select max(ai.position) from public.attempt_items ai
               where ai.attempt_id = p_attempt_id and ai.objective_id = ao.objective_id) as last_pos
      from public.assignment_objectives ao
      left join public.objective_mastery om
        on om.assignment_id = ao.assignment_id and om.student_id = p_student_id
       and om.objective_id = ao.objective_id
      where ao.assignment_id = p_assignment_id
    ), g as (
      select bool_or(o.mastered) as any_m, bool_or(not o.mastered) as any_u from obj o
    )
    select o.objective_id into v_objective
    from obj o cross join g
    where o.mastered = case when g.any_m and g.any_u then (v_dealt + 1) % 4 = 0 else g.any_m end
    order by o.last_pos nulls first, o.position
    limit 1;
    if v_objective is null then
      return null;
    end if;

    -- 2-3. Question: spacing (not among the last 5 cards) first, then the
    --      Revision 11 tiers: pending from an earlier session, never answered
    --      (random), last wrong (oldest first), last right (oldest first);
    --      answered questions only once none is left unanswered.
    with recent as (
      select ai.question_id
      from public.attempt_items ai
      where ai.assignment_id = p_assignment_id and ai.student_id = p_student_id
      order by ai.issued_at desc, ai.position desc
      limit 5
    ), cand as (
      select q.id,
             (lr.question_id is null) as never_answered,
             coalesce(li.pending, false) as pending,
             lr.response_seq as last_seq,
             lr.is_correct as last_correct,
             exists (select 1 from recent r where r.question_id = q.id) as is_recent
      from public.questions q
      left join lateral (
        select qr.question_id, qr.response_seq, qr.is_correct
        from public.question_responses qr
        where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id and qr.question_id = q.id
        order by qr.response_seq desc
        limit 1
      ) lr on true
      left join lateral (
        select not exists (select 1 from public.question_responses r2 where r2.attempt_item_id = ai.id) as pending
        from public.attempt_items ai
        where ai.assignment_id = p_assignment_id and ai.student_id = p_student_id
          and ai.question_id = q.id and ai.attempt_id <> p_attempt_id
        order by ai.issued_at desc, ai.id desc
        limit 1
      ) li on true
      where q.objective_id = v_objective and q.status = 'active'
    ), f as (
      select bool_or(c.never_answered) as has_unanswered from cand c
    )
    select c.id into v_question
    from cand c cross join f
    order by c.is_recent,
             (f.has_unanswered and not (c.never_answered or c.pending)),
             case when c.pending then 0 when c.never_answered then 1 when not c.last_correct then 2 else 3 end,
             case when c.never_answered and not c.pending then random() end,
             c.last_seq nulls first,
             c.id
    limit 1;
    if v_question is null then
      return null;
    end if;

    -- 4. L7: lock the question and re-check it's still active.
    select q.shuffle_choices into v_shuffle
    from public.questions q
    where q.id = v_question and q.status = 'active'
    for no key update;
    exit when found;
    if v_try >= 5 then
      raise exception 'mastery_lab: could not deal a card (pool changed concurrently); try again' using errcode = '40001';
    end if;
  end loop;

  update public.questions q
     set first_issued_at = clock_timestamp()
   where q.id = v_question and q.first_issued_at is null;

  insert into public.attempt_items (
    attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order)
  values (
    p_attempt_id, p_student_id, p_assignment_id, v_objective, v_question,
    coalesce((select max(ai.position) from public.attempt_items ai where ai.attempt_id = p_attempt_id), 0) + 1,
    (select array_agg(ch.id order by case when v_shuffle then random() end, ch.position)
       from public.question_choices ch where ch.question_id = v_question))
  returning id into v_item;
  return v_item;
end;
$$;

drop function private.issue_questions(uuid, uuid, uuid, integer);

-- Session payload: answered cards (with feedback), voided cards (no content)
-- and, while practice is open, the current card (content, no answer).
-- Undealt cards don't exist in the loop.
create or replace function private.attempt_payload(p_attempt_id uuid, p_full boolean)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  with cur as (
    select case when p_full then private.current_card(p_attempt_id) end as item_id
  )
  select jsonb_build_object(
    'attempt_id', pa.id,
    'assignment_id', pa.assignment_id,
    'status', pa.status,
    'ended_reason', pa.ended_reason,
    'started_at', pa.started_at,
    'ended_at', pa.ended_at,
    'last_activity_at', private.last_activity(pa.id),
    'read_only', not p_full,
    'answered_count', (select count(*) from public.question_responses qr where qr.attempt_id = pa.id),
    'correct_count', (select count(*) from public.question_responses qr where qr.attempt_id = pa.id and qr.is_correct),
    'voided_count', (select count(*) from public.attempt_item_voids v where v.attempt_id = pa.id),
    'unanswered_count', (
      select count(*) from public.attempt_items ai
      where ai.attempt_id = pa.id
        and not exists (select 1 from public.question_responses qr where qr.attempt_item_id = ai.id)
        and not exists (select 1 from public.attempt_item_voids v where v.attempt_item_id = ai.id)),
    'current_item_id', (select item_id from cur),
    'items', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'item_id', ai.id,
                 'position', ai.position,
                 'objective_id', ai.objective_id,
                 'dealt_at', ai.issued_at,
                 'answered', qr.id is not null,
                 'voided', v.attempt_item_id is not null)
               || case when v.attempt_item_id is not null
                       then jsonb_build_object('void_reason', v.reason, 'voided_at', v.voided_at)
                       else jsonb_build_object(
                              'prompt', q.prompt,
                              'choices', (
                                select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body)
                                                 order by array_position(ai.choice_order, ch.id))
                                from public.question_choices ch where ch.question_id = ai.question_id))
                  end
               -- Feedback (correct answer, explanation) only for answered cards.
               || case when qr.id is not null then jsonb_build_object(
                    'selected_choice_id', qr.selected_choice_id,
                    'is_correct', qr.is_correct,
                    'correct_choice_id', k.correct_choice_id,
                    'explanation', k.explanation,
                    'answered_at', qr.answered_at,
                    'response_ms', qr.response_ms)
                  else '{}'::jsonb end
               order by ai.position)
      from public.attempt_items ai
      join public.questions q on q.id = ai.question_id
      left join public.question_responses qr on qr.attempt_item_id = ai.id
      left join public.attempt_item_voids v on v.attempt_item_id = ai.id
      left join public.question_answer_keys k on k.question_id = ai.question_id and qr.id is not null
      where ai.attempt_id = pa.id
        and (qr.id is not null or v.attempt_item_id is not null or ai.id = (select item_id from cur))
    ), '[]'::jsonb)
  )
  from public.practice_attempts pa
  where pa.id = p_attempt_id;
$$;

-- Ending sessions on archive or removal also logs session_ended.
create or replace function private.abandon_attempts(
  p_assignment_id uuid,
  p_student_id uuid,
  p_reason public.attempt_end_reason
)
returns void
language sql
volatile
set search_path = ''
as $$
  with ended as (
    update public.practice_attempts pa
       set status = 'abandoned', ended_reason = p_reason, ended_at = clock_timestamp()
     where pa.assignment_id = p_assignment_id
       and pa.student_id = p_student_id
       and pa.status = 'in_progress'
    returning pa.id, pa.assignment_id, pa.class_id, pa.student_id
  )
  insert into public.practice_events (attempt_id, assignment_id, class_id, student_id, kind, detail)
  select e.id, e.assignment_id, e.class_id, e.student_id, 'session_ended', jsonb_build_object('reason', p_reason)
  from ended e;
$$;

-- -----------------------------------------------------------------------------
-- Public RPCs (re-created or new)
-- -----------------------------------------------------------------------------

-- Returns the open session (closing it first if idle for 30 minutes), or
-- starts one. Deals no cards: use next_card.
create or replace function public.start_attempt(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_a record;
  v_attempt uuid;
  v_last timestamptz;
begin
  select a.id, a.class_id, a.mode into v_a
  from public.assignments a
  where a.id = p_assignment_id
    and exists (select 1 from public.class_enrollments e
                where e.class_id = a.class_id and e.student_id = v_uid and e.status = 'active');
  if v_a.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_a.class_id for share;                             -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for share;                      -- L3 sh
  perform private.lock_student(p_assignment_id, v_uid);                                            -- L5

  if not private.practice_available(p_assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;

  select pa.id into v_attempt
  from public.practice_attempts pa
  where pa.assignment_id = p_assignment_id and pa.student_id = v_uid and pa.status = 'in_progress';
  if v_attempt is not null then
    v_last := private.last_activity(v_attempt);
    if v_last < clock_timestamp() - interval '30 minutes' then
      -- Idle: the session ended when the student left.
      update public.practice_attempts pa
         set status = 'completed', ended_reason = 'completed_by_student', ended_at = v_last
       where pa.id = v_attempt;
      perform private.log_practice_event(v_attempt, null, 'session_ended',
                                         jsonb_build_object('reason', 'inactive'), v_last);
      v_attempt := null;
    else
      perform private.log_practice_event(v_attempt, null, 'session_resumed');
      return private.attempt_payload(v_attempt, true);
    end if;
  end if;

  -- Every session has a progress row.
  insert into public.assignment_progress (assignment_id, student_id, class_id, assignment_mode, effective_due_at,
                                          last_activity_at)
  values (p_assignment_id, v_uid, v_a.class_id, v_a.mode,
          private.effective_due_at(p_assignment_id, v_uid), clock_timestamp())
  on conflict (assignment_id, student_id) do update set last_activity_at = excluded.last_activity_at;

  insert into public.practice_attempts (assignment_id, class_id, student_id)
  values (p_assignment_id, v_a.class_id, v_uid)
  returning id into v_attempt;
  perform private.log_practice_event(v_attempt, null, 'session_started');
  return private.attempt_payload(v_attempt, true);
end;
$$;

-- The current card, or a newly dealt one. {"session_ended": true} if the
-- session sat idle for 30 minutes (the student should start a new one).
create function public.next_card(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
  v_last timestamptz;
  v_item uuid;
begin
  select pa.id, pa.assignment_id, pa.class_id, pa.status into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  if not private.practice_available(v_attempt.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  select pa.status into v_attempt.status from public.practice_attempts pa where pa.id = p_attempt_id;
  if v_attempt.status <> 'in_progress' then
    raise exception 'mastery_lab: this attempt has ended' using errcode = '22023';
  end if;

  v_last := private.last_activity(p_attempt_id);
  if v_last < clock_timestamp() - interval '30 minutes' then
    update public.practice_attempts pa
       set status = 'completed', ended_reason = 'completed_by_student', ended_at = v_last
     where pa.id = p_attempt_id;
    perform private.log_practice_event(p_attempt_id, null, 'session_ended',
                                       jsonb_build_object('reason', 'inactive'), v_last);
    return jsonb_build_object('session_ended', true);
  end if;

  v_item := private.current_card(p_attempt_id);
  if v_item is null then
    v_item := private.deal_card(p_attempt_id, v_attempt.assignment_id, v_uid);
    if v_item is null then
      raise exception 'mastery_lab: there are no questions to practice' using errcode = '22023';
    end if;
    perform private.log_practice_event(p_attempt_id, v_item, 'card_dealt');
  end if;
  return private.card_payload(v_item);
end;
$$;

-- Grades one answer server-side; immediate feedback plus timing.
create or replace function public.submit_response(p_attempt_item_id uuid, p_choice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_item record;
  v_class uuid;
  v_prev_seq int;
  v_prev_at timestamptz;
  v_now timestamptz;
  v_correct_choice uuid;
  v_explanation text;
  v_response bigint;
  v_seq int;
  v_at timestamptz;
  v_is_correct boolean;
  v_ms int;
begin
  select ai.* into v_item from public.attempt_items ai where ai.id = p_attempt_item_id and ai.student_id = v_uid;
  if v_item.id is null then
    perform private.deny();
  end if;
  select a.class_id into v_class from public.assignments a where a.id = v_item.assignment_id;

  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = v_item.assignment_id for share;                 -- L3 sh
  perform private.lock_student(v_item.assignment_id, v_uid);                                       -- L5

  if not private.practice_available(v_item.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  if not exists (select 1 from public.practice_attempts pa
                 where pa.id = v_item.attempt_id and pa.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has ended' using errcode = '22023';
  end if;
  if exists (select 1 from public.question_responses qr where qr.attempt_item_id = p_attempt_item_id) then
    raise exception 'mastery_lab: this question has already been answered' using errcode = '22023';
  end if;
  if exists (select 1 from public.attempt_item_voids v where v.attempt_item_id = p_attempt_item_id) then
    raise exception 'mastery_lab: this card was voided because you left the review' using errcode = '22023';
  end if;
  if not exists (select 1 from public.question_choices ch
                 where ch.question_id = v_item.question_id and ch.id = p_choice_id) then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  end if;

  -- Revision 11 ordering: response_seq = previous + 1, and answered_at never
  -- goes backwards (greatest of the current clock and the previous response).
  select qr.response_seq, qr.answered_at into v_prev_seq, v_prev_at
  from public.question_responses qr
  where qr.assignment_id = v_item.assignment_id and qr.student_id = v_uid
  order by qr.response_seq desc
  limit 1;
  v_now := clock_timestamp();
  v_seq := coalesce(v_prev_seq, 0) + 1;
  v_at := greatest(v_now, coalesce(v_prev_at, v_now));
  -- Server-measured time since the card was dealt (null for sessions that
  -- started before the loop existed).
  v_ms := case when (select pa.started_at from public.practice_attempts pa where pa.id = v_item.attempt_id)
                    >= private.loop_epoch()
               then greatest(0, round(extract(epoch from (v_now - v_item.issued_at)) * 1000))::int end;

  select k.correct_choice_id, k.explanation into v_correct_choice, v_explanation
  from public.question_answer_keys k where k.question_id = v_item.question_id;
  v_is_correct := (p_choice_id = v_correct_choice);

  insert into public.question_responses (
    attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id,
    selected_choice_id, is_correct, answered_at, response_seq, response_ms)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms)
  returning id into v_response;

  perform private.recompute_progress(v_item.assignment_id, v_uid, v_response);
  perform private.log_practice_event(v_item.attempt_id, p_attempt_item_id, 'answered',
                                     jsonb_build_object('is_correct', v_is_correct, 'response_ms', v_ms));

  return jsonb_build_object(
    'response_id', v_response,
    'is_correct', v_is_correct,
    'correct_choice_id', v_correct_choice,
    'explanation', v_explanation,
    'response_ms', v_ms,
    'previous_response_ms', (
      select qr.response_ms from public.question_responses qr
      where qr.assignment_id = v_item.assignment_id and qr.student_id = v_uid
        and qr.question_id = v_item.question_id and qr.id <> v_response and qr.response_ms is not null
      order by qr.response_seq desc
      limit 1),
    'objective', (
      select jsonb_build_object(
        'objective_id', om.objective_id,
        'distinct_answered', om.distinct_answered,
        'window_correct', om.window_correct,
        'recent5_correct', om.recent5_correct,
        'is_mastered', om.is_mastered)
      from public.objective_mastery om
      where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
        and om.objective_id = v_item.objective_id),
    'current_pct', (select p.current_pct from public.assignment_progress p
                    where p.assignment_id = v_item.assignment_id and p.student_id = v_uid),
    'best_pct_before_due', (select p.best_pct_before_due from public.assignment_progress p
                            where p.assignment_id = v_item.assignment_id and p.student_id = v_uid));
end;
$$;

create or replace function public.complete_attempt(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
begin
  select pa.id, pa.assignment_id, pa.class_id into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  if not private.practice_available(v_attempt.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  update public.practice_attempts pa
     set status = 'completed', ended_reason = 'completed_by_student', ended_at = clock_timestamp()
   where pa.id = p_attempt_id and pa.status = 'in_progress';
  if not found then
    raise exception 'mastery_lab: this attempt has already ended' using errcode = '22023';
  end if;
  perform private.log_practice_event(p_attempt_id, null, 'session_ended', jsonb_build_object('reason', 'ended_by_student'));
end;
$$;

-- Browser-reported events. 'left' naming the current card voids it.
create function public.record_practice_event(
  p_attempt_id uuid,
  p_kind text,
  p_attempt_item_id uuid,
  p_detail jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
  v_kind public.practice_event_kind;
  v_detail jsonb := coalesce(p_detail, '{}'::jsonb);
  v_reason public.card_void_reason;
  v_voided boolean := false;
  v_count int;
begin
  select pa.id, pa.assignment_id, pa.class_id, pa.status into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;
  if p_kind is null or p_kind not in ('left', 'returned', 'copy_blocked', 'page_modified', 'fullscreen_unavailable') then
    raise exception 'mastery_lab: unknown event kind' using errcode = '22023';
  end if;
  v_kind := p_kind::public.practice_event_kind;
  if jsonb_typeof(v_detail) <> 'object' or octet_length(v_detail::text) > 900 then
    v_detail := jsonb_build_object('truncated', true);
  end if;
  if p_attempt_item_id is not null
     and not exists (select 1 from public.attempt_items ai
                     where ai.id = p_attempt_item_id and ai.attempt_id = p_attempt_id) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  -- Ended sessions (e.g. a late 'left' from closing the tab) are ignored.
  if not exists (select 1 from public.practice_attempts pa where pa.id = p_attempt_id and pa.status = 'in_progress') then
    return jsonb_build_object('voided', false, 'ignored', true);
  end if;

  select count(*) into v_count
  from public.practice_events e
  where e.attempt_id = p_attempt_id
    and e.kind in ('left', 'returned', 'copy_blocked', 'page_modified', 'fullscreen_unavailable');
  if v_count >= 500 then
    return jsonb_build_object('voided', false, 'capped', true);
  end if;

  if v_kind = 'left' and p_attempt_item_id is not null
     and p_attempt_item_id = private.current_card(p_attempt_id) then
    v_reason := case when v_detail->>'reason' in ('tab_hidden', 'window_blur', 'fullscreen_exit', 'page_left')
                     then (v_detail->>'reason')::public.card_void_reason else 'page_left' end;
    insert into public.attempt_item_voids (attempt_item_id, attempt_id, assignment_id, class_id, student_id, reason)
    values (p_attempt_item_id, p_attempt_id, v_attempt.assignment_id, v_attempt.class_id, v_uid, v_reason);
    perform private.log_practice_event(p_attempt_id, p_attempt_item_id, 'card_voided',
                                       jsonb_build_object('reason', v_reason));
    v_voided := true;
  end if;

  perform private.log_practice_event(
    p_attempt_id, p_attempt_item_id, v_kind,
    case when v_kind = 'left' then v_detail || jsonb_build_object('during_card', v_voided) else v_detail end);
  return jsonb_build_object('voided', v_voided);
end;
$$;

create function public.dismiss_watch(p_student_id uuid, p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_assignment_id is not null then
    if not exists (
      select 1 from public.assignments a
      join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
      where a.id = p_assignment_id and a.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif not exists (
    select 1 from public.classes c
    join public.class_enrollments e on e.class_id = c.id and e.student_id = p_student_id
    where c.teacher_id = v_uid
  ) then
    perform private.deny();
  end if;
  insert into public.watch_dismissals (teacher_id, student_id, assignment_id)
  values (v_uid, p_student_id, p_assignment_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Views (security_invoker: RLS on the underlying tables applies)
-- -----------------------------------------------------------------------------

-- Fluent (design §4.3): mastered + at least 3 qualifying repeats, i.e.
-- correct answers no more than 10% slower than the previous correct answer
-- to the same question in the same assignment (both timed).
create view public.student_objective_fluency
with (security_invoker = true) as
with correct as (
  select qr.assignment_id, qr.student_id, qr.objective_id, qr.response_ms,
         lag(qr.response_ms) over (
           partition by qr.assignment_id, qr.student_id, qr.question_id order by qr.response_seq
         ) as previous_ms
  from public.question_responses qr
  where qr.is_correct
), repeats as (
  select c.assignment_id, c.student_id, c.objective_id,
         count(*) filter (where c.response_ms is not null and c.previous_ms is not null
                            and c.response_ms <= 1.10 * c.previous_ms) as qualifying_repeats
  from correct c
  group by c.assignment_id, c.student_id, c.objective_id
)
select om.assignment_id,
       om.student_id,
       om.objective_id,
       om.is_mastered,
       coalesce(r.qualifying_repeats, 0)::int as qualifying_repeats,
       (om.is_mastered and coalesce(r.qualifying_repeats, 0) >= 3) as is_fluent
from public.objective_mastery om
left join repeats r
  on r.assignment_id = om.assignment_id and r.student_id = om.student_id and r.objective_id = om.objective_id;

-- Per (assignment, student): integrity events since the teacher's last
-- dismissal. Teachers only.
create view public.student_watch_list
with (security_invoker = true) as
select a.id as assignment_id,
       a.class_id,
       a.teacher_id,
       e.student_id,
       count(*) filter (where e.kind = 'card_voided')::int as voided_cards,
       count(*) filter (where e.kind = 'copy_blocked')::int as copy_attempts,
       count(*) filter (where e.kind = 'page_modified')::int as page_modifications,
       max(e.occurred_at) as latest_event_at
from public.practice_events e
join public.assignments a on a.id = e.assignment_id
where e.kind in ('card_voided', 'copy_blocked', 'page_modified')
  and private.is_class_teacher(a.class_id)
  and e.occurred_at > coalesce((
        select max(d.dismissed_at) from public.watch_dismissals d
        where d.teacher_id = a.teacher_id and d.student_id = e.student_id and d.assignment_id = a.id),
        '-infinity'::timestamptz)
group by a.id, a.class_id, a.teacher_id, e.student_id;

-- Teacher-wide "consistently fast" flag (design §4.4).
create view public.student_speed_flags
with (security_invoker = true) as
with timed as (
  select qr.id, qr.assignment_id, qr.student_id, qr.question_id, qr.response_ms, qr.answered_at
  from public.question_responses qr
  where qr.is_correct and qr.response_ms is not null
), rated as (
  select t.student_id, t.assignment_id, t.answered_at,
         t.response_ms::numeric / nullif(o.median_ms, 0) as ratio,
         o.others
  from timed t
  cross join lateral (
    select percentile_cont(0.5) within group (order by x.response_ms) as median_ms,
           count(distinct x.student_id) as others
    from timed x
    where x.question_id = t.question_id and x.student_id <> t.student_id
  ) o
)
select r.student_id,
       count(*)::int as answers,
       count(distinct r.assignment_id)::int as assignments,
       round(percentile_cont(0.5) within group (order by r.ratio)::numeric, 3) as median_ratio
from rated r
where r.others >= 5
  and r.ratio is not null
  and (select private.is_teacher())
  and r.answered_at > coalesce((
        select max(d.dismissed_at) from public.watch_dismissals d
        where d.teacher_id = (select auth.uid()) and d.student_id = r.student_id and d.assignment_id is null),
        '-infinity'::timestamptz)
group by r.student_id
having count(*) >= 20
   and count(distinct r.assignment_id) >= 2
   and percentile_cont(0.5) within group (order by r.ratio) <= 0.33;

-- -----------------------------------------------------------------------------
-- Privileges (design §8)
-- -----------------------------------------------------------------------------
revoke all on public.attempt_item_voids, public.practice_events, public.watch_dismissals
  from anon, authenticated, service_role;
revoke all on public.student_objective_fluency, public.student_watch_list, public.student_speed_flags
  from anon, authenticated, service_role;
grant select on public.attempt_item_voids, public.practice_events, public.watch_dismissals to authenticated;
grant select on public.student_objective_fluency, public.student_watch_list, public.student_speed_flags to authenticated;

revoke all on function
  public.next_card(uuid),
  public.record_practice_event(uuid, text, uuid, jsonb),
  public.dismiss_watch(uuid, uuid),
  public.start_attempt(uuid),
  public.submit_response(uuid, uuid),
  public.complete_attempt(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.next_card(uuid),
  public.record_practice_event(uuid, text, uuid, jsonb),
  public.dismiss_watch(uuid, uuid),
  public.start_attempt(uuid),
  public.submit_response(uuid, uuid),
  public.complete_attempt(uuid)
to authenticated;

revoke all on function
  private.loop_epoch(),
  private.current_card(uuid),
  private.last_activity(uuid),
  private.log_practice_event(uuid, uuid, public.practice_event_kind, jsonb, timestamptz),
  private.card_payload(uuid),
  private.deal_card(uuid, uuid, uuid),
  private.attempt_payload(uuid, boolean),
  private.abandon_attempts(uuid, uuid, public.attempt_end_reason)
from public, anon, authenticated, service_role;
