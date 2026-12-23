-- Fairer checking of fill in the blanks and number answers
-- (docs/review/question-types.md, part 1).
--
--   1. Blanks compare text the way people read it: H₂O is H2O, and curly and
--      straight quotes are the same. "Allow one typo" needs an answer of 5
--      letters or more and never changes a number or a charge like (II).
--      "Answer contains the word" finds whole words only.
--   2. A blank can have answers it never accepts (sulfite for sulfate), and a
--      number blank can say how close counts. Numbers are read as in number
--      questions (1,200 and 1.2 × 10³ too).
--   3. Number answers know the usual spellings of common units (liter for L),
--      and a question can accept the same amount in other units (250. mL for
--      0.250 L).
--
-- New columns start as today. The page's copy of every rule is in
-- lib/blanks-answer.ts, lib/number-answer.ts and lib/units.ts.

-- ---------------------------------------------------------------------------
-- 1. New settings
-- ---------------------------------------------------------------------------

alter table public.question_blank_keys
  add column never          text[] not null default '{}',
  add column tolerance_kind text not null default 'exact' check (tolerance_kind in ('exact', 'absolute', 'percent')),
  add column tolerance      numeric check (tolerance is null or tolerance >= 0),
  add constraint question_blank_keys_never check (cardinality(never) <= 20 and char_length(array_to_string(never, '')) <= 5000),
  add constraint question_blank_keys_close check ((tolerance_kind = 'exact') = (tolerance is null) and (kind = 'number' or tolerance is null));

alter table public.question_number_rules
  add column convert_units boolean not null default false,
  add constraint question_number_rules_convert_needs_unit check (unit is not null or not convert_units);

-- ---------------------------------------------------------------------------
-- 2. Units
-- ---------------------------------------------------------------------------

-- The units STEMwise knows, as in lib/units.ts: units of the same kind
-- convert, by exact factors. Temperatures have spellings only.
create function private.unit_table()
returns table (kind text, factor numeric, symbols text[], words text[])
language sql
immutable
set search_path = ''
as $$
  select * from (values
    ('mass', 1::numeric, array['g']::text[], array['gram', 'grams']::text[]),
    ('mass', 1000::numeric, array['kg']::text[], array['kilogram', 'kilograms']::text[]),
    ('mass', 0.001::numeric, array['mg']::text[], array['milligram', 'milligrams']::text[]),
    ('mass', 0.000001::numeric, array['µg', 'mcg']::text[], array['microgram', 'micrograms']::text[]),
    ('mass', 0.000000001::numeric, array['ng']::text[], array['nanogram', 'nanograms']::text[]),
    ('mass', 453.59237::numeric, array['lb', 'lbs']::text[], array['pound', 'pounds']::text[]),
    ('mass', 28.349523125::numeric, array['oz']::text[], array['ounce', 'ounces']::text[]),
    ('volume', 1::numeric, array['L', 'l', 'dm3']::text[], array['liter', 'liters', 'litre', 'litres', 'cubic decimeter', 'cubic decimeters', 'cubic decimetre', 'cubic decimetres']::text[]),
    ('volume', 0.001::numeric, array['mL', 'ml', 'cm3', 'cc']::text[], array['milliliter', 'milliliters', 'millilitre', 'millilitres', 'cubic centimeter', 'cubic centimeters', 'cubic centimetre', 'cubic centimetres']::text[]),
    ('volume', 0.000001::numeric, array['µL', 'µl']::text[], array['microliter', 'microliters', 'microlitre', 'microlitres']::text[]),
    ('volume', 0.1::numeric, array['dL', 'dl']::text[], array['deciliter', 'deciliters', 'decilitre', 'decilitres']::text[]),
    ('volume', 1000::numeric, array['m3']::text[], array['cubic meter', 'cubic meters', 'cubic metre', 'cubic metres']::text[]),
    ('length', 1::numeric, array['m']::text[], array['meter', 'meters', 'metre', 'metres']::text[]),
    ('length', 1000::numeric, array['km']::text[], array['kilometer', 'kilometers', 'kilometre', 'kilometres']::text[]),
    ('length', 0.1::numeric, array['dm']::text[], array['decimeter', 'decimeters', 'decimetre', 'decimetres']::text[]),
    ('length', 0.01::numeric, array['cm']::text[], array['centimeter', 'centimeters', 'centimetre', 'centimetres']::text[]),
    ('length', 0.001::numeric, array['mm']::text[], array['millimeter', 'millimeters', 'millimetre', 'millimetres']::text[]),
    ('length', 0.000001::numeric, array['µm']::text[], array['micrometer', 'micrometers', 'micrometre', 'micrometres']::text[]),
    ('length', 0.000000001::numeric, array['nm']::text[], array['nanometer', 'nanometers', 'nanometre', 'nanometres']::text[]),
    ('length', 0.000000000001::numeric, array['pm']::text[], array['picometer', 'picometers', 'picometre', 'picometres']::text[]),
    ('length', 0.0000000001::numeric, array['Å']::text[], array['angstrom', 'angstroms']::text[]),
    ('length', 0.0254::numeric, array['in']::text[], array['inch', 'inches']::text[]),
    ('length', 0.3048::numeric, array['ft']::text[], array['foot', 'feet']::text[]),
    ('area', 1::numeric, array['m2']::text[], array['square meter', 'square meters', 'square metre', 'square metres']::text[]),
    ('area', 0.0001::numeric, array['cm2']::text[], array['square centimeter', 'square centimeters', 'square centimetre', 'square centimetres']::text[]),
    ('area', 0.000001::numeric, array['mm2']::text[], array['square millimeter', 'square millimeters', 'square millimetre', 'square millimetres']::text[]),
    ('area', 1000000::numeric, array['km2']::text[], array['square kilometer', 'square kilometers', 'square kilometre', 'square kilometres']::text[]),
    ('time', 1::numeric, array['s', 'sec']::text[], array['second', 'seconds']::text[]),
    ('time', 60::numeric, array['min']::text[], array['minute', 'minutes']::text[]),
    ('time', 3600::numeric, array['h', 'hr', 'hrs']::text[], array['hour', 'hours']::text[]),
    ('time', 86400::numeric, array['d']::text[], array['day', 'days']::text[]),
    ('time', 0.001::numeric, array['ms']::text[], array['millisecond', 'milliseconds']::text[]),
    ('time', 0.000001::numeric, array['µs']::text[], array['microsecond', 'microseconds']::text[]),
    ('time', 0.000000001::numeric, array['ns']::text[], array['nanosecond', 'nanoseconds']::text[]),
    ('time squared', 1::numeric, array['s2']::text[], array['second squared', 'seconds squared']::text[]),
    ('amount', 1::numeric, array['mol']::text[], array['mole', 'moles']::text[]),
    ('amount', 0.001::numeric, array['mmol']::text[], array['millimole', 'millimoles']::text[]),
    ('amount', 0.000001::numeric, array['µmol']::text[], array['micromole', 'micromoles']::text[]),
    ('amount', 1000::numeric, array['kmol']::text[], array['kilomole', 'kilomoles']::text[]),
    ('amount/volume', 1::numeric, array['M']::text[], array['molar']::text[]),
    ('amount/volume', 0.001::numeric, array['mM']::text[], array['millimolar']::text[]),
    ('amount/volume', 0.000001::numeric, array['µM']::text[], array['micromolar']::text[]),
    ('energy', 1::numeric, array['J']::text[], array['joule', 'joules']::text[]),
    ('energy', 1000::numeric, array['kJ']::text[], array['kilojoule', 'kilojoules']::text[]),
    ('energy', 1000000::numeric, array['MJ']::text[], array['megajoule', 'megajoules']::text[]),
    ('energy', 4.184::numeric, array['cal']::text[], array['calorie', 'calories']::text[]),
    ('energy', 4184::numeric, array['kcal']::text[], array['kilocalorie', 'kilocalories']::text[]),
    ('energy', 0.0000000000000000001602176634::numeric, array['eV']::text[], array['electronvolt', 'electronvolts', 'electron volt', 'electron volts']::text[]),
    ('pressure', 760::numeric, array['Pa']::text[], array['pascal', 'pascals']::text[]),
    ('pressure', 76000::numeric, array['hPa']::text[], array['hectopascal', 'hectopascals']::text[]),
    ('pressure', 760000::numeric, array['kPa']::text[], array['kilopascal', 'kilopascals']::text[]),
    ('pressure', 77007000::numeric, array['atm']::text[], array['atmosphere', 'atmospheres']::text[]),
    ('pressure', 101325::numeric, array['mmHg', 'mm Hg', 'torr', 'Torr']::text[], array[]::text[]),
    ('pressure', 76000000::numeric, array['bar']::text[], array[]::text[]),
    ('pressure', 76000::numeric, array['mbar']::text[], array['millibar', 'millibars']::text[]),
    ('force', 1::numeric, array['N']::text[], array['newton', 'newtons']::text[]),
    ('force', 1000::numeric, array['kN']::text[], array['kilonewton', 'kilonewtons']::text[]),
    ('power', 1::numeric, array['W']::text[], array['watt', 'watts']::text[]),
    ('power', 1000::numeric, array['kW']::text[], array['kilowatt', 'kilowatts']::text[]),
    ('power', 1000000::numeric, array['MW']::text[], array['megawatt', 'megawatts']::text[]),
    ('frequency', 1::numeric, array['Hz', 's-1', '1/s']::text[], array['hertz']::text[]),
    ('frequency', 1000::numeric, array['kHz']::text[], array['kilohertz', 'kilohertzs']::text[]),
    ('frequency', 1000000::numeric, array['MHz']::text[], array['megahertz', 'megahertzs']::text[]),
    ('frequency', 1000000000::numeric, array['GHz']::text[], array['gigahertz', 'gigahertzs']::text[]),
    ('voltage', 1::numeric, array['V']::text[], array['volt', 'volts']::text[]),
    ('voltage', 0.001::numeric, array['mV']::text[], array['millivolt', 'millivolts']::text[]),
    ('current', 1::numeric, array['A']::text[], array['amp', 'amps', 'ampere', 'amperes']::text[]),
    ('current', 0.001::numeric, array['mA']::text[], array['milliamp', 'milliamps', 'milliampere', 'milliamperes']::text[]),
    ('celsius', 1::numeric, array['°C', 'C', 'ºC']::text[], array['degree celsius', 'degrees celsius', 'celsius', 'degree c', 'degrees c']::text[]),
    ('kelvin', 1::numeric, array['K']::text[], array['kelvin', 'kelvins']::text[]),
    ('fahrenheit', 1::numeric, array['°F', 'F', 'ºF']::text[], array['degree fahrenheit', 'degrees fahrenheit', 'fahrenheit', 'degrees f']::text[])
  ) as u(kind, factor, symbols, words);
$$;

-- One way to write a unit: small raised numbers and ^ as plain ones, one
-- micro sign, "per" as "/", a dot between units as a space.
create function private.unit_text(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(
           translate(coalesce(p, ''), '⁰¹²³⁴⁵⁶⁷⁸⁹⁻−–μ·⋅*^', '0123456789---µ   '),
           '\s+per\s+', '/', 'gi'), '\s*/\s*', '/', 'g'), '\s+', ' ', 'g'));
$$;

-- A unit, or one unit over another ("g/mol", "mol L-1"): its kind and its
-- size as top over bottom. All null when it isn't known.
create function private.unit_parts(p_unit text, out kind text, out top numeric, out bottom numeric)
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := private.unit_text(p_unit);
  m text[];
  v_under text;
  v_kind text;
begin
  select u.kind, u.factor, 1 into kind, top, bottom
    from private.unit_table() u where t = any(u.symbols) or lower(t) = any(u.words);
  if kind is not null then
    return;
  end if;
  m := coalesce(regexp_match(t, '^([^/]+)/([^/]+)$'), regexp_match(t, '^([^/ ]+) ([A-Za-zµÅ]+-[123])$'));
  if m is null then
    return;
  end if;
  -- "mol L-1" is mol/L, and "g cm-3" is g/cm3.
  v_under := regexp_replace(regexp_replace(m[2], '-1$', ''), '-([23])$', '\1');
  select u.kind, u.factor into kind, top from private.unit_table() u where m[1] = any(u.symbols) or lower(m[1]) = any(u.words);
  select u.kind, u.factor into v_kind, bottom from private.unit_table() u where v_under = any(u.symbols) or lower(v_under) = any(u.words);
  if kind is null or v_kind is null then
    kind := null; top := null; bottom := null;
  else
    kind := kind || '/' || v_kind;
  end if;
end;
$$;

-- What to multiply a typed amount and the key by to compare them exactly;
-- nulls when the units aren't of one kind.
create function private.unit_scale(p_typed text, p_unit text, out typed numeric, out key numeric)
language sql
immutable
set search_path = ''
as $$
  select max(a.top * b.bottom), max(b.top * a.bottom)
    from private.unit_parts(p_typed) a, private.unit_parts(p_unit) b
   where a.kind = b.kind;
$$;

-- The teacher's unit, one of its other spellings, or a spelling STEMwise
-- knows for either (L and liters, M and mol/L). Case matters ("mL" isn't
-- "ML"), except in words.
create or replace function private.unit_matches(p_typed text, p_unit text, p_aliases text[])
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
            or (select s.typed = s.key from private.unit_scale(t.typed, a.spelling) s)
            or (btrim(a.spelling) ~ '^[a-z]{3,}( [a-z]+)*$' and lower(t.typed) = btrim(a.spelling))));
$$;

-- ---------------------------------------------------------------------------
-- 3. The number check
-- ---------------------------------------------------------------------------

-- A value inside an accepted answer's window, the key multiplied by
-- p_scale (to compare amounts in two units).
create function private.in_number_window(p_value numeric, p_answer jsonb, p_scale numeric)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_answer ->> 'kind'
    when 'exact' then p_value = k.v
    when 'absolute' then abs(p_value - k.v) <= private.number_value(p_answer ->> 'tolerance') * p_scale
    when 'percent' then abs(p_value - k.v) <= abs(k.v) * private.number_value(p_answer ->> 'tolerance') / 100
    when 'range' then p_value between private.number_value(p_answer ->> 'low') * p_scale and private.number_value(p_answer ->> 'high') * p_scale
    else false end
    from (select private.number_value(p_answer ->> 'value') * p_scale as v) k;
$$;

-- As before, and with convert_units the same amount in another unit counts
-- as the number and the unit both right.
create or replace function private.check_number_spec(p_spec jsonb, p_typed text, p_unit text, out is_correct boolean, out off_part text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric := private.number_value(p_typed);
  a jsonb;
  v_ok boolean := false;
  -- The two amounts are compared exactly: the typed one times v_typed, the key times v_scale.
  v_typed numeric := 1;
  v_scale numeric := 1;
  v_converts boolean := false;
  v_converted boolean := false;
begin
  if v is null or char_length(p_typed) > 100 then
    raise exception 'mastery_lab: that answer can''t be read as a number' using errcode = '22023';
  end if;
  if p_unit is not null and char_length(p_unit) > 30 then
    raise exception 'mastery_lab: that unit is too long' using errcode = '22023';
  end if;
  if coalesce((p_spec ->> 'convert_units')::boolean, false) and p_unit is not null then
    select true, s.typed, s.key into v_converts, v_typed, v_scale from private.unit_scale(p_unit, p_spec ->> 'unit') s where s.typed is not null;
    v_converts := coalesce(v_converts, false);
  end if;
  for a in select x from jsonb_array_elements(coalesce(p_spec -> 'answers', '[]'::jsonb)) as x loop
    if v_converts and coalesce(private.in_number_window(v * v_typed, a, v_scale), false) then
      v_ok := true;
      v_converted := true;
      exit;
    end if;
  end loop;
  for a in select x from jsonb_array_elements(coalesce(p_spec -> 'answers', '[]'::jsonb)) as x loop
    exit when v_ok;
    v_ok := coalesce(private.in_number_window(v, a, 1), false);
  end loop;
  if not v_ok then
    is_correct := false; off_part := 'number'; return;
  end if;
  if (p_spec ->> 'sig_figs') is not null and private.number_sig_figs(p_typed) <> (p_spec ->> 'sig_figs')::integer then
    is_correct := false; off_part := 'sig_figs'; return;
  end if;
  if not v_converted and (p_spec ->> 'unit') is not null
     and not private.unit_matches(p_unit, p_spec ->> 'unit',
                                  array(select jsonb_array_elements_text(coalesce(p_spec -> 'unit_aliases', '[]'::jsonb)))) then
    is_correct := false; off_part := 'units'; return;
  end if;
  is_correct := true; off_part := null;
end;
$$;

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
    'convert_units', coalesce(r.convert_units, false))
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
  return jsonb_build_object('answers', v_answers, 'sig_figs', v_sig, 'unit', v_unit, 'unit_aliases', to_jsonb(v_aliases),
    'convert_units', v_unit is not null and coalesce((p_number ->> 'convert_units')::boolean, false));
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
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases, convert_units)
  values (p_question_id, (p_spec ->> 'sig_figs')::integer, p_spec ->> 'unit',
          array(select jsonb_array_elements_text(p_spec -> 'unit_aliases')),
          coalesce((p_spec ->> 'convert_units')::boolean, false));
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
  insert into public.question_number_rules (question_id, sig_figs, unit, unit_aliases, convert_units)
  select p_to, r.sig_figs, r.unit, r.unit_aliases, r.convert_units from public.question_number_rules r where r.question_id = p_from;
end;
$$;

-- A video question's key, with the new setting.
create or replace function private.video_number_check_spec(p_spec jsonb)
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
    'unit_aliases', coalesce(p_spec -> 'unit_aliases', '[]'::jsonb),
    'convert_units', coalesce(p_spec -> 'convert_units', 'false'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- 4. The blanks check
-- ---------------------------------------------------------------------------

-- Raised numbers as "^2", lowered ones as plain numbers, and one kind of
-- minus and quote.
create function private.blank_marks(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select translate(replace(regexp_replace(private.blank_text(p), '([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)', '^\1', 'g'), '^^', '^'),
                   '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻₀₁₂₃₄₅₆₇₈₉₊₋−–‑‘’“”', '0123456789+-0123456789+----''''""');
$$;

-- Text for comparing: small raised and lowered numbers count as ordinary
-- ones (H₂O is H2O; SO₄²⁻ is SO4^2- or SO42-). Powers of ten keep their ^
-- (10³ isn't 103).
create function private.blank_fold(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when x ~ '10 ?\^' then x else replace(x, '^', '') end from (select private.blank_marks(p) as x) s;
$$;

-- A plain number, or null: 4, 4., .5, +3, 1,200, 6.02e23, 6.02 x 10^23,
-- 6.02 × 10²³ and 10^-3.
create or replace function private.blank_number(p text)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  x text := replace(private.blank_marks(p), ' ', '');
  m text[];
  v_digits text;
  v_exp numeric;
begin
  if char_length(x) > 100 then
    return null;
  end if;
  x := regexp_replace(x, '^([+-]?)10\^(?=[+-]?[0-9])', '\11x10^');
  m := regexp_match(x, '^([+-]?)((?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]*)?|\.[0-9]+)(?:[eE]([+-]?[0-9]+)|[x×*·]10\^?([+-]?[0-9]+))?$');
  if m is null then
    return null;
  end if;
  v_exp := coalesce(m[3], m[4], '0')::numeric;
  if abs(v_exp) > 400 then
    return null;
  end if;
  v_digits := replace(m[2], ',', '');
  return private.number_value(case when m[1] = '-' then '-' else '' end
                              || case when left(v_digits, 1) = '.' then '0' else '' end || v_digits
                              || 'e' || v_exp::integer::text);
end;
$$;

-- Words with single spaces between, for finding whole words: a hyphen joins
-- ("non-polar"), and so does a point or comma inside a number.
create function private.blank_words(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(regexp_replace(translate(regexp_replace(p, '(?<![0-9])[.,]|[.,](?![0-9])', ' ', 'g'),
                                        ';:!?()[]{}"''/\=<>|—…', repeat(' ', 20)), '\s+', ' ', 'g'));
$$;

-- The answer is in the text as whole words, or their plural.
create function private.blank_has_words(p_text text, p_answer text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case when a = '' then p_text = p_answer
              else exists (select 1 from unnest(array['', 's', 'es']) e where strpos(' ' || x || ' ', ' ' || a || e || ' ') > 0) end
    from (select private.blank_words(p_text) as x, private.blank_words(p_answer) as a) s;
$$;

-- What a typo can never change: the digits, and a charge in parentheses
-- (iron(II) isn't iron(III)).
create function private.blank_fixed_parts(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(p, '[^0-9]', '', 'g') || '|' ||
         coalesce((select string_agg(m.r[1], '' order by m.i) from regexp_matches(lower(p), '(\([ivx]+\))', 'g') with ordinality m(r, i)), '');
$$;

-- One blank against its key.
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
  if p_key.kind = 'dropdown' then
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

-- ---------------------------------------------------------------------------
-- 5. Writing and copying blanks
-- ---------------------------------------------------------------------------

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
  return v_out;
end;
$$;

create or replace function private.write_blanks_children(p_question_id uuid, p_spec jsonb, p_explanation text)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, null, nullif(btrim(p_explanation), ''));
  insert into public.question_blank_keys (question_id, position, kind, answers, correct_option, rule, match_case, shuffle, never, tolerance_kind, tolerance)
  select p_question_id, b.ord::int, b.x ->> 'kind', array(select jsonb_array_elements_text(b.x -> 'answers')),
         (b.x ->> 'correct')::integer, b.x ->> 'rule', (b.x ->> 'match_case')::boolean, (b.x ->> 'shuffle')::boolean,
         array(select jsonb_array_elements_text(coalesce(b.x -> 'never', '[]'::jsonb))),
         coalesce(b.x ->> 'tolerance_kind', 'exact'), (b.x ->> 'tolerance')::numeric
    from jsonb_array_elements(p_spec) with ordinality as b(x, ord);
end;
$$;

-- Copying a key (All that apply or Fill in the blanks), with the new settings.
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
  insert into public.question_blank_keys (question_id, position, kind, answers, correct_option, rule, match_case, shuffle, never, tolerance_kind, tolerance)
  select p_to, k.position, k.kind, k.answers, k.correct_option, k.rule, k.match_case, k.shuffle, k.never, k.tolerance_kind, k.tolerance
    from public.question_blank_keys k where k.question_id = p_from;
end;
$$;

revoke all on function private.unit_table() from public, anon, authenticated, service_role;
revoke all on function private.unit_text(text) from public, anon, authenticated, service_role;
revoke all on function private.unit_parts(text) from public, anon, authenticated, service_role;
revoke all on function private.unit_scale(text, text) from public, anon, authenticated, service_role;
revoke all on function private.in_number_window(numeric, jsonb, numeric) from public, anon, authenticated, service_role;
revoke all on function private.blank_marks(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_fold(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_words(text) from public, anon, authenticated, service_role;
revoke all on function private.blank_has_words(text, text) from public, anon, authenticated, service_role;
revoke all on function private.blank_fixed_parts(text) from public, anon, authenticated, service_role;
