-- Feedback for each answer: what a student who picks a choice is told, beside
-- the explanation everyone gets. On questions with choices (one answer, true or
-- false, all that apply).
--   question_answer_keys.choice_feedback: the words, one per choice in order
--      ('' where there are none). Null: none written.
--   question_answer_keys.feedback_on: students are shown them. Off keeps the
--      words for the teacher.
--   courses.answer_feedback: how the switch starts on a new question. Off.
-- Students see only the feedback of what they picked, and only with the right
-- answer: practice right after they check; a quiz or test once the teacher
-- shows the answers, which now also shows the explanation there.

alter table public.question_answer_keys
  add column choice_feedback text[] check (cardinality(choice_feedback) between 1 and 20),
  add column feedback_on boolean not null default false;
comment on column public.question_answer_keys.choice_feedback is 'What a student who picks each choice is told, by the choice''s place.';
comment on column public.question_answer_keys.feedback_on is 'Students are shown choice_feedback; off keeps the words for the teacher.';

alter table public.courses add column answer_feedback boolean not null default false;
comment on column public.courses.answer_feedback is 'New questions start with feedback for each answer on.';

-- The class's default for new questions.
create function public.save_answer_feedback(p_course_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_on is null then
    raise exception 'mastery_lab: feedback for each answer must be on or off' using errcode = '22023';
  end if;
  update public.courses c set answer_feedback = p_on where c.id = p_course_id;
end;
$$;

-- A question's feedback, right after it's saved: one entry per choice, in order.
create function public.set_question_feedback(p_question_id uuid, p_on boolean, p_feedback text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_said text[];
  v_n    int;
begin
  if not exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_on is null then
    raise exception 'mastery_lab: feedback for each answer must be on or off' using errcode = '22023';
  end if;
  select array_agg(btrim(coalesce(f.said, '')) order by f.n) into v_said
    from unnest(p_feedback) with ordinality f(said, n);
  select count(*) into v_n from public.question_choices ch where ch.question_id = p_question_id;
  if v_said is not null and cardinality(v_said) <> v_n then
    raise exception 'mastery_lab: the choices changed while saving. Save again' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_said) x where char_length(x) > 2000) then
    raise exception 'mastery_lab: keep the feedback for each answer to 2,000 characters or fewer' using errcode = '22023';
  end if;
  if coalesce(array_to_string(v_said, ''), '') = '' then
    v_said := null;
  end if;
  update public.question_answer_keys k
     set choice_feedback = v_said, feedback_on = p_on and v_said is not null
   where k.question_id = p_question_id;
end;
$$;
revoke all on function public.save_answer_feedback(uuid, boolean), public.set_question_feedback(uuid, boolean, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.save_answer_feedback(uuid, boolean), public.set_question_feedback(uuid, boolean, text[]) to authenticated;

-- What the choices a student picked say, by choice; null when there's nothing to show.
create function private.picked_feedback(p_question_id uuid, p_picked uuid[])
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_object_agg(ch.id, k.choice_feedback[ch.position])
    from public.question_answer_keys k
    join public.question_choices ch on ch.question_id = k.question_id
   where k.question_id = p_question_id and k.feedback_on
     and ch.id = any (p_picked) and k.choice_feedback[ch.position] <> '';
$$;
revoke all on function private.picked_feedback(uuid, uuid[]) from public, anon, authenticated, service_role;

-- Import from Canvas: a question's own feedback comes over switched on.
create function private.import_choice_feedback(p_question_id uuid, p_q jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(p_q -> 'feedback') = 'array' then
    perform public.set_question_feedback(p_question_id, true, array(select jsonb_array_elements_text(p_q -> 'feedback')));
  end if;
end;
$$;
revoke all on function private.import_choice_feedback(uuid, jsonb) from public, anon, authenticated, service_role;

-- A copy keeps the feedback of each choice that still says the same.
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
    return new;
  end if;
  if new.explanation_html is null then
    select k.explanation_html into new.explanation_html
      from public.question_answer_keys k
     where k.question_id = v_src and k.explanation is not distinct from new.explanation;
  end if;
  if new.choice_feedback is null then
    -- The copy's choices are written before its key.
    select array_agg(coalesce(k.choice_feedback[oc.position], '') order by nc.position), bool_and(k.feedback_on)
      into new.choice_feedback, new.feedback_on
      from public.question_answer_keys k
      join public.question_choices nc on nc.question_id = new.question_id
      left join public.question_choices oc on oc.question_id = v_src and oc.position = nc.position and oc.body = nc.body
     where k.question_id = v_src and k.choice_feedback is not null;
    if coalesce(array_to_string(new.choice_feedback, ''), '') = '' then
      new.choice_feedback := null;
      new.feedback_on := false;
    end if;
  end if;
  return new;
end;
$$;

-- Practice: right after the answer, and in the run's review.
create or replace function private.record_practice_answer(p_attempt_item_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null,
                                               p_blanks text[] default null,
                                               p_given jsonb default null)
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
  v_rt int;
  v_wt int;
  v_rtot int;
  v_off text;
  v_blank record;
  v_bres boolean[];
  v_spec jsonb;
  v_given jsonb;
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
  if private.is_placed(v_type) then
    if num_nonnulls(p_choice_id, p_typed, p_choice_ids, p_blanks) > 0 or p_given is null then
      raise exception 'mastery_lab: that answer doesn''t fit this question' using errcode = '22023';
    end if;
    select s.spec into v_spec from public.question_specs s where s.question_id = v_item.question_id;
    v_given := private.valid_placed(v_type, v_spec, p_given);
    if v_given is null or not private.placed_whole(v_type, v_spec, v_given) then
      raise exception 'mastery_lab: finish your answer, then check it' using errcode = '22023';
    end if;
    select c.is_correct into v_is_correct from private.check_placed(v_type, v_spec, v_given) c;
  elsif p_given is not null then
    raise exception 'mastery_lab: that answer doesn''t fit this question' using errcode = '22023';
  elsif v_type = 'blanks' then
    if p_choice_id is not null or p_typed is not null or p_choice_ids is not null or p_blanks is null then
      raise exception 'mastery_lab: fill in the blanks for this question' using errcode = '22023';
    end if;
    -- Practice checks once every blank has something in it.
    if exists (select 1 from unnest(p_blanks) x where private.blank_text(x) = '') then
      raise exception 'mastery_lab: fill in every blank, then check your answer' using errcode = '22023';
    end if;
    select * into v_blank from private.check_blanks_answer(v_item.question_id, p_blanks);
    v_is_correct := v_blank.is_correct;
    v_bres := v_blank.results;
  elsif p_blanks is not null then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  elsif v_type = 'choices' then
    if p_choice_id is not null or p_typed is not null or p_choice_ids is null then
      raise exception 'mastery_lab: tick the boxes for this question' using errcode = '22023';
    end if;
    select c.is_correct, c.right_ticked, c.wrong_ticked, c.right_total into v_is_correct, v_rt, v_wt, v_rtot
      from private.check_choices_answer(v_item.question_id, p_choice_ids) c;
  elsif p_choice_ids is not null then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  elsif v_type = 'number' then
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
  if v_type = 'choice' then
    v_is_correct := (p_choice_id = v_correct_choice);
  end if;

  -- Game mode: was this skill at Proficient before this answer?
  select om.is_mastered into v_was_mastered
    from public.objective_mastery om
   where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
     and om.objective_id = v_item.objective_id;

  insert into public.question_responses (
    attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id,
    selected_choice_id, is_correct, answered_at, response_seq, response_ms, typed_answer, typed_unit, off_part,
    selected_choice_ids, blank_answers, given)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms,
    case when v_type = 'number' then p_typed end, case when v_type = 'number' then v_unit end, v_off,
    case when v_type = 'choices' then p_choice_ids end,
    case when v_type = 'blanks' then p_blanks end,
    v_given)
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
    -- All that apply: the right boxes, and how close the student came.
    'correct_choice_ids', case when v_type = 'choices' then private.right_choice_ids(v_item.question_id) end,
    'right_ticked', v_rt,
    'wrong_ticked', v_wt,
    'right_total', v_rtot,
    -- Fill in the blanks: each blank right or wrong, and the right answers.
    'blank_results', case when v_type = 'blanks' then to_jsonb(v_bres) end,
    'blanks_shown', case when v_type = 'blanks' then private.blanks_shown(v_item.question_id) end,
    'placed', private.placed_marks(v_item.question_id, v_type, v_given),
    'number_answer', case when v_type = 'number' then private.number_answer_shown(v_item.question_id) end,
    'choice_feedback', private.picked_feedback(v_item.question_id, coalesce(p_choice_ids, array[p_choice_id])),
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
                              'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, ai.id::text) end,
                              'ask', private.question_ask(q.id, q.answer_type, ai.id::text),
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
                    'selected_choice_ids', qr.selected_choice_ids,
                    'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
                    'given', qr.given,
                    'placed', private.placed_marks(q.id, q.answer_type, qr.given),
                    'blank_answers', qr.blank_answers,
                    'blank_results', case when q.answer_type = 'blanks'
                                          then to_jsonb(coalesce(qr.blank_results,
                                                 case when qr.is_correct then array_fill(true, array[cardinality(qr.blank_answers)]) end,
                                                 (select c.results from private.check_blanks_answer(q.id, qr.blank_answers) c))) end,
                    'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
                    'choice_feedback', private.picked_feedback(q.id, coalesce(qr.selected_choice_ids, array[qr.selected_choice_id])),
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

-- Quizzes and tests: a student is shown the answers of this attempt. The same
-- rule as before, in one place, so the explanation's pictures follow it too.
create function private.attempt_answers_shown(p_attempt_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select private.results_released(at.id) and aa.show_answers
           and (at.practice
                or ((private.test_answers_open(aa.id)
                     or (aa.results_release = 'manual' and aa.results_released_at is not null))
                    -- §7: right answers only after the class's last attempt (or once it has
                    -- closed for them). An extra attempt a teacher allows one student (8c)
                    -- doesn't hide answers they've seen; a practice retake shows them.
                    and ((aa.attempts_allowed is not null
                          and private.test_attempts_used(aa.id, at.student_id) >= aa.attempts_allowed)
                         or now() >= private.test_student_close_at(aa.id, at.student_id))))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$$;
revoke all on function private.attempt_answers_shown(uuid) from public, anon, authenticated, service_role;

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
                              'being_graded', private.attempt_to_grade(v_at.id), 'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    'answers', case when private.attempt_answers_shown(v_at.id) then (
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
               -- All that apply: what was ticked, the right boxes and the part earned.
               'choice_ids', r.value->'choice_ids',
               'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
               'part', (r.value->>'part')::numeric,
               -- Fill in the blanks: what was written, each blank right or wrong, the right answers.
               'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, v_at.id::text) end,
               'blank_answers', r.value->'blanks',
               'blank_results', r.value->'blank_results',
               'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
               'earned', (r.value->>'points')::numeric,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
               'ask', private.question_ask(q.id, q.answer_type, v_at.id::text || q.id::text),
               'placed', private.placed_marks(q.id, q.answer_type, (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id)),
               'given', (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id),
               -- What their own picks say, and the explanation; not on a question the teacher grades.
               'choice_feedback', private.picked_feedback(q.id, case when q.answer_type = 'choices'
                                    then array(select jsonb_array_elements_text(nullif(r.value -> 'choice_ids', 'null'::jsonb))::uuid)
                                    else array[(r.value ->> 'choice_id')::uuid] end),
               'explanation', case when q.answer_type not in ('written', 'paper') then k.explanation end,
               'explanation_html', case when q.answer_type not in ('written', 'paper') then k.explanation_html end,
               'ungraded', r.value ? 'ungraded' or r.value ? 'waiting',
               'comment', (select g.comment from public.assessment_answer_grades g where g.attempt_id = i.attempt_id and g.question_id = i.question_id),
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

-- An explanation's pictures: also once a quiz or test shows its answers.
create or replace function private.can_see_question_picture(p_question_id uuid, p_place text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or (p_place <> 'explanation'
          and (exists (select 1 from public.attempt_items ai
                        where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
               or exists (select 1 from public.assessment_attempt_items i
                           where i.question_id = p_question_id and i.student_id = (select auth.uid()))))
      or (p_place = 'explanation'
          and exists (select 1 from public.question_responses r
                       where r.question_id = p_question_id and r.student_id = (select auth.uid())))
      or (p_place = 'explanation'
          and exists (select 1 from public.assessment_attempt_items i
                       where i.question_id = p_question_id and i.student_id = (select auth.uid())
                         and private.attempt_answers_shown(i.attempt_id)));
$$;

-- Import from Canvas: each question's own feedback.
create or replace function private.import_canvas_questions(p_course_id uuid, p_teacher_id uuid, p_objective_id uuid, p_questions jsonb, p_active boolean)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_q    jsonb;
  v_id   uuid;
  v_n    integer := 0;
  v_key  text;
begin
  if jsonb_typeof(coalesce(p_questions, 'null'::jsonb)) <> 'array' then
    return 0;
  end if;
  for v_q in select value from jsonb_array_elements(p_questions) loop
    v_key := nullif(left(v_q ->> 'sourceId', 100), '');
    if v_key is not null and exists (
         select 1 from public.canvas_links l join public.questions q on q.id = l.target_id and q.status <> 'archived'
          where l.course_id = p_course_id and l.kind = 'question' and l.source_id = v_key) then
      continue;
    end if;
    if jsonb_typeof(v_q -> 'spec') = 'object' then
      -- Matching, order, sort, click the picture, typed, and paper or file.
      v_id := public.create_spec_question(p_objective_id, v_q -> 'spec' ->> 'type', v_q ->> 'prompt', v_q -> 'spec' -> 'settings', v_q ->> 'explanation');
      perform private.import_part_points(v_id, v_q);
    elsif jsonb_typeof(v_q -> 'blanks') = 'array' then
      -- Fill in the blanks (K4): each blank's key, checked again by the database.
      v_id := public.create_blanks_question(p_objective_id, v_q ->> 'prompt', v_q -> 'blanks', v_q ->> 'explanation');
    elsif jsonb_typeof(v_q -> 'correctSet') = 'array' then
      -- All that apply (K2): every right choice, 1-based.
      v_id := public.create_choices_question(
        p_objective_id, v_q ->> 'prompt',
        array(select jsonb_array_elements_text(v_q -> 'choices')),
        array(select (jsonb_array_elements_text(v_q -> 'correctSet'))::integer),
        v_q ->> 'explanation', coalesce((v_q ->> 'shuffle')::boolean, true));
    elsif jsonb_typeof(v_q -> 'number') = 'object' then
      -- A number question (N3). The browser leaves behind any it can't read;
      -- a key the database still won't take fails its item, like any bad question.
      v_id := public.create_number_question(p_objective_id, v_q ->> 'prompt', v_q -> 'number', v_q ->> 'explanation');
    else
      v_id := public.create_question(
        p_objective_id, v_q ->> 'prompt',
        array(select jsonb_array_elements_text(v_q -> 'choices')),
        (v_q ->> 'correct')::integer, v_q ->> 'explanation', coalesce((v_q ->> 'shuffle')::boolean, true));
    end if;
    perform private.import_choice_feedback(v_id, v_q);
    -- Its pictures (P2), checked as the editor's are: the caller's own uploaded files.
    perform private.import_question_pictures(v_id, v_q);
    if p_active then
      update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
    end if;
    if v_key is not null then
      insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
      values (p_course_id, p_teacher_id, 'question', v_key, v_id)
      on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

create or replace function public.import_course_item(p_import_id uuid, p_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_import  public.course_imports;
  v_item    public.course_import_items;
  v_into    public.course_import_items;
  v_course  uuid;
  v_unit    uuid;
  v_id      uuid;
  v_new     boolean := false;
  v_n       integer := 0;
  v_notes   jsonb;
  v_block   jsonb;
  v_set     jsonb;
  v_skills  uuid[] := '{}';
  v_items   jsonb := '[]'::jsonb;
  v_q       uuid;
  v_own     jsonb := '[]'::jsonb;
  v_ask     integer;
  v_have    integer;
  v_short   integer := 0;
  v_gone    integer := 0;
  v_at      integer;
  v_kept    jsonb;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  -- Already made (a job that was cut off carries on from here).
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_notes := v_item.notes;

  -- Pictures (P2): each question's pictures become the files the browser
  -- uploaded during review. A question whose picture isn't ready stays
  -- behind, counted in a note.
  if jsonb_typeof(v_item.content -> 'questions') = 'array' then
    v_kept := private.import_with_pictures(v_import.pictures, v_item.content -> 'questions');
    v_item.content := jsonb_set(v_item.content, '{questions}', v_kept -> 'questions');
    v_notes := v_notes || (v_kept -> 'notes');
  elsif jsonb_typeof(v_item.content -> 'blocks') = 'array' then
    v_kept := private.import_with_pictures(v_import.pictures, v_item.content -> 'blocks');
    v_item.content := jsonb_set(v_item.content, '{blocks}', v_kept -> 'questions');
    v_notes := v_notes || (v_kept -> 'notes');
  end if;

  if v_item.kind <> 'unit' and v_item.unit_source_id is not null then
    select i.result_id into v_unit from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_item.unit_source_id and i.status = 'imported';
    -- A teacher may have deleted the unit meanwhile.
    if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = v_course) then
      v_unit := null;
    end if;
  end if;

  if v_item.kind = 'unit' then
    select u.id into v_id from public.units u where u.id = v_item.existing_id and u.course_id = v_course;
    if v_id is null then
      v_id := public.create_unit(v_course, left(v_item.title, 120));
    else
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'existing-unit'));
    end if;

  elsif v_item.kind = 'skill' then
    if v_item.merge_into is not null then
      select * into v_into from public.course_import_items i where i.id = v_item.merge_into;
      v_id := v_into.result_id;
      if v_id is null then
        raise exception 'mastery_lab: the skill it was combined with wasn''t imported' using errcode = '22023';
      end if;
      v_new := v_into.notes @> '[{"code": "new-skill"}]'::jsonb;
    else
      select lo.id into v_id from public.learning_objectives lo
       where lo.id = coalesce(v_item.existing_id,
               (select l.target_id from public.canvas_links l
                 where l.course_id = v_course and l.kind = 'skill' and l.source_id = v_item.source_id))
         and lo.teacher_id = v_uid and lo.kind = 'skill' and lo.archived_at is null and private.skill_in_course(lo.id, v_course);
      if v_id is null then
        v_id := public.create_objective(v_course, v_unit, null, v_item.title, null);
        v_new := true;
        v_notes := v_notes || '[{"code": "new-skill"}]'::jsonb;
      end if;
    end if;
    v_n := private.import_canvas_questions(v_course, v_uid, v_id, v_item.content -> 'questions', v_new);
    if not v_new and v_n > 0 then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'added-as-drafts', 'count', v_n));
    end if;
    if jsonb_array_length(coalesce(v_item.content -> 'questions', '[]'::jsonb)) > v_n then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'already-here',
                   'count', jsonb_array_length(v_item.content -> 'questions') - v_n));
    end if;

  else -- a quiz
    select l.target_id into v_id from public.canvas_links l
      left join public.assessments t on l.kind = 'assessment' and t.id = l.target_id and t.archived_at is null
      left join public.reviews r on l.kind = 'practice' and r.id = l.target_id and r.archived_at is null
     where l.course_id = v_course and l.kind = v_item.target and l.source_id = v_item.source_id
       and coalesce(t.id, r.id) is not null;
    if v_id is not null then
      v_notes := v_notes || '[{"code": "quiz-already-here"}]'::jsonb;
    else
      v_set := v_item.content -> 'settings';
      -- The questions, in order. Banks become their skills; two blocks from
      -- one skill become one block, so a question can't come up twice.
      for v_block in select value from jsonb_array_elements(coalesce(v_item.content -> 'blocks', '[]'::jsonb)) loop
        if v_block ->> 'kind' = 'question' then
          v_own := v_own || jsonb_build_array(v_block -> 'question');
          v_items := v_items || jsonb_build_array(jsonb_build_object('own', jsonb_array_length(v_own)));
          continue;
        end if;
        select coalesce(m.result_id, b.result_id) into v_q
          from public.course_import_items b
          left join public.course_import_items m on m.id = b.merge_into
         where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId' and b.status = 'imported';
        select count(*) into v_have from public.questions q
         where q.objective_id = v_q and q.status = 'active' and not private.question_held(q.id);
        if v_q is null or v_have = 0 then
          v_gone := v_gone + 1;
          continue;
        end if;
        -- "All of them" is the bank's own count, not everything in a combined skill.
        v_ask := coalesce((v_block ->> 'count')::integer,
                          (select greatest(b.questions, 1) from public.course_import_items b
                            where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId'));
        v_skills := case when v_q = any (v_skills) then v_skills else v_skills || v_q end;
        select n - 1 into v_at from jsonb_array_elements(v_items) with ordinality as e(v, n) where e.v ->> 'objective_id' = v_q::text;
        if v_at is not null then
          v_items := jsonb_set(v_items, array[v_at::text, 'count'], to_jsonb((v_items -> v_at ->> 'count')::integer + v_ask));
        else
          v_items := v_items || jsonb_build_array(jsonb_build_object('kind', 'random', 'objective_id', v_q, 'count', v_ask,
                       'have', v_have, 'points', least(100, greatest(0.01, coalesce((v_block ->> 'points')::numeric, 1)))));
        end if;
      end loop;
      if v_gone > 0 then
        v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'bank-left-out', 'count', v_gone));
      end if;

      if jsonb_array_length(v_items) = 0 then
        v_notes := v_notes || '[{"code": "nothing-came"}]'::jsonb;
        update public.course_import_items i set status = 'skipped', notes = v_notes, content = '{}'::jsonb where i.id = v_item.id;
        return;
      end if;

      if v_item.target = 'practice' then
        -- Practice is made of skills: questions typed into the quiz itself become one.
        if jsonb_array_length(v_own) > 0 then
          v_q := public.create_objective(v_course, v_unit, null, left(v_item.title, 180) || ' questions', null);
          v_n := private.import_canvas_questions(v_course, v_uid, v_q, v_own, true);
          v_skills := v_skills || v_q;
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'own-skill', 'count', v_n));
        end if;
        v_id := public.create_review(v_course, v_unit, v_item.title, null);
        perform public.set_review_objectives(v_id, v_skills);
        if v_set ->> 'instructions' <> '' then
          perform public.save_practice_settings(v_id, jsonb_build_object('instructions_html', v_set ->> 'instructions'));
        end if;
        if v_set ->> 'calculator' is not null then
          perform public.save_practice_settings(v_id, jsonb_build_object('calculator', v_set ->> 'calculator'));
        end if;
        select count(*) into v_short from unnest(v_skills) s where not private.objective_pool_ok(s);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'skills-short', 'count', v_short));
        end if;
      else
        v_id := public.create_test(v_course, v_unit, v_item.title, 'quiz');
        if v_set ->> 'minutes' is null then
          v_notes := v_notes || '[{"code": "no-time-limit"}]'::jsonb;
        end if;
        v_set := jsonb_strip_nulls(jsonb_build_object(
          'instructions_html', nullif(v_set ->> 'instructions', ''),
          'time_limit_minutes', v_set -> 'minutes',
          'shuffle_questions', v_set -> 'shuffle_questions',
          'shuffle_choices', v_set -> 'shuffle_choices',
          'one_at_a_time', v_set -> 'one_at_a_time',
          'allow_back', v_set -> 'allow_back',
          'calculator', v_set -> 'calculator'));
        if v_set <> '{}'::jsonb then
          perform public.save_assessment_settings(v_id, v_set);
        end if;
        perform public.set_test_attempts(v_id, (v_item.content -> 'settings' ->> 'attempts')::integer, 'none');
        perform public.set_test_attempt_counts(v_id, coalesce(v_item.content -> 'settings' ->> 'attempt_counts', 'highest'));

        v_set := '[]'::jsonb;
        for v_block in select value from jsonb_array_elements(v_items) loop
          if v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec') = 'object' then
            -- Matching, order, sort, click the picture, typed, and paper or file.
            v_q := public.create_test_spec_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec' ->> 'type',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec' -> 'settings',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_part_points(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'number') = 'object' then
            -- A number question typed into the quiz (N3).
            v_q := public.create_test_number_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'number',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'blanks') = 'array' then
            -- Fill in the blanks typed into the quiz (K4).
            v_q := public.create_test_blanks_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'blanks',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet') = 'array' then
            -- All that apply typed into the quiz (K2): every right choice, 1-based.
            v_q := public.create_test_choices_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              array(select (jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet'))::integer),
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
            perform private.import_choice_feedback(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' then
            v_q := public.create_test_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              (v_own -> ((v_block ->> 'own')::integer - 1) ->> 'correct')::integer,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
            perform private.import_choice_feedback(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          else
            v_ask := (v_block ->> 'count')::integer;
            v_have := (v_block ->> 'have')::integer;
            if v_ask > least(v_have, 50) then
              v_short := v_short + v_ask - least(v_have, 50);
              v_ask := least(v_have, 50);
            end if;
            v_set := v_set || jsonb_build_array((v_block - 'have') || jsonb_build_object('count', v_ask));
          end if;
        end loop;
        perform public.set_test_items(v_id, v_set);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'fewer-questions', 'count', v_short));
        end if;
      end if;
    end if;
  end if;

  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, case v_item.kind when 'quiz' then v_item.target else v_item.kind end, v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  update public.course_import_items i
     set status = 'imported', result_id = v_id, imported = v_n, notes = v_notes, content = '{}'::jsonb,
         result_kind = case v_item.kind when 'quiz' then v_item.target else v_item.kind end
   where i.id = v_item.id;
end;
$$;
