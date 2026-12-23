-- Accept an answer after a test (docs/review/question-types.md, part 3).
--
-- A teacher can accept a wrong answer to a fill in the blanks (typed) or number
-- question. Every submitted test of theirs with that answer is scored again for
-- that question only, tests still being taken and later ones count it too, and
-- so does practice from now on (practice already answered never changes).
-- Taking it back puts the same scores back. A score set by hand stays as set.
--
-- The question's own key stays frozen; accepted answers have their own table.

create table public.question_accepted_answers (
  id           bigint generated always as identity primary key,
  question_id  uuid not null references public.questions (id) on delete cascade,
  -- The blank, or 0 for a number question.
  position     integer not null check (position between 0 and 20),
  answer       text not null check (char_length(answer) between 1 and 500),
  unit         text check (unit is null or char_length(unit) <= 30),
  -- How answers are compared (private.answer_key).
  match_key    text not null,
  created_at   timestamptz not null default now(),
  unique (question_id, position, match_key)
);
alter table public.question_accepted_answers enable row level security;
create policy question_accepted_answers_select on public.question_accepted_answers
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
revoke all on public.question_accepted_answers from public, anon, authenticated, service_role;
grant select on public.question_accepted_answers to authenticated;

-- Two answers with the same key are the same answer: small differences in how a
-- blank is written, or the same value and unit of a number (0.25 and 2.5e-1).
create function private.answer_key(p_question_id uuid, p_position integer, p_answer text, p_unit text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_case boolean;
begin
  if p_position = 0 then
    return trim_scale(private.number_value(p_answer))::text || '|' || private.unit_text(p_unit);
  end if;
  select k.match_case into v_case from public.question_blank_keys k where k.question_id = p_question_id and k.position = p_position;
  return case when v_case then private.blank_fold(p_answer) else lower(private.blank_fold(p_answer)) end;
end;
$$;

create function private.answer_accepted(p_question_id uuid, p_position integer, p_answer text, p_unit text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  -- Almost no question has any: skip working out the key.
  return exists (select 1 from public.question_accepted_answers a where a.question_id = p_question_id and a.position = p_position)
     and exists (select 1 from public.question_accepted_answers a
                  where a.question_id = p_question_id and a.position = p_position
                    and a.match_key = private.answer_key(p_question_id, p_position, p_answer, p_unit));
end;
$$;

create or replace function private.check_blanks_answer(
  p_question_id uuid, p_answers text[],
  out is_correct boolean, out right_count integer, out total integer, out results boolean[]
)
language plpgsql
stable
set search_path = ''
as $$
begin
  select count(*) into total from public.question_blank_keys k where k.question_id = p_question_id;
  if p_answers is null or cardinality(p_answers) <> total or total = 0
     or exists (select 1 from unnest(p_answers) x where char_length(x) > 500) then
    raise exception 'mastery_lab: invalid answer for the blanks' using errcode = '22023';
  end if;
  select array_agg(private.blank_right(k, p_answers[k.position])
                   or private.answer_accepted(p_question_id, k.position, p_answers[k.position], null) order by k.position)
    into results
    from public.question_blank_keys k where k.question_id = p_question_id;
  select count(*) filter (where r) into right_count from unnest(results) r;
  is_correct := right_count = total;
end;
$$;

create or replace function private.check_number_answer(p_question_id uuid, p_typed text, p_unit text, out is_correct boolean, out off_part text)
language plpgsql
stable
set search_path = ''
as $$
begin
  select c.is_correct, c.off_part into is_correct, off_part
    from private.check_number_spec(private.number_spec(p_question_id), p_typed, p_unit) c;
  if not is_correct and private.answer_accepted(p_question_id, 0, p_typed, p_unit) then
    is_correct := true;
    off_part := null;
  end if;
end;
$$;

create or replace function private.assessment_item_result(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null, p_blanks text[] default null)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_type text;
  v_key  uuid;
  v_ok   boolean;
  v_off  text;
  v_set  record;
  v_part numeric;
  v_blank record;
  v_parts boolean;
  v_extra jsonb;
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  -- With the question's partial points off, anything less than right earns 0.
  select k.part_points into v_parts from public.question_answer_keys k where k.question_id = p_question_id;
  v_parts := coalesce(v_parts, true);
  -- All that apply: part of the question's points, (right ticked - wrong
  -- ticked) / right answers, never below 0, and 0 for ticking every box.
  -- 'correct' only when exactly right.
  -- Fill in the blanks: right blanks / blanks of the points; 'correct' only
  -- when every blank is right.
  if v_type = 'blanks' then
    if p_blanks is null then
      return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', false,
                                'blanks', null, 'part', 0);
    end if;
    select * into v_blank from private.check_blanks_answer(p_question_id, p_blanks);
    -- Blanks that are right only because the teacher accepted the answer later.
    select jsonb_agg(k.position order by k.position) into v_extra
      from public.question_blank_keys k
     where k.question_id = p_question_id and v_blank.results[k.position] and not private.blank_right(k, p_blanks[k.position]);
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', v_blank.is_correct,
                              'blanks', to_jsonb(p_blanks), 'blank_results', to_jsonb(v_blank.results),
                              'right_blanks', v_blank.right_count, 'blank_total', v_blank.total,
                              'part', case when v_parts or v_blank.is_correct then round(v_blank.right_count::numeric / v_blank.total, 4) else 0 end)
           || case when v_extra is null then '{}'::jsonb else jsonb_build_object('accepted', v_extra) end;
  end if;
  if v_type = 'choices' then
    if p_choice_ids is null then
      return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', false,
                                'choice_ids', null, 'part', 0);
    end if;
    select * into v_set from private.check_choices_answer(p_question_id, p_choice_ids);
    v_part := greatest(0, (v_set.right_ticked - v_set.wrong_ticked)::numeric / greatest(v_set.right_total, 1));
    -- Ticking every box can't earn points (unless every choice is right).
    if not v_set.is_correct
       and cardinality(p_choice_ids) = (select count(*) from public.question_choices ch where ch.question_id = p_question_id) then
      v_part := 0;
    end if;
    if not v_parts and not v_set.is_correct then
      v_part := 0;
    end if;
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', v_set.is_correct,
                              'choice_ids', to_jsonb(p_choice_ids), 'part', round(v_part, 4),
                              'right_ticked', v_set.right_ticked, 'wrong_ticked', v_set.wrong_ticked,
                              'right_total', v_set.right_total);
  end if;
  if v_type = 'number' then
    if p_typed is null then
      return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', false,
                                'typed', null, 'unit', null, 'value', null, 'off_part', null);
    end if;
    select c.is_correct, c.off_part into v_ok, v_off from private.check_number_spec(private.number_spec(p_question_id), p_typed, p_unit) c;
    if not coalesce(v_ok, false) and private.answer_accepted(p_question_id, 0, p_typed, p_unit) then
      return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', true,
                                'typed', p_typed, 'unit', p_unit, 'value', trim_scale(private.number_value(p_typed))::text,
                                'off_part', v_off, 'accepted', true);
    end if;
    -- The right number with its significant figures or unit off earns the share the teacher set.
    if not coalesce(v_ok, false) and v_off in ('sig_figs', 'units') then
      select r.part_percent / 100 into v_part from public.question_number_rules r where r.question_id = p_question_id;
    end if;
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', coalesce(v_ok, false),
                              'typed', p_typed, 'unit', p_unit,
                              'value', trim_scale(private.number_value(p_typed))::text,
                              'off_part', case when coalesce(v_ok, false) then null else v_off end)
           || case when coalesce(v_part, 0) > 0 then jsonb_build_object('part', round(v_part, 4)) else '{}'::jsonb end;
  end if;
  select k.correct_choice_id into v_key from public.question_answer_keys k where k.question_id = p_question_id;
  return jsonb_build_object('question_id', p_question_id, 'choice_id', p_choice_id,
                            'correct', coalesce(p_choice_id = v_key, false));
end;
$$;

-- Practice keeps each blank's mark with the answer (before, looking back
-- worked them out again with the newest rules). Quizzes and tests already do.
alter table public.question_responses add column blank_results boolean[];

create or replace function private.tg_question_responses_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prev_seq int;
  v_prev_at timestamptz;
  v_due_used timestamptz;
  v_ok boolean;
  v_off text;
begin
  if not exists (
    select 1 from public.practice_attempts pa
    where pa.id = new.attempt_id and pa.status = 'in_progress'
  ) or not private.practice_available(new.assignment_id, new.student_id) then
    raise exception 'mastery_lab: responses require an in-progress attempt while practice is available'
      using errcode = '23514';
  end if;

  -- I25: gap-free response_seq; answered_at never decreases.
  select qr.response_seq, qr.answered_at into v_prev_seq, v_prev_at
  from public.question_responses qr
  where qr.assignment_id = new.assignment_id and qr.student_id = new.student_id
  order by qr.response_seq desc
  limit 1;
  if new.response_seq <> coalesce(v_prev_seq, 0) + 1 then
    raise exception 'mastery_lab: response_seq must be % (got %)', coalesce(v_prev_seq, 0) + 1, new.response_seq
      using errcode = '23514';
  end if;
  if v_prev_at is not null and new.answered_at < v_prev_at then
    raise exception 'mastery_lab: answered_at cannot be earlier than the previous response' using errcode = '23514';
  end if;

  -- I26: is_correct must match the frozen answer key (for a typed number,
  -- the same check, and the part that was off too).
  if new.blank_answers is not null then
    -- Each blank's mark is kept with the answer, so looking back later always
    -- agrees with the score, whatever is accepted since.
    select c.is_correct, c.results into v_ok, new.blank_results
      from private.check_blanks_answer(new.question_id, new.blank_answers) c;
    if new.is_correct is distinct from v_ok
       or (select q.answer_type from public.questions q where q.id = new.question_id) <> 'blanks' then
      raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
    end if;
  elsif new.selected_choice_ids is not null then
    if new.is_correct is distinct from (select c.is_correct from private.check_choices_answer(new.question_id, new.selected_choice_ids) c)
       or (select q.answer_type from public.questions q where q.id = new.question_id) <> 'choices' then
      raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
    end if;
  elsif new.typed_answer is not null then
    select c.is_correct, c.off_part into v_ok, v_off
      from private.check_number_answer(new.question_id, new.typed_answer, new.typed_unit) c;
    if new.is_correct is distinct from v_ok or new.off_part is distinct from v_off then
      raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
    end if;
  elsif new.is_correct is distinct from (
    select k.correct_choice_id = new.selected_choice_id
    from public.question_answer_keys k where k.question_id = new.question_id
  ) then
    raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
  end if;

  -- I19: nothing eligible may be added after a result exists.
  select ar.effective_due_at_used into v_due_used
  from public.assignment_results ar
  where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id;
  if v_due_used is not null and new.answered_at <= v_due_used then
    raise exception 'mastery_lab: cannot add an eligible response after finalization' using errcode = '23514';
  end if;
  return new;
end;
$$;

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
                    'blank_answers', qr.blank_answers,
                    'blank_results', case when q.answer_type = 'blanks'
                                          then to_jsonb(coalesce(qr.blank_results,
                                                 case when qr.is_correct then array_fill(true, array[cardinality(qr.blank_answers)]) end,
                                                 (select c.results from private.check_blanks_answer(q.id, qr.blank_answers) c))) end,
                    'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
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

-- What a typo can never change: the digits, a charge in parentheses (iron(II)
-- isn't iron(III)), and a charge's sign (SO42- isn't SO42+). A hyphen inside a
-- word stays forgiving: a minus counts only at the end of a word or between digits.
create or replace function private.blank_fixed_parts(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(p, '[^0-9]', '', 'g') || '|' ||
         coalesce((select string_agg(m.r[1], '' order by m.i) from regexp_matches(lower(p), '(\([ivx]+\))', 'g') with ordinality m(r, i)), '') || '|' ||
         coalesce((select string_agg(m.r[1], '' order by m.i) from regexp_matches(p, '(\+|-(?![[:alnum:]])|(?<=[0-9])-(?=[0-9]))', 'g') with ordinality m(r, i)), '');
$$;

-- A stored score changes only through private.rescore_item below (it says so
-- with a setting for its own transaction); anything else is refused as before.
create function private.tg_attempt_scores_kept()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if tg_op = 'UPDATE' and current_setting('mastery_lab.rescore', true) = 'on'
     and new.attempt_id = old.attempt_id and new.student_id = old.student_id and new.points_possible = old.points_possible then
    return new;
  end if;
  raise exception 'mastery_lab: %.% is append-only (% rejected)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    using errcode = '55000';
end;
$$;
drop trigger assessment_attempt_scores_append_only on public.assessment_attempt_scores;
create trigger assessment_attempt_scores_append_only
  before update or delete on public.assessment_attempt_scores
  for each row execute function private.tg_attempt_scores_kept();

-- Puts one question's new result in a graded paper and adds up its score again.
-- Returns how many points it moved. No other question's result changes.
create function private.rescore_item(p_attempt_id uuid, p_question_id uuid, p_result jsonb, p_points numeric)
returns numeric
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_before numeric;
  v_after  numeric;
begin
  perform set_config('mastery_lab.rescore', 'on', true);
  select sc.points_earned into v_before from public.assessment_attempt_scores sc where sc.attempt_id = p_attempt_id for update;
  update public.assessment_attempt_scores sc
     set item_results = n.items,
         points_earned = n.earned,
         score_percent = round(100 * n.earned / sc.points_possible, 2)
    from (
      select jsonb_agg(case when x ->> 'question_id' = p_question_id::text
                            then p_result || jsonb_build_object('points', p_points) else x end order by ord) as items,
             sum(case when x ->> 'question_id' = p_question_id::text then p_points else (x ->> 'points')::numeric end) as earned
        from public.assessment_attempt_scores s, jsonb_array_elements(s.item_results) with ordinality as t(x, ord)
       where s.attempt_id = p_attempt_id
    ) n
   where sc.attempt_id = p_attempt_id
  returning sc.points_earned into v_after;
  perform set_config('mastery_lab.rescore', 'off', true);
  return v_after - v_before;
end;
$$;

-- Accept an answer (or take it back). Says how many students' scores moved, by
-- how many points when it's the same for all, and how many the teacher had set
-- by hand (those stay). The Test student is in no count.
create function public.accept_test_answer(p_question_id uuid, p_position integer, p_answer text, p_unit text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_q      public.questions;
  v_key    text;
  v_parts  boolean;
  v_answer text := btrim(coalesce(p_answer, ''));
  v_done   integer;
  r        record;
  v_item   jsonb;
  v_right  integer;
  v_part   numeric;
  v_moved  numeric;
  v_moves  numeric[] := '{}';
  v_kids   uuid[] := '{}';
  v_byhand uuid[] := '{}';
begin
  select * into v_q from public.questions q where q.id = p_question_id and q.teacher_id = v_uid for update;
  if v_q.id is null then
    perform private.deny();
  end if;
  if p_on is null or p_position is null or char_length(v_answer) not between 1 and 500 then
    raise exception 'mastery_lab: choose an answer' using errcode = '22023';
  end if;
  if v_q.answer_type = 'number' then
    if p_position <> 0 or private.number_value(v_answer) is null then
      raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
    end if;
  elsif v_q.answer_type <> 'blanks'
     or not exists (select 1 from public.question_blank_keys k
                     where k.question_id = p_question_id and k.position = p_position and k.kind not in ('dropdown', 'bank')) then
    raise exception 'mastery_lab: only typed answers can be accepted later' using errcode = '22023';
  end if;
  v_key := private.answer_key(p_question_id, p_position, v_answer, p_unit);

  if p_on then
    insert into public.question_accepted_answers (question_id, position, answer, unit, match_key)
    values (p_question_id, p_position, v_answer, nullif(btrim(p_unit), ''), v_key)
    on conflict (question_id, position, match_key) do nothing;
  else
    delete from public.question_accepted_answers a
     where a.question_id = p_question_id and a.position = p_position and a.match_key = v_key;
  end if;
  get diagnostics v_done = row_count;
  if v_done = 0 then
    return jsonb_build_object('students', 0, 'points', null, 'by_hand', 0);
  end if;

  -- A paper being handed in right now is waited for; one handed in after this sees the change.
  perform 1 from public.assessment_attempts at
    where at.teacher_id = v_uid and at.status = 'in_progress'
      and exists (select 1 from public.assessment_attempt_items i where i.attempt_id = at.id and i.question_id = p_question_id)
    order by at.id for update;

  select coalesce(k.part_points, true) into v_parts from public.question_answer_keys k where k.question_id = p_question_id;
  for r in
    select at.id, at.student_id, i.points, x.item,
           exists (select 1 from private.test_attempt_score(at.id) s where s.overridden) as by_hand
      from public.assessment_attempt_items i
      join public.assessment_attempts at on at.id = i.attempt_id and at.teacher_id = v_uid
      join public.assessment_attempt_scores sc on sc.attempt_id = at.id
      cross join lateral (select e as item from jsonb_array_elements(sc.item_results) e where e ->> 'question_id' = p_question_id::text) x
     where i.question_id = p_question_id
     order by at.id
  loop
    v_item := r.item;
    if p_position = 0 then
      continue when v_item ->> 'typed' is null
        or private.answer_key(p_question_id, 0, v_item ->> 'typed', v_item ->> 'unit') is distinct from v_key;
      if p_on then
        continue when (v_item ->> 'correct')::boolean;
        v_item := v_item || '{"correct": true, "accepted": true}'::jsonb;
      else
        continue when not v_item ? 'accepted';
        v_item := (v_item - 'accepted') || '{"correct": false}'::jsonb;
        -- An answer accepted before its paper was handed in never had its share worked out.
        v_part := null;
        if v_item ->> 'off_part' in ('sig_figs', 'units') then
          select n.part_percent / 100 into v_part from public.question_number_rules n where n.question_id = p_question_id;
        end if;
        if coalesce(v_part, 0) > 0 then
          v_item := v_item || jsonb_build_object('part', round(v_part, 4));
        end if;
      end if;
    else
      continue when jsonb_typeof(v_item -> 'blanks') is distinct from 'array'
        or private.answer_key(p_question_id, p_position, v_item -> 'blanks' ->> (p_position - 1), null) is distinct from v_key;
      if p_on then
        continue when (v_item -> 'blank_results' ->> (p_position - 1))::boolean;
        v_item := v_item || jsonb_build_object('accepted', coalesce(v_item -> 'accepted', '[]'::jsonb) || to_jsonb(p_position));
      else
        continue when not coalesce(v_item -> 'accepted' @> to_jsonb(p_position), false);
        v_item := v_item || jsonb_build_object('accepted',
          (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(v_item -> 'accepted') e where e <> to_jsonb(p_position)));
        if v_item -> 'accepted' = '[]'::jsonb then
          v_item := v_item - 'accepted';
        end if;
      end if;
      v_item := jsonb_set(v_item, array['blank_results', (p_position - 1)::text], to_jsonb(p_on));
      select count(*) into v_right from jsonb_array_elements(v_item -> 'blank_results') e where e = 'true'::jsonb;
      v_item := v_item || jsonb_build_object(
        'right_blanks', v_right, 'correct', v_right = (v_item ->> 'blank_total')::integer,
        'part', case when v_parts or v_right = (v_item ->> 'blank_total')::integer
                     then round(v_right::numeric / (v_item ->> 'blank_total')::numeric, 4) else 0 end);
    end if;
    v_moved := private.rescore_item(r.id, p_question_id, v_item,
      case when (v_item ->> 'correct')::boolean then r.points
           when v_item ? 'part' then round(r.points * (v_item ->> 'part')::numeric, 2) else 0 end);
    if v_moved <> 0 and not private.is_test_student(r.student_id) then
      if r.by_hand then
        v_byhand := v_byhand || r.student_id;
      else
        v_kids := v_kids || r.student_id;
        v_moves := v_moves || abs(v_moved);
      end if;
    end if;
  end loop;
  return jsonb_build_object(
    'students', (select count(distinct x) from unnest(v_kids) x),
    'points', (select case when min(x) = max(x) then trim_scale(min(x)) end from unnest(v_moves) x),
    'by_hand', (select count(distinct x) from unnest(v_byhand) x));
end;
$$;

-- The typed answers marked wrong on a question in one assessment, every period
-- together, and those accepted since. The Test student is left out.
create function public.test_wrong_answers(p_assessment_id uuid, p_question_id uuid)
returns table ("position" integer, answer text, unit text, students integer, accepted boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.assessments a where a.id = p_assessment_id and a.teacher_id = v_uid)
     or not exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return query
  with items as (
    select at.student_id, e as item
      from public.assessment_assignments aa
      join public.assessment_attempts at on at.assignment_id = aa.id
      join public.assessment_attempt_scores sc on sc.attempt_id = at.id
      cross join lateral jsonb_array_elements(sc.item_results) e
     where aa.assessment_id = p_assessment_id and e ->> 'question_id' = p_question_id::text
       and not private.is_test_student(at.student_id)
  ), given as (
    select i.student_id, k.position, private.blank_text(i.item -> 'blanks' ->> (k.position - 1)) as answer, null::text as unit,
           (i.item -> 'blank_results' ->> (k.position - 1))::boolean as ok,
           coalesce(i.item -> 'accepted' @> to_jsonb(k.position), false) as accepted
      from items i
      join public.question_blank_keys k on k.question_id = p_question_id and k.kind not in ('dropdown', 'bank')
     where jsonb_typeof(i.item -> 'blanks') = 'array'
    union all
    select i.student_id, 0, i.item ->> 'typed', nullif(btrim(i.item ->> 'unit'), ''), (i.item ->> 'correct')::boolean, i.item ? 'accepted'
      from items i where i.item ->> 'typed' is not null
  )
  select g.position, mode() within group (order by g.answer), mode() within group (order by g.unit),
         count(distinct g.student_id)::integer, bool_or(g.accepted)
    from given g
   where g.answer <> '' and (g.accepted or not g.ok)
   group by g.position, private.answer_key(p_question_id, g.position, g.answer, g.unit)
   order by g.position, 4 desc, 2;
end;
$$;

-- Copies turn accepted answers into ordinary ones.
create or replace function private.copy_choices_key(p_from uuid, p_to uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v record;
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation, part_points)
  select p_to, null, k.explanation, k.part_points from public.question_answer_keys k where k.question_id = p_from;
  insert into public.question_choice_keys (question_id, choice_id)
  select p_to, nc.id
    from public.question_choice_keys k
    join public.question_choices oc on oc.id = k.choice_id
    join public.question_choices nc on nc.question_id = p_to and nc.position = oc.position
   where k.question_id = p_from;
  insert into public.question_blank_keys (question_id, position, kind, answers, correct_option, rule, match_case, shuffle, never, tolerance_kind, tolerance)
  select p_to, k.position, k.kind, k.answers, k.correct_option, k.rule, k.match_case, k.shuffle, k.never, k.tolerance_kind, k.tolerance
    from public.question_blank_keys k where k.question_id = p_from;
  -- Answers accepted after a test become ordinary right answers of the copy,
  -- where they can be seen and edited. (A blank checked as a number stays one.)
  for v in select a.position, a.answer from public.question_accepted_answers a where a.question_id = p_from and a.position > 0 order by a.id loop
    update public.question_blank_keys k
       set answers = k.answers || v.answer,
           never = array(select n from unnest(k.never) n where lower(private.blank_fold(n)) <> lower(private.blank_fold(v.answer)))
     where k.question_id = p_to and k.position = v.position and k.kind not in ('dropdown', 'bank')
       and cardinality(k.answers) < 10 and char_length(array_to_string(k.answers, '')) + char_length(v.answer) <= 5000
       and (private.blank_number(v.answer) is not null
            or exists (select 1 from unnest(k.answers) x where private.blank_text(x) <> '' and private.blank_number(x) is null));
  end loop;
end;
$$;

create or replace function private.copy_number_key(p_from uuid, p_to uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v record;
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  select p_to, null, k.explanation from public.question_answer_keys k where k.question_id = p_from;
  insert into public.question_number_keys (question_id, position, written, value, tolerance_kind, tolerance, low, high)
  select p_to, k.position, k.written, k.value, k.tolerance_kind, k.tolerance, k.low, k.high
    from public.question_number_keys k where k.question_id = p_from;
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases, convert_units, part_percent)
  select p_to, r.sig_figs, r.unit, r.unit_aliases, r.convert_units, r.part_percent from public.question_number_rules r where r.question_id = p_from;
  -- Answers accepted after a test become ordinary right answers of the copy:
  -- another number, or another spelling of the unit.
  for v in select a.answer, a.unit, c.off_part
             from public.question_accepted_answers a
             cross join lateral private.check_number_spec(private.number_spec(p_from), a.answer, a.unit) c
            where a.question_id = p_from order by a.id loop
    if v.off_part = 'number' then
      insert into public.question_number_keys (question_id, position, written, value, tolerance_kind)
      select p_to, max(k.position) + 1, v.answer, private.number_value(v.answer), 'exact'
        from public.question_number_keys k where k.question_id = p_to having max(k.position) < 10;
    elsif v.off_part = 'units' and btrim(coalesce(v.unit, '')) <> '' then
      update public.question_number_rules r set unit_aliases = r.unit_aliases || btrim(v.unit)
       where r.question_id = p_to and r.unit is not null and cardinality(r.unit_aliases) < 10
         and not btrim(v.unit) = any (r.unit_aliases);
    end if;
  end loop;
end;
$$;

revoke all on function private.answer_key(uuid, integer, text, text) from public, anon, authenticated, service_role;
revoke all on function private.answer_accepted(uuid, integer, text, text) from public, anon, authenticated, service_role;
revoke all on function private.tg_attempt_scores_kept() from public, anon, authenticated, service_role;
revoke all on function private.rescore_item(uuid, uuid, jsonb, numeric) from public, anon, authenticated, service_role;
revoke all on function public.accept_test_answer(uuid, integer, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.accept_test_answer(uuid, integer, text, text, boolean) to authenticated;
revoke all on function public.test_wrong_answers(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.test_wrong_answers(uuid, uuid) to authenticated;
