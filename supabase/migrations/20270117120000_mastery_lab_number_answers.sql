-- =============================================================================
-- Number answers, N1 (docs/number-and-picture-questions-design.md, Part 1;
-- docs/review/number-answers.md): a question can now be a Number question,
-- where the student types a number (and, if the teacher asks, a unit). The
-- database checks it: the browser sends one plain form ("-0.250e3" style)
-- plus the unit; anything else is refused, never counted.
--
--   1. questions.answer_type ('choice' default: every existing question
--      stays multiple choice); the number key tables, teacher-only like
--      question_answer_keys; the freeze (I6) and validity (I7) rules cover them.
--   2. The check: private.number_value / number_sig_figs / unit_matches /
--      check_number_spec / check_number_answer, and try_number_answer for
--      the editor's "Try it" (the same code).
--   3. Writing: create_number_question, update_number_question;
--      update_question, duplicate_question and copy_skill learn the type.
--   4. Practice: question_responses.selected_choice_id becomes nullable (a
--      schema change only: every existing row keeps its choice) with
--      typed_answer, typed_unit and off_part; submit_number_response; the
--      card and attempt payloads say the type; the replay's regrade checks
--      number answers with the same function.
--
-- Nothing here changes how existing questions, answers, attempts, scores or
-- grades are read.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. The type and the number key
-- -----------------------------------------------------------------------------

alter table public.questions
  add column answer_type text not null default 'choice' check (answer_type in ('choice', 'number'));

-- The explanation stays in question_answer_keys; a number question's key row
-- has no choice.
alter table public.question_answer_keys alter column correct_choice_id drop not null;

-- One row per accepted answer.
create table public.question_number_keys (
  question_id     uuid not null references public.questions (id) on delete cascade,
  position        integer not null check (position between 1 and 10),
  -- How the teacher wrote it, in the plain form (for "The answer: …" and sig figs).
  written         text check (written is null or char_length(written) <= 100),
  value           numeric,
  tolerance_kind  text not null check (tolerance_kind in ('exact', 'absolute', 'percent', 'range')),
  tolerance       numeric check (tolerance is null or tolerance >= 0),
  low             numeric,
  high            numeric,
  primary key (question_id, position),
  constraint question_number_keys_shape check (
    case tolerance_kind
      when 'exact' then value is not null and written is not null
      when 'range' then low is not null and high is not null and low <= high
      else value is not null and written is not null and tolerance is not null end)
);

-- Sig figs and units, one row per number question.
create table public.question_number_rules (
  question_id   uuid primary key references public.questions (id) on delete cascade,
  sig_figs      integer check (sig_figs is null or sig_figs between 1 and 15),
  unit          text check (unit is null or char_length(btrim(unit)) between 1 and 30),
  unit_aliases  text[] not null default '{}' check (cardinality(unit_aliases) <= 10),
  constraint question_number_rules_aliases_need_unit check (unit is not null or cardinality(unit_aliases) = 0)
);

alter table public.question_number_keys enable row level security;
alter table public.question_number_rules enable row level security;
-- Teachers only, like question_answer_keys: students never read a key.
create policy question_number_keys_select on public.question_number_keys
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
create policy question_number_rules_select on public.question_number_rules
  for select to authenticated
  using (exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = (select auth.uid())));
revoke all on public.question_number_keys, public.question_number_rules from public, anon, authenticated, service_role;
grant select on public.question_number_keys, public.question_number_rules to authenticated;

-- I6: an issued question's number key is frozen like its choices.
create trigger question_number_keys_frozen
  before insert or update or delete on public.question_number_keys
  for each row execute function private.tg_question_children_frozen();
create trigger question_number_rules_frozen
  before insert or update or delete on public.question_number_rules
  for each row execute function private.tg_question_children_frozen();
-- I7: checked at commit, like choices and keys.
create constraint trigger question_number_keys_valid_check
  after insert or update or delete on public.question_number_keys
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();
create constraint trigger question_number_rules_valid_check
  after insert or update or delete on public.question_number_rules
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();

-- -----------------------------------------------------------------------------
-- 2. The check
-- -----------------------------------------------------------------------------

-- The value of a number in the plain form ("-0.250", "6.02e23", "1200."),
-- exactly (numeric, never floating point). Null for anything else.
create function private.number_value(p_plain text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  m text[];
  v_exp integer;
begin
  if p_plain is null or char_length(p_plain) > 900 then
    return null;
  end if;
  m := regexp_match(p_plain, '^(-?[0-9]+(?:\.[0-9]*)?)(?:e([+-]?[0-9]{1,3}))?$');
  if m is null then
    return null;
  end if;
  v_exp := coalesce(m[2]::integer, 0);
  if abs(v_exp) > 400 then
    return null;
  end if;
  return trim_scale((case when right(m[1], 1) = '.' then m[1] || '0' else m[1] end)::numeric * power(10::numeric, v_exp));
end;
$$;

-- Significant figures as written: leading zeros never count; trailing zeros
-- count only after a decimal point ("1200" is 2, "1200." and "1.200e3" are 4).
-- A zero ("0", "0.00") counts its places after the point, at least 1.
create function private.number_sig_figs(p_plain text)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_m text := ltrim(split_part(coalesce(p_plain, ''), 'e', 1), '-');
  v_digits text := ltrim(replace(v_m, '.', ''), '0');
begin
  if private.number_value(p_plain) is null then
    return null;
  end if;
  if v_digits = '' then
    return greatest(1, char_length(split_part(v_m, '.', 2)));
  end if;
  if position('.' in v_m) > 0 then
    return char_length(v_digits);
  end if;
  return greatest(1, char_length(rtrim(v_digits, '0')));
end;
$$;

-- A unit the student typed against the teacher's unit and other spellings.
-- Spaces don't matter at the ends and count once inside. Case matters
-- ("mL" isn't "ML"), except for spellings that are lowercase words of 3+
-- letters ("grams" accepts "Grams").
create function private.unit_matches(p_typed text, p_unit text, p_aliases text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  with t as (select regexp_replace(btrim(coalesce(p_typed, '')), '\s+', ' ', 'g') as typed)
  select exists (
    select 1
      from t, unnest(array[p_unit] || coalesce(p_aliases, '{}')) as a(spelling)
     where a.spelling is not null
       and (t.typed = regexp_replace(btrim(a.spelling), '\s+', ' ', 'g')
            or (btrim(a.spelling) ~ '^[a-z]{3,}( [a-z]+)*$' and lower(t.typed) = btrim(a.spelling))));
$$;

-- The one check (design: "Checking"): the number first, against each
-- accepted answer's window; then sig figs; then units. Returns whether it's
-- right and, when it isn't, the first part that's off ('number',
-- 'sig_figs', 'units'). p_spec is the key as jsonb:
--   {"answers": [{"kind", "value", "tolerance", "low", "high"}], "sig_figs", "unit", "unit_aliases"}
-- with every number a string in the plain form. Refuses a typed answer that
-- isn't the plain form (it never counts as a try).
create function private.check_number_spec(p_spec jsonb, p_typed text, p_unit text, out is_correct boolean, out off_part text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric := private.number_value(p_typed);
  a jsonb;
  v_ok boolean := false;
  v_key numeric;
begin
  if v is null or char_length(p_typed) > 100 then
    raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
  end if;
  if p_unit is not null and char_length(p_unit) > 30 then
    raise exception 'mastery_lab: that unit is too long' using errcode = '22023';
  end if;
  for a in select x from jsonb_array_elements(coalesce(p_spec -> 'answers', '[]'::jsonb)) as x loop
    v_key := private.number_value(a ->> 'value');
    v_ok := case a ->> 'kind'
      when 'exact' then v = v_key
      when 'absolute' then abs(v - v_key) <= private.number_value(a ->> 'tolerance')
      when 'percent' then abs(v - v_key) <= abs(v_key) * private.number_value(a ->> 'tolerance') / 100
      when 'range' then v between private.number_value(a ->> 'low') and private.number_value(a ->> 'high')
      else false end;
    exit when coalesce(v_ok, false);
  end loop;
  if not coalesce(v_ok, false) then
    is_correct := false; off_part := 'number'; return;
  end if;
  if (p_spec ->> 'sig_figs') is not null and private.number_sig_figs(p_typed) <> (p_spec ->> 'sig_figs')::integer then
    is_correct := false; off_part := 'sig_figs'; return;
  end if;
  if (p_spec ->> 'unit') is not null
     and not private.unit_matches(p_unit, p_spec ->> 'unit',
                                  array(select jsonb_array_elements_text(coalesce(p_spec -> 'unit_aliases', '[]'::jsonb)))) then
    is_correct := false; off_part := 'units'; return;
  end if;
  is_correct := true; off_part := null;
end;
$$;

-- A number question's key as the spec above.
create function private.number_spec(p_question_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'answers', coalesce((select jsonb_agg(jsonb_build_object(
                                   'kind', k.tolerance_kind, 'value', k.value::text, 'tolerance', k.tolerance::text,
                                   'low', k.low::text, 'high', k.high::text, 'written', k.written)
                                 order by k.position)
                           from public.question_number_keys k where k.question_id = p_question_id), '[]'::jsonb),
    'sig_figs', r.sig_figs,
    'unit', r.unit,
    'unit_aliases', to_jsonb(coalesce(r.unit_aliases, '{}')))
  from (select 1) one
  left join public.question_number_rules r on r.question_id = p_question_id;
$$;

create function private.check_number_answer(p_question_id uuid, p_typed text, p_unit text, out is_correct boolean, out off_part text)
language sql
stable
set search_path = ''
as $$
  select c.is_correct, c.off_part from private.check_number_spec(private.number_spec(p_question_id), p_typed, p_unit) c;
$$;

-- What a student is shown after answering: the first accepted answer and
-- the unit ("The answer: 0.250 M"), never the window or other answers.
create function private.number_answer_shown(p_question_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('written', k.written, 'kind', k.tolerance_kind, 'low', k.low::text, 'high', k.high::text,
                            'unit', (select r.unit from public.question_number_rules r where r.question_id = p_question_id))
    from public.question_number_keys k
   where k.question_id = p_question_id
   order by k.position
   limit 1;
$$;

-- A number key from the editor, checked and made plain:
--   {"answers": [{"kind", "written" | "low"+"high", "tolerance"}], "sig_figs", "unit", "unit_aliases"}
-- Numbers come as strings in the plain form (the browser writes them).
create function private.valid_number_spec(p_number jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  a jsonb;
  v_answers jsonb := '[]'::jsonb;
  v_kind text;
  v_value numeric;
  v_tol numeric;
  v_low numeric;
  v_high numeric;
  v_sig integer;
  v_unit text;
  v_aliases text[];
begin
  if p_number is null or jsonb_typeof(p_number) <> 'object' or jsonb_typeof(p_number -> 'answers') <> 'array'
     or jsonb_array_length(p_number -> 'answers') not between 1 and 10 then
    raise exception 'mastery_lab: a number question needs 1 to 10 right answers' using errcode = '22023';
  end if;
  for a in select x from jsonb_array_elements(p_number -> 'answers') as x loop
    v_kind := a ->> 'kind';
    if v_kind is null or v_kind not in ('exact', 'absolute', 'percent', 'range') then
      raise exception 'mastery_lab: choose how close counts' using errcode = '22023';
    end if;
    if v_kind = 'range' then
      v_low := private.number_value(a ->> 'low');
      v_high := private.number_value(a ->> 'high');
      if v_low is null or v_high is null then
        raise exception 'mastery_lab: type both ends of the range as numbers' using errcode = '22023';
      end if;
      if v_low > v_high then
        raise exception 'mastery_lab: the range''s first number must be the smaller one' using errcode = '22023';
      end if;
      v_answers := v_answers || jsonb_build_array(jsonb_build_object('kind', v_kind, 'low', a ->> 'low', 'high', a ->> 'high'));
    else
      v_value := private.number_value(a ->> 'written');
      if v_value is null then
        raise exception 'mastery_lab: type the right answer as a number' using errcode = '22023';
      end if;
      v_tol := null;
      if v_kind in ('absolute', 'percent') then
        v_tol := private.number_value(a ->> 'tolerance');
        if v_tol is null or v_tol < 0 then
          raise exception 'mastery_lab: type how close counts as a number of 0 or more' using errcode = '22023';
        end if;
        if v_kind = 'percent' and v_tol > 100 then
          raise exception 'mastery_lab: a percent window can be at most 100%%' using errcode = '22023';
        end if;
      end if;
      v_answers := v_answers || jsonb_build_array(jsonb_build_object('kind', v_kind, 'written', a ->> 'written', 'tolerance', a ->> 'tolerance'));
    end if;
  end loop;

  if (p_number ->> 'sig_figs') is not null then
    if (p_number ->> 'sig_figs') !~ '^[0-9]{1,2}$' or (p_number ->> 'sig_figs')::integer not between 1 and 15 then
      raise exception 'mastery_lab: significant figures must be 1 to 15' using errcode = '22023';
    end if;
    v_sig := (p_number ->> 'sig_figs')::integer;
  end if;
  v_unit := nullif(btrim(coalesce(p_number ->> 'unit', '')), '');
  if v_unit is not null and char_length(v_unit) > 30 then
    raise exception 'mastery_lab: a unit can be at most 30 characters' using errcode = '22023';
  end if;
  v_aliases := array(select distinct btrim(x) from jsonb_array_elements_text(coalesce(p_number -> 'unit_aliases', '[]'::jsonb)) as x
                      where btrim(x) <> '' and btrim(x) is distinct from v_unit);
  if v_unit is null then
    v_aliases := '{}';
  end if;
  if cardinality(v_aliases) > 10 or exists (select 1 from unnest(v_aliases) s where char_length(s) > 30) then
    raise exception 'mastery_lab: up to 10 other spellings, each at most 30 characters' using errcode = '22023';
  end if;
  return jsonb_build_object('answers', v_answers, 'sig_figs', v_sig, 'unit', v_unit, 'unit_aliases', to_jsonb(v_aliases));
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Writing questions
-- -----------------------------------------------------------------------------

-- I6: the answer type joins the frozen columns.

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

-- I7: an active choice question has 2-6 choices and one key with its right
-- choice; an active number question has no choices, a key row (its
-- explanation) without a choice, 1-10 accepted answers and its rules row.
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
    if v_choices not between 2 and 6 then
      raise exception 'mastery_lab: active question % must have 2-6 choices (has %)', p_question_id, v_choices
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

-- A number question's key: its explanation row, accepted answers and rules
-- (p_spec from valid_number_spec).
create function private.write_number_children(p_question_id uuid, p_spec jsonb, p_explanation text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, null, nullif(btrim(p_explanation), ''));
  insert into public.question_number_keys (question_id, position, written, value, tolerance_kind, tolerance, low, high)
  select p_question_id, a.ord::int, a.x ->> 'written', private.number_value(a.x ->> 'written'), a.x ->> 'kind',
         case when a.x ->> 'kind' in ('absolute', 'percent') then private.number_value(a.x ->> 'tolerance') end,
         private.number_value(a.x ->> 'low'), private.number_value(a.x ->> 'high')
    from jsonb_array_elements(p_spec -> 'answers') with ordinality as a(x, ord);
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases)
  values (p_question_id, (p_spec ->> 'sig_figs')::integer, p_spec ->> 'unit',
          array(select jsonb_array_elements_text(p_spec -> 'unit_aliases')));
end;
$$;

-- Copies a number question's key to another question (duplicate, copy skill).
create function private.copy_number_key(p_from uuid, p_to uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  select p_to, null, k.explanation from public.question_answer_keys k where k.question_id = p_from;
  insert into public.question_number_keys (question_id, position, written, value, tolerance_kind, tolerance, low, high)
  select p_to, k.position, k.written, k.value, k.tolerance_kind, k.tolerance, k.low, k.high
    from public.question_number_keys k where k.question_id = p_from;
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases)
  select p_to, r.sig_figs, r.unit, r.unit_aliases from public.question_number_rules r where r.question_id = p_from;
end;
$$;


-- A new number question (a draft), like create_question.
create function public.create_number_question(p_objective_id uuid, p_prompt text, p_number jsonb, p_explanation text)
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
  v_spec := private.valid_number_spec(p_number);

  insert into public.questions (teacher_id, objective_id, prompt, status, answer_type)
  values (v_uid, p_objective_id, btrim(p_prompt), 'draft', 'number')
  returning id into v_id;
  perform private.write_number_children(v_id, v_spec, p_explanation);
  return v_id;
end;
$$;

-- update_question: also turns a (never-issued) number question into multiple choice.
create or replace function public.update_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text,
  p_shuffle_choices boolean default null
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

  delete from public.question_number_keys k where k.question_id = p_question_id;
  delete from public.question_number_rules r where r.question_id = p_question_id;
  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  update public.questions q
     set objective_id = p_objective_id,
         prompt = btrim(p_prompt),
         answer_type = 'choice',
         shuffle_choices = coalesce(p_shuffle_choices, q.shuffle_choices),
         updated_at = now()
   where q.id = p_question_id;
  perform private.write_question_children(p_question_id, p_choices, p_correct_index, p_explanation);

  if v_status = 'active' and p_objective_id <> v_old_objective then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

-- update_number_question: like update_question, for a number key (also turns
-- a never-issued multiple choice question into a number question).
create function public.update_number_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_number jsonb,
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

  v_spec := private.valid_number_spec(p_number);

  delete from public.question_number_keys k where k.question_id = p_question_id;
  delete from public.question_number_rules r where r.question_id = p_question_id;
  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  update public.questions q
     set objective_id = p_objective_id,
         prompt = btrim(p_prompt),
         answer_type = 'number',
         updated_at = now()
   where q.id = p_question_id;
  perform private.write_number_children(p_question_id, v_spec, p_explanation);

  if v_status = 'active' and p_objective_id <> v_old_objective then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

-- duplicate_question: copies the type and a number key.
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
  return v_id;
end;
$$;

-- copy_skill: copies the type and a number key.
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
  end loop;
  return v_id;
end;
$$;

-- Videos take multiple choice questions only, for now (N4 adds number answers).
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
  v_id      uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  select * into v_bank from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_bank.id is null then
    perform private.deny();
  end if;
  if v_bank.answer_type = 'number' then
    raise exception 'mastery_lab: number questions can''t be added to a video yet' using errcode = '22023';
  end if;
  v_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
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
    'objective_id', case when not private.is_test_only_skill(v_bank.objective_id)
                              and private.skill_in_course(v_bank.objective_id, v_course)
                         then v_bank.objective_id end));
  update public.video_questions q set bank_question_id = v_bank.id where q.id = v_id;
  return v_id;
end;
$$;

revoke all on function public.create_number_question(uuid, text, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function public.update_number_question(uuid, uuid, text, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function public.create_number_question(uuid, text, jsonb, text) to authenticated;
grant execute on function public.update_number_question(uuid, uuid, text, jsonb, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Practice
-- -----------------------------------------------------------------------------

-- A typed answer instead of a choice. Every existing row keeps its choice;
-- only new number answers have none.
alter table public.question_responses alter column selected_choice_id drop not null;
alter table public.question_responses
  add column typed_answer text check (typed_answer is null or char_length(typed_answer) <= 100),
  add column typed_unit text check (typed_unit is null or char_length(typed_unit) <= 30),
  -- The first part that was off ('number', 'sig_figs', 'units'), for the hint.
  add column off_part text check (off_part is null or off_part in ('number', 'sig_figs', 'units'));
alter table public.question_responses
  add constraint question_responses_one_answer check ((selected_choice_id is null) <> (typed_answer is null)),
  add constraint question_responses_off_part check (off_part is null or typed_answer is not null);

-- A number question's card has no choices to order.
alter table public.attempt_items drop constraint attempt_items_choice_order_check;
alter table public.attempt_items
  add constraint attempt_items_choice_order_check check (cardinality(choice_order) = 0 or cardinality(choice_order) between 2 and 6);
-- Dealing builds the order from the choices; none (a number question) is an empty order.
create function private.tg_attempt_items_no_choices()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.choice_order := coalesce(new.choice_order, '{}');
  return new;
end;
$$;
create trigger attempt_items_no_choices
  before insert on public.attempt_items
  for each row execute function private.tg_attempt_items_no_choices();


-- The answers the replay reads (with carried progress) also carry what was
-- typed, added at the end; every other column is as before.
create or replace view public.practice_answers with (security_invoker = true) as
  select qr.assignment_id, qr.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, false as carried, qr.attempt_item_id,
         qr.typed_answer, qr.typed_unit
    from public.question_responses qr
  union all
  select cp.assignment_id, cp.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, true, qr.attempt_item_id,
         qr.typed_answer, qr.typed_unit
    from public.carried_progress cp
    join public.question_responses qr
      on qr.assignment_id = cp.from_assignment_id and qr.student_id = cp.student_id
     and qr.id > cp.after_response_id and qr.id <= cp.through_response_id
    join public.assignment_objectives ao
      on ao.assignment_id = cp.assignment_id and ao.objective_id = qr.objective_id;

-- The body of submit_response, for a choice or a typed number (exactly one).
-- Unchanged for choices.
create function private.record_practice_answer(p_attempt_item_id uuid, p_choice_id uuid, p_typed text, p_unit text)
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

  select k.correct_choice_id, k.explanation into v_correct_choice, v_explanation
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

CREATE OR REPLACE FUNCTION public.submit_response(p_attempt_item_id uuid, p_choice_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return private.record_practice_answer(p_attempt_item_id, p_choice_id, null, null);
end;
$function$;

-- A number answer in practice: p_typed in the plain form, p_unit as typed
-- (or null). The same checks, locks and replay as submit_response.
create function public.submit_number_response(p_attempt_item_id uuid, p_typed text, p_unit text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_typed is null then
    raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
  end if;
  return private.record_practice_answer(p_attempt_item_id, null, p_typed, p_unit);
end;
$$;
revoke all on function public.submit_number_response(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.submit_number_response(uuid, text, text) to authenticated;


-- The card says its type, and whether a unit is asked (never the unit).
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
    'prompt', q.prompt,
    'answer_type', q.answer_type,
    'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
    'choices', (
      select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body)
                       order by array_position(ai.choice_order, ch.id))
      from public.question_choices ch where ch.question_id = ai.question_id))
  from public.attempt_items ai
  join public.questions q on q.id = ai.question_id
  where ai.id = p_item_id;
$$;

-- Answered cards also say what was typed, the part that was off and the answer shown.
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
                              'answer_type', q.answer_type,
                              'asks_unit', exists (select 1 from public.question_number_rules r
                                                    where r.question_id = q.id and r.unit is not null),
                              'choices', (
                                select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body)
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

-- The replay regrades a number answer with the same check (choices as before).
CREATE OR REPLACE FUNCTION private.replay_mastery(p_assignment_id uuid, p_student_id uuid, p_until timestamp with time zone, p_regrade boolean)
 RETURNS TABLE(response_id bigint, response_seq integer, answered_at timestamp with time zone, objective_id uuid, question_id uuid, is_correct boolean, stored_is_correct boolean, objective_distinct integer, objective_window_correct integer, objective_recent5_correct integer, objective_mastered boolean, objectives_mastered integer, objectives_total integer, overall_pct numeric, mastered_objective_ids uuid[], carried boolean, objective_hard_correct integer, objective_hard_required integer, objective_hard_kept boolean)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_window     int;
  v_required   int;
  v_cwindow    int;
  v_crequired  int;
  v_min        int;
  v_objectives uuid[];
  v_mastered   boolean[];
  v_seq        int[] := '{}';
  v_obj        uuid[] := '{}';
  v_q          uuid[] := '{}';
  v_ok         boolean[] := '{}';
  v_hard       boolean[] := '{}';
  v_pos        int;
  v_n          int := 0;
  v_linked     boolean;
  v_base       boolean;
  r            record;
begin
  select a.mastery_window, a.mastery_window_required, a.consistency_window,
         a.consistency_required, a.min_distinct_questions
    into v_window, v_required, v_cwindow, v_crequired, v_min
  from public.assignments a
  where a.id = p_assignment_id;
  if not found then
    raise exception 'mastery_lab: assignment % not found', p_assignment_id;
  end if;

  select coalesce(array_agg(ao.objective_id order by ao.position), '{}')
    into v_objectives
  from public.assignment_objectives ao
  where ao.assignment_id = p_assignment_id;

  objectives_total := cardinality(v_objectives);
  v_mastered := array_fill(false, array[objectives_total]);

  v_linked := exists (select 1 from public.carried_progress cp
                       where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id);

  -- Answers carried from another period first or in between, by the date they
  -- were really given; with none, exactly the order of the answer record.
  for r in
    select qr.id as rid, qr.response_seq as rseq, qr.answered_at as rat,
           qr.objective_id as robj, qr.question_id as rq, qr.is_correct as rstored, qr.carried as rcarried,
           coalesce(ai.counts_as_hard, false) as rhard,
           -- Dropped for good once the skill ran short of Hard questions.
           case when ao.hard_waived_at is null or qr.answered_at < ao.hard_waived_at
                then coalesce(ao.hard_required, 0) else 0 end as rneed,
           case when qr.typed_answer is not null
                then coalesce((private.check_number_answer(qr.question_id, qr.typed_answer, qr.typed_unit)).is_correct, false)
                else coalesce(qr.selected_choice_id = k.correct_choice_id, false) end as rregraded
    from public.practice_answers qr
    left join public.question_answer_keys k on k.question_id = qr.question_id
    left join public.attempt_items ai on ai.id = qr.attempt_item_id
    left join public.assignment_objectives ao
      on ao.assignment_id = p_assignment_id and ao.objective_id = qr.objective_id
    where qr.assignment_id = p_assignment_id
      and qr.student_id = p_student_id
      and (p_until is null or qr.answered_at <= p_until)
    order by case when v_linked then qr.answered_at end, case when v_linked then qr.id end, qr.response_seq
  loop
    response_id := r.rid;
    response_seq := case when r.rcarried then null else r.rseq end;
    carried := r.rcarried;
    answered_at := r.rat;
    objective_id := r.robj;
    question_id := r.rq;
    stored_is_correct := r.rstored;
    is_correct := case when p_regrade then r.rregraded else r.rstored end;

    v_n := v_n + 1;
    v_seq := v_seq || v_n;
    v_obj := v_obj || r.robj;
    v_q := v_q || r.rq;
    v_ok := v_ok || is_correct;
    v_hard := v_hard || r.rhard;
    objective_hard_required := r.rneed;

    -- Evidence set for this objective: latest response per distinct question,
    -- ranked most recent first.
    select count(*)::int,
           (count(*) filter (where z.rn <= v_window and z.ok))::int,
           (count(*) filter (where z.rn <= v_cwindow and z.ok))::int,
           (count(*) filter (where z.rn <= v_window and z.ok and z.hard))::int
      into objective_distinct, objective_window_correct, objective_recent5_correct, objective_hard_correct
    from (
      select l.ok, l.hard, row_number() over (order by l.seq desc) as rn
      from (
        select distinct on (u.q) u.q, u.seq, u.ok, u.hard
        from unnest(v_seq, v_obj, v_q, v_ok, v_hard) as u(seq, obj, q, ok, hard)
        where u.obj = r.robj
        order by u.q, u.seq desc
      ) l
    ) z;

    -- The rule, evaluated explicitly. Version 2 adds the Hard check; on
    -- version 1 hard_required is 0, so it is always true and nothing is kept.
    v_base := objective_distinct >= v_min
          and objective_window_correct >= v_required
          and objective_recent5_correct >= v_crequired;
    v_pos := array_position(v_objectives, r.robj);
    -- A right answer never costs Proficient: if the skill was Proficient just
    -- before it, a Hard answer leaving the last 10 doesn't take it away. Only
    -- a wrong answer does, and then the 2 Hard right are needed again.
    objective_hard_kept := v_base
                       and objective_hard_correct < objective_hard_required
                       and is_correct
                       and v_pos is not null and v_mastered[v_pos];
    objective_mastered := v_base
                      and (objective_hard_correct >= objective_hard_required or objective_hard_kept);

    if v_pos is not null then
      v_mastered[v_pos] := objective_mastered;
    end if;

    select count(*)::int into objectives_mastered from unnest(v_mastered) as m(flag) where m.flag;
    mastered_objective_ids := coalesce(
      array(select v_objectives[i] from generate_subscripts(v_mastered, 1) as i where v_mastered[i] order by i),
      '{}');
    overall_pct := case when objectives_total = 0 then 0
                        else round(100.0 * objectives_mastered / objectives_total, 2) end;
    return next;
  end loop;
end;
$function$;

-- I26 checks a typed number with the same function.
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
  if new.typed_answer is not null then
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


-- -----------------------------------------------------------------------------
-- 5. Until N2: tests take multiple choice questions only
-- -----------------------------------------------------------------------------

-- A test's random draw skips number questions (otherwise as before).
create or replace function private.random_pool(p_assessment_id uuid, p_objective_id uuid)
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  -- plpgsql: private.question_held comes later in this file.
  return query
  select q.id from public.questions q
   where q.objective_id = p_objective_id and q.status = 'active' and q.answer_type = 'choice'
     and not private.question_held(q.id)
     and not exists (select 1 from public.assessment_items i
                      where i.assessment_id = p_assessment_id and i.question_id = q.id);
end;
$$;

-- A chosen question in a test must be multiple choice, whichever function adds it.
create function private.tg_assessment_items_choice_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.question_id is not null
     and exists (select 1 from public.questions q where q.id = new.question_id and q.answer_type = 'number') then
    raise exception 'mastery_lab: number questions can''t be put in a test yet' using errcode = '22023';
  end if;
  return new;
end;
$$;
create trigger assessment_items_choice_only
  before insert or update of question_id on public.assessment_items
  for each row execute function private.tg_assessment_items_choice_only();

-- The new private helpers are called only from the functions above: nobody
-- runs them directly.
revoke all on function private.number_value(text) from public, anon, authenticated, service_role;
revoke all on function private.number_sig_figs(text) from public, anon, authenticated, service_role;
revoke all on function private.unit_matches(text, text, text[]) from public, anon, authenticated, service_role;
revoke all on function private.check_number_spec(jsonb, text, text) from public, anon, authenticated, service_role;
revoke all on function private.number_spec(uuid) from public, anon, authenticated, service_role;
revoke all on function private.check_number_answer(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function private.number_answer_shown(uuid) from public, anon, authenticated, service_role;
revoke all on function private.valid_number_spec(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.write_number_children(uuid, jsonb, text) from public, anon, authenticated, service_role;
revoke all on function private.copy_number_key(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.record_practice_answer(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function private.tg_attempt_items_no_choices() from public, anon, authenticated, service_role;
revoke all on function private.tg_assessment_items_choice_only() from public, anon, authenticated, service_role;
