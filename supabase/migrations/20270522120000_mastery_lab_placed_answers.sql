-- Matching, put in order, sort into groups, and click the picture
-- (docs/review/question-types.md, part 7). Their settings are in
-- question_specs and a student's answer is in `given`, like the questions a
-- teacher grades, but these check themselves: practice uses them too.
--
-- What each holds (positions in `given` start at 0; a pin is in percent of
-- the picture, from its top left corner):
--   match  {items: [..], answers: [one per item], extra: [wrong answers]}
--          given {put: [an answer or null, one per item]}
--   order  {items: [in the right order], top, bottom}
--          given {order: [every item]}
--   sort   {groups: [{name, items: [..]}], extra: [fit no group]}
--          given {in: {item: group position}}
--   click  {picture: a question_pictures id, every: must each area get a pin,
--           areas: [{shape: box|oval, x, y, w, h, label} or
--                   {shape: outline, points: [[x, y], ..], label}]}
--          given {pins: [[x, y], ..]}
-- An item or an answer is known by its words, so a student is never sent
-- anything that tells the right one.

alter table public.questions drop constraint questions_answer_type_check;
alter table public.questions
  add constraint questions_answer_type_check
  check (answer_type in ('choice', 'number', 'choices', 'blanks', 'written', 'paper', 'match', 'order', 'sort', 'click'));

create or replace function private.has_spec(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_type in ('written', 'paper', 'match', 'order', 'sort', 'click'); $$;

-- The kinds here: in question_specs, and checked by private.check_placed.
create function private.is_placed(p_type text)
returns boolean
language sql
immutable
set search_path = ''
as $$ select p_type in ('match', 'order', 'sort', 'click'); $$;

-- A list of words, tidied: 1 to 500 characters each, no empty ones, none twice.
create function private.spec_words(p_list jsonb, p_least integer, p_most integer, p_what text, p_twice boolean default false)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text[];
begin
  if jsonb_typeof(coalesce(p_list, '[]'::jsonb)) <> 'array' or exists (select 1 from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) x where jsonb_typeof(x) <> 'string') then
    raise exception 'mastery_lab: % can''t be read', p_what using errcode = '22023';
  end if;
  select coalesce(array_agg(btrim(regexp_replace(x, '\s+', ' ', 'g')) order by n), '{}') into v
    from jsonb_array_elements_text(coalesce(p_list, '[]'::jsonb)) with ordinality t(x, n);
  if exists (select 1 from unnest(v) x where x = '') then
    raise exception 'mastery_lab: % can''t be empty', p_what using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v) x where char_length(x) > 500) then
    raise exception 'mastery_lab: % can have up to 500 characters', p_what using errcode = '22023';
  end if;
  if cardinality(v) not between p_least and p_most then
    raise exception 'mastery_lab: there can be % to % of %', p_least, p_most, p_what using errcode = '22023';
  end if;
  if not p_twice and (select count(distinct x) from unnest(v) x) <> cardinality(v) then
    raise exception 'mastery_lab: two of % are the same', p_what using errcode = '22023';
  end if;
  return v;
end;
$$;

create function private.valid_placed_spec(p_type text, p_spec jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_items   text[];
  v_answers text[];
  v_extra   text[];
  v_groups  jsonb := '[]'::jsonb;
  v_areas   jsonb := '[]'::jsonb;
  v_g       jsonb;
  v_n       integer;
  v_nums    numeric[];
  v_label   text;
begin
  if p_type = 'match' then
    v_items := private.spec_words(p_spec -> 'items', 2, 30, 'the items');
    v_answers := private.spec_words(p_spec -> 'answers', 2, 30, 'the matches', true);
    v_extra := private.spec_words(p_spec -> 'extra', 0, 20, 'the extra wrong answers');
    if cardinality(v_items) <> cardinality(v_answers) then
      raise exception 'mastery_lab: every item needs its match' using errcode = '22023';
    end if;
    if v_extra && v_answers then
      raise exception 'mastery_lab: an extra wrong answer is also a right answer' using errcode = '22023';
    end if;
    if (select count(distinct x) from unnest(v_answers || v_extra) x) < 2 then
      raise exception 'mastery_lab: there must be at least 2 different answers' using errcode = '22023';
    end if;
    return jsonb_build_object('items', v_items, 'answers', v_answers, 'extra', v_extra);
  end if;
  if p_type = 'order' then
    v_items := private.spec_words(p_spec -> 'items', 2, 20, 'the steps');
    if char_length(p_spec ->> 'top') > 100 or char_length(p_spec ->> 'bottom') > 100 then
      raise exception 'mastery_lab: a label can have up to 100 characters' using errcode = '22023';
    end if;
    return jsonb_build_object('items', v_items, 'top', nullif(btrim(p_spec ->> 'top'), ''), 'bottom', nullif(btrim(p_spec ->> 'bottom'), ''));
  end if;
  if p_type = 'sort' then
    if jsonb_typeof(p_spec -> 'groups') is distinct from 'array' or jsonb_array_length(p_spec -> 'groups') not between 2 and 8 then
      raise exception 'mastery_lab: there can be 2 to 8 groups' using errcode = '22023';
    end if;
    perform private.spec_words((select jsonb_agg(coalesce(g -> 'name', '""'::jsonb)) from jsonb_array_elements(p_spec -> 'groups') g), 2, 8, 'the group names');
    v_extra := private.spec_words(p_spec -> 'extra', 0, 20, 'the items that fit no group');
    v_items := v_extra;
    for v_g in select value from jsonb_array_elements(p_spec -> 'groups') loop
      v_answers := private.spec_words(v_g -> 'items', 0, 40, 'the items');
      v_items := v_items || v_answers;
      v_groups := v_groups || jsonb_build_object('name', btrim(regexp_replace(v_g ->> 'name', '\s+', ' ', 'g')), 'items', v_answers);
    end loop;
    if cardinality(v_items) - cardinality(v_extra) < 2 or cardinality(v_items) > 40 then
      raise exception 'mastery_lab: there can be 2 to 40 items' using errcode = '22023';
    end if;
    if (select count(distinct x) from unnest(v_items) x) <> cardinality(v_items) then
      raise exception 'mastery_lab: an item can be in only one group' using errcode = '22023';
    end if;
    return jsonb_build_object('groups', v_groups, 'extra', v_extra);
  end if;
  -- Click the picture.
  if coalesce(p_spec ->> 'picture', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'mastery_lab: add the picture students click' using errcode = '22023';
  end if;
  if jsonb_typeof(p_spec -> 'areas') is distinct from 'array' or jsonb_array_length(p_spec -> 'areas') not between 1 and 20 then
    raise exception 'mastery_lab: mark 1 to 20 right areas on the picture' using errcode = '22023';
  end if;
  for v_g in select value from jsonb_array_elements(p_spec -> 'areas') loop
    v_label := nullif(btrim(coalesce(v_g ->> 'label', '')), '');
    if char_length(v_label) > 60 then
      raise exception 'mastery_lab: a label can have up to 60 characters' using errcode = '22023';
    end if;
    begin
      if v_g ->> 'shape' = 'outline' then
        select array_agg(round((c #>> '{}')::numeric, 3) order by p.n, k.n), count(distinct p.n) into v_nums, v_n
          from jsonb_array_elements(v_g -> 'points') with ordinality p(v, n), jsonb_array_elements(p.v) with ordinality k(c, n);
        if v_n not between 3 and 100 or cardinality(v_nums) <> 2 * v_n
           or exists (select 1 from jsonb_array_elements(v_g -> 'points') p where jsonb_array_length(p) <> 2) then
          raise exception 'bad';
        end if;
        v_areas := v_areas || jsonb_build_object('shape', 'outline', 'label', v_label, 'points',
                     (select jsonb_agg(jsonb_build_array(v_nums[2 * i - 1], v_nums[2 * i]) order by i) from generate_series(1, v_n) i));
      elsif v_g ->> 'shape' in ('box', 'oval') then
        v_nums := array[round((v_g ->> 'x')::numeric, 3), round((v_g ->> 'y')::numeric, 3), round((v_g ->> 'w')::numeric, 3), round((v_g ->> 'h')::numeric, 3)];
        if array_position(v_nums, null) is not null or v_nums[3] < 0.5 or v_nums[4] < 0.5 or v_nums[1] + v_nums[3] > 100.01 or v_nums[2] + v_nums[4] > 100.01 then
          raise exception 'bad';
        end if;
        v_areas := v_areas || jsonb_build_object('shape', v_g ->> 'shape', 'x', v_nums[1], 'y', v_nums[2], 'w', v_nums[3], 'h', v_nums[4], 'label', v_label);
      else
        raise exception 'bad';
      end if;
      if exists (select 1 from unnest(v_nums) x where x is null or x < 0 or x > 100) then
        raise exception 'bad';
      end if;
    exception when others then
      raise exception 'mastery_lab: a right area can''t be read; draw it again' using errcode = '22023';
    end;
  end loop;
  return jsonb_build_object('picture', p_spec ->> 'picture', 'areas', v_areas, 'every', coalesce(p_spec -> 'every' = 'true'::jsonb, false) and jsonb_array_length(v_areas) > 1);
end;
$$;

-- Is this point (percent of the picture) in the area? An area's edge counts.
create function private.in_area(p_area jsonb, p_x numeric, p_y numeric)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_x  numeric := (p_area ->> 'x')::numeric;
  v_y  numeric := (p_area ->> 'y')::numeric;
  v_w  numeric := (p_area ->> 'w')::numeric;
  v_h  numeric := (p_area ->> 'h')::numeric;
begin
  if p_area ->> 'shape' = 'outline' then
    return point(p_x::float8, p_y::float8) operator(pg_catalog.<@)
           ('(' || (select string_agg('(' || (p ->> 0) || ',' || (p ->> 1) || ')', ',' order by n) from jsonb_array_elements(p_area -> 'points') with ordinality t(p, n)) || ')')::polygon;
  end if;
  if p_area ->> 'shape' = 'oval' then
    return power((p_x - v_x - v_w / 2) / (v_w / 2), 2) + power((p_y - v_y - v_h / 2) / (v_h / 2), 2) <= 1;
  end if;
  return p_x between v_x and v_x + v_w and p_y between v_y and v_y + v_h;
end;
$$;

-- An answer marked: exactly right or not, how many of its parts are right, and
-- each part's mark (in the order of the answer; for a sort, by item).
create function private.check_placed(p_type text, p_spec jsonb, p_given jsonb)
returns table (is_correct boolean, right_count integer, total integer, marks jsonb)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_wrong integer;
begin
  if p_type = 'match' then
    select count(*) filter (where g.v = a.v), count(*), jsonb_agg(coalesce(g.v = a.v, false) order by a.n) into right_count, total, marks
      from jsonb_array_elements_text(p_spec -> 'answers') with ordinality a(v, n)
      left join jsonb_array_elements_text(p_given -> 'put') with ordinality g(v, n) on g.n = a.n;
    is_correct := right_count = total;
  elsif p_type = 'order' then
    select count(*) filter (where g.v = a.v), count(*), jsonb_agg(coalesce(g.v = a.v, false) order by a.n) into right_count, total, marks
      from jsonb_array_elements_text(p_spec -> 'items') with ordinality a(v, n)
      left join jsonb_array_elements_text(p_given -> 'order') with ordinality g(v, n) on g.n = a.n;
    is_correct := right_count = total;
  elsif p_type = 'sort' then
    -- An item that fits no group is right when it's left out; put in one, it
    -- takes one away.
    with key as (
      select i.v as item, (g.n - 1)::integer as grp
        from jsonb_array_elements(p_spec -> 'groups') with ordinality g(v, n), jsonb_array_elements_text(g.v -> 'items') i(v)
      union all
      select e.v, null from jsonb_array_elements_text(p_spec -> 'extra') e(v)
    ), m as (
      select k.item, k.grp, (p_given -> 'in' ->> k.item)::integer as put from key k
    )
    select count(*) filter (where m.grp is not null and m.put = m.grp), count(*) filter (where m.grp is not null),
           jsonb_object_agg(m.item, m.put is not distinct from m.grp), count(*) filter (where m.grp is null and m.put is not null)
      into right_count, total, marks, v_wrong
      from m;
    is_correct := right_count = total and v_wrong = 0;
    right_count := greatest(0, right_count - v_wrong);
  else
    select coalesce(jsonb_agg(exists (select 1 from jsonb_array_elements(p_spec -> 'areas') a
                                       where private.in_area(a, (p.v ->> 0)::numeric, (p.v ->> 1)::numeric)) order by p.n), '[]'::jsonb) into marks
      from jsonb_array_elements(p_given -> 'pins') with ordinality p(v, n);
    if (p_spec -> 'every')::boolean then
      select count(*) filter (where exists (select 1 from jsonb_array_elements(p_given -> 'pins') p where private.in_area(a, (p ->> 0)::numeric, (p ->> 1)::numeric))),
             count(*) into right_count, total
        from jsonb_array_elements(p_spec -> 'areas') a;
      is_correct := right_count = total and not marks @> 'false'::jsonb;
    else
      total := 1;
      right_count := case when marks @> 'true'::jsonb then 1 else 0 end;
      is_correct := right_count = 1;
    end if;
  end if;
  return next;
end;
$$;

-- A student's answer, checked and tidied; null when there's nothing in it.
create function private.valid_placed(p_type text, p_spec jsonb, p_given jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb;
begin
  if p_type = 'match' then
    v := p_given -> 'put';
    if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) <> jsonb_array_length(p_spec -> 'items')
       or exists (select 1 from jsonb_array_elements(v) x where x <> 'null'::jsonb and not ((p_spec -> 'answers') @> x or (p_spec -> 'extra') @> x)) then
      raise exception 'mastery_lab: that answer can''t be read' using errcode = '22023';
    end if;
    return case when exists (select 1 from jsonb_array_elements(v) x where x <> 'null'::jsonb) then jsonb_build_object('put', v) end;
  elsif p_type = 'order' then
    v := p_given -> 'order';
    if jsonb_typeof(v) is distinct from 'array'
       or array(select x from jsonb_array_elements(v) x order by x) <> array(select x from jsonb_array_elements(p_spec -> 'items') x order by x) then
      raise exception 'mastery_lab: that answer can''t be read' using errcode = '22023';
    end if;
    return jsonb_build_object('order', v);
  elsif p_type = 'sort' then
    v := p_given -> 'in';
    if jsonb_typeof(v) is distinct from 'object'
       or exists (select 1 from jsonb_each(v) e
                   where jsonb_typeof(e.value) <> 'number' or e.value::text !~ '^[0-9]$' or (e.value::text)::integer >= jsonb_array_length(p_spec -> 'groups')
                      or not ((p_spec -> 'extra') ? e.key
                              or exists (select 1 from jsonb_array_elements(p_spec -> 'groups') g where (g -> 'items') ? e.key))) then
      raise exception 'mastery_lab: that answer can''t be read' using errcode = '22023';
    end if;
    return case when v <> '{}'::jsonb then jsonb_build_object('in', v) end;
  end if;
  v := p_given -> 'pins';
  if jsonb_typeof(v) is distinct from 'array' or jsonb_array_length(v) > private.pins_asked(p_spec)
     or exists (select 1 from jsonb_array_elements(v) p
                 where case when jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 2 and jsonb_typeof(p -> 0) = 'number' and jsonb_typeof(p -> 1) = 'number'
                            then (p ->> 0)::numeric not between 0 and 100 or (p ->> 1)::numeric not between 0 and 100 else true end) then
    raise exception 'mastery_lab: that answer can''t be read' using errcode = '22023';
  end if;
  return case when v <> '[]'::jsonb then
    jsonb_build_object('pins', (select jsonb_agg(jsonb_build_array(round((p ->> 0)::numeric, 3), round((p ->> 1)::numeric, 3)) order by n)
                                  from jsonb_array_elements(v) with ordinality t(p, n))) end;
end;
$$;

create function private.pins_asked(p_spec jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$ select case when p_spec -> 'every' = 'true'::jsonb then jsonb_array_length(p_spec -> 'areas') else 1 end; $$;

-- Nothing left to place: practice checks only then.
create function private.placed_whole(p_type text, p_spec jsonb, p_given jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'match' then not (p_given -> 'put') @> 'null'::jsonb
    when 'order' then true
    -- With items that fit no group, some may be left out.
    when 'sort' then jsonb_array_length(p_spec -> 'extra') > 0
                     or (select count(*) from jsonb_object_keys(p_given -> 'in'))
                        = (select count(*) from jsonb_array_elements(p_spec -> 'groups') g, jsonb_array_elements(g -> 'items'))
    else jsonb_array_length(p_given -> 'pins') = private.pins_asked(p_spec) end;
$$;

-- What a student is shown to answer it: mixed up by the seed, and nothing that
-- tells the right answer.
create function private.placed_ask(p_type text, p_spec jsonb, p_seed text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'match' then jsonb_build_object(
      'items', p_spec -> 'items',
      -- One answer fits more than one item: every answer can be used again.
      'again', (select count(distinct x) < count(*) from jsonb_array_elements(p_spec -> 'answers') x),
      'answers', (select jsonb_agg(a.x order by md5(p_seed || ':' || a.x::text))
                    from (select distinct x from jsonb_array_elements((p_spec -> 'answers') || (p_spec -> 'extra')) x) a))
    when 'order' then (
      select jsonb_build_object('top', p_spec -> 'top', 'bottom', p_spec -> 'bottom', 'items',
               -- Never the right order already.
               case when m.v = p_spec -> 'items' then (m.v - 0) || jsonb_build_array(m.v -> 0) else m.v end)
        from (select jsonb_agg(x order by md5(p_seed || ':' || x::text)) as v from jsonb_array_elements(p_spec -> 'items') x) m)
    when 'sort' then jsonb_build_object(
      'groups', (select jsonb_agg(g.v -> 'name' order by g.n) from jsonb_array_elements(p_spec -> 'groups') with ordinality g(v, n)),
      'loose', jsonb_array_length(p_spec -> 'extra') > 0,
      'items', (select jsonb_agg(i.x order by md5(p_seed || ':' || i.x::text))
                  from (select x from jsonb_array_elements(p_spec -> 'groups') g, jsonb_array_elements(g -> 'items') x
                        union all select x from jsonb_array_elements(p_spec -> 'extra') x) i))
    else jsonb_build_object('picture', p_spec -> 'picture', 'pins', private.pins_asked(p_spec)) end;
$$;

-- After it's answered: each part's mark, and the right answers (the settings hold nothing else).
create function private.placed_marks(p_question_id uuid, p_type text, p_given jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('correct', c.is_correct, 'right', c.right_count, 'total', c.total, 'marks', c.marks, 'key', s.spec)
    from public.question_specs s
    cross join lateral private.check_placed(p_type, s.spec, coalesce(p_given, '{}'::jsonb)) c
   where s.question_id = p_question_id and private.is_placed(p_type);
$$;

drop function private.question_ask(uuid, text);
create function private.question_ask(p_question_id uuid, p_type text, p_seed text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when private.is_placed(p_type) then private.placed_ask(p_type, s.spec, p_seed) else s.spec - 'looking' end
    from public.question_specs s where s.question_id = p_question_id and private.has_spec(p_type);
$$;

create or replace function private.valid_question_spec(p_type text, p_spec jsonb)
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
  if private.is_placed(p_type) then
    return private.valid_placed_spec(p_type, p_spec);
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
  v_spec  jsonb;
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
  -- Matching, order, sort: right parts / parts of the points. Click the picture: right or not.
  if private.is_placed(v_type) then
    select s.spec into v_spec from public.question_specs s where s.question_id = p_question_id;
    select * into v_set from private.check_placed(v_type, v_spec, coalesce(p_given, '{}'::jsonb));
    v_ok := p_given is not null and v_set.is_correct;
    return jsonb_build_object('question_id', p_question_id, 'choice_id', null, 'correct', v_ok, 'answered', p_given is not null,
                              'right', case when p_given is null then 0 else v_set.right_count end, 'total', v_set.total,
                              'part', case when v_ok then 1 when p_given is null or not v_parts or v_type = 'click' then 0
                                           else round(v_set.right_count::numeric / v_set.total, 4) end);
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
           'ask', private.question_ask(q.id, q.answer_type, p_attempt_id::text || q.id::text)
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
               'ask', private.question_ask(q.id, q.answer_type, v_at.id::text || q.id::text),
               'placed', private.placed_marks(q.id, q.answer_type, (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id)),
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

create or replace function private.save_assessment_row(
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
    v_given := case when p_given is null then null
                    when private.is_placed(v_type) then private.valid_placed(v_type, (select s.spec from public.question_specs s where s.question_id = p_question_id), p_given)
                    else private.valid_given(v_type, p_given) end;
    if v_type = 'paper' and private.takes_file(p_question_id) then
      -- Its files are the answer (add_answer_page), whatever the page sent.
      select case when count(*) > 0 then jsonb_build_object('files', count(*)) end into v_given
        from public.assessment_answer_pages p where p.attempt_id = p_attempt_id and p.question_id = p_question_id;
    end if;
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

-- ---------------------------------------------------------------------------
-- Practice
-- ---------------------------------------------------------------------------

alter table public.question_responses
  add column given jsonb check (given is null or (jsonb_typeof(given) = 'object' and octet_length(given::text) <= 100000));
alter table public.question_responses drop constraint question_responses_one_answer;
alter table public.question_responses
  add constraint question_responses_one_answer check (num_nonnulls(selected_choice_id, typed_answer, selected_choice_ids, blank_answers, given) = 1);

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
  if new.given is not null then
    if new.is_correct is distinct from (
      select c.is_correct from public.questions q join public.question_specs s on s.question_id = q.id
        cross join lateral private.check_placed(q.answer_type, s.spec, new.given) c
       where q.id = new.question_id and private.is_placed(q.answer_type)) then
      raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
    end if;
  elsif new.blank_answers is not null then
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

drop function private.record_practice_answer(uuid, uuid, text, text, uuid[], text[]);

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

revoke all on function private.record_practice_answer(uuid, uuid, text, text, uuid[], text[], jsonb) from public, anon, authenticated, service_role;

-- Matching, order, sort and click the picture in practice: the whole answer at
-- once. The same checks, locks and replay as submit_response.
create function public.submit_given_response(p_attempt_item_id uuid, p_given jsonb)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.record_practice_answer(p_attempt_item_id, null, null, null, null, null, p_given);
$$;
revoke all on function public.submit_given_response(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.submit_given_response(uuid, jsonb) to authenticated;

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
    'ask', private.question_ask(q.id, q.answer_type, ai.id::text),
    'asks_unit', exists (select 1 from public.question_number_rules r where r.question_id = q.id and r.unit is not null),
    'choices', (
      select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html)
                       order by array_position(ai.choice_order, ch.id))
      from public.question_choices ch where ch.question_id = ai.question_id))
  from public.attempt_items ai
  join public.questions q on q.id = ai.question_id
  where ai.id = p_item_id;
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

-- ---------------------------------------------------------------------------
-- Click the picture: its picture is one of the question's pictures
-- ---------------------------------------------------------------------------

create or replace function public.set_question_pictures(p_question_id uuid, p_pictures jsonb)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_q        public.questions;
  v_prompt   uuid[];
  v_choices  uuid[];
  v_expl     uuid[];
  v_all      uuid[];
  v_p        jsonb;
  v_id       uuid;
  v_path     text;
  v_old      text;
  v_bytes    bigint;
  v_ids      uuid[] := '{}';
  v_before   text[];
begin
  select * into v_q from public.questions q where q.id = p_question_id and q.teacher_id = v_uid for update;
  if v_q.id is null then
    perform private.deny();
  end if;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_q.objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_pictures, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_pictures) > 20 then
    raise exception 'mastery_lab: a question can have up to 20 pictures' using errcode = '22023';
  end if;

  -- With the picture students click, which has no marker in the words.
  v_prompt := private.picture_markers(v_q.prompt)
              || array(select (s.spec ->> 'picture')::uuid from public.question_specs s where s.question_id = p_question_id and s.spec ->> 'picture' is not null);
  select coalesce(array_agg(x order by ch.position, o.n), '{}') into v_choices
    from public.question_choices ch, unnest(private.picture_markers(ch.body)) with ordinality o(x, n)
   where ch.question_id = p_question_id;
  select private.picture_markers(k.explanation) into v_expl from public.question_answer_keys k where k.question_id = p_question_id;
  v_expl := coalesce(v_expl, '{}');
  v_all := v_prompt || v_choices || v_expl;
  if (select count(*) from unnest(v_all)) <> (select count(distinct x) from unnest(v_all) x) then
    raise exception 'mastery_lab: each picture can be in the question only once' using errcode = '22023';
  end if;

  select coalesce(array_agg(p.path), '{}') into v_before from public.question_pictures p where p.question_id = p_question_id;

  -- I6: an issued question's pictures are frozen, like its text.
  if v_q.first_issued_at is not null then
    if (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'width', p.width, 'height', p.height, 'alt', p.alt_text) order by p.id), '[]'::jsonb)
          from public.question_pictures p where p.question_id = p_question_id)
       is distinct from
       (select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'path', e ->> 'path', 'width', (e ->> 'width')::integer,
                                                     'height', (e ->> 'height')::integer, 'alt', coalesce(btrim(e ->> 'alt'), ''))
                                  order by (e ->> 'id')::uuid), '[]'::jsonb)
          from jsonb_array_elements(p_pictures) e) then
      raise exception 'mastery_lab: question % has been issued and is frozen', p_question_id using errcode = '55000';
    end if;
    return '{}';
  end if;

  for v_p in select value from jsonb_array_elements(p_pictures) loop
    begin
      v_id := (v_p ->> 'id')::uuid;
    exception when others then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end;
    if v_id is null or not (v_id = any (v_all)) then
      raise exception 'mastery_lab: a picture isn''t in the question any more; add it again' using errcode = '22023';
    end if;
    v_ids := v_ids || v_id;
    v_path := v_p ->> 'path';
    select p.path into v_old from public.question_pictures p where p.question_id = p_question_id and p.id = v_id;
    if v_old is distinct from v_path then
      -- A new file: the caller's own upload.
      select (o.metadata ->> 'size')::bigint into v_bytes
        from storage.objects o
       where o.bucket_id = 'question-pictures' and o.name = v_path
         and (storage.foldername(o.name))[1] = v_uid::text;
      if v_bytes is null then
        raise exception 'mastery_lab: a picture didn''t finish uploading; add it again' using errcode = '22023';
      end if;
    else
      select p.bytes into v_bytes from public.question_pictures p where p.question_id = p_question_id and p.id = v_id;
    end if;
    if coalesce((v_p ->> 'width')::integer, 0) not between 1 and 4000 or coalesce((v_p ->> 'height')::integer, 0) not between 1 and 4000 then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end if;
    if char_length(coalesce(btrim(v_p ->> 'alt'), '')) > 300 then
      raise exception 'mastery_lab: a picture''s description can be at most 300 characters' using errcode = '22023';
    end if;
    insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    values (p_question_id, v_id, v_uid,
            case when v_id = any (v_prompt) then 'prompt' when v_id = any (v_choices) then 'choice' else 'explanation' end,
            v_path, (v_p ->> 'width')::integer, (v_p ->> 'height')::integer, coalesce(btrim(v_p ->> 'alt'), ''), greatest(1, least(v_bytes, 2097152)))
    on conflict (question_id, id) do update
       set place = excluded.place, path = excluded.path, width = excluded.width, height = excluded.height,
           alt_text = excluded.alt_text, bytes = excluded.bytes;
  end loop;
  if exists (select 1 from unnest(v_all) x where not (x = any (v_ids))) then
    raise exception 'mastery_lab: a picture in the question is missing; add it again' using errcode = '22023';
  end if;
  delete from public.question_pictures p where p.question_id = p_question_id and not (p.id = any (v_ids));

  return array(select distinct b from unnest(v_before) b
                where (storage.foldername(b))[1] = v_uid::text
                  and not exists (select 1 from public.question_pictures p where p.path = b));
end;
$$;

revoke all on function private.is_placed(text), private.spec_words(jsonb, integer, integer, text, boolean), private.valid_placed_spec(text, jsonb),
  private.in_area(jsonb, numeric, numeric), private.check_placed(text, jsonb, jsonb), private.valid_placed(text, jsonb, jsonb),
  private.pins_asked(jsonb), private.placed_whole(text, jsonb, jsonb), private.placed_ask(text, jsonb, text),
  private.placed_marks(uuid, text, jsonb), private.question_ask(uuid, text, text)
  from public, anon, authenticated, service_role;

-- How many answered a question counts these answers too.
create or replace view public.assessment_item_stats
with (security_invoker = true) as
with results as (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct,
         r.value->>'typed' as typed, r.value->>'value' as typed_value,
         r.value->'choice_ids' as choice_ids,
         r.value->'blanks' as blanks,
         coalesce(r.value->'answered' = 'true'::jsonb, false) as given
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
       (count(r.choice_id) + count(r.typed) + count(nullif(r.choice_ids, 'null'::jsonb)) + count(nullif(r.blanks, 'null'::jsonb))
        + count(*) filter (where r.given))::int as answered,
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
