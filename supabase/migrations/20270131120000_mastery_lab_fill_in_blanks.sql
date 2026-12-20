-- =============================================================================
-- K3: Fill in the blanks (docs/canvas-import-phase-2-design.md, step 2;
-- docs/review/fill-in-blanks.md). One question type covers typed blanks,
-- number blanks and dropdowns, mixed in one sentence.
--
--   1. questions.answer_type gains 'blanks'. A blank is a node in the
--      question's rich text (<span data-blank="2"></span>) and "[blank 2]" in
--      its plain text: it carries only its number. Its answers live in
--      question_blank_keys, teacher-only like question_answer_keys, frozen
--      with the question (I6) and checked at commit (I7).
--   2. The check: private.check_blanks_answer marks each blank right or
--      wrong. Typed blanks: exact, one typo (fuzzystrmatch's levenshtein) or
--      contains, capitals mattering only when the teacher says; number blanks
--      compare as numbers (4 = 4.0); dropdowns, the one right option.
--      Practice and skill status: right only when every blank is right.
--      Assessments: part points, right blanks / blanks.
--   3. Writing: create_blanks_question, update_blanks_question,
--      create_test_blanks_question; copies carry the key. Videos don't take
--      them yet.
--   4. Practice: question_responses.blank_answers; submit_blanks_response.
--   5. Assessments: assessment_answers.blank_answers;
--      save_assessment_blanks_answer; grading, the paper, the review, the
--      live view and the results learn it.
--
-- Nothing here changes how existing questions, answers, attempts, scores or
-- grades are read: every existing row is a 'choice', 'choices' or 'number'
-- question, and every new branch is for 'blanks' only.
-- =============================================================================

-- "Allow one typo" uses levenshtein (on Supabase, in the extensions schema).
create extension if not exists fuzzystrmatch with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. The type and the key
-- -----------------------------------------------------------------------------

alter table public.questions drop constraint questions_answer_type_check;
alter table public.questions
  add constraint questions_answer_type_check check (answer_type in ('choice', 'number', 'choices', 'blanks'));

-- One row per blank. Typed and number blanks: the accepted answers (1-10).
-- Dropdowns: the options (2-20) and which one is right.
create table public.question_blank_keys (
  question_id    uuid not null references public.questions (id) on delete cascade,
  position       integer not null check (position between 1 and 20),
  kind           text not null check (kind in ('typed', 'number', 'dropdown')),
  answers        text[] not null,
  correct_option integer,
  rule           text not null default 'exact' check (rule in ('exact', 'typo', 'contains')),
  match_case     boolean not null default false,
  shuffle        boolean not null default true,
  primary key (question_id, position),
  constraint question_blank_keys_shape check (
    (kind = 'dropdown' and cardinality(answers) between 2 and 20 and correct_option between 1 and cardinality(answers))
    or (kind <> 'dropdown' and cardinality(answers) between 1 and 10 and correct_option is null)),
  constraint question_blank_keys_length check (char_length(array_to_string(answers, '')) <= 5000)
);

alter table public.question_blank_keys enable row level security;
-- Teachers only, like question_answer_keys: students never read a key.
create policy question_blank_keys_select on public.question_blank_keys
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
revoke all on public.question_blank_keys from public, anon, authenticated, service_role;
grant select on public.question_blank_keys to authenticated;

create trigger question_blank_keys_frozen
  before insert or update or delete on public.question_blank_keys
  for each row execute function private.tg_question_children_frozen();
create constraint trigger question_blank_keys_valid_check
  after insert or update or delete on public.question_blank_keys
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();

-- A draft that stops being Fill in the blanks drops its blanks' key.
create function private.tg_questions_blanks_type()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.answer_type = 'blanks' and new.answer_type <> 'blanks' then
    delete from public.question_blank_keys k where k.question_id = new.id;
  end if;
  return null;
end;
$$;
create trigger questions_blanks_type
  after update of answer_type on public.questions
  for each row execute function private.tg_questions_blanks_type();

-- The blank numbers in a plain question text ("[blank 2]"), in order.
create function private.blank_numbers(p_prompt text)
returns integer[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(m[1]::integer order by n), '{}')
    from regexp_matches(coalesce(p_prompt, ''), '\[blank ([0-9]{1,2})\]', 'g') with ordinality as r(m, n);
$$;

-- I7: an active Fill in the blanks question has no choices, a key row (its
-- explanation) with no single choice, and blanks 1..n, each once in its text
-- in that order, each with its key.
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

-- -----------------------------------------------------------------------------
-- 2. The check
-- -----------------------------------------------------------------------------

-- Spaces at the start and end never matter, and runs of spaces count as one.
create function private.blank_text(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(btrim(coalesce(p, ''), E' \t\r\n\u00a0'), '\s+', ' ', 'g');
$$;

-- A plain number ("4", "4.0", "-0.5", ".5", "+3"), or null.
create function private.blank_number(p text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when x ~ '^[+-]?([0-9]{1,30}(\.[0-9]{0,30})?|\.[0-9]{1,30})$'
              then (case when x ~ '\.$' then x || '0' else x end)::numeric end
    from (select replace(private.blank_text(p), ' ', '') as x) s;
$$;

-- One blank against its key.
create function private.blank_right(p_key public.question_blank_keys, p_given text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  g text := private.blank_text(p_given);
  a text;
  x text;
begin
  if g = '' then
    return false;
  end if;
  if p_key.kind = 'dropdown' then
    return g = private.blank_text(p_key.answers[p_key.correct_option]);
  end if;
  if p_key.kind = 'number' then
    return private.blank_number(g) is not null
       and exists (select 1 from unnest(p_key.answers) k where private.blank_number(k) = private.blank_number(g));
  end if;
  x := case when p_key.match_case then g else lower(g) end;
  foreach a in array p_key.answers loop
    a := private.blank_text(a);
    if not p_key.match_case then
      a := lower(a);
    end if;
    if a = '' then
      continue;
    end if;
    if p_key.rule = 'exact' and x = a then
      return true;
    elsif p_key.rule = 'contains' and strpos(x, a) > 0 then
      return true;
    elsif p_key.rule = 'typo' then
      -- levenshtein takes up to 255 characters; past that, exact.
      if x = a or (char_length(x) <= 255 and char_length(a) <= 255 and extensions.levenshtein(x, a) <= 1) then
        return true;
      end if;
    end if;
  end loop;
  return false;
end;
$$;

-- Every blank of a question against its key: right only when every blank
-- is right. One text per blank, in order; an empty one is wrong.
create function private.check_blanks_answer(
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
  select array_agg(private.blank_right(k, p_answers[k.position]) order by k.position)
    into results
    from public.question_blank_keys k where k.question_id = p_question_id;
  select count(*) filter (where r) into right_count from unnest(results) r;
  is_correct := right_count = total;
end;
$$;

-- The right answers to show, one per blank (the first accepted answer, or
-- the right option).
create function private.blanks_shown(p_question_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(case when k.kind = 'dropdown' then k.answers[k.correct_option] else k.answers[1] end
                            order by k.position), '[]'::jsonb)
    from public.question_blank_keys k where k.question_id = p_question_id;
$$;

-- What a student needs to draw the blanks, and nothing of the key: each
-- blank's kind, a width (rounded up to a few set sizes, so it doesn't give
-- the answer's length away) and a dropdown's options (shuffled by the seed
-- unless the teacher turned that off).
create function private.blank_layout(p_question_id uuid, p_seed text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'n', k.position,
           'kind', k.kind,
           'width', case when k.kind = 'dropdown' then null else
                      (select min(w) from unnest(array[6, 10, 16, 24, 36]) w
                        where w >= (select max(char_length(private.blank_text(a))) from unnest(k.answers) a) + 2) end,
           'options', case when k.kind = 'dropdown' then
                        (select jsonb_agg(o.v order by case when k.shuffle then md5(p_seed || ':' || k.position || ':' || o.v) end, o.i)
                           from unnest(k.answers) with ordinality o(v, i)) end)
           order by k.position), '[]'::jsonb)
    from public.question_blank_keys k where k.question_id = p_question_id;
$$;

-- -----------------------------------------------------------------------------
-- 3. Writing
-- -----------------------------------------------------------------------------

-- The blanks as the editor sends them, checked and tidied:
--   [{"kind":"typed","answers":["hydroxide"],"rule":"exact","match_case":false},
--    {"kind":"dropdown","options":["ionic","covalent"],"correct":1,"shuffle":true}]
-- A typed blank whose every answer is a plain number is checked as a number.
create function private.valid_blanks(p_blanks jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  b jsonb;
  n int := 0;
  v_out jsonb := '[]'::jsonb;
  v_list text[];
  v_kind text;
  v_rule text;
  v_correct int;
begin
  if p_blanks is null or jsonb_typeof(p_blanks) <> 'array' or jsonb_array_length(p_blanks) = 0 then
    raise exception 'mastery_lab: add at least one blank to the question' using errcode = '22023';
  end if;
  if jsonb_array_length(p_blanks) > 20 then
    raise exception 'mastery_lab: a question can have up to 20 blanks' using errcode = '22023';
  end if;
  for b in select x from jsonb_array_elements(p_blanks) x loop
    n := n + 1;
    if jsonb_typeof(b) <> 'object' then
      raise exception 'mastery_lab: invalid blank' using errcode = '22023';
    end if;
    v_kind := b ->> 'kind';
    if v_kind = 'dropdown' then
      if jsonb_typeof(b -> 'options') is distinct from 'array' then
        raise exception 'mastery_lab: blank % needs 2 to 20 options', n using errcode = '22023';
      end if;
      select coalesce(array_agg(private.blank_text(o) order by i), '{}') into v_list
        from jsonb_array_elements_text(b -> 'options') with ordinality t(o, i);
      if cardinality(v_list) not between 2 and 20 then
        raise exception 'mastery_lab: blank % needs 2 to 20 options', n using errcode = '22023';
      end if;
      if exists (select 1 from unnest(v_list) o where o = '') then
        raise exception 'mastery_lab: fill in every option of blank %, or remove the empty ones', n using errcode = '22023';
      end if;
      if exists (select 1 from unnest(v_list) o where char_length(o) > 200) then
        raise exception 'mastery_lab: keep each option of blank % to 200 characters or fewer', n using errcode = '22023';
      end if;
      if (select count(distinct o) from unnest(v_list) o) <> cardinality(v_list) then
        raise exception 'mastery_lab: blank % has the same option twice', n using errcode = '22023';
      end if;
      v_correct := case when jsonb_typeof(b -> 'correct') = 'number' then (b ->> 'correct')::numeric::integer end;
      if v_correct is null or v_correct not between 1 and cardinality(v_list) then
        raise exception 'mastery_lab: mark the right option for blank %', n using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', 'dropdown', 'answers', to_jsonb(v_list), 'correct', v_correct,
        'rule', 'exact', 'match_case', true,
        'shuffle', coalesce((b ->> 'shuffle')::boolean, true)));
    elsif v_kind in ('typed', 'number') then
      if jsonb_typeof(b -> 'answers') is distinct from 'array' then
        raise exception 'mastery_lab: blank % needs a right answer', n using errcode = '22023';
      end if;
      -- Empty extras are dropped; repeats count once.
      select coalesce(array_agg(a order by first_i), '{}') into v_list
        from (select private.blank_text(o) as a, min(i) as first_i
                from jsonb_array_elements_text(b -> 'answers') with ordinality t(o, i)
               group by private.blank_text(o)) d
       where a <> '';
      if cardinality(v_list) = 0 then
        raise exception 'mastery_lab: blank % needs a right answer', n using errcode = '22023';
      end if;
      if cardinality(v_list) > 10 then
        raise exception 'mastery_lab: blank % can accept up to 10 answers', n using errcode = '22023';
      end if;
      if exists (select 1 from unnest(v_list) a where char_length(a) > 200) then
        raise exception 'mastery_lab: keep each answer of blank % to 200 characters or fewer', n using errcode = '22023';
      end if;
      v_rule := coalesce(b ->> 'rule', 'exact');
      if v_rule not in ('exact', 'typo', 'contains') then
        raise exception 'mastery_lab: invalid blank' using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', case when not exists (select 1 from unnest(v_list) a where private.blank_number(a) is null) then 'number' else 'typed' end,
        'answers', to_jsonb(v_list), 'correct', null, 'rule', v_rule,
        'match_case', coalesce((b ->> 'match_case')::boolean, false), 'shuffle', true));
    else
      raise exception 'mastery_lab: invalid blank' using errcode = '22023';
    end if;
  end loop;
  return v_out;
end;
$$;

-- The children of a Fill in the blanks question: its explanation row and its blanks.
create function private.write_blanks_children(p_question_id uuid, p_spec jsonb, p_explanation text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, null, nullif(btrim(p_explanation), ''));
  insert into public.question_blank_keys (question_id, position, kind, answers, correct_option, rule, match_case, shuffle)
  select p_question_id, b.ord::int, b.x ->> 'kind', array(select jsonb_array_elements_text(b.x -> 'answers')),
         (b.x ->> 'correct')::integer, b.x ->> 'rule', (b.x ->> 'match_case')::boolean, (b.x ->> 'shuffle')::boolean
    from jsonb_array_elements(p_spec) with ordinality as b(x, ord);
end;
$$;

-- The question text must have blanks 1..n, in order, for its n blanks.
create function private.check_blank_markers(p_prompt text, p_count integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if private.blank_numbers(p_prompt) <> array(select g from generate_series(1, p_count) g) then
    raise exception 'mastery_lab: the blanks in the question don''t match its answers. Reload the page and try again' using errcode = '22023';
  end if;
end;
$$;

-- A new Fill in the blanks question (a draft).
create function public.create_blanks_question(p_objective_id uuid, p_prompt text, p_blanks jsonb, p_explanation text)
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
  v_spec := private.valid_blanks(p_blanks);
  perform private.check_blank_markers(p_prompt, jsonb_array_length(v_spec));

  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, p_objective_id, btrim(p_prompt), 'draft', 'blanks')
  returning id into v_id;
  perform private.write_blanks_children(v_id, v_spec, p_explanation);
  return v_id;
end;
$$;

-- Like update_number_question: a never-issued question of any type becomes Fill in the blanks.
create function public.update_blanks_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_blanks jsonb,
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

  v_spec := private.valid_blanks(p_blanks);
  perform private.check_blank_markers(p_prompt, jsonb_array_length(v_spec));

  delete from public.question_blank_keys k where k.question_id = p_question_id;
  delete from public.question_number_keys k where k.question_id = p_question_id;
  delete from public.question_number_rules r where r.question_id = p_question_id;
  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  update public.questions q
     set objective_id = p_objective_id,
         prompt = btrim(p_prompt),
         answer_type = 'blanks',
         updated_at = now()
   where q.id = p_question_id;
  perform private.write_blanks_children(p_question_id, v_spec, p_explanation);

  if v_status = 'active' and p_objective_id <> v_old_objective then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

-- Like create_test_number_question, for Fill in the blanks.
create function public.create_test_blanks_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_blanks jsonb,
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
  v_spec := private.valid_blanks(p_blanks);
  perform private.check_blank_markers(p_prompt, jsonb_array_length(v_spec));
  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, v_obj, btrim(p_prompt), 'draft', 'blanks')
  returning id into v_id;
  perform private.write_blanks_children(v_id, v_spec, p_explanation);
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

-- Copying a key (All that apply or Fill in the blanks): the explanation row,
-- then the right choices by position, or the blanks as they are.
create or replace function private.copy_choices_key(p_from uuid, p_to uuid)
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
  insert into public.question_blank_keys (question_id, position, kind, answers, correct_option, rule, match_case, shuffle)
  select p_to, k.position, k.kind, k.answers, k.correct_option, k.rule, k.match_case, k.shuffle
    from public.question_blank_keys k where k.question_id = p_from;
end;
$$;

-- duplicate_question, copy_skill and duplicate_assessment copy a Fill in the blanks key.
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
  if v_src.answer_type in ('choices', 'blanks') then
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
    if v_q.answer_type in ('choices', 'blanks') then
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
      if v_q.answer_type in ('choices', 'blanks') then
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
  if v_bank.answer_type = 'blanks' then
    raise exception 'mastery_lab: Fill in the blanks questions can''t be added to a video yet' using errcode = '22023';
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

-- What a student typed or picked in each blank. Exactly one kind of answer per row.
alter table public.question_responses
  add column blank_answers text[] check (blank_answers is null or cardinality(blank_answers) between 1 and 20);
alter table public.question_responses drop constraint question_responses_one_answer;
alter table public.question_responses
  add constraint question_responses_one_answer check (num_nonnulls(selected_choice_id, typed_answer, selected_choice_ids, blank_answers) = 1);

drop function private.record_practice_answer(uuid, uuid, text, text, uuid[]);

create function private.record_practice_answer(p_attempt_item_id uuid, p_choice_id uuid, p_typed text, p_unit text,
                                               p_choice_ids uuid[] default null,
                                               p_blanks text[] default null)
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
  if v_type = 'blanks' then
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
    selected_choice_ids, blank_answers)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq, v_ms,
    case when v_type = 'number' then p_typed end, case when v_type = 'number' then v_unit end, v_off,
    case when v_type = 'choices' then p_choice_ids end,
    case when v_type = 'blanks' then p_blanks end)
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

revoke all on function private.record_practice_answer(uuid, uuid, text, text, uuid[], text[]) from public, anon, authenticated, service_role;

-- Fill in the blanks in practice: one text per blank, every one filled in.
-- The same checks, locks and replay as submit_response.
create function public.submit_blanks_response(p_attempt_item_id uuid, p_blanks text[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_blanks is null or cardinality(p_blanks) = 0 then
    raise exception 'mastery_lab: fill in every blank, then check your answer' using errcode = '22023';
  end if;
  return private.record_practice_answer(p_attempt_item_id, null, null, null, null, p_blanks);
end;
$$;
revoke all on function public.submit_blanks_response(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.submit_blanks_response(uuid, text[]) to authenticated;

-- I26 checks the blanks with the same function.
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
    if new.is_correct is distinct from (select c.is_correct from private.check_blanks_answer(new.question_id, new.blank_answers) c)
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

-- A card draws its blanks; an answered one carries what was written and the right answers.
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
                                          then to_jsonb((select c.results from private.check_blanks_answer(q.id, qr.blank_answers) c)) end,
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
    'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, ai.id::text) end,
    'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
    'choices', (
      select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html)
                       order by array_position(ai.choice_order, ch.id))
      from public.question_choices ch where ch.question_id = ai.question_id))
  from public.attempt_items ai
  join public.questions q on q.id = ai.question_id
  where ai.id = p_item_id;
$$;

-- -----------------------------------------------------------------------------
-- 5. Assessments
-- -----------------------------------------------------------------------------

alter table public.assessment_answers
  add column blank_answers text[] check (blank_answers is null or cardinality(blank_answers) between 1 and 20);
alter table public.assessment_answers drop constraint assessment_answers_one_kind;
alter table public.assessment_answers
  add constraint assessment_answers_one_kind check (num_nonnulls(choice_id, typed_answer, choice_ids, blank_answers) <= 1);

drop function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean, uuid[], boolean);

-- The body of saving, now also for blanks (every one empty clears the answer).
create function private.save_assessment_row(
  p_attempt_id uuid, p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
  p_flagged boolean, p_client_at timestamptz, p_number boolean, p_choice_ids uuid[] default null, p_multi boolean default false,
  p_blanks text[] default null, p_fill boolean default false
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

  select an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids, an.blank_answers into v_old from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  v_had := found;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, typed_answer, typed_unit, choice_ids, blank_answers, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, p_typed, v_unit, v_ids, v_blanks, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, typed_answer = excluded.typed_answer, typed_unit = excluded.typed_unit,
                choice_ids = excluded.choice_ids, blank_answers = excluded.blank_answers, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if (p_choice_id, p_typed, v_unit, v_ids, v_blanks) is distinct from (v_old.choice_id, v_old.typed_answer, v_old.typed_unit, v_old.choice_ids, v_old.blank_answers)
     and (v_had or p_choice_id is not null or p_typed is not null or v_ids is not null or v_blanks is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null and p_typed is null and v_ids is null and v_blanks is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

revoke all on function private.save_assessment_row(uuid, uuid, uuid, text, text, boolean, timestamptz, boolean, uuid[], boolean, text[], boolean)
  from public, anon, authenticated, service_role;

-- The blanks on an assessment, one text per blank (every one empty clears the answer).
create function public.save_assessment_blanks_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_blanks text[],
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.save_assessment_row(p_attempt_id, p_question_id, null, null, null, p_flagged, p_client_at, false, null, false,
                                     p_blanks, true);
$$;
revoke all on function public.save_assessment_blanks_answer(uuid, uuid, text[], boolean, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.save_assessment_blanks_answer(uuid, uuid, text[], boolean, timestamptz) to authenticated;

drop function private.assessment_item_result(uuid, uuid, text, text, uuid[]);

create function private.assessment_item_result(p_question_id uuid, p_choice_id uuid, p_typed text, p_unit text,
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
begin
  select q.answer_type into v_type from public.questions q where q.id = p_question_id;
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
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', v_blank.is_correct,
                              'blanks', to_jsonb(p_blanks), 'blank_results', to_jsonb(v_blank.results),
                              'right_blanks', v_blank.right_count, 'blank_total', v_blank.total,
                              'part', round(v_blank.right_count::numeric / v_blank.total, 4));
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

revoke all on function private.assessment_item_result(uuid, uuid, text, text, uuid[], text[]) from public, anon, authenticated, service_role;

-- Grading: part points for All that apply and Fill in the blanks; every other item as before.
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
           private.assessment_item_result(i.question_id, an.choice_id, an.typed_answer, an.typed_unit, an.choice_ids, an.blank_answers) as res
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

-- The paper draws the blanks and carries what was written in them.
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

-- The live view counts filled-in blanks as answered.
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
                                                                    or an.choice_ids is not null
                                                                    or an.blank_answers is not null)),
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

-- Results by question: filled-in blanks count as answered. Every column is as before.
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

-- The new private helpers are called only from the functions above.
revoke all on function private.blank_numbers(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_text(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_number(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_right(public.question_blank_keys, text) from public, anon, authenticated, service_role;
revoke all on function private.check_blanks_answer(uuid, text[]) from public, anon, authenticated, service_role;
revoke all on function private.blanks_shown(uuid) from public, anon, authenticated, service_role;
revoke all on function private.blank_layout(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.valid_blanks(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.write_blanks_children(uuid, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function private.check_blank_markers(text, integer) from public, anon, authenticated, service_role;
revoke all on function private.tg_questions_blanks_type() from public, anon, authenticated, service_role;
revoke all on function public.create_blanks_question(uuid, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.create_blanks_question(uuid, text, jsonb, text) to authenticated;
revoke all on function public.update_blanks_question(uuid, uuid, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.update_blanks_question(uuid, uuid, text, jsonb, text) to authenticated;
revoke all on function public.create_test_blanks_question(uuid, uuid, text, jsonb, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.create_test_blanks_question(uuid, uuid, text, jsonb, text, numeric) to authenticated;
