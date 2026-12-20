-- N4: number answers in unit videos (docs/number-and-picture-questions-design.md,
-- "Videos"; docs/review/video-number-answers.md).
--
-- A video question can now be a Number question: the same key as the
-- question bank's (accepted answers with how close counts, sig figs,
-- units), checked by the same function (private.check_number_spec). Tries,
-- hints, rewatch and scoring work as for multiple choice.
--
-- Nothing already stored changes: existing questions stay 'choice' or
-- 'reflection', existing answers keep their columns (the new ones are null).

-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

alter table public.video_questions drop constraint video_questions_kind_check;
alter table public.video_questions
  add constraint video_questions_kind_check check (kind in ('choice', 'reflection', 'number'));
alter table public.video_questions drop constraint video_questions_reflection_ungraded;
alter table public.video_questions
  add constraint video_questions_reflection_ungraded check (kind in ('choice', 'number') or not graded);

-- A number question's key, in the editor's form (private.valid_number_spec):
-- {"answers": [{"kind", "written", "tolerance"} | {"kind": "range", "low", "high"}],
--  "sig_figs", "unit", "unit_aliases"}. Teachers only, like video_question_keys.
create table public.video_question_number_keys (
  question_id  uuid primary key references public.video_questions (id) on delete cascade,
  teacher_id   uuid not null,
  spec         jsonb not null check (jsonb_typeof(spec) = 'object' and jsonb_typeof(spec -> 'answers') = 'array'
                                     and octet_length(spec::text) <= 20000)
);
alter table public.video_question_number_keys enable row level security;
create policy video_question_number_keys_select on public.video_question_number_keys
  for select to authenticated using (teacher_id = (select auth.uid()));
revoke all on public.video_question_number_keys from public, anon, authenticated, service_role;
grant select on public.video_question_number_keys to authenticated;

-- A number try: the typed number (plain form) stays in text_answer; the
-- unit typed and which part was off ('number', 'sig_figs', 'units') beside it.
alter table public.video_answers
  add column typed_unit text check (typed_unit is null or char_length(typed_unit) <= 30),
  add column off_part text check (off_part is null or off_part in ('number', 'sig_figs', 'units'));

-- -----------------------------------------------------------------------------
-- 2. Helpers
-- -----------------------------------------------------------------------------

-- The key as private.check_number_spec reads it (each answer's value added).
create function private.video_number_check_spec(p_spec jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'answers', coalesce((select jsonb_agg(case when a.x ->> 'kind' = 'range' then a.x
                                               else a.x || jsonb_build_object('value', private.number_value(a.x ->> 'written')::text) end
                                          order by a.ord)
                           from jsonb_array_elements(p_spec -> 'answers') with ordinality as a(x, ord)), '[]'::jsonb),
    'sig_figs', p_spec -> 'sig_figs',
    'unit', p_spec -> 'unit',
    'unit_aliases', coalesce(p_spec -> 'unit_aliases', '[]'::jsonb));
$$;

-- What a student is shown as the right answer: the first accepted answer
-- and the unit ("The answer: 0.250 M"), never the window or other answers
-- (as private.number_answer_shown for the bank).
create function private.video_number_shown(p_question_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('written', k.spec #>> '{answers,0,written}', 'kind', k.spec #>> '{answers,0,kind}',
                            'low', k.spec #>> '{answers,0,low}', 'high', k.spec #>> '{answers,0,high}',
                            'unit', k.spec ->> 'unit')
    from public.video_question_number_keys k
   where k.question_id = p_question_id;
$$;

revoke all on function private.video_number_check_spec(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.video_number_shown(uuid) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Teacher: writing one
-- -----------------------------------------------------------------------------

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
    if v_n not between 2 and 6 then
      raise exception 'mastery_lab: a question needs 2 to 6 choices' using errcode = '22023';
    end if;
    if exists (select 1 from jsonb_array_elements(p_fields->'choices') c
                where jsonb_typeof(c) <> 'string' or char_length(btrim(c #>> '{}')) not between 1 and 1000) then
      raise exception 'mastery_lab: choices can''t be blank' using errcode = '22023';
    end if;
  end if;
  if p_fields ? 'correct_index' and (p_kind <> 'choice' or jsonb_typeof(p_fields->'correct_index') <> 'number'
       or (p_fields->>'correct_index') !~ '^[1-6]$') then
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

create or replace function public.add_video_question(p_video_id uuid, p_kind text, p_at integer, p_fields jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_id    uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if p_at is null then
    raise exception 'mastery_lab: invalid question' using errcode = '22023';
  end if;
  perform private.check_video_question(v_video, p_kind, p_at, p_fields);
  if not p_fields ? 'prompt' then
    raise exception 'mastery_lab: write the question' using errcode = '22023';
  end if;
  if p_kind = 'choice' and not (p_fields ? 'choices' and p_fields ? 'correct_index') then
    raise exception 'mastery_lab: add the choices and choose the right answer' using errcode = '22023';
  end if;
  if p_kind = 'number' and not p_fields ? 'number' then
    raise exception 'mastery_lab: a number question needs 1 to 10 right answers' using errcode = '22023';
  end if;
  if (select count(*) from public.video_questions q where q.video_id = p_video_id) >= 50 then
    raise exception 'mastery_lab: a video can have up to 50 questions' using errcode = '23514';
  end if;
  if p_fields ? 'rewatch_from' and jsonb_typeof(p_fields->'rewatch_from') = 'number'
     and (p_fields->>'rewatch_from')::integer > p_at then
    raise exception 'mastery_lab: the rewatch has to start before the question' using errcode = '22023';
  end if;

  insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points,
                                      objective_id, rewatch_from, feedback)
  values (p_video_id, v_uid, p_at, p_kind,
          p_kind in ('choice', 'number') and coalesce((p_fields->>'graded')::boolean, true),
          btrim(p_fields->>'prompt'),
          coalesce((p_fields->>'points')::numeric, 1),
          (p_fields->>'objective_id')::uuid,
          (p_fields->>'rewatch_from')::integer,
          nullif(btrim(coalesce(p_fields->>'feedback', '')), ''))
  returning id into v_id;
  if p_kind = 'choice' then
    perform private.write_video_choices(v_id, v_uid, p_fields->'choices', (p_fields->>'correct_index')::integer);
  elsif p_kind = 'number' then
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    values (v_id, v_uid, private.valid_number_spec(p_fields->'number'));
  end if;
  update public.videos v set updated_at = now() where v.id = p_video_id;
  return v_id;
end;
$$;

create or replace function public.update_video_question(p_question_id uuid, p_fields jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_q       public.video_questions;
  v_video   public.videos;
  v_choices jsonb;
  v_correct integer;
  v_pending jsonb;
  v_spec    jsonb;
  v_scored  boolean;
begin
  select * into v_q from public.video_questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_q.id is null then
    perform private.deny();
  end if;
  v_video := private.lock_own_video(v_q.video_id, v_uid);
  perform 1 from public.video_questions q where q.id = p_question_id for no key update;
  perform private.check_video_question(v_video, v_q.kind, null, p_fields);
  v_scored := v_q.kind in ('choice', 'number');
  if p_fields ? 'number' then
    v_spec := private.valid_number_spec(p_fields->'number');
  end if;

  if private.video_has_answers(p_question_id) then
    -- A number question's right answer stays once students have answered
    -- (each try was checked against it, and that's what scored it).
    if v_spec is not null and v_spec is distinct from
         (select k.spec from public.video_question_number_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: students have answered this question, so its right answer can''t change. Add a new question instead'
        using errcode = '23514';
    end if;
    v_correct := (select c.position from public.video_question_keys k
                    join public.video_question_choices c on c.id = k.correct_choice_id
                   where k.question_id = p_question_id);
    if p_fields ? 'choices' and jsonb_array_length(p_fields->'choices')
             <> (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
      raise exception 'mastery_lab: students have answered this question, so it keeps its number of choices'
        using errcode = '23514';
    end if;
    -- The right answer, points and "counts toward the grade" wait as
    -- "not applied yet" until the teacher applies them (apply_video_changes);
    -- set back to what's applied, they stop waiting.
    v_pending := coalesce(v_q.pending, '{}'::jsonb);
    if p_fields ? 'graded' then
      v_pending := case when (v_scored and (p_fields->>'graded')::boolean) = v_q.graded then v_pending - 'graded'
                        else v_pending || jsonb_build_object('graded', v_scored and (p_fields->>'graded')::boolean) end;
    end if;
    if p_fields ? 'points' then
      v_pending := case when (p_fields->>'points')::numeric = v_q.points then v_pending - 'points'
                        else v_pending || jsonb_build_object('points', (p_fields->>'points')::numeric) end;
    end if;
    if p_fields ? 'correct_index' then
      if (p_fields->>'correct_index')::integer not between 1
           and (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
        raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
      end if;
      v_pending := case when (p_fields->>'correct_index')::integer = v_correct then v_pending - 'correct_index'
                        else v_pending || jsonb_build_object('correct_index', (p_fields->>'correct_index')::integer) end;
    end if;
    update public.video_questions q set pending = nullif(v_pending, '{}'::jsonb) where q.id = p_question_id;
    p_fields := p_fields - 'graded' - 'points';
    -- Rewording the choices in place keeps them (and students' answers).
    if p_fields ? 'choices' then
      update public.video_question_choices c
         set body = btrim(n.body #>> '{}')
        from jsonb_array_elements(p_fields->'choices') with ordinality as n(body, ord)
       where c.question_id = p_question_id and c.position = n.ord;
    end if;
    p_fields := p_fields - 'choices' - 'correct_index' - 'number';
    v_spec := null;
  end if;

  if v_q.kind = 'choice' and (p_fields ? 'choices' or p_fields ? 'correct_index') then
    v_choices := coalesce(p_fields->'choices',
                          (select jsonb_agg(c.body order by c.position) from public.video_question_choices c
                            where c.question_id = p_question_id));
    v_correct := coalesce((p_fields->>'correct_index')::integer,
                          (select c.position from public.video_question_keys k
                             join public.video_question_choices c on c.id = k.correct_choice_id
                            where k.question_id = p_question_id));
    if p_fields ? 'choices' then
      perform private.write_video_choices(p_question_id, v_uid, v_choices, v_correct);
    else
      if v_correct > (select count(*) from public.video_question_choices c where c.question_id = p_question_id) then
        raise exception 'mastery_lab: choose the right answer' using errcode = '22023';
      end if;
      update public.video_question_keys k
         set correct_choice_id = (select c.id from public.video_question_choices c
                                   where c.question_id = p_question_id and c.position = v_correct)
       where k.question_id = p_question_id;
    end if;
  end if;
  if v_q.kind = 'number' and v_spec is not null then
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    values (p_question_id, v_uid, v_spec)
    on conflict (question_id) do update set spec = excluded.spec;
  end if;

  update public.video_questions q
     set prompt = case when p_fields ? 'prompt' then btrim(p_fields->>'prompt') else q.prompt end,
         points = case when p_fields ? 'points' then (p_fields->>'points')::numeric else q.points end,
         graded = case when p_fields ? 'graded' then v_scored and (p_fields->>'graded')::boolean else q.graded end,
         objective_id = case when p_fields ? 'objective_id' then (p_fields->>'objective_id')::uuid else q.objective_id end,
         rewatch_from = case when p_fields ? 'rewatch_from' then (p_fields->>'rewatch_from')::integer else q.rewatch_from end,
         feedback = case when p_fields ? 'feedback' then nullif(btrim(coalesce(p_fields->>'feedback', '')), '') else q.feedback end,
         updated_at = now()
   where q.id = p_question_id;
  if (select q.rewatch_from > q.at_seconds from public.video_questions q where q.id = p_question_id) then
    raise exception 'mastery_lab: the rewatch has to start before the question' using errcode = '22023';
  end if;
  update public.videos v set updated_at = now() where v.id = v_q.video_id;
end;
$$;

-- "Pick from question bank": number questions come over too now; a
-- question with pictures doesn't (video questions have none yet).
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
  return v_id;
end;
$$;

-- "Save to question bank": a number question goes in as a number question.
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
  return v_id;
end;
$$;

-- Copies keep the number key.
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
                                        rewatch_from, feedback, bank_question_id)
    values (v_id, v_q.teacher_id, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position)
    select v_new_q, c.body, c.position from public.video_question_choices c where c.question_id = v_q.id;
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

-- -----------------------------------------------------------------------------
-- 4. Student: answering one
-- -----------------------------------------------------------------------------

-- Number tries: right by the key they were checked against (it can't change
-- once answered). The right answer is shown under the same rules as a
-- choice question's.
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
    'prompt', (p_q).prompt,
    'rewatchFrom', private.video_rewatch_from((p_q).id),
    'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body) order by c.position)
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

-- The choice/written answer refuses number questions (they have their own).
create or replace function public.answer_video_question(p_assignment_id uuid, p_question_id uuid, p_choice_id uuid, p_text text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_va      public.video_assignments;
  v_video   public.videos;
  v_q       public.video_questions;
  v_prog    public.video_progress;
  v_allowed integer;
  v_tries   integer;
  v_right   boolean;
  v_correct boolean;
  v_s       record;
begin
  v_va := private.my_open_video(p_assignment_id, v_uid);
  select * into v_video from public.videos v where v.id = v_va.video_id;
  select * into v_q from public.video_questions q where q.id = p_question_id and q.video_id = v_video.id;
  if v_q.id is null then
    perform private.deny();
  end if;
  if v_q.kind = 'number' then
    raise exception 'mastery_lab: type a number' using errcode = '22023';
  end if;
  -- One try at a time per student (and the furthest point as saved).
  select * into v_prog from public.video_progress p
   where p.assignment_id = v_va.id and p.student_id = v_uid
   for no key update;
  if v_prog.assignment_id is null or v_prog.furthest_seconds + 3 < v_q.at_seconds then
    raise exception 'mastery_lab: watch up to this question first' using errcode = '23514';
  end if;

  v_allowed := case when v_video.tries_per_question is null then null
                    else v_video.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                                 where s.assignment_id = v_va.id and s.student_id = v_uid), 0) end;
  select count(*)::int,
         coalesce(bool_or(a.correct or a.choice_id = (select k.correct_choice_id from public.video_question_keys k where k.question_id = v_q.id)), false)
    into v_tries, v_right
    from public.video_answers a
   where a.assignment_id = v_va.id and a.student_id = v_uid and a.question_id = v_q.id;
  if (v_q.kind = 'reflection' and v_tries > 0) or v_right
     or (v_q.kind = 'choice' and v_allowed is not null and v_tries >= v_allowed) then
    raise exception 'mastery_lab: you''ve already answered this question' using errcode = '23514';
  end if;

  if v_q.kind = 'choice' then
    if p_choice_id is null or p_text is not null
       or not exists (select 1 from public.video_question_choices c where c.id = p_choice_id and c.question_id = v_q.id) then
      raise exception 'mastery_lab: choose an answer' using errcode = '22023';
    end if;
    v_correct := p_choice_id = (select k.correct_choice_id from public.video_question_keys k where k.question_id = v_q.id);
    insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, choice_id, correct)
    values (v_va.id, v_va.class_id, v_uid, v_q.id, v_tries + 1, p_choice_id, coalesce(v_correct, false));
  else
    if p_choice_id is not null or p_text is null or char_length(btrim(p_text)) not between 1 and 5000 then
      raise exception 'mastery_lab: write your answer' using errcode = '22023';
    end if;
    insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, text_answer)
    values (v_va.id, v_va.class_id, v_uid, v_q.id, 1, btrim(p_text));
  end if;

  select * into v_s from private.video_scores(v_va.id, v_uid, null);
  return private.video_question_for_student(v_q, v_video, v_va.id, v_uid, v_allowed, v_s.finished_at is not null)
         || jsonb_build_object('correct', v_correct, 'finished', v_s.finished_at is not null,
                               'earned', v_s.earned, 'possible', v_s.possible, 'doneCount', v_s.done, 'total', v_s.total);
end;
$$;

-- A number try: the same tries and order rules, checked by the bank's check.
-- p_typed is the plain form the browser read ("0.250", "6.02e23"); p_unit
-- what they typed in the units box (ignored when the question asks none).
create function public.answer_video_number_question(p_assignment_id uuid, p_question_id uuid, p_typed text, p_unit text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_va      public.video_assignments;
  v_video   public.videos;
  v_q       public.video_questions;
  v_prog    public.video_progress;
  v_spec    jsonb;
  v_unit    text;
  v_allowed integer;
  v_tries   integer;
  v_right   boolean;
  v_check   record;
  v_s       record;
begin
  v_va := private.my_open_video(p_assignment_id, v_uid);
  select * into v_video from public.videos v where v.id = v_va.video_id;
  select * into v_q from public.video_questions q where q.id = p_question_id and q.video_id = v_video.id;
  if v_q.id is null then
    perform private.deny();
  end if;
  if v_q.kind <> 'number' then
    raise exception 'mastery_lab: choose an answer' using errcode = '22023';
  end if;
  -- Fail closed: a number question without its key can't be answered.
  select k.spec into v_spec from public.video_question_number_keys k where k.question_id = v_q.id;
  if v_spec is null then
    raise exception 'mastery_lab: this question isn''t ready yet. Tell your teacher' using errcode = '23514';
  end if;
  select * into v_prog from public.video_progress p
   where p.assignment_id = v_va.id and p.student_id = v_uid
   for no key update;
  if v_prog.assignment_id is null or v_prog.furthest_seconds + 3 < v_q.at_seconds then
    raise exception 'mastery_lab: watch up to this question first' using errcode = '23514';
  end if;

  v_allowed := case when v_video.tries_per_question is null then null
                    else v_video.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                                 where s.assignment_id = v_va.id and s.student_id = v_uid), 0) end;
  select count(*)::int, coalesce(bool_or(a.correct), false)
    into v_tries, v_right
    from public.video_answers a
   where a.assignment_id = v_va.id and a.student_id = v_uid and a.question_id = v_q.id;
  if v_right or (v_allowed is not null and v_tries >= v_allowed) then
    raise exception 'mastery_lab: you''ve already answered this question' using errcode = '23514';
  end if;

  if p_typed is null or btrim(p_typed) = '' then
    raise exception 'mastery_lab: type a number' using errcode = '22023';
  end if;
  v_unit := case when v_spec ->> 'unit' is not null then nullif(btrim(coalesce(p_unit, '')), '') end;
  select * into v_check from private.check_number_spec(private.video_number_check_spec(v_spec), btrim(p_typed), v_unit);
  insert into public.video_answers (assignment_id, class_id, student_id, question_id, try_number, text_answer,
                                    typed_unit, off_part, correct)
  values (v_va.id, v_va.class_id, v_uid, v_q.id, v_tries + 1, btrim(p_typed), v_unit, v_check.off_part, v_check.is_correct);

  select * into v_s from private.video_scores(v_va.id, v_uid, null);
  return private.video_question_for_student(v_q, v_video, v_va.id, v_uid, v_allowed, v_s.finished_at is not null)
         || jsonb_build_object('correct', v_check.is_correct, 'offPart', v_check.off_part, 'finished', v_s.finished_at is not null,
                               'earned', v_s.earned, 'possible', v_s.possible, 'doneCount', v_s.done, 'total', v_s.total);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Scores
-- -----------------------------------------------------------------------------

-- A number question scores like a choice question; a try is right when it
-- was checked right (its key can't change once answered).
create or replace function private.video_scores(p_assignment_id uuid, p_student_id uuid, p_until timestamptz)
returns table (earned numeric, possible numeric, done integer, total integer, finished_at timestamptz,
               answered integer, last_answer_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with va as (
    select va.id, va.video_id, va.teacher_id
      from public.video_assignments va
     where va.id = p_assignment_id
       and (p_student_id = (select auth.uid()) or va.teacher_id = (select auth.uid()))
  ), v as (
    select v.id,
           -- Only the teacher's own preview counts (a student setting it changes nothing).
           (coalesce(nullif(current_setting('mastery_lab.video_preview', true), ''), '-') = v.id::text
            and va.teacher_id = (select auth.uid())) as preview,
           v.pending_settings,
           v.later_try_credit as applied_credit,
           case when v.tries_per_question is null then null
                else v.tries_per_question + coalesce((select s.extra_tries from public.video_student_settings s
                                                       where s.assignment_id = p_assignment_id and s.student_id = p_student_id), 0)
           end as allowed
      from public.videos v join va on va.video_id = v.id
  ), qs as (
    select q.id, q.kind, v.allowed,
           case when v.preview then coalesce(v.pending_settings->>'later_try_credit', v.applied_credit) else v.applied_credit end as later_try_credit,
           case when v.preview then coalesce((q.pending->>'graded')::boolean, q.graded) else q.graded end as graded,
           case when v.preview then coalesce((q.pending->>'points')::numeric, q.points) else q.points end as points,
           case when v.preview and q.pending ? 'correct_index'
                then (select c.id from public.video_question_choices c
                       where c.question_id = q.id and c.position = (q.pending->>'correct_index')::integer)
                else (select k.correct_choice_id from public.video_question_keys k where k.question_id = q.id)
           end as key_id
      from v
      join public.video_questions q on q.video_id = v.id
  ), per as (
    select qs.*, t.*
      from qs
      cross join lateral (
        select count(*)::int as tries,
               min(a.try_number) filter (where case when qs.kind = 'number' then a.correct else a.choice_id = qs.key_id end) as right_try,
               min(a.answered_at) filter (where case when qs.kind = 'number' then a.correct else a.choice_id = qs.key_id end) as right_at,
               -- Right when they answered (the right answer may have changed since).
               min(a.answered_at) filter (where a.correct) as stopped_at,
               min(a.answered_at) as first_at,
               max(a.answered_at) as last_at
          from public.video_answers a
         where a.assignment_id = p_assignment_id and a.student_id = p_student_id and a.question_id = qs.id
           and a.answered_at <= coalesce(p_until, 'infinity'::timestamptz)
           and (qs.allowed is null or a.try_number <= qs.allowed)
      ) t
  ), scored as (
    select per.*,
           case when kind = 'reflection' then first_at
                when right_try is not null or stopped_at is not null then least(right_at, stopped_at)
                when allowed is not null and tries >= allowed then last_at end as done_at,
           case when kind in ('choice', 'number') and graded and right_try is not null
                then points * case when right_try = 1 or later_try_credit = 'full' then 1
                                   when later_try_credit = 'half' then 0.5 else 0 end
                else 0 end as earned_points
      from per
  )
  select coalesce(sum(earned_points), 0),
         coalesce(sum(points) filter (where kind in ('choice', 'number') and graded), 0),
         (count(*) filter (where done_at is not null))::int,
         count(*)::int,
         case when count(*) > 0 and count(*) filter (where done_at is null) = 0 then max(done_at) end,
         (count(*) filter (where tries > 0))::int,
         max(last_at)
    from scored;
$$;

create or replace function private.video_is_graded(p_video_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (exists (select 1 from public.videos v where v.id = p_video_id and v.teacher_id = (select auth.uid()))
          or private.can_watch_video(p_video_id))
     and exists (select 1 from public.video_questions q
                  where q.video_id = p_video_id and q.kind in ('choice', 'number') and q.graded);
$$;

-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on function public.answer_video_number_question(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.answer_video_number_question(uuid, uuid, text, text) to authenticated;
