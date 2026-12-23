-- Setting up a class asks for its late policy (Nic, 2026-12-23).
--
-- Full credit, marked Late, comes already chosen. That is the policy with 0%
-- off, which wasn't allowed before. A class made without choosing had no
-- policy, and its late work got 0 until the teacher noticed.
--
--   1. A late deduction can be 0%: full credit, and the work still says Late.
--   2. create_course takes the policy and starts the class with it. Without
--      one (the old call), nothing changes. Classes made before keep theirs.
--
-- Undo: put both functions and the check back (no row may have 0% by then).

alter table public.course_late_policy
  drop constraint course_late_policy_late_percent_check,
  add constraint course_late_policy_late_percent_check check (late_percent between 0 and 100);

CREATE OR REPLACE FUNCTION private.clean_late_policy(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_key text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    raise exception 'mastery_lab: invalid late policy' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p) loop
    if not private.late_policy_defaults() ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;
  if jsonb_typeof(p -> 'missing_on') is distinct from 'boolean' or jsonb_typeof(p -> 'late_on') is distinct from 'boolean' then
    raise exception 'mastery_lab: invalid late policy' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'missing_percent') is distinct from 'number'
     or (p ->> 'missing_percent')::numeric not between 0 and 100 then
    raise exception 'mastery_lab: the grade for missing work is 0 to 100%%' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'late_percent') is distinct from 'number'
     or (p ->> 'late_percent')::numeric not between 0 and 100 then
    raise exception 'mastery_lab: the late deduction is 0 to 100%%' using errcode = '22023';
  end if;
  if coalesce(p ->> 'late_interval', '') not in ('day', 'hour') or jsonb_typeof(p -> 'late_interval') <> 'string' then
    raise exception 'mastery_lab: late work loses points per day or per hour' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'lowest_percent') is distinct from 'number'
     or (p ->> 'lowest_percent')::numeric not between 0 and 100 then
    raise exception 'mastery_lab: the lowest grade is 0 to 100%%' using errcode = '22023';
  end if;
  return jsonb_build_object(
    'missing_on', (p ->> 'missing_on')::boolean,
    'missing_percent', round((p ->> 'missing_percent')::numeric, 2),
    'late_on', (p ->> 'late_on')::boolean,
    'late_percent', round((p ->> 'late_percent')::numeric, 2),
    'late_interval', p ->> 'late_interval',
    'lowest_percent', round((p ->> 'lowest_percent')::numeric, 2));
end;
$function$;

drop function public.create_course(text, text, text, text[]);
create function public.create_course(p_name text, p_subject text, p_school_year text, p_period_labels text[], p_late_policy jsonb default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid    uuid := private.require_role('teacher');
  v_year   text := private.require_school_year(p_school_year);
  v_labels text[];
  v_label  text;
  v_course uuid;
  v_class  uuid;
  v_policy jsonb := case when p_late_policy is not null then private.clean_late_policy(p_late_policy) end;
begin
  select coalesce(array_agg(l order by o), '{}') into v_labels
    from (select btrim(x) as l, o from unnest(p_period_labels) with ordinality u(x, o)) s
   where l <> '';
  if cardinality(v_labels) not between 1 and 20 then
    raise exception 'mastery_lab: a class needs 1 to 20 periods' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_labels) l where char_length(l) > 60) then
    raise exception 'mastery_lab: a period name can be up to 60 characters' using errcode = '22023';
  end if;
  if (select count(distinct lower(l)) from unnest(v_labels) l) <> cardinality(v_labels) then
    raise exception 'mastery_lab: each period needs a different name' using errcode = '22023';
  end if;

  insert into public.courses (teacher_id, name, subject, school_year)
  values (v_uid, btrim(p_name), coalesce(nullif(btrim(p_subject), ''), 'chemistry'), v_year)
  returning id into v_course;

  foreach v_label in array v_labels loop
    insert into public.classes (teacher_id, name, section, school_year, course_id)
    values (v_uid, btrim(p_name), v_label, v_year, v_course)
    returning id into v_class;
    insert into public.class_join_codes (class_id, code) values (v_class, private.generate_join_code());
  end loop;

  -- A new class has no grades to change, so its policy starts applied.
  if private.late_policy_effective(v_policy) is not null then
    insert into public.course_late_policy (course_id, teacher_id, missing_on, missing_percent, late_on, late_percent,
                                           late_interval, lowest_percent, applied_at, applied_by)
    values (v_course, v_uid, (v_policy ->> 'missing_on')::boolean, (v_policy ->> 'missing_percent')::numeric,
            (v_policy ->> 'late_on')::boolean, (v_policy ->> 'late_percent')::numeric,
            v_policy ->> 'late_interval', (v_policy ->> 'lowest_percent')::numeric, now(), v_uid);
    insert into public.course_late_policy_applies (course_id, teacher_id, before, after, grades_changed)
    values (v_course, v_uid, null, v_policy, 0);
  end if;
  return v_course;
end;
$function$;
revoke all on function public.create_course(text, text, text, text[], jsonb) from public, anon;
grant execute on function public.create_course(text, text, text, text[], jsonb) to authenticated;
