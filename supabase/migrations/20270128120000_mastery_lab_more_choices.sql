-- K1: up to 20 answer choices (docs/canvas-import-phase-2-design.md, step 1).
--
-- 2 to 6 becomes 2 to 20 everywhere the database checks it: questions in
-- banks and tests, video questions, and the shuffled order a practice card
-- keeps. Only limits are raised: every existing question, card and answer
-- reads exactly as before.

alter table public.attempt_items drop constraint attempt_items_choice_order_check;
alter table public.attempt_items add constraint attempt_items_choice_order_check
  check (cardinality(choice_order) = 0 or cardinality(choice_order) between 2 and 20);

alter table public.video_question_choices drop constraint video_question_choices_position_check;
alter table public.video_question_choices add constraint video_question_choices_position_check
  check (position between 1 and 20);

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
  elsif v_type = 'choice' then
    select count(*) into v_choices from public.question_choices ch where ch.question_id = p_question_id;
    if v_choices not between 2 and 20 then
      raise exception 'mastery_lab: active question % must have 2-20 choices (has %)', p_question_id, v_choices
        using errcode = '23514';
    end if;
    if not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is not null)
       or exists (select 1 from public.question_number_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id
        using errcode = '23514';
    end if;
  end if;
end;
$$;

create or replace function private.write_question_children(
  p_question_id uuid,
  p_choices text[],
  p_correct_index integer,
  p_explanation text
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_n int := coalesce(cardinality(p_choices), 0);
  v_correct uuid;
begin
  if v_n not between 2 and 20 then
    raise exception 'mastery_lab: a question needs 2-20 choices' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_choices) as c where c is null or btrim(c) = '') then
    raise exception 'mastery_lab: choices cannot be blank' using errcode = '22023';
  end if;
  if p_correct_index is null or p_correct_index not between 1 and v_n then
    raise exception 'mastery_lab: correct_index must be between 1 and %', v_n using errcode = '22023';
  end if;

  insert into public.question_choices (question_id, body, position)
  select p_question_id, btrim(c.body), c.ord::int
  from unnest(p_choices) with ordinality as c(body, ord);

  select ch.id into v_correct
  from public.question_choices ch
  where ch.question_id = p_question_id and ch.position = p_correct_index;

  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, v_correct, nullif(btrim(p_explanation), ''));
end;
$$;

create or replace function private.check_video_question(p_video public.videos, p_kind text, p_at integer, p_fields jsonb)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_key    text;
  v_n      integer;
  v_course uuid := (select a.course_id from public.activities a where a.video_id = p_video.id);
begin
  if p_video.source = 'drive' then
    raise exception 'mastery_lab: Google Drive videos can''t have questions' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('choice', 'reflection', 'number') then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if p_fields is null or jsonb_typeof(p_fields) <> 'object' then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_fields) loop
    if v_key not in ('prompt', 'choices', 'correct_index', 'number', 'points', 'graded', 'objective_id', 'rewatch_from', 'feedback') then
      raise exception 'mastery_lab: invalid question' using errcode = '22023';
    end if;
  end loop;
  if p_at is not null and (p_at < coalesce(p_video.start_seconds, 0)
       or p_at > coalesce(p_video.end_seconds, p_video.duration_seconds, 86400)) then
    raise exception 'mastery_lab: put the question inside the part students watch' using errcode = '22023';
  end if;
  if p_fields ? 'prompt' and (jsonb_typeof(p_fields->'prompt') <> 'string'
       or char_length(btrim(p_fields->>'prompt')) not between 1 and 5000) then
    raise exception 'mastery_lab: write the question' using errcode = '22023';
  end if;
  if p_fields ? 'choices' then
    if p_kind <> 'choice' or jsonb_typeof(p_fields->'choices') <> 'array' then
      raise exception 'mastery_lab: invalid question' using errcode = '22023';
    end if;
    v_n := jsonb_array_length(p_fields->'choices');
    if v_n not between 2 and 20 then
      raise exception 'mastery_lab: a question needs 2 to 20 choices' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_fields->'choices') c
                where jsonb_typeof(c) <> 'string' or char_length(btrim(c #>> '{}')) not between 1 and 1000) then
      raise exception 'mastery_lab: choices can''t be blank' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'correct_index' and (p_kind <> 'choice' or jsonb_typeof(p_fields->'correct_index') <> 'number'
       or (p_fields->>'correct_index') !~ '^([1-9]|1[0-9]|20)$') then
    raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
  end if;
  if p_fields ? 'number' then
    if p_kind <> 'number' then
      raise exception 'mastery_lab: invalid question' using errcode = '22023';
    end if;
    perform private.valid_number_spec(p_fields->'number');
  end if;
  if p_fields ? 'points' and (jsonb_typeof(p_fields->'points') <> 'number'
       or (p_fields->>'points')::numeric <= 0 or (p_fields->>'points')::numeric > 100
       or (p_fields->>'points')::numeric <> round((p_fields->>'points')::numeric, 2)) then
    raise exception 'mastery_lab: points are more than 0, up to 100' using errcode = '22023';
  end if;
  if p_fields ? 'graded' and jsonb_typeof(p_fields->'graded') <> 'boolean' then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if p_fields ? 'objective_id' and jsonb_typeof(p_fields->'objective_id') <> 'null' then
    if jsonb_typeof(p_fields->'objective_id') <> 'string'
       or (p_fields->>'objective_id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from public.learning_objectives lo
                       where lo.id = (p_fields->>'objective_id')::uuid and lo.teacher_id = p_video.teacher_id
                         and lo.kind <> 'test_only')
       or not private.skill_in_course((p_fields->>'objective_id')::uuid, v_course) then
      raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'rewatch_from' and jsonb_typeof(p_fields->'rewatch_from') <> 'null'
     and (jsonb_typeof(p_fields->'rewatch_from') <> 'number' or (p_fields->>'rewatch_from') !~ '^[0-9]{1,5}$') then
    raise exception 'mastery_lab: invalid rewatch time' using errcode = '22023';
  end if;
  if p_fields ? 'feedback' and jsonb_typeof(p_fields->'feedback') not in ('string', 'null') then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  if char_length(coalesce(p_fields->>'feedback', '')) > 2000 then
    raise exception 'mastery_lab: feedback can be at most 2000 characters' using errcode = '22023';
  end if;
end;
$$;

