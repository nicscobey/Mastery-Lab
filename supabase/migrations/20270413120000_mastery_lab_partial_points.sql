-- Partial points and word banks (docs/review/question-types.md, part 2).
--
--   1. A teacher can turn partial points off for one Fill in the blanks or
--      All that apply question: it's then right or worth 0 on a test. On, as
--      today, until they do.
--   2. The right number with the wrong units or significant figures can earn
--      a share of the points on a test. 0, as today, until the teacher sets it.
--   3. A blank can take its answer from a word bank shown with the question.
--
-- Practice doesn't change: the whole question must be right.

alter table public.question_answer_keys add column part_points boolean not null default true;
alter table public.question_number_rules
  add column part_percent numeric not null default 0 check (part_percent between 0 and 100);

-- A word bank blank keeps its right word first, then its extra wrong words.
alter table public.question_blank_keys drop constraint question_blank_keys_kind_check;
alter table public.question_blank_keys add constraint question_blank_keys_kind_check check (kind in ('typed', 'number', 'dropdown', 'bank'));
alter table public.question_blank_keys drop constraint question_blank_keys_shape;
alter table public.question_blank_keys add constraint question_blank_keys_shape check (
  (kind = 'dropdown' and cardinality(answers) between 2 and 20 and correct_option between 1 and cardinality(answers))
  or (kind = 'bank' and cardinality(answers) between 1 and 20 and correct_option = 1)
  or (kind in ('typed', 'number') and cardinality(answers) between 1 and 10 and correct_option is null));

-- ---------------------------------------------------------------------------
-- Partial points
-- ---------------------------------------------------------------------------

-- Turns a question's partial points on or off, right after it's saved (a
-- question students have been given can't change).
create function public.set_question_part_points(p_question_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_on is null then
    raise exception 'mastery_lab: partial points must be on or off' using errcode = '22023';
  end if;
  update public.question_answer_keys k set part_points = p_on
   where k.question_id = p_question_id and k.part_points <> p_on;
end;
$$;
revoke all on function public.set_question_part_points(uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_question_part_points(uuid, boolean) to authenticated;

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
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', v_blank.is_correct,
                              'blanks', to_jsonb(p_blanks), 'blank_results', to_jsonb(v_blank.results),
                              'right_blanks', v_blank.right_count, 'blank_total', v_blank.total,
                              'part', case when v_parts or v_blank.is_correct then round(v_blank.right_count::numeric / v_blank.total, 4) else 0 end);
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
    select c.is_correct, c.off_part into v_ok, v_off from private.check_number_answer(p_question_id, p_typed, p_unit) c;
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

-- ---------------------------------------------------------------------------
-- The number key's new setting
-- ---------------------------------------------------------------------------

create or replace function private.number_spec(p_question_id uuid)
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
    'unit_aliases', to_jsonb(coalesce(r.unit_aliases, '{}')),
    'convert_units', coalesce(r.convert_units, false),
    'part_percent', coalesce(r.part_percent, 0))
  from (select 1) one
  left join public.question_number_rules r on r.question_id = p_question_id;
$$;

create or replace function private.valid_number_spec(p_number jsonb)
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
  v_part numeric;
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
  -- What the right number earns on a test when its significant figures or unit is off.
  v_part := coalesce(private.number_value(p_number ->> 'part_percent'), 0);
  if v_part not between 0 and 100 then
    raise exception 'mastery_lab: the share for the right number must be 0 to 100%%' using errcode = '22023';
  end if;
  if v_unit is null and v_sig is null then
    v_part := 0;
  end if;
  return jsonb_build_object('answers', v_answers, 'sig_figs', v_sig, 'unit', v_unit, 'unit_aliases', to_jsonb(v_aliases),
    'convert_units', v_unit is not null and coalesce((p_number ->> 'convert_units')::boolean, false),
    'part_percent', v_part);
end;
$$;

create or replace function private.write_number_children(p_question_id uuid, p_spec jsonb, p_explanation text)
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
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases, convert_units, part_percent)
  values (p_question_id, (p_spec ->> 'sig_figs')::integer, p_spec ->> 'unit',
          array(select jsonb_array_elements_text(p_spec -> 'unit_aliases')),
          coalesce((p_spec ->> 'convert_units')::boolean, false), coalesce((p_spec ->> 'part_percent')::numeric, 0));
end;
$$;

create or replace function private.copy_number_key(p_from uuid, p_to uuid)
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
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases, convert_units, part_percent)
  select p_to, r.sig_figs, r.unit, r.unit_aliases, r.convert_units, r.part_percent from public.question_number_rules r where r.question_id = p_from;
end;
$$;

-- ---------------------------------------------------------------------------
-- Word banks
-- ---------------------------------------------------------------------------

create or replace function private.blank_right(p_key public.question_blank_keys, p_given text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  g text := private.blank_text(p_given);
  a text;
  x text;
  v numeric;
begin
  if g = '' then
    return false;
  end if;
  if p_key.kind in ('dropdown', 'bank') then
    return g = private.blank_text(p_key.answers[p_key.correct_option]);
  end if;
  -- Every accepted answer is a number: checked as a number.
  if not exists (select 1 from unnest(p_key.answers) k where private.blank_text(k) <> '' and private.blank_number(k) is null) then
    v := private.blank_number(g);
    return v is not null and exists (
      select 1 from (select private.blank_number(k) as n from unnest(p_key.answers) k) s
       where abs(v - s.n) <= case p_key.tolerance_kind when 'absolute' then p_key.tolerance
                                                       when 'percent' then abs(s.n) * p_key.tolerance / 100
                                                       else 0 end);
  end if;
  x := private.blank_fold(g);
  if not p_key.match_case then
    x := lower(x);
  end if;
  foreach a in array p_key.never loop
    a := private.blank_fold(a);
    if not p_key.match_case then
      a := lower(a);
    end if;
    if a <> '' and (x = a or (p_key.rule = 'contains' and private.blank_has_words(x, a))) then
      return false;
    end if;
  end loop;
  foreach a in array p_key.answers loop
    a := private.blank_fold(a);
    if not p_key.match_case then
      a := lower(a);
    end if;
    if a = '' then
      continue;
    end if;
    if p_key.rule = 'contains' then
      if private.blank_has_words(x, a) then
        return true;
      end if;
    elsif x = a then
      return true;
    elsif p_key.rule = 'typo' and char_length(a) between 5 and 255 and char_length(x) <= 255
          and private.blank_fixed_parts(x) = private.blank_fixed_parts(a) and extensions.levenshtein(x, a) <= 1 then
      -- Shorter answers allow no typo: Co and Cu are different answers.
      return true;
    end if;
  end loop;
  return false;
end;
$$;

create or replace function private.blank_layout(p_question_id uuid, p_seed text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'n', k.position,
           'kind', k.kind,
           'width', case when k.kind in ('dropdown', 'bank') then null else
                      (select min(w) from unnest(array[6, 10, 16, 24, 36]) w
                        where w >= (select max(char_length(private.blank_text(a))) from unnest(k.answers) a) + 2) end,
           'options', case when k.kind = 'dropdown' then
                        (select jsonb_agg(o.v order by case when k.shuffle then md5(p_seed || ':' || k.position || ':' || o.v) end, o.i)
                           from unnest(k.answers) with ordinality o(v, i))
                        -- A word bank is the same list on each of its blanks: every right word and every extra one.
                        when k.kind = 'bank' then
                        (select jsonb_agg(w.v order by md5(p_seed || ':bank:' || w.v), w.v)
                           from (select distinct u.v from public.question_blank_keys b, unnest(b.answers) u(v)
                                  where b.question_id = p_question_id and b.kind = 'bank') w) end)
           order by k.position), '[]'::jsonb)
    from public.question_blank_keys k where k.question_id = p_question_id;
$$;

create or replace function private.valid_blanks(p_blanks jsonb)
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
  v_never text[];
  v_number boolean;
  v_close text;
  v_tol numeric;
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
    if v_kind in ('dropdown', 'bank') then
      if jsonb_typeof(b -> 'options') is distinct from 'array' then
        raise exception 'mastery_lab: blank % needs 2 to 20 options', n using errcode = '22023';
      end if;
      select coalesce(array_agg(private.blank_text(o) order by i), '{}') into v_list
        from jsonb_array_elements_text(b -> 'options') with ordinality t(o, i);
      if v_kind = 'bank' and cardinality(v_list) not between 1 and 20 then
        raise exception 'mastery_lab: blank % can have up to 19 extra words', n using errcode = '22023';
      elsif v_kind = 'dropdown' and cardinality(v_list) not between 2 and 20 then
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
        'kind', v_kind, 'answers', to_jsonb(v_list), 'correct', v_correct,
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
      v_number := not exists (select 1 from unnest(v_list) a where private.blank_number(a) is null);
      -- "Never accept" is for words, "How close" for numbers.
      v_never := '{}';
      v_close := 'exact';
      v_tol := null;
      if v_number then
        v_close := coalesce(b ->> 'tolerance_kind', 'exact');
        if v_close not in ('exact', 'absolute', 'percent') then
          raise exception 'mastery_lab: choose how close counts for blank %', n using errcode = '22023';
        end if;
        if v_close <> 'exact' then
          v_tol := private.number_value(b ->> 'tolerance');
          if v_tol is null or v_tol < 0 then
            raise exception 'mastery_lab: type how close counts for blank % as a number of 0 or more', n using errcode = '22023';
          end if;
          if v_close = 'percent' and v_tol > 100 then
            raise exception 'mastery_lab: blank % can be within 100%% at most', n using errcode = '22023';
          end if;
        end if;
      elsif jsonb_typeof(b -> 'never') = 'array' then
        select coalesce(array_agg(a order by first_i), '{}') into v_never
          from (select private.blank_text(o) as a, min(i) as first_i
                  from jsonb_array_elements_text(b -> 'never') with ordinality t(o, i)
                 group by private.blank_text(o)) d
         where a <> '';
        if cardinality(v_never) > 20 then
          raise exception 'mastery_lab: blank % can have up to 20 words it never accepts', n using errcode = '22023';
        end if;
        if exists (select 1 from unnest(v_never) a where char_length(a) > 200) then
          raise exception 'mastery_lab: keep each word blank % never accepts to 200 characters or fewer', n using errcode = '22023';
        end if;
        if exists (select 1 from unnest(v_never) x join unnest(v_list) a on private.blank_fold(x) = private.blank_fold(a)
                      or (not coalesce((b ->> 'match_case')::boolean, false) and lower(private.blank_fold(x)) = lower(private.blank_fold(a)))) then
          raise exception 'mastery_lab: blank % both accepts and never accepts the same answer', n using errcode = '22023';
        end if;
      end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object(
        'kind', case when v_number then 'number' else 'typed' end,
        'answers', to_jsonb(v_list), 'correct', null, 'rule', v_rule,
        'match_case', coalesce((b ->> 'match_case')::boolean, false), 'shuffle', true,
        'never', to_jsonb(v_never), 'tolerance_kind', v_close, 'tolerance', v_tol));
    else
      raise exception 'mastery_lab: invalid blank' using errcode = '22023';
    end if;
  end loop;
  -- One word isn't a choice.
  if exists (select 1 from jsonb_array_elements(v_out) x where x ->> 'kind' = 'bank')
     and (select count(distinct w) from jsonb_array_elements(v_out) x, jsonb_array_elements_text(x -> 'answers') w where x ->> 'kind' = 'bank') < 2 then
    raise exception 'mastery_lab: the word bank needs at least 2 different words. Add an extra wrong word' using errcode = '22023';
  end if;
  return v_out;
end;
$$;

-- Copying a key keeps whether it gives partial points.
create or replace function private.copy_choices_key(p_from uuid, p_to uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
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
end;
$$;
