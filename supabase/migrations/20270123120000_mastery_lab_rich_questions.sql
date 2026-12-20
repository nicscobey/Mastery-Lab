-- R1b: rich text everywhere teachers write for students
-- (docs/resources-design.md §1a; docs/review/rich-text-everywhere.md).
--
-- Question text, choices and explanations, and unit-video question text,
-- choices and feedback, get an optional rich-text column beside their plain
-- one. The plain column stays the source for pictures ([[picture:<id>]]
-- lines), the freeze rule, the import duplicate check, exports and anything
-- that wants words only, and is always saved with the rich one. Nothing
-- stored is rewritten: a null rich column means "show the plain text as it
-- always was". Answer checking and scores never read either.
--
-- Can go live before the code: every new column is nullable and unread by
-- the code that's live today, and every replaced function returns what it
-- did before plus new keys.

alter table public.questions
  add column prompt_html text check (prompt_html is null or char_length(prompt_html) <= 50000);
alter table public.question_choices
  add column body_html text check (body_html is null or char_length(body_html) <= 5000);
alter table public.question_answer_keys
  add column explanation_html text check (explanation_html is null or char_length(explanation_html) <= 50000);
alter table public.video_questions
  add column prompt_html text check (prompt_html is null or char_length(prompt_html) <= 50000),
  add column feedback_html text check (feedback_html is null or char_length(feedback_html) <= 20000);
alter table public.video_question_choices
  add column body_html text check (body_html is null or char_length(body_html) <= 5000);
alter table public.grade_overrides
  add column student_explanation_html text
    check (student_explanation_html is null or char_length(student_explanation_html) <= 5000);

-- ---------------------------------------------------------------------------
-- The freeze rule covers the rich question text too (choices and keys are
-- frozen whole already, by tg_question_children_frozen).

create or replace function private.tg_questions_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_issued_at is not null then
    if new.first_issued_at is distinct from old.first_issued_at then
      raise exception 'mastery_lab: first_issued_at cannot change once set' using errcode = '55000';
    end if;
    if new.prompt is distinct from old.prompt
       or new.prompt_html is distinct from old.prompt_html
       or new.objective_id is distinct from old.objective_id
       or new.revised_from_id is distinct from old.revised_from_id
       or new.shuffle_choices is distinct from old.shuffle_choices
       or new.answer_type is distinct from old.answer_type then
      raise exception 'mastery_lab: question % has been issued and is frozen', old.id using errcode = '55000';
    end if;
  elsif new.first_issued_at is not null and new.status <> 'active' then
    raise exception 'mastery_lab: only active questions can be issued' using errcode = '23514';
  end if;

  if new.status is distinct from old.status or new.objective_id is distinct from old.objective_id then
    perform 1 from public.learning_objectives lo
    where lo.id in (old.objective_id, new.objective_id)
    order by lo.id
    for no key update;
  end if;
  return new;
end;
$$;


-- ---------------------------------------------------------------------------
-- Saving the rich versions. The app saves the question as before (plain text
-- with picture lines, through create_/update_question and friends), then the
-- rich text with this, in the same save. Choices go by position. The owner
-- only; once a question has been issued the freeze triggers refuse it, as
-- for the plain text. The app sanitizes for the level; every page sanitizes
-- again when it shows it.

create or replace function public.set_question_rich_text(
  p_question_id uuid,
  p_prompt_html text,
  p_explanation_html text,
  p_choices_html text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_q   public.questions;
  v_n   int;
begin
  select * into v_q from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  if v_q.prompt_html is distinct from nullif(p_prompt_html, '') then
    update public.questions q set prompt_html = nullif(p_prompt_html, '') where q.id = v_q.id;
  end if;
  if p_choices_html is not null then
    select count(*) into v_n from public.question_choices c where c.question_id = v_q.id;
    if cardinality(p_choices_html) <> v_n then
      raise exception 'mastery_lab: the choices changed while saving. Save again' using errcode = '22023';
    end if;
    update public.question_choices c
       set body_html = nullif(p_choices_html[c.position], '')
     where c.question_id = v_q.id
       and c.body_html is distinct from nullif(p_choices_html[c.position], '');
  end if;
  update public.question_answer_keys k
     set explanation_html = nullif(p_explanation_html, '')
   where k.question_id = v_q.id
     and k.explanation_html is distinct from nullif(p_explanation_html, '');
end;
$$;
revoke all on function public.set_question_rich_text(uuid, text, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.set_question_rich_text(uuid, text, text, text[]) to authenticated;

create or replace function public.set_video_question_rich_text(
  p_question_id uuid,
  p_prompt_html text,
  p_feedback_html text,
  p_choices_html text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_q   public.video_questions;
  v_n   int;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_video(v_q.video_id, v_uid);
  update public.video_questions q
     set prompt_html = nullif(p_prompt_html, ''), feedback_html = nullif(p_feedback_html, '')
   where q.id = v_q.id;
  if p_choices_html is not null then
    select count(*) into v_n from public.video_question_choices c where c.question_id = v_q.id;
    if cardinality(p_choices_html) <> v_n then
      raise exception 'mastery_lab: the choices changed while saving. Save again' using errcode = '22023';
    end if;
    update public.video_question_choices c
       set body_html = nullif(p_choices_html[c.position], '')
     where c.question_id = v_q.id;
  end if;
end;
$$;
revoke all on function public.set_video_question_rich_text(uuid, text, text, text[]) from public, anon, authenticated, service_role;
grant execute on function public.set_video_question_rich_text(uuid, text, text, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Copies keep their formatting. Every copy of a bank or test question
-- (copy a skill, duplicate a question or an assessment, copy a course) is
-- marked copied_from_id or revised_from_id; these fill in the rich text from
-- the source when the plain text is the same, so a copy that was changed on
-- the way never shows the source's words.

create or replace function private.tg_question_rich_from_source()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_src uuid;
begin
  if TG_TABLE_NAME = 'questions' then
    if new.prompt_html is null and coalesce(new.copied_from_id, new.revised_from_id) is not null then
      select q.prompt_html into new.prompt_html
        from public.questions q
       where q.id = coalesce(new.copied_from_id, new.revised_from_id) and q.prompt = new.prompt;
    end if;
    return new;
  end if;
  select coalesce(q.copied_from_id, q.revised_from_id) into v_src from public.questions q where q.id = new.question_id;
  if v_src is null then
    return new;
  end if;
  if TG_TABLE_NAME = 'question_choices' then
    if new.body_html is null then
      select c.body_html into new.body_html
        from public.question_choices c
       where c.question_id = v_src and c.position = new.position and c.body = new.body;
    end if;
  elsif new.explanation_html is null then
    select k.explanation_html into new.explanation_html
      from public.question_answer_keys k
     where k.question_id = v_src and k.explanation is not distinct from new.explanation;
  end if;
  return new;
end;
$$;
revoke all on function private.tg_question_rich_from_source() from public, anon, authenticated, service_role;

create trigger questions_rich_from_source
  before insert on public.questions
  for each row execute function private.tg_question_rich_from_source();
create trigger question_choices_rich_from_source
  before insert on public.question_choices
  for each row execute function private.tg_question_rich_from_source();
create trigger question_answer_keys_rich_from_source
  before insert on public.question_answer_keys
  for each row execute function private.tg_question_rich_from_source();

-- ---------------------------------------------------------------------------
-- What students (and teachers' previews) are sent: the rich versions beside
-- the plain ones, under the same rules (explanations only once answered,
-- feedback only after a wrong try).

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
                              'prompt', q.prompt, 'prompt_html', q.prompt_html,
                              'answer_type', q.answer_type,
                              'asks_unit', exists (select 1 from public.question_number_rules r
                                                    where r.question_id = q.id and r.unit is not null),
                              'choices', (
                                select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html)
                                                 order by array_position(ai.choice_order, ch.id))
                                from public.question_choices ch where ch.question_id = ai.question_id))
                  end
               -- Feedback (correct answer, explanation) only for answered cards.
               || case when qr.id is not null then jsonb_build_object(
                    'selected_choice_id', qr.selected_choice_id,
                    'typed_answer', qr.typed_answer,
                    'typed_unit', qr.typed_unit,
                    'off_part', qr.off_part,
                    'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
                    'is_correct', qr.is_correct,
                    'correct_choice_id', k.correct_choice_id,
                    'explanation', k.explanation, 'explanation_html', k.explanation_html,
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

create or replace function private.card_payload(p_item_id uuid)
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
    'prompt', q.prompt, 'prompt_html', q.prompt_html,
    'answer_type', q.answer_type,
    'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
    'choices', (
      select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html)
                       order by array_position(ai.choice_order, ch.id))
      from public.question_choices ch where ch.question_id = ai.question_id))
  from public.attempt_items ai
  join public.questions q on q.id = ai.question_id
  where ai.id = p_item_id;
$$;

create or replace function private.assessment_paper(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'position', i.position,
           'question_id', i.question_id,
           'prompt', q.prompt, 'prompt_html', q.prompt_html,
           'points', i.points,
           'answer_type', q.answer_type,
           'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
           'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                  from unnest(i.choice_order) with ordinality o(choice_id, n)
                                  join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
           'choice_id', an.choice_id,
           'typed_answer', an.typed_answer,
           'typed_unit', an.typed_unit,
           'flagged', coalesce(an.flagged, false))
           order by i.position), '[]'::jsonb)
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
   where i.attempt_id = p_attempt_id;
$$;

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
               'prompt', q.prompt, 'prompt_html', q.prompt_html,
               'points', i.points,
               'answer_type', q.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                      from unnest(i.choice_order) with ordinality o(choice_id, n)
                                      join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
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

create or replace function private.video_question_for_student(
  p_q public.video_questions, p_video public.videos, p_assignment_id uuid, p_student_id uuid, p_allowed integer, p_finished boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with key as (
    select k.correct_choice_id from public.video_question_keys k where k.question_id = (p_q).id
  ), tries as (
    -- Right or not by the answer key as it is now.
    select a.try_number, a.choice_id, a.text_answer, a.typed_unit, a.off_part, a.correct as correct_then,
           case when a.choice_id is not null then a.choice_id = (select correct_choice_id from key)
                when (p_q).kind = 'number' then coalesce(a.correct, false) end as correct,
           a.answered_at
      from public.video_answers a
     where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = (p_q).id
       and (p_allowed is null or a.try_number <= p_allowed)
  ), st as (
    select count(*)::int as n,
           coalesce(bool_or(correct), false) as right_now,
           coalesce(bool_or(correct_then), false) as right_then,
           exists (select 1 from tries where correct is false) as any_wrong
      from tries
  ), shown as (
    select (p_q).kind = 'choice' and st.right_now
           or (p_q).kind <> 'reflection' and ((p_allowed is not null and st.n >= p_allowed) or st.right_then) and (p_video).show_answer_after
           or (p_q).kind <> 'reflection' and p_finished and (p_video).rewatch_with_answers as ok
      from st
  )
  select jsonb_build_object(
    'id', (p_q).id,
    'at', (p_q).at_seconds,
    'kind', (p_q).kind,
    'graded', (p_q).graded,
    'points', (p_q).points,
    'prompt', (p_q).prompt, 'prompt_html', (p_q).prompt_html,
    'rewatchFrom', private.video_rewatch_from((p_q).id),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'body_html', c.body_html) order by c.position)
                           from public.video_question_choices c where c.question_id = (p_q).id), '[]'::jsonb),
    'asksUnit', (p_q).kind = 'number'
                and (select k.spec ->> 'unit' from public.video_question_number_keys k where k.question_id = (p_q).id) is not null,
    'triesAllowed', case when (p_q).kind in ('choice', 'number') then p_allowed end,
    'tries', coalesce((select jsonb_agg(jsonb_build_object('try', t.try_number, 'choiceId', t.choice_id, 'text', t.text_answer,
                                                         'unit', t.typed_unit, 'offPart', t.off_part,
                                                         'correct', t.correct, 'at', t.answered_at) order by t.try_number)
                         from tries t), '[]'::jsonb),
    'done', case when (p_q).kind = 'reflection' then st.n > 0
                 else st.right_now or st.right_then or (p_allowed is not null and st.n >= p_allowed) end,
    'feedback', case when st.any_wrong then (p_q).feedback end,
    'feedback_html', case when st.any_wrong then (p_q).feedback_html end,
    'rightChoiceId', case
       when (p_q).kind <> 'choice' then null
       when st.right_now then (select correct_choice_id from key)
       when ((p_allowed is not null and st.n >= p_allowed) or st.right_then) and (p_video).show_answer_after then (select correct_choice_id from key)
       when p_finished and (p_video).rewatch_with_answers then (select correct_choice_id from key)
     end,
    'rightNumber', case when (p_q).kind = 'number' and (st.right_now or shown.ok)
                        then private.video_number_shown((p_q).id) end)
  from st, shown;
$$;


-- The answer's feedback in practice: the rich explanation beside the plain one.
create or replace function private.record_practice_answer(p_attempt_item_id uuid, p_choice_id uuid, p_typed text, p_unit text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_item record;
  v_class uuid;
  v_prev_seq int;
  v_prev_at timestamptz;
  v_now timestamptz;
  v_correct_choice uuid;
  v_explanation text;
  v_explanation_html text;
  v_response bigint;
  v_seq int;
  v_at timestamptz;
  v_is_correct boolean;
  v_ms int;
  v_was_mastered boolean;
  v_stars jsonb;
  v_type text;
  v_off text;
  v_unit text := nullif(regexp_replace(btrim(coalesce(p_unit, '')), '\s+', ' ', 'g'), '');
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
  select q.answer_type into v_type from public.questions q where q.id = v_item.question_id;
  if v_type = 'number' then
    if p_choice_id is not null or p_typed is null then
      raise exception 'mastery_lab: this question needs a typed answer' using errcode = '22023';
    end if;
    -- Refuses an answer that isn't the plain form (never counted).
    select c.is_correct, c.off_part into v_is_correct, v_off
      from private.check_number_answer(v_item.question_id, p_typed, v_unit) c;
  else
    if p_typed is not null or not exists (select 1 from public.question_choices ch
                 where ch.question_id = v_item.question_id and ch.id = p_choice_id) then
      raise exception 'mastery_lab: invalid choice' using errcode = '22023';
    end if;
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

  select k.correct_choice_id, k.explanation, k.explanation_html into v_correct_choice, v_explanation, v_explanation_html
  from public.question_answer_keys k where k.question_id = v_item.question_id;
  if v_type <> 'number' then
    v_is_correct := (p_choice_id = v_correct_choice);
  end if;

  -- Game mode: was this skill at Proficient before this answer?
  select om.is_mastered into v_was_mastered
    from public.objective_mastery om
   where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
     and om.objective_id = v_item.objective_id;

  insert into public.question_responses (
    attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id,
    selected_choice_id, is_correct, answered_at, response_seq, response_ms, typed_answer, typed_unit, off_part)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms,
    case when v_type = 'number' then p_typed end, case when v_type = 'number' then v_unit end, v_off)
  returning id into v_response;

  perform private.recompute_progress(v_item.assignment_id, v_uid, v_response);
  perform private.log_practice_event(v_item.attempt_id, p_attempt_item_id, 'answered',
                                     jsonb_build_object('is_correct', v_is_correct, 'response_ms', v_ms));

  -- Stars never stop an answer from saving.
  begin
    v_stars := private.award_stars(v_uid, v_item.assignment_id, v_class, v_item.attempt_id, p_attempt_item_id,
                                   v_item.objective_id, v_item.question_id, v_response, v_is_correct,
                                   v_ms, v_was_mastered);
  exception when others then
    v_stars := null;
  end;

  return jsonb_build_object(
    'response_id', v_response,
    'is_correct', v_is_correct,
    'correct_choice_id', v_correct_choice,
    'answer_type', v_type,
    'off_part', v_off,
    'number_answer', case when v_type = 'number' then private.number_answer_shown(v_item.question_id) end,
    'explanation', v_explanation,
    'explanation_html', v_explanation_html,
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
                            where p.assignment_id = v_item.assignment_id and p.student_id = v_uid),
    'stars', v_stars);
end;
$function$;

-- ---------------------------------------------------------------------------
-- Video copies and moves between a video and the bank keep the formatting.

create or replace function private.copy_video(p_video_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_src   public.videos;
  v_id    uuid;
  v_count integer;
  v_q     public.video_questions;
  v_new_q uuid;
  v_src_course uuid;
begin
  select * into v_src from public.videos v where v.id = p_video_id;
  v_src_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds,
                             start_seconds, end_seconds, note, skip_mode, max_speed, captions_on,
                             tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers)
  values (v_src.teacher_id, left(coalesce(p_title, v_src.title), 200), v_src.source, v_src.url, v_src.provider_id,
          v_src.thumbnail_url, v_src.duration_seconds, v_src.start_seconds, v_src.end_seconds, v_src.note,
          v_src.skip_mode, v_src.max_speed, v_src.captions_on,
          v_src.tries_per_question, v_src.later_try_credit, v_src.show_answer_after, v_src.rewatch_with_answers)
  returning id into v_id;

  -- Its questions, choices and keys (a skill tag stays only if the skill is in the new class).
  for v_q in select * from public.video_questions q where q.video_id = p_video_id order by q.at_seconds, q.created_at loop
    insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points, objective_id,
                                        rewatch_from, feedback, bank_question_id, prompt_html, feedback_html)
    values (v_id, v_q.teacher_id, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id, v_q.prompt_html, v_q.feedback_html)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position, body_html)
    select v_new_q, c.body, c.position, c.body_html from public.video_question_choices c where c.question_id = v_q.id;
    insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
    select v_new_q, k.teacher_id, nc.id
      from public.video_question_keys k
      join public.video_question_choices oc on oc.id = k.correct_choice_id
      join public.video_question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    select v_new_q, k.teacher_id, k.spec
      from public.video_question_number_keys k where k.question_id = v_q.id;
  end loop;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id, category_id)
  values (v_src.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id,
          (select a.category_id from public.activities a
            where a.video_id = p_video_id and a.course_id = p_course_id));
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

create or replace function public.add_video_question_from_bank(p_video_id uuid, p_question_id uuid, p_at integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_video   public.videos;
  v_bank    public.questions;
  v_course  uuid;
  v_correct integer;
  v_skill   uuid;
  v_id      uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  select * into v_bank from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_bank.id is null then
    perform private.deny();
  end if;
  -- Video questions have no pictures yet: a marker would show as text.
  if exists (select 1 from public.question_pictures p where p.question_id = v_bank.id) then
    raise exception 'mastery_lab: questions with pictures can''t be added to a video yet' using errcode = '22023';
  end if;
  v_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  v_skill := case when not private.is_test_only_skill(v_bank.objective_id)
                       and private.skill_in_course(v_bank.objective_id, v_course)
                  then v_bank.objective_id end;
  if v_bank.answer_type = 'number' then
    if not exists (select 1 from public.question_number_keys k where k.question_id = v_bank.id) then
      raise exception 'mastery_lab: that question has no right answer yet' using errcode = '22023';
    end if;
    v_id := public.add_video_question(p_video_id, 'number', p_at, jsonb_build_object(
      'prompt', v_bank.prompt,
      'number', private.number_spec(v_bank.id),
      'feedback', (select left(k.explanation, 2000) from public.question_answer_keys k where k.question_id = v_bank.id),
      'objective_id', v_skill));
  else
    select c.position into v_correct
      from public.question_answer_keys k join public.question_choices c on c.id = k.correct_choice_id
     where k.question_id = v_bank.id;
    if v_correct is null then
      raise exception 'mastery_lab: that question has no right answer yet' using errcode = '22023';
    end if;
    v_id := public.add_video_question(p_video_id, 'choice', p_at, jsonb_build_object(
      'prompt', v_bank.prompt,
      'choices', (select jsonb_agg(c.body order by c.position) from public.question_choices c where c.question_id = v_bank.id),
      'correct_index', v_correct,
      'feedback', (select left(k.explanation, 2000) from public.question_answer_keys k where k.question_id = v_bank.id),
      'objective_id', v_skill));
  end if;
  update public.video_questions q set bank_question_id = v_bank.id where q.id = v_id;
  -- The formatting comes along (feedback only when it came over whole).
  update public.video_questions q
     set prompt_html = v_bank.prompt_html,
         feedback_html = (select k.explanation_html from public.question_answer_keys k
                           where k.question_id = v_bank.id and char_length(coalesce(k.explanation, '')) <= 2000
                             and char_length(coalesce(k.explanation_html, '')) <= 20000)
   where q.id = v_id;
  update public.video_question_choices vc
     set body_html = c.body_html
    from public.question_choices c
   where vc.question_id = v_id and c.question_id = v_bank.id and c.position = vc.position;
  return v_id;
end;
$$;

create or replace function public.save_video_question_to_bank(p_question_id uuid, p_objective_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_q       public.video_questions;
  v_obj     uuid;
  v_course  uuid;
  v_correct integer;
  v_id      uuid;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_video(v_q.video_id, v_uid);
  if v_q.kind not in ('choice', 'number') then
    raise exception 'mastery_lab: written questions can''t go in the question bank' using errcode = '22023';
  end if;
  v_obj := coalesce(p_objective_id, v_q.objective_id);
  v_course := (select a.course_id from public.activities a where a.video_id = v_q.video_id);
  if v_obj is null then
    raise exception 'mastery_lab: choose a skill for the question bank' using errcode = '22023';
  end if;
  if private.is_test_only_skill(v_obj) or not private.skill_in_course(v_obj, v_course) then
    raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
  end if;
  -- create_question / create_number_question and activate_question check the skill is this teacher's.
  if v_q.kind = 'number' then
    v_id := public.create_number_question(
      v_obj, v_q.prompt,
      (select k.spec from public.video_question_number_keys k where k.question_id = v_q.id),
      v_q.feedback);
  else
    select c.position into v_correct
      from public.video_question_keys k join public.video_question_choices c on c.id = k.correct_choice_id
     where k.question_id = v_q.id;
    v_id := public.create_question(
      v_obj, v_q.prompt,
      (select array_agg(c.body order by c.position) from public.video_question_choices c where c.question_id = v_q.id),
      v_correct, v_q.feedback, true);
  end if;
  perform public.activate_question(v_id);
  update public.video_questions q
     set bank_question_id = v_id, objective_id = coalesce(q.objective_id, v_obj), updated_at = now()
   where q.id = v_q.id;
  -- The formatting comes along (before anyone answers it, so it isn't frozen).
  update public.questions q set prompt_html = v_q.prompt_html where q.id = v_id;
  update public.question_choices c
     set body_html = vc.body_html
    from public.video_question_choices vc
   where c.question_id = v_id and vc.question_id = v_q.id and vc.position = c.position;
  update public.question_answer_keys k set explanation_html = v_q.feedback_html where k.question_id = v_id;
  return v_id;
end;
$$;
