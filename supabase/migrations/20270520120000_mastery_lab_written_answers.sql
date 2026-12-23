-- Typed answers, and answers on paper or in a file (docs/review/question-types.md,
-- part 5): questions a teacher grades. Only for quizzes and tests, because
-- practice checks itself. Until every such answer on a submitted paper has its
-- points, the paper has no score: none in Grades, none for the student.
--
-- question_specs holds what a teacher sets for a kind of question that has no
-- table of its own; private.valid_question_spec checks it for each kind.
-- assessment_answers.given holds a student's answer to one.

alter table public.questions drop constraint questions_answer_type_check;
alter table public.questions
  add constraint questions_answer_type_check check (answer_type in ('choice', 'number', 'choices', 'blanks', 'written', 'paper'));

-- How long students have, after they submit, to add photos of their paper
-- answers. Null: they hand the paper to the teacher.
alter table public.assessments
  add column paper_upload_minutes smallint check (paper_upload_minutes between 1 and 120);

create table public.question_specs (
  question_id uuid primary key references public.questions (id) on delete cascade,
  spec        jsonb not null check (jsonb_typeof(spec) = 'object' and octet_length(spec::text) <= 100000)
);
alter table public.question_specs enable row level security;
revoke all on public.question_specs from public, anon, authenticated, service_role;
grant select on public.question_specs to authenticated;
-- Teacher only, like the other keys: students get what they need with the question.
create policy question_specs_select on public.question_specs
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_specs.question_id and q.teacher_id = (select auth.uid())));

-- Practice asks only what it can check by itself.
create function private.checks_itself(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_type not in ('written', 'paper'); $$;

-- The kinds whose settings are in question_specs.
create function private.has_spec(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_type in ('written', 'paper'); $$;

-- What the teacher set, checked and tidied; anything it doesn't know is dropped.
create function private.valid_question_spec(p_type text, p_spec jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_min     integer;
  v_max     integer;
  v_looking text := nullif(btrim(coalesce(p_spec ->> 'looking', '')), '');
  v_files   text[];
begin
  if p_type is null or not private.has_spec(p_type) or p_spec is null or jsonb_typeof(p_spec) <> 'object' then
    raise exception 'mastery_lab: unknown kind of question' using errcode = '22023';
  end if;
  if char_length(v_looking) > 5000 then
    raise exception 'mastery_lab: what you''re looking for can have up to 5,000 characters' using errcode = '22023';
  end if;
  if p_type = 'written' then
    if coalesce(p_spec ->> 'min', '1') !~ '^[0-9]{1,4}$' or coalesce(p_spec ->> 'max', '1') !~ '^[0-9]{1,4}$' then
      raise exception 'mastery_lab: a number of words is from 1 to 2,000' using errcode = '22023';
    end if;
    v_min := (p_spec ->> 'min')::integer;
    v_max := (p_spec ->> 'max')::integer;
    if v_min not between 1 and 2000 or v_max not between 1 and 2000 then
      raise exception 'mastery_lab: a number of words is from 1 to 2,000' using errcode = '22023';
    end if;
    if v_min > v_max then
      raise exception 'mastery_lab: "At least" can''t be more than "At most"' using errcode = '22023';
    end if;
    return jsonb_build_object('min', v_min, 'max', v_max, 'spell', coalesce(p_spec -> 'spell' = 'true'::jsonb, false), 'looking', v_looking);
  end if;
  if coalesce(p_spec ->> 'how', '') not in ('paper', 'file') then
    raise exception 'mastery_lab: choose how students answer' using errcode = '22023';
  end if;
  if p_spec ->> 'how' = 'file' then
    if jsonb_typeof(p_spec -> 'file_types') is distinct from 'array' then
      raise exception 'mastery_lab: choose at least one file type' using errcode = '22023';
    end if;
    select array_agg(distinct x order by x) into v_files from jsonb_array_elements_text(p_spec -> 'file_types') x;
    if v_files is null or not v_files <@ array['photo', 'pdf', 'word'] then
      raise exception 'mastery_lab: choose at least one file type' using errcode = '22023';
    end if;
  end if;
  return jsonb_build_object('how', p_spec ->> 'how', 'looking', v_looking)
         || case when v_files is null then '{}'::jsonb else jsonb_build_object('file_types', to_jsonb(v_files)) end;
end;
$$;

-- The part of it students are shown with the question.
create function private.question_ask(p_question_id uuid, p_type text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select s.spec - 'looking' from public.question_specs s where s.question_id = p_question_id and p_type in ('written', 'paper');
$$;

create function private.write_spec_children(p_question_id uuid, p_spec jsonb, p_explanation text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  if char_length(p_explanation) > 5000 then
    raise exception 'mastery_lab: the explanation is too long' using errcode = '22023';
  end if;
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, null, nullif(btrim(coalesce(p_explanation, '')), ''));
  insert into public.question_specs (question_id, spec) values (p_question_id, p_spec);
end;
$$;

-- A question changed to a kind with its own tables leaves nothing behind.
create function private.tg_questions_spec_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.has_spec(old.answer_type) and not private.has_spec(new.answer_type) then
    delete from public.question_specs s where s.question_id = new.id;
  end if;
  return null;
end;
$$;
create trigger questions_spec_type after update of answer_type on public.questions
  for each row execute function private.tg_questions_spec_type();

create or replace function private.assert_question_valid(p_question_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_choices int;
  v_type text;
  v_prompt text;
  v_n int;
begin
  select q.answer_type, q.prompt into v_type, v_prompt from public.questions q where q.id = p_question_id and q.status = 'active';
  if v_type is not null and private.has_spec(v_type) is distinct from exists (select 1 from public.question_specs s where s.question_id = p_question_id) then
    raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
  end if;
  if private.has_spec(v_type) then
    if exists (select 1 from public.question_choices ch where ch.question_id = p_question_id)
       or exists (select 1 from public.question_number_keys k where k.question_id = p_question_id)
       or exists (select 1 from public.question_blank_keys k where k.question_id = p_question_id)
       or not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is null) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
    end if;
    return;
  end if;
  if v_type = 'blanks' then
    if exists (select 1 from public.question_choices ch where ch.question_id = p_question_id)
       or exists (select 1 from public.question_number_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: active fill in the blanks question % can''t have choices', p_question_id using errcode = '23514';
    end if;
    select count(*) into v_n from public.question_blank_keys k where k.question_id = p_question_id;
    if not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id and k.correct_choice_id is null)
       or v_n = 0
       or private.blank_numbers(v_prompt) <> array(select g from generate_series(1, v_n) g)
       or exists (select 1 from public.question_blank_keys k where k.question_id = p_question_id and k.position > v_n) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
    end if;
    return;
  end if;
  if exists (select 1 from public.question_blank_keys k where k.question_id = p_question_id) and v_type is not null then
    raise exception 'mastery_lab: active question % has no answer key', p_question_id using errcode = '23514';
  end if;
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

create function public.create_spec_question(p_objective_id uuid, p_type text, p_prompt text, p_spec jsonb, p_explanation text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_spec jsonb;
  v_id  uuid;
begin
  if not exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for share;            -- L4 sh
  if exists (select 1 from public.learning_objectives lo
             where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
  v_spec := private.valid_question_spec(p_type, p_spec);

  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, p_objective_id, btrim(p_prompt), 'draft', p_type)
  returning id into v_id;
  perform private.write_spec_children(v_id, v_spec, p_explanation);
  return v_id;
end;
$$;

create function public.update_spec_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_type text,
  p_prompt text,
  p_spec jsonb,
  p_explanation text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_old_objective uuid;
  v_status public.question_status;
  v_spec jsonb;
begin
  select q.objective_id into v_old_objective
  from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_old_objective is null
     or not exists (select 1 from public.learning_objectives lo
                    where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;

  perform 1 from public.learning_objectives lo                                                     -- L4 x, sorted
   where lo.id in (v_old_objective, p_objective_id) order by lo.id for no key update;
  if p_objective_id <> v_old_objective then
    perform 1 from public.questions q where q.id = p_question_id for update;                       -- L7 (key update)
  else
    perform 1 from public.questions q where q.id = p_question_id for no key update;                -- L7 x
  end if;

  select q.status into v_status from public.questions q
  where q.id = p_question_id and q.first_issued_at is null;
  if not found then
    raise exception 'mastery_lab: issued questions cannot be edited; duplicate it instead' using errcode = '55000';
  end if;
  if exists (select 1 from public.learning_objectives lo
             where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  v_spec := private.valid_question_spec(p_type, p_spec);

  delete from public.question_specs s where s.question_id = p_question_id;
  delete from public.question_blank_keys k where k.question_id = p_question_id;
  delete from public.question_number_keys k where k.question_id = p_question_id;
  delete from public.question_number_rules r where r.question_id = p_question_id;
  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  update public.questions q
     set objective_id = p_objective_id,
         prompt = btrim(p_prompt),
         answer_type = p_type,
         updated_at = now()
   where q.id = p_question_id;
  perform private.write_spec_children(p_question_id, v_spec, p_explanation);

  -- A question practice can't ask no longer counts toward its skill's questions.
  if v_status = 'active' then
    perform private.assert_question_valid(p_question_id);
  end if;
  if v_status = 'active' and (p_objective_id <> v_old_objective or not private.checks_itself(p_type)) then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

create function public.create_test_spec_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_type text,
  p_prompt text,
  p_spec jsonb,
  p_explanation text,
  p_points numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_act  public.activities;
  v_obj  uuid;
  v_id   uuid;
  v_spec jsonb;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  if private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this assessment, so its questions can''t change'
      using errcode = '23514';
  end if;
  v_obj := coalesce(p_objective_id, v_test.test_only_objective_id);
  if v_obj <> v_test.test_only_objective_id
     and (private.is_test_only_skill(v_obj)
          or not exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.teacher_id = v_uid)
          or not private.skill_in_course(v_obj, v_act.course_id)) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_obj for share;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  perform private.allow_test_writes();
  v_spec := private.valid_question_spec(p_type, p_spec);
  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, v_obj, btrim(p_prompt), 'draft', p_type)
  returning id into v_id;
  perform private.write_spec_children(v_id, v_spec, p_explanation);
  update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
  perform private.assert_question_valid(v_id);

  insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
  values (v_test.id, v_uid,
          coalesce((select max(i.position) from public.assessment_items i where i.assessment_id = v_test.id), 0) + 1,
          'question', v_id, coalesce(p_points, 1));
  if v_obj <> v_test.test_only_objective_id then
    insert into public.assessment_question_holds (question_id, assessment_id, teacher_id)
    values (v_id, v_test.id, v_uid);
  end if;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
  return v_id;
end;
$$;

revoke all on function public.create_spec_question(uuid, text, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.create_spec_question(uuid, text, text, jsonb, text) to authenticated;
revoke all on function public.update_spec_question(uuid, uuid, text, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.update_spec_question(uuid, uuid, text, text, jsonb, text) to authenticated;
revoke all on function public.create_test_spec_question(uuid, uuid, text, text, jsonb, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.create_test_spec_question(uuid, uuid, text, text, jsonb, text, numeric) to authenticated;

-- Copies bring the settings along.
-- Written while students can already open the assessment: it waits for Save changes.
create or replace function public.create_held_question(p_assessment_id uuid, p_type text, p_args jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_id      uuid;
  v_obj     uuid := (p_args->>'p_objective_id')::uuid;
  v_choices text[];
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if jsonb_typeof(p_args->'p_choices') = 'array' then
    v_choices := array(select c.v from jsonb_array_elements_text(p_args->'p_choices') with ordinality as c(v, n) order by c.n);
  end if;
  if p_type = 'choice' then
    v_id := public.create_test_question(v_test.id, v_obj, p_args->>'p_prompt', v_choices, (p_args->>'p_correct_index')::integer,
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric, (p_args->>'p_shuffle_choices')::boolean);
  elsif p_type = 'choices' then
    v_id := public.create_test_choices_question(v_test.id, v_obj, p_args->>'p_prompt', v_choices,
                                        array(select c.v::integer from jsonb_array_elements_text(p_args->'p_correct') as c(v)),
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric, (p_args->>'p_shuffle_choices')::boolean);
  elsif p_type = 'number' then
    v_id := public.create_test_number_question(v_test.id, v_obj, p_args->>'p_prompt', p_args->'p_number',
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric);
  elsif p_type = 'blanks' then
    v_id := public.create_test_blanks_question(v_test.id, v_obj, p_args->>'p_prompt', p_args->'p_blanks',
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric);
  elsif private.has_spec(p_type) then
    v_id := public.create_test_spec_question(v_test.id, v_obj, p_type, p_args->>'p_prompt', p_args->'p_spec',
                                        p_args->>'p_explanation', (p_args->>'p_points')::numeric);
  else
    raise exception 'mastery_lab: unknown question type' using errcode = '22023';
  end if;
  delete from public.assessment_items i where i.assessment_id = v_test.id and i.question_id = v_id;
  update public.assessment_question_holds h set waiting = true where h.question_id = v_id;
  return v_id;
end;
$$;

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
  insert into public.question_specs (question_id, spec)
  select p_to, s.spec from public.question_specs s where s.question_id = p_from;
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
  if v_src.answer_type not in ('choice', 'number') then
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
    if v_q.answer_type not in ('choice', 'number') then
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
    paper_upload_minutes = v_src.paper_upload_minutes,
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
      if v_q.answer_type not in ('choice', 'number') then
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

-- Practice, and videos, never ask one.
create or replace function private.objective_pool_ok(p_objective_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (
    select 1 from public.learning_objectives lo
    where lo.id = p_objective_id and lo.archived_at is null and lo.kind = 'skill'
  )
  and (
    select count(*) from public.questions q
    where q.objective_id = p_objective_id and q.status = 'active' and private.checks_itself(q.answer_type)
      and not private.question_held(q.id)
  ) >= 10;
$$;

CREATE OR REPLACE FUNCTION private.deal_card(p_attempt_id uuid, p_assignment_id uuid, p_student_id uuid, p_path text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_dealt     int;
  v_objective uuid;
  v_question  uuid;
  v_shuffle   boolean;
  v_item      uuid;
  v_try       int := 0;
  v_paths     boolean;
  v_hard      boolean;
begin
  -- Easy and Hard mean something only where the practice uses the new rule.
  select a.mastery_method_version = 2 into v_paths from public.assignments a where a.id = p_assignment_id;
  select count(*) into v_dealt from public.attempt_items ai where ai.attempt_id = p_attempt_id;

  loop
    v_try := v_try + 1;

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

    with recent as (
      select ai.question_id
      from public.attempt_items ai
      where ai.student_id = p_student_id
        and (ai.assignment_id = p_assignment_id
             or ai.assignment_id in (select cp.from_assignment_id from public.carried_progress cp
                                      where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id))
      order by ai.issued_at desc, ai.position desc
      limit 5
    ), cand as (
      select q.id,
             coalesce(q.difficulty = 'hard', false) as hard,
             (lr.question_id is null) as never_answered,
             coalesce(li.pending, false) as pending,
             lr.answered_at as last_at,
             lr.id as last_id,
             lr.is_correct as last_correct,
             exists (select 1 from recent r where r.question_id = q.id) as is_recent
      from public.questions q
      left join lateral (
        select qr.question_id, qr.id, qr.answered_at, qr.is_correct
        from public.practice_answers qr
        where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id and qr.question_id = q.id
        order by qr.answered_at desc, qr.id desc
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
      where q.objective_id = v_objective and q.status = 'active' and private.checks_itself(q.answer_type)
        and not private.question_held(q.id)
    ), f as (
      select bool_or(c.never_answered) as has_unanswered from cand c
    )
    select c.id into v_question
    from cand c cross join f
    -- The path they picked first; with none of that kind left, the other kind.
    order by case when v_paths and p_path is not null then c.hard <> (p_path = 'hard') else false end,
             c.is_recent,
             (f.has_unanswered and not (c.never_answered or c.pending)),
             case when c.pending then 0 when c.never_answered then 1 when not c.last_correct then 2 else 3 end,
             case when c.never_answered and not c.pending then random() end,
             c.last_at nulls first,
             c.last_id nulls first,
             c.id
    limit 1;
    if v_question is null then
      return null;
    end if;

    select q.shuffle_choices, v_paths and coalesce(q.difficulty = 'hard', false) into v_shuffle, v_hard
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
    attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order, counts_as_hard)
  values (
    p_attempt_id, p_student_id, p_assignment_id, v_objective, v_question,
    coalesce((select max(ai.position) from public.attempt_items ai where ai.attempt_id = p_attempt_id), 0) + 1,
    (select array_agg(ch.id order by case when v_shuffle then random() end, ch.position)
       from public.question_choices ch where ch.question_id = v_question),
    v_hard)
  returning id into v_item;
  return v_item;
end;
$function$;

create or replace function private.tg_assignment_objectives_set_hard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.hard_required := 0;
  new.hard_waived_at := null;
  if (select a.mastery_method_version from public.assignments a where a.id = new.assignment_id) = 2
     and (select count(*) from public.questions q
           where q.objective_id = new.objective_id and q.status = 'active' and private.checks_itself(q.answer_type) and q.difficulty = 'hard') >= 4 then
    new.hard_required := 2;
  end if;
  return new;
end;
$$;

create or replace function private.tg_questions_waive_hard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.difficulty = 'hard' and old.status = 'active'
     and (select count(*) from public.questions q
           where q.objective_id = old.objective_id and q.status = 'active' and private.checks_itself(q.answer_type) and q.difficulty = 'hard') < 2 then
    update public.assignment_objectives ao
       set hard_waived_at = clock_timestamp()
     where ao.objective_id = old.objective_id and ao.hard_required > 0 and ao.hard_waived_at is null;
  end if;
  return null;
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
  if v_bank.answer_type = 'choices' then
    raise exception 'mastery_lab: All that apply questions can''t be added to a video yet' using errcode = '22023';
  end if;
  if v_bank.answer_type = 'blanks' then
    raise exception 'mastery_lab: Fill in the blanks questions can''t be added to a video yet' using errcode = '22023';
  end if;
  if private.has_spec(v_bank.answer_type) then
    raise exception 'mastery_lab: this kind of question can''t be added to a video' using errcode = '22023';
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
  -- Its pictures: the same files, wherever their markers are now.
  insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
  select v_id, p.id, v_uid, m.place, p.path, p.width, p.height, p.alt_text, p.bytes
    from public.question_pictures p
    join (select distinct on (x.id) x.id, x.place from private.video_picture_markers(v_id) x order by x.id, x.n) m on m.id = p.id
   where p.question_id = v_bank.id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- A student's answer
-- ---------------------------------------------------------------------------

alter table public.assessment_answers
  add column given jsonb check (given is null or (jsonb_typeof(given) = 'object' and octet_length(given::text) <= 100000));
alter table public.assessment_answers drop constraint assessment_answers_one_kind;
alter table public.assessment_answers
  add constraint assessment_answers_one_kind check (num_nonnulls(choice_id, typed_answer, choice_ids, blank_answers, given) <= 1);

-- An answer as it's kept; null when there's nothing in it.
create function private.valid_given(p_type text, p_given jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_given is null then
    return null;
  end if;
  if jsonb_typeof(p_given) <> 'object' then
    raise exception 'mastery_lab: that answer can''t be read' using errcode = '22023';
  end if;
  if p_type = 'written' then
    if btrim(coalesce(p_given ->> 'text', ''), E' \n\t\r') = '' then
      return null;
    end if;
    if char_length(p_given ->> 'text') > 20000 or char_length(coalesce(p_given ->> 'html', '')) > 40000 then
      raise exception 'mastery_lab: this answer is too long' using errcode = '22023';
    end if;
    return jsonb_build_object('text', p_given ->> 'text', 'html', p_given ->> 'html');
  end if;
  -- On paper: the student says they did it.
  return case when p_given -> 'done' = 'true'::jsonb then '{"done": true}'::jsonb end;
end;
$$;

drop function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean, uuid[], boolean, text[], boolean);

create function private.save_assessment_row(
  p_attempt_id uuid, p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
  p_flagged boolean, p_client_at timestamptz, p_number boolean, p_choice_ids uuid[] default null, p_multi boolean default false,
  p_blanks text[] default null, p_fill boolean default false,
  p_given jsonb default null, p_spec boolean default false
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
  -- Every blank empty clears the answer.
  v_blanks text[] := case when exists (select 1 from unnest(p_blanks) x where private.blank_text(x) <> '') then p_blanks end;
  v_given jsonb;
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
  if private.has_spec(v_type) <> p_spec then
    raise exception 'mastery_lab: that answer doesn''t fit this question' using errcode = '22023';
  end if;
  if p_spec then
    v_given := private.valid_given(v_type, p_given);
  end if;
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
  if v_type = 'blanks' and not p_fill then
    raise exception 'mastery_lab: this question needs its blanks filled in' using errcode = '22023';
  end if;
  if v_type <> 'blanks' and p_fill then
    raise exception 'mastery_lab: this question needs one of its choices' using errcode = '22023';
  end if;
  if p_fill and v_blanks is not null then
    -- Refuses the wrong number of blanks.
    perform private.check_blanks_answer(p_question_id, v_blanks);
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

  select an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids, an.blank_answers, an.given into v_old from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  v_had := found;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, typed_answer, typed_unit, choice_ids, blank_answers, given, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, typed_answer = excluded.typed_answer, typed_unit = excluded.typed_unit,
                choice_ids = excluded.choice_ids, blank_answers = excluded.blank_answers, given = excluded.given, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if (p_choice_id, p_typed, v_unit, v_ids, v_blanks, v_given) is distinct from (v_old.choice_id, v_old.typed_answer, v_old.typed_unit, v_old.choice_ids, v_old.blank_answers, v_old.given)
     and (v_had or p_choice_id is not null or p_typed is not null or v_ids is not null or v_blanks is not null or v_given is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null and p_typed is null and v_ids is null and v_blanks is null and v_given is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

revoke all on function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean, uuid[], boolean, text[], boolean, jsonb, boolean)
  from public, anon, authenticated, service_role;

-- An answer to a kind of question in question_specs (null, or nothing in it, clears it).
create function public.save_assessment_given_answer(
  p_attempt_id uuid, p_question_id uuid, p_given jsonb, p_flagged boolean, p_client_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.save_assessment_row(p_attempt_id, p_question_id, null, null, null, p_flagged, p_client_at, false, null, false,
                                     null, false, p_given, true);
$$;
revoke all on function public.save_assessment_given_answer(uuid, uuid, jsonb, boolean, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.save_assessment_given_answer(uuid, uuid, jsonb, boolean, timestamptz) to authenticated;

-- Students add photos of their paper answers after they submit. Not on a
-- practice retake (nobody grades it), or a score the teacher typed in.
create function private.takes_paper_photos(p_attempt_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
      join public.assessments t on t.id = aa.assessment_id
     where at.id = p_attempt_id and t.paper_upload_minutes is not null and not at.practice and not at.paper);
$$;
revoke all on function private.takes_paper_photos(uuid) from public, anon, authenticated, service_role;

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
           'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, p_attempt_id::text) end,
           'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
           'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                  from unnest(i.choice_order) with ordinality o(choice_id, n)
                                  join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
           'ask', private.question_ask(q.id, q.answer_type)
                  || case when q.answer_type = 'paper' and private.takes_paper_photos(p_attempt_id) then '{"upload": true}'::jsonb else '{}'::jsonb end,
           'given', an.given,
           'choice_id', an.choice_id,
           'typed_answer', an.typed_answer,
           'typed_unit', an.typed_unit,
           'choice_ids', an.choice_ids,
           'blank_answers', an.blank_answers,
           'flagged', coalesce(an.flagged, false))
           order by i.position), '[]'::jsonb)
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
   where i.attempt_id = p_attempt_id;
$$;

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
                   'is_test', private.is_test_student(e.student_id),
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
                                                                    or an.choice_ids is not null
                                                                    or an.blank_answers is not null
                                                                    or an.given is not null)),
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

-- ---------------------------------------------------------------------------
-- Scoring
-- ---------------------------------------------------------------------------

-- How many answers on the paper still wait for the teacher's points. While
-- any do, points_earned is what's scored so far, and nobody is shown a score.
alter table public.assessment_attempt_scores add column to_grade integer not null default 0 check (to_grade >= 0);
create index assessment_attempt_scores_to_grade_idx on public.assessment_attempt_scores (attempt_id) where to_grade > 0;

drop function private.assessment_item_result(uuid, uuid, text, text, uuid[], text[]);

create or replace function private.assessment_item_result(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null, p_blanks text[] default null,
                                               p_given jsonb default null)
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
  -- A teacher grades these: nothing typed (or no file) is 0; the rest waits.
  if v_type = 'written' or v_type = 'paper' then
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', false, 'part', 0)
           || case when p_given is null
                        and (v_type = 'written' or (select s.spec ->> 'how' from public.question_specs s where s.question_id = p_question_id) = 'file')
                   then '{}'::jsonb else '{"waiting": true}'::jsonb end;
  end if;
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

revoke all on function private.assessment_item_result(uuid, uuid, text, text, uuid[], text[], jsonb) from public, anon, authenticated, service_role;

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
  v_waiting  integer;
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
           private.assessment_item_result(i.question_id, an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids, an.blank_answers, an.given) as res
      from public.assessment_attempt_items i
      left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
     where i.attempt_id = p_attempt_id
  )
  -- A practice retake isn't graded by anyone: those answers are left out of its score.
  , p0 as (
    select r.position, r.points,
           case when v_at.practice and r.res ? 'waiting' then (r.res - 'waiting') || '{"ungraded": true}'::jsonb else r.res end as res
      from r
  )
  , p as (
    select r.*, r.res ? 'waiting' as waits, case when (r.res->>'correct')::boolean then r.points
                     when r.res ? 'part' then round(r.points * (r.res->>'part')::numeric, 2)
                     else 0 end as earned
      from p0 r
  )
  select coalesce(jsonb_agg(p.res || jsonb_build_object('points', p.earned) order by p.position), '[]'::jsonb),
         coalesce(sum(p.earned), 0),
         coalesce(nullif(coalesce(sum(p.points) filter (where not p.res ? 'ungraded'), 0), 0), sum(p.points), 0),
         count(*) filter (where p.waits)
    into v_results, v_earned, v_possible, v_waiting
    from p;

  update public.assessment_attempts at
     set status = p_status,
         submitted_at = case when p_status = 'submitted_by_timer' and at.paused_at is null
                             then least(at.deadline_at, now()) else now() end,
         paused_seconds = at.paused_seconds
                          + coalesce(ceil(extract(epoch from now() - at.paused_at))::int, 0),
         paused_at = null
   where at.id = p_attempt_id;

  insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results, to_grade)
  values (p_attempt_id, v_at.student_id, v_earned, v_possible,
          round(100 * v_earned / v_possible, 2), v_results, v_waiting);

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

create or replace function private.rescore_item(p_attempt_id uuid, p_question_id uuid, p_result jsonb, p_points numeric)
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
         score_percent = round(100 * n.earned / sc.points_possible, 2),
         to_grade = (select count(*) from jsonb_array_elements(n.items) e where e ? 'waiting')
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

create or replace function private.test_attempt_score(p_attempt_id uuid)
 returns table(score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  -- Answers still to grade: no score yet, unless the teacher set one for the whole paper.
  select coalesce(o.score_percent, case when sc.to_grade = 0 then sc.score_percent end),
         case when o.score_percent is null then case when sc.to_grade = 0 then sc.points_earned end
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
end;
$function$;

-- Handed in, with answers the teacher hasn't given points to (and no score set for the whole paper).
create function private.attempt_to_grade(p_attempt_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.assessment_attempt_scores sc
     where sc.attempt_id = p_attempt_id and sc.to_grade > 0
       and (select o.score_percent from public.assessment_score_overrides o
             where o.attempt_id = sc.attempt_id order by o.id desc limit 1) is null);
$$;
revoke all on function private.attempt_to_grade(uuid) from public, anon, authenticated, service_role;

create or replace function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select coalesce((
    select at.status <> 'in_progress'
           and aa.results_hidden_at is null
           and (at.practice
                or aa.results_released_at is not null
                or (aa.results_release = 'on_submit')
                or (aa.results_release = 'after_close'
                    and now() >= private.test_results_close(aa.id)
                    and now() >= private.test_student_results_close(aa.id, at.student_id)))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id and not private.attempt_to_grade(at.id)), false);
$$;

create or replace function private.term_left(p_course_id uuid, p_terms public.term_dates, p_term integer)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with items as (
    select it.item_id, it.activity_id, e.student_id
      from private.item_terms(p_course_id, p_terms) it
      join public.classes c on c.id = it.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = it.class_id and e.status = 'active'
       and not private.is_test_student(e.student_id)
     where p_term in (it.term, it.part)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = it.activity_id and ew.student_id = e.student_id)
  ), hand_ins as (
    select distinct on (v.assignment_id, v.student_id) v.id, g.total
      from items i
      join public.hand_in_assignments ha on ha.id = i.item_id and ha.archived_at is null
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.hand_in_versions v on v.assignment_id = ha.id and v.student_id = i.student_id
      left join public.hand_in_grades g on g.version_id = v.id
     order by v.assignment_id, v.student_id, v.version desc
  ), tests as (
    select distinct on (at.assignment_id, at.student_id) at.id
      from items i
      join public.assessment_assignments aa on aa.id = i.item_id and aa.archived_at is null
      join public.assessment_attempts at on at.assignment_id = aa.id and at.student_id = i.student_id
       and at.status <> 'in_progress' and not at.practice
     order by at.assignment_id, at.student_id, at.attempt_number desc
  )
  select jsonb_build_object(
    'to_grade', (select count(*) from hand_ins h where h.total is null)
              + (select count(*) from tests t where private.attempt_to_grade(t.id)),
    'unshared', (select count(*) from hand_ins h where h.total is not null and not private.hand_in_released(h.id))
              + (select count(*) from tests t where not private.results_released(t.id) and not private.attempt_to_grade(t.id)));
$$;

create or replace function public.class_grade_setup(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_terms public.term_dates;
begin
  perform private.require_course_teacher(p_course_id);
  v_terms := private.terms_of(p_course_id);
  return jsonb_build_object(
    'terms', private.terms_json(v_terms, p_course_id),
    'item_terms', (select coalesce(jsonb_object_agg(it.item_id, it.term), '{}'::jsonb)
                     from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null),
    'item_parts', (select coalesce(jsonb_object_agg(it.item_id, it.part), '{}'::jsonb)
                     from private.item_terms(p_course_id, v_terms) it where v_terms.id is not null and it.part is not null),
    'weighted', (select co.weighted_categories from public.courses co where co.id = p_course_id),
    'letters', private.letters_of(p_course_id),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'drop', g.drop_lowest) order by g.position), '[]'::jsonb)
                     from public.gradebook_categories g where g.course_id = p_course_id),
    'item_categories', (select coalesce(jsonb_object_agg(a.id, a.category_id), '{}'::jsonb)
                          from public.activities a where a.course_id = p_course_id and a.category_id is not null),
    'item_points', (select coalesce(jsonb_object_agg(a.id, private.item_points(a.id)), '{}'::jsonb)
                      from public.activities a where a.course_id = p_course_id
                       and a.kind in ('practice', 'lab', 'test', 'video', 'handin')),
    'extra', (select coalesce(jsonb_agg(jsonb_build_object('student_id', x.student_id, 'category_id', x.category_id, 'points', x.points,
                                                           'term', case when v_terms.id is not null then private.extra_term(x.item_id, x.student_id, v_terms) end,
                                                           'part', case when private.has_quarters(p_course_id, v_terms) then private.extra_part(x.item_id, x.student_id, v_terms) end)), '[]'::jsonb)
                from private.class_grade_extra(p_course_id, null) x),
    -- Counted scores the student can't see yet: "period:item:student".
    'hidden', (select coalesce(jsonb_agg(h.k), '[]'::jsonb) from (
                 select t.class_id || ':' || t.activity_id || ':' || t.student_id as k
                   from public.test_gradebook_cells t
                  where t.course_id = p_course_id and t.live and t.counted_attempt_id is not null and t.score_percent is not null
                    and not private.results_released(t.counted_attempt_id)
                 union all
                 select g.class_id || ':' || g.activity_id || ':' || g.student_id
                   from public.hand_in_gradebook_cells g
                  where g.course_id = p_course_id and g.live and g.graded_version_id is not null
                    and not private.hand_in_released(g.graded_version_id)) h));
end;
$$;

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
    -- As in private.test_student_close_at and test_student_due_at.
    own.effective_close_at,
    own.student_due_at,
    case when aa.attempts_allowed is null then null
         else greatest(aa.attempts_allowed, coalesce(s.attempts_allowed, 1)) end as attempts_allowed,
    case when aa.graded then private.late_policy(c.course_id) end as policy,
    (aa.graded and ew.student_id is not null) as is_excused
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  left join public.excused_work ew on ew.activity_id = act.id and ew.student_id = ce.student_id
  left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = ce.student_id
  left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = ce.student_id
  -- "offset 0": worked out once a row, not again in every place that uses it.
  cross join lateral (
    select make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                   coalesce(s.time_multiplier, sa.time_multiplier, 1.00))) as extra
    offset 0
  ) x
  cross join lateral (
    select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz) + x.extra as effective_close_at,
           case when s.closes_at is null and aa.due_at is not null then aa.due_at + x.extra end as student_due_at
    offset 0
  ) own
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
    when is_excused then 'excused'
    when attempt_status = 'in_progress' then 'in_progress'
    when counted_attempt_id is not null then 'submitted'
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'not_started'
  end as status,
  case when graded and not is_excused and now() >= grade_from and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, case when counted_attempt_id is null then private.missing_grade(policy) end) end as grade_pct,
  coalesce(attempts_used, 0) as attempts_used,
  attempt_counts,
  counted_attempt_id,
  coalesce(overridden, false) as overridden,
  paused_at,
  case when is_excused then 0 else coalesce(counted_deduction, 0) end as late_deduction,
  case when policy is not null then private.late_waived('assessment', assessment_assignment_id, student_id)
       else false end as late_waived,
  case
    when is_excused then 'none'
    when counted_attempt_id is not null then case when coalesce(counted_late, false) then 'late' else 'none' end
    when graded and now() >= grade_from and attempt_status is null then 'missing'
    else 'none'
  end as late_policy_status,
  is_excused as excused,
  (grade_locks_at is not null and now() >= effective_close_at) as locked,
  (policy is not null) as policy_on,
  attempts_allowed
from worked;

create or replace view public.assessment_item_stats
with (security_invoker = true) as
with results as (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct,
         r.value->>'typed' as typed, r.value->>'value' as typed_value,
         r.value->'choice_ids' as choice_ids,
         r.value->'blanks' as blanks
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral jsonb_array_elements(sc.item_results) r(value)
    join public.assessment_attempt_items i
      on i.attempt_id = at.id and i.question_id = (r.value->>'question_id')::uuid
    join public.questions q on q.id = i.question_id
   where at.teacher_id = (select auth.uid())
     -- Right and wrong only: what a teacher grades has points, not a right answer.
     and q.answer_type not in ('written', 'paper')
)
select r.assignment_id as assessment_assignment_id, r.teacher_id, r.question_id, r.objective_id,
       count(*)::int as on_paper,
       (count(r.choice_id) + count(r.typed) + count(nullif(r.choice_ids, 'null'::jsonb)) + count(nullif(r.blanks, 'null'::jsonb)))::int as answered,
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


-- ---------------------------------------------------------------------------
-- Grading
-- ---------------------------------------------------------------------------

create table public.assessment_answer_grades (
  attempt_id  uuid not null,
  question_id uuid not null,
  student_id  uuid not null,
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  points      numeric(5,2) check (points >= 0),
  comment     text check (char_length(comment) between 1 and 5000),
  graded_at   timestamptz not null default now(),
  primary key (attempt_id, question_id),
  constraint assessment_answer_grades_item_fk foreign key (attempt_id, question_id)
    references public.assessment_attempt_items (attempt_id, question_id) on delete restrict,
  constraint assessment_answer_grades_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict
);
create index assessment_answer_grades_teacher_idx on public.assessment_answer_grades (teacher_id);
alter table public.assessment_answer_grades enable row level security;
revoke all on public.assessment_answer_grades from public, anon, authenticated, service_role;
grant select on public.assessment_answer_grades to authenticated;
-- The teacher's own; a student reads theirs with the released result.
create policy assessment_answer_grades_select on public.assessment_answer_grades
  for select to authenticated using (teacher_id = (select auth.uid()));
-- Like every table with a student (20270228120000).
create policy leave_out_test_student on public.assessment_answer_grades as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

-- One answer's points and comment (points null: back to "to grade", or to 0
-- when nothing was answered). Says what's left on the paper, and its score.
create function public.grade_test_answer(p_attempt_id uuid, p_question_id uuid, p_points numeric, p_comment text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_at   public.assessment_attempts;
  v_max  numeric;
  v_type text;
  v_item jsonb;
  v_note text := nullif(btrim(coalesce(p_comment, '')), '');
begin
  v_at := private.lock_teacher_attempt(p_attempt_id, v_uid);
  select i.points, q.answer_type into v_max, v_type
    from public.assessment_attempt_items i join public.questions q on q.id = i.question_id
   where i.attempt_id = v_at.id and i.question_id = p_question_id;
  if v_max is null then
    perform private.deny();
  end if;
  if private.checks_itself(v_type) or v_at.practice then
    raise exception 'mastery_lab: that answer isn''t graded by hand' using errcode = '22023';
  end if;
  if v_at.status = 'in_progress' then
    raise exception 'mastery_lab: the attempt hasn''t been submitted' using errcode = '23514';
  end if;
  if p_points not between 0 and v_max then
    raise exception 'mastery_lab: points are from 0 to %', trim_scale(v_max) using errcode = '22023';
  end if;
  if char_length(v_note) > 5000 then
    raise exception 'mastery_lab: a comment can have up to 5,000 characters' using errcode = '22023';
  end if;

  if p_points is null and v_note is null then
    delete from public.assessment_answer_grades g where g.attempt_id = v_at.id and g.question_id = p_question_id;
  else
    insert into public.assessment_answer_grades as g (attempt_id, question_id, student_id, teacher_id, points, comment)
    values (v_at.id, p_question_id, v_at.student_id, v_uid, round(p_points, 2), v_note)
    on conflict (attempt_id, question_id)
    do update set points = excluded.points, comment = excluded.comment, teacher_id = excluded.teacher_id, graded_at = now();
  end if;

  if p_points is null then
    select private.assessment_item_result(p_question_id, null, null, null, null, null,
             (select an.given from public.assessment_answers an where an.attempt_id = v_at.id and an.question_id = p_question_id))
      into v_item;
  else
    v_item := jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', round(p_points, 2) = v_max,
                                 'part', round(p_points / v_max, 4), 'graded', true);
  end if;
  perform private.rescore_item(v_at.id, p_question_id, v_item, round(coalesce(p_points, 0), 2));
  return (select jsonb_build_object('to_grade', sc.to_grade, 'points_earned', sc.points_earned, 'points_possible', sc.points_possible)
            from public.assessment_attempt_scores sc where sc.attempt_id = v_at.id);
end;
$$;
revoke all on function public.grade_test_answer(uuid, uuid, numeric, text) from public, anon, authenticated, service_role;
grant execute on function public.grade_test_answer(uuid, uuid, numeric, text) to authenticated;

-- What the student is shown: "being graded" while it waits; after that, each
-- answer with its points and the teacher's comment.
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
               'ask', private.question_ask(q.id, q.answer_type),
               'given', (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id),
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

create or replace function public.my_new_results()
returns table (assessment_assignment_id uuid, released_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.id, x.released_at
    from (
      select aa.id,
             greatest(at.submitted_at,
                      -- Graded by hand: news once the last answer has its points.
                      (select max(g.graded_at) from public.assessment_answer_grades g where g.attempt_id = at.id), least(
               aa.results_released_at,
               case when aa.results_release = 'on_submit' then at.submitted_at end,
               case when aa.results_release = 'after_close'
                    then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end
             )) as released_at
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
        cross join lateral (select private.test_counted_attempt(aa.id, v_uid) as id) cnt
        join public.assessment_attempts at on at.id = cnt.id
       where ce.student_id = v_uid and ce.status = 'active'
         and private.results_released(cnt.id)
    ) x
   where x.released_at > now() - interval '3 days' and x.released_at <= now()
   order by x.released_at desc, x.id
   limit 20;
end;
$$;

-- "Needs grading": hand-ins, and quizzes and tests with answers to grade.
drop function public.work_to_grade();

create function public.work_to_grade()
returns table (
  course_id    uuid,
  class_id     uuid,
  period       text,
  course_name  text,
  hand_in_id   uuid,
  assessment_id uuid,
  activity_id  uuid,
  title        text,
  waiting      int,
  late         int,
  again        int,
  oldest_at    timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(*)::int,
           (count(*) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(*) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and g.total is not null
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where ha.teacher_id = v_uid
       and ha.archived_at is null
       -- The newest version, with no score yet.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and g.total is not null)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and at.teacher_id = v_uid
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$$;

revoke all on function public.work_to_grade() from public, anon, authenticated, service_role;
grant execute on function public.work_to_grade() to authenticated;

revoke all on function private.checks_itself(text), private.has_spec(text), private.valid_question_spec(text, jsonb), private.question_ask(uuid, text),
  private.write_spec_children(uuid, jsonb, text), private.tg_questions_spec_type(), private.valid_given(text, jsonb)
  from public, anon, authenticated, service_role;
