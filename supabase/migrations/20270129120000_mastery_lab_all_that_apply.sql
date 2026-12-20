-- =============================================================================
-- K2: All that apply (docs/canvas-import-phase-2-design.md, step 1;
-- docs/review/all-that-apply.md). A question can now have several right
-- choices; the student ticks every one that applies.
--
--   1. questions.answer_type gains 'choices'. Its right choices live in
--      question_choice_keys, teacher-only like question_answer_keys (whose
--      row keeps the explanation, with no single right choice). The freeze
--      (I6) and validity (I7) rules cover it.
--   2. The check: private.check_choices_answer returns right/wrong and how
--      many right and wrong boxes were ticked. Practice and skill status:
--      right only when exactly the right boxes are ticked. Assessments: part
--      points, (right ticked - wrong ticked) / right answers, never below 0.
--   3. Writing: create_choices_question, update_choices_question,
--      create_test_choices_question; duplicating a question, copying a skill
--      and duplicating an assessment copy the key. Videos don't take them yet.
--   4. Practice: question_responses.selected_choice_ids; submit_choices_response.
--   5. Assessments: assessment_answers.choice_ids; save_assessment_choices_answer;
--      grading, the paper, the review, the live view and the results learn it.
--   6. The Canvas import makes them from multiple-answer questions.
--
-- Nothing here changes how existing questions, answers, attempts, scores or
-- grades are read: every existing row is a 'choice' or 'number' question and
-- every new branch is for 'choices' only.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The type and the key
-- -----------------------------------------------------------------------------

alter table public.questions drop constraint questions_answer_type_check;
alter table public.questions
  add constraint questions_answer_type_check check (answer_type in ('choice', 'number', 'choices'));

-- One row per right choice of an All that apply question.
create table public.question_choice_keys (
  question_id  uuid not null references public.questions (id) on delete cascade,
  choice_id    uuid not null,
  primary key (question_id, choice_id),
  -- Editing a draft rewrites its choices: their keys go with them.
  constraint question_choice_keys_choice_fk foreign key (question_id, choice_id)
    references public.question_choices (question_id, id) on delete cascade
);

alter table public.question_choice_keys enable row level security;
-- Teachers only, like question_answer_keys: students never read a key.
create policy question_choice_keys_select on public.question_choice_keys
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
revoke all on public.question_choice_keys from public, anon, authenticated, service_role;
grant select on public.question_choice_keys to authenticated;

create trigger question_choice_keys_frozen
  before insert or update or delete on public.question_choice_keys
  for each row execute function private.tg_question_children_frozen();
create constraint trigger question_choice_keys_valid_check
  after insert or update or delete on public.question_choice_keys
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();

-- I7: an active All that apply question has 2-20 choices, a key row (its
-- explanation) with no single choice, and at least one right choice.
create or replace function private.assert_question_valid(p_question_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_choices int;
  v_type text;
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id and q.status = 'active';
  if v_type = 'number' then
    if exists (select 1 from public.question_choices ch where ch.question_id = p_question_id) then
      raise exception 'mastery_lab: active number question % can''t have choices', p_question_id using errcode = '23514';
    end if;
    if not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is null)
       or not exists (select 1 from public.question_number_keys k where k.question_id = p_question_id)
       or not exists (select 1 from public.question_number_rules r where r.question_id = p_question_id) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
    end if;
  elsif v_type in ('choice', 'choices') then
    select count(*) into v_choices from public.question_choices ch where ch.question_id = p_question_id;
    if v_choices not between 2 and 20 then
      raise exception 'mastery_lab: active question % must have 2-20 choices (has %)', p_question_id, v_choices
        using errcode = '23514';
    end if;
    if exists (select 1 from public.question_number_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
    end if;
    if v_type = 'choice' then
      if not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is not null)
         or exists (select 1 from public.question_choice_keys k where k.question_id = p_question_id) then
        raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
      end if;
    elsif not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is null)
          or not exists (select 1 from public.question_choice_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
    end if;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. The check
-- -----------------------------------------------------------------------------

-- The right choices, in the question's own order (to show "The answers: A and C").
create function private.right_choice_ids(p_question_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(ch.id order by ch.position), '[]'::jsonb)
    from public.question_choice_keys k
    join public.question_choices ch on ch.id = k.choice_id
   where k.question_id = p_question_id;
$$;

-- Ticked boxes against the key. Right only when exactly the right ones are
-- ticked. A box that isn't one of the question's choices is refused.
create function private.check_choices_answer(
  p_question_id uuid, p_ids uuid[],
  out is_correct boolean, out right_ticked integer, out wrong_ticked integer, out right_total integer
)
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    raise exception 'mastery_lab: tick at least one box' using errcode = '22023';
  end if;
  if cardinality(p_ids) > 20
     or (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids)
     or exists (select 1 from unnest(p_ids) x
                 where not exists (select 1 from public.question_choices ch where ch.question_id = p_question_id and ch.id = x)) then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  end if;
  select count(*) filter (where k.choice_id = any (p_ids)), count(*)
    into right_ticked, right_total
    from public.question_choice_keys k where k.question_id = p_question_id;
  wrong_ticked := cardinality(p_ids) - right_ticked;
  is_correct := right_total > 0 and right_ticked = right_total and wrong_ticked = 0;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Writing
-- -----------------------------------------------------------------------------

-- Turns a question just written as one answer (with its first right choice)
-- into All that apply with every right choice (1-based positions).
create function private.make_choices_key(p_question_id uuid, p_correct integer[])
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_n int;
begin
  select count(*) into v_n from public.question_choices ch where ch.question_id = p_question_id;
  if p_correct is null or cardinality(p_correct) = 0 or array_position(p_correct, null) is not null then
    raise exception 'mastery_lab: tick at least one right answer' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(p_correct) x) <> cardinality(p_correct)
     or exists (select 1 from unnest(p_correct) x where x not between 1 and v_n) then
    raise exception 'mastery_lab: the right answers must be among the choices' using errcode = '22023';
  end if;
  update public.questions q set answer_type = 'choices', updated_at = now() where q.id = p_question_id;
  update public.question_answer_keys k set correct_choice_id = null where k.question_id = p_question_id;
  insert into public.question_choice_keys (question_id, choice_id)
  select p_question_id, ch.id from public.question_choices ch
   where ch.question_id = p_question_id and ch.position = any (p_correct);
end;
$$;

-- The first right answer, after the checks make_choices_key repeats.
create function private.first_right(p_correct integer[])
returns integer
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_correct is null or cardinality(p_correct) = 0 or array_position(p_correct, null) is not null then
    raise exception 'mastery_lab: tick at least one right answer' using errcode = '22023';
  end if;
  return p_correct[1];
end;
$$;

-- A new All that apply question (a draft), like create_question.
create function public.create_choices_question(
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct integer[],
  p_explanation text,
  p_shuffle_choices boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.create_question(p_objective_id, p_prompt, p_choices, private.first_right(p_correct), p_explanation, p_shuffle_choices);
  perform private.make_choices_key(v_id, p_correct);
  return v_id;
end;
$$;

-- Like update_question (a never-issued question of any type becomes All that apply).
create function public.update_choices_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct integer[],
  p_explanation text,
  p_shuffle_choices boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.update_question(p_question_id, p_objective_id, p_prompt, p_choices, private.first_right(p_correct),
                                 p_explanation, p_shuffle_choices);
  perform private.make_choices_key(p_question_id, p_correct);
end;
$$;

-- Like create_test_question, for All that apply.
create function public.create_test_choices_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct integer[],
  p_explanation text,
  p_points numeric,
  p_shuffle_choices boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  v_id := public.create_test_question(p_assessment_id, p_objective_id, p_prompt, p_choices, private.first_right(p_correct),
                                      p_explanation, p_points, p_shuffle_choices);
  perform private.allow_test_writes();
  perform private.make_choices_key(v_id, p_correct);
  return v_id;
end;
$$;

-- Copies an All that apply key (its explanation row and right choices, by
-- position) once the copy's choices are in.
create function private.copy_choices_key(p_from uuid, p_to uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  select p_to, null, k.explanation from public.question_answer_keys k where k.question_id = p_from;
  insert into public.question_choice_keys (question_id, choice_id)
  select p_to, nc.id
    from public.question_choice_keys k
    join public.question_choices oc on oc.id = k.choice_id
    join public.question_choices nc on nc.question_id = p_to and nc.position = oc.position
   where k.question_id = p_from;
end;
$$;

-- duplicate_question, copy_skill and duplicate_assessment copy an All that apply key.
create or replace function public.duplicate_question(p_question_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_src record;
  v_id  uuid;
  v_choices text[];
  v_correct int;
  v_explanation text;
begin
  select q.* into v_src from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_src.objective_id for share;        -- L4 sh
  if exists (select 1 from public.learning_objectives lo
             where lo.id = v_src.objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  select array_agg(ch.body order by ch.position) into v_choices
  from public.question_choices ch where ch.question_id = p_question_id;
  select ch.position, k.explanation into v_correct, v_explanation
  from public.question_answer_keys k
  join public.question_choices ch on ch.id = k.correct_choice_id
  where k.question_id = p_question_id;

  insert into public.questions (teacher_id, objective_id, prompt, status, revised_from_id, shuffle_choices, answer_type)
  values (v_uid, v_src.objective_id, v_src.prompt, 'draft', p_question_id, v_src.shuffle_choices, v_src.answer_type)
  returning id into v_id;
  if v_src.answer_type = 'number' then
    perform private.copy_number_key(p_question_id, v_id);
  end if;
  if v_choices is not null then
    insert into public.question_choices (question_id, body, position)
    select v_id, c.body, c.ord::int from unnest(v_choices) with ordinality as c(body, ord);
    if v_correct is not null then
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_id, ch.id, v_explanation from public.question_choices ch
      where ch.question_id = v_id and ch.position = v_correct;
    end if;
  end if;
  if v_src.answer_type = 'choices' then
    perform private.copy_choices_key(p_question_id, v_id);
  end if;
  return v_id;
end;
$$;

create or replace function public.copy_skill(p_objective_id uuid, p_course_id uuid, p_unit_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_src   public.learning_objectives;
  v_id    uuid;
  v_q     record;
  v_new_q uuid;
begin
  select * into v_src from public.learning_objectives lo where lo.id = p_objective_id and lo.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for share;              -- L4 sh

  insert into public.learning_objectives
    (teacher_id, course_id, unit_id, position, code, title, description, copied_from_id)
  values
    (v_uid, p_course_id, p_unit_id, private.skill_count(p_course_id, p_unit_id, null) + 1,
     v_src.code, v_src.title, v_src.description, v_src.id)
  returning id into v_id;

  for v_q in
    select q.id, q.prompt, q.status, q.shuffle_choices, q.answer_type
      from public.questions q
     where q.objective_id = p_objective_id and q.status in ('draft', 'active')
     order by q.created_at, q.id
  loop
    insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id, answer_type)
    values (v_uid, v_id, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id, v_q.answer_type)
    returning id into v_new_q;
    if v_q.answer_type = 'number' then
      perform private.copy_number_key(v_q.id, v_new_q);
    end if;
    insert into public.question_choices (question_id, body, position)
    select v_new_q, ch.body, ch.position from public.question_choices ch where ch.question_id = v_q.id;
    insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
    select v_new_q, nc.id, k.explanation
      from public.question_answer_keys k
      join public.question_choices oc on oc.id = k.correct_choice_id
      join public.question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
    if v_q.answer_type = 'choices' then
      perform private.copy_choices_key(v_q.id, v_new_q);
    end if;
  end loop;
  return v_id;
end;
$$;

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
      insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id, answer_type)
      values (v_uid, v_skill, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id, v_q.answer_type)
      returning id into v_new_q;
      if v_q.answer_type = 'number' then
        perform private.copy_number_key(v_q.id, v_new_q);
      end if;
      insert into public.question_choices (question_id, body, position)
      select v_new_q, ch.body, ch.position from public.question_choices ch where ch.question_id = v_q.id;
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_new_q, nc.id, k.explanation
        from public.question_answer_keys k
        join public.question_choices oc on oc.id = k.correct_choice_id
        join public.question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
       where k.question_id = v_q.id;
      if v_q.answer_type = 'choices' then
        perform private.copy_choices_key(v_q.id, v_new_q);
      end if;
    else
      v_new_q := v_q.id;
    end if;
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_id, v_uid, v_item.position, 'question', v_new_q, v_item.points);
  end loop;
  return v_id;
end;
$$;

-- Videos take one-answer and number questions only, for now.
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
  if v_bank.answer_type = 'choices' then
    raise exception 'mastery_lab: All that apply questions can''t be added to a video yet' using errcode = '22023';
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

-- -----------------------------------------------------------------------------
-- 4. Practice
-- -----------------------------------------------------------------------------

-- The ticked boxes of an All that apply answer. Every existing row keeps its
-- choice or typed number; exactly one kind of answer per row.
alter table public.question_responses
  add column selected_choice_ids uuid[] check (selected_choice_ids is null or cardinality(selected_choice_ids) between 1 and 20);
alter table public.question_responses drop constraint question_responses_one_answer;
alter table public.question_responses
  add constraint question_responses_one_answer check (num_nonnulls(selected_choice_id, typed_answer, selected_choice_ids) = 1);

drop function private.record_practice_answer(uuid, uuid, text, text);

create function private.record_practice_answer(p_attempt_item_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null)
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
  if v_type = 'choices' then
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
    selected_choice_ids)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms,
    case when v_type = 'number' then p_typed end, case when v_type = 'number' then v_unit end, v_off,
    case when v_type = 'choices' then p_choice_ids end)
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

revoke all on function private.record_practice_answer(uuid, uuid, text, text, uuid[]) from public, anon, authenticated, service_role;

-- All that apply in practice: the ticked boxes (at least one). The same
-- checks, locks and replay as submit_response.
create function public.submit_choices_response(p_attempt_item_id uuid, p_choice_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_choice_ids is null or cardinality(p_choice_ids) = 0 then
    raise exception 'mastery_lab: tick at least one box' using errcode = '22023';
  end if;
  return private.record_practice_answer(p_attempt_item_id, null, null, null, p_choice_ids);
end;
$$;
revoke all on function public.submit_choices_response(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.submit_choices_response(uuid, uuid[]) to authenticated;

-- I26 checks ticked boxes with the same function.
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
  if new.selected_choice_ids is not null then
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

-- An answered All that apply card carries what was ticked and the right boxes.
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
                    'selected_choice_ids', qr.selected_choice_ids,
                    'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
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

-- -----------------------------------------------------------------------------
-- 5. Assessments
-- -----------------------------------------------------------------------------

alter table public.assessment_answers
  add column choice_ids uuid[] check (choice_ids is null or cardinality(choice_ids) between 1 and 20);
alter table public.assessment_answers
  add constraint assessment_answers_one_kind check (num_nonnulls(choice_id, typed_answer, choice_ids) <= 1);

drop function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean);

-- The body of saving, now also for ticked boxes (none clears the answer).
create function private.save_assessment_row(
  p_attempt_id uuid, p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
  p_flagged boolean, p_client_at timestamptz, p_number boolean, p_choice_ids uuid[] default null, p_multi boolean default false
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_at   public.assessment_attempts;
  v_type text;
  v_unit text := nullif(regexp_replace(btrim(coalesce(p_unit, '')), '\s+', ' ', 'g'), '');
  v_old  record;
  v_had  boolean := false;
  v_ids  uuid[] := case when cardinality(p_choice_ids) > 0 then p_choice_ids end;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null
     or not exists (select 1 from public.assessment_attempt_items i
                     where i.attempt_id = v_at.id and i.question_id = p_question_id) then
    perform private.deny();
  end if;
  -- A choice for a choice question, a typed number for a number question.
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  if v_type = 'choices' and not p_multi then
    raise exception 'mastery_lab: this question needs its boxes ticked' using errcode = '22023';
  end if;
  if v_type <> 'choices' and p_multi then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_multi and v_ids is not null then
    -- Refuses a box that isn't one of the question's choices.
    perform private.check_choices_answer(p_question_id, v_ids);
  end if;
  if v_type = 'number' and not p_number then
    raise exception 'mastery_lab: this question needs a typed answer' using errcode = '22023';
  end if;
  if v_type <> 'number' and p_number then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_number then
    if p_typed is not null and private.number_value(p_typed) is null then
      raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
    end if;
    if p_typed is null or not exists (select 1 from public.question_number_rules r
                                       where r.question_id = p_question_id and r.unit is not null) then
      v_unit := null;
    end if;
    if char_length(v_unit) > 30 then
      raise exception 'mastery_lab: the unit is too long' using errcode = '22023';
    end if;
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

  select an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids into v_old from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  v_had := found;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, typed_answer, typed_unit, choice_ids, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, p_typed, v_unit, v_ids, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, typed_answer = excluded.typed_answer, typed_unit = excluded.typed_unit,
                choice_ids = excluded.choice_ids, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if (p_choice_id, p_typed, v_unit, v_ids) is distinct from (v_old.choice_id, v_old.typed_answer, v_old.typed_unit, v_old.choice_ids)
     and (v_had or p_choice_id is not null or p_typed is not null or v_ids is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null and p_typed is null and v_ids is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

revoke all on function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean, uuid[], boolean)
  from public, anon, authenticated, service_role;

-- Ticked boxes on an assessment (an empty list clears the answer).
create function public.save_assessment_choices_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_choice_ids uuid[],
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.save_assessment_row(p_attempt_id, p_question_id, null, null, null, p_flagged, p_client_at, false, p_choice_ids, true);
$$;
revoke all on function public.save_assessment_choices_answer(uuid, uuid, uuid[], boolean, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_assessment_choices_answer(uuid, uuid, uuid[], boolean, timestamptz) to authenticated;

drop function private.assessment_item_result(uuid, uuid, text, text);

-- One item's result: an All that apply item also has its part.
create function private.assessment_item_result(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null)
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
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
  -- All that apply: part of the question's points, (right ticked - wrong
  -- ticked) / right answers, never below 0, and 0 for ticking every box.
  -- 'correct' only when exactly right.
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
    select c.is_correct, c.off_part into v_ok, v_off from private.check_number_answer(p_question_id, p_typed, p_unit) c;
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', coalesce(v_ok, false),
                              'typed', p_typed, 'unit', p_unit,
                              'value', trim_scale(private.number_value(p_typed))::text,
                              'off_part', case when coalesce(v_ok, false) then null else v_off end);
  end if;
  select k.correct_choice_id into v_key from public.question_answer_keys k where k.question_id = p_question_id;
  return jsonb_build_object('question_id', p_question_id, 'choice_id', p_choice_id,
                            'correct', coalesce(p_choice_id = v_key, false));
end;
$$;

revoke all on function private.assessment_item_result(uuid, uuid, text, text, uuid[]) from public, anon, authenticated, service_role;

-- Grading: part points for All that apply only; every other item as before.
create or replace function private.grade_assessment_attempt(p_attempt_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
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

  with r as (
    select i.position, i.points,
           private.assessment_item_result(i.question_id, an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids) as res
      from public.assessment_attempt_items i
      left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
     where i.attempt_id = p_attempt_id
  )
  , p as (
    select r.*, case when (r.res->>'correct')::boolean then r.points
                     when r.res ? 'part' then round(r.points * (r.res->>'part')::numeric, 2)
                     else 0 end as earned
      from r
  )
  select coalesce(jsonb_agg(p.res || jsonb_build_object('points', p.earned) order by p.position), '[]'::jsonb),
         coalesce(sum(p.earned), 0),
         coalesce(sum(p.points), 0)
    into v_results, v_earned, v_possible
    from p;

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

-- The paper carries the ticked boxes.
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
           'choice_ids', an.choice_ids,
           'flagged', coalesce(an.flagged, false))
           order by i.position), '[]'::jsonb)
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
   where i.attempt_id = p_attempt_id;
$$;

-- The review once answers are shown.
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
               -- All that apply: what was ticked, the right boxes and the part earned.
               'choice_ids', r.value->'choice_ids',
               'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
               'part', (r.value->>'part')::numeric,
               'earned', (r.value->>'points')::numeric,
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

-- The live view counts ticked boxes as answered.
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
                                 where an.attempt_id = at.id and (an.choice_id is not null or an.typed_answer is not null
                                                                    or an.choice_ids is not null)),
                   'questions', (select count(*) from public.assessment_attempt_items i where i.attempt_id = at.id),
                   'departures', (select count(*) from public.assessment_events ev
                                   where ev.attempt_id = at.id and ev.kind = 'left'
                                     and not exists (select 1 from public.assessment_events x where x.excuses_event_id = ev.id)),
                   'away', aw.away,
                   'lost_at', lost.occurred_at,
                   'paused_at', at.paused_at,
                   'paused_seconds', coalesce(at.paused_seconds, 0),
                   'attempt_number', at.attempt_number,
                   'attempts_allowed', coalesce(ss.attempts_allowed, 1),
                   'code_locked', private.code_locked(aa.id, e.student_id)) as s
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
                                 'time_added', 'paused', 'unpaused', 'reloaded', 'code_wrong', 'code_unlocked')
               order by ev.id desc limit 200) ev), '[]'::jsonb)
  );
end;
$$;

-- Results by question: ticked boxes count as answered. Every column is as before.
create or replace view public.assessment_item_stats
with (security_invoker = true) as
with results as (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct,
         r.value->>'typed' as typed, r.value->>'value' as typed_value,
         r.value->'choice_ids' as choice_ids
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral jsonb_array_elements(sc.item_results) r(value)
    join public.assessment_attempt_items i
      on i.attempt_id = at.id and i.question_id = (r.value->>'question_id')::uuid
    join public.questions q on q.id = i.question_id
   where at.teacher_id = (select auth.uid())
)
select r.assignment_id as assessment_assignment_id, r.teacher_id, r.question_id, r.objective_id,
       count(*)::int as on_paper,
       (count(r.choice_id) + count(r.typed) + count(nullif(r.choice_ids, 'null'::jsonb)))::int as answered,
       count(*) filter (where r.correct)::int as right_count,
       round(100.0 * count(*) filter (where r.correct) / count(*), 1) as share_right,
       w.choice_id as top_wrong_choice_id,
       coalesce(w.n, 0)::int as top_wrong_count,
       v.typed_value as top_wrong_value,
       coalesce(v.n, 0)::int as top_wrong_value_count
  from results r
  left join lateral (
    select r2.choice_id, count(*) as n
      from results r2
     where r2.assignment_id = r.assignment_id and r2.question_id = r.question_id
       and r2.choice_id is not null and not r2.correct
     group by r2.choice_id
     order by count(*) desc, r2.choice_id
     limit 1
  ) w on true
  left join lateral (
    select r3.typed_value, count(*) as n
      from results r3
     where r3.assignment_id = r.assignment_id and r3.question_id = r.question_id
       and r3.typed_value is not null and not r3.correct
     group by r3.typed_value
     order by count(*) desc, r3.typed_value
     limit 1
  ) v on true
 group by r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n, v.typed_value, v.n;

-- Course import: an All that apply question from Canvas.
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
    if jsonb_typeof(v_q -> 'correctSet') = 'array' then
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

-- Course import: an All that apply question typed into a quiz that becomes an assessment.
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
          if v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'number') = 'object' then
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
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet') = 'array' then
            -- All that apply typed into the quiz (K2): every right choice, 1-based.
            v_q := public.create_test_choices_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              array(select (jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet'))::integer),
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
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

-- -----------------------------------------------------------------------------
-- 6. Grants
-- -----------------------------------------------------------------------------

revoke all on function private.right_choice_ids(uuid) from public, anon, authenticated, service_role;
revoke all on function private.check_choices_answer(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.make_choices_key(uuid, integer[]) from public, anon, authenticated, service_role;
revoke all on function private.first_right(integer[]) from public, anon, authenticated, service_role;
revoke all on function private.copy_choices_key(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.create_choices_question(uuid, text, text[], integer[], text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.create_choices_question(uuid, text, text[], integer[], text, boolean) to authenticated;
revoke all on function public.update_choices_question(uuid, uuid, text, text[], integer[], text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.update_choices_question(uuid, uuid, text, text[], integer[], text, boolean) to authenticated;
revoke all on function public.create_test_choices_question(uuid, uuid, text, text[], integer[], text, numeric, boolean) from public, anon, authenticated, service_role;
grant execute on function public.create_test_choices_question(uuid, uuid, text, text[], integer[], text, numeric, boolean) to authenticated;
