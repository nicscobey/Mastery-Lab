-- =============================================================================
-- STEMwise: only admins make classes (docs/school-years-design.md, step 3).
--
-- Decided by the product owner on Dec 24, 2026. An admin gives a class its
-- name, teacher, periods and when it meets. A teacher sees a class once it's
-- theirs. A class can wait for a teacher: it's kept in a list of its own until
-- one is chosen, so every real class still has one. Next year's list can start
-- from this year's; nobody but admins sees it until the classes are made.
--
--   public.planned_classes          classes with no teacher yet, and next year's list being checked
--   public.admin_make_classes       makes a list of classes
--   public.admin_planned_classes    those waiting for a teacher, or being checked
--   public.admin_give_planned_class gives one its teacher, which makes the class
--   public.admin_drop_planned_class takes one off the list
--   public.admin_start_list         fills next year's list from another year
--   public.admin_year_classes       a year's classes, as counts; admin_class_meets: what changing "Meets" would touch
--   public.admin_set_meets          all year, one semester, or only some quarters
--   create_course, create_class, set_course_runs, update_course
--                                   as before, for a teacher who is also an admin; a teacher can still
--                                   rename a class, but not move it to another year
-- =============================================================================

create table public.planned_classes (
  id          uuid primary key default gen_random_uuid(),
  school_year text not null check (school_year ~ '^2[01][0-9]{2}-[0-9]{2}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  subject     text not null default 'other',
  periods     text[] not null default '{}' check (cardinality(periods) <= 20),
  runs        text not null default 'year' check (runs in ('year', 's1', 's2')),
  quarters    smallint[],
  -- On next year's list only: who taught it this year.
  teacher_id  uuid references public.profiles (id) on delete set null,
  -- Still being checked: not a class that's waiting for a teacher.
  checking    boolean not null default false,
  position    integer not null default 1,
  created_at  timestamptz not null default now()
);
create index planned_classes_year_idx on public.planned_classes (school_year, checking, position);
create index planned_classes_teacher_idx on public.planned_classes (teacher_id);
alter table public.planned_classes enable row level security;
revoke all on public.planned_classes from public, anon, authenticated, service_role;
grant select on public.planned_classes to authenticated;
create policy planned_classes_select_admin on public.planned_classes for select to authenticated using ((select private.is_admin()));

-- "year", "s1", "s2", or some quarters: what to store, checked.
create function private.meets_of(p_runs text, p_quarters integer[], out runs text, out quarters smallint[])
language plpgsql
immutable
set search_path = ''
as $$
declare
  v integer[] := array(select distinct q from unnest(coalesce(p_quarters, '{}')) q where q is not null order by q);
begin
  if cardinality(v) = 0 then
    if p_runs is null or p_runs not in ('year', 's1', 's2') then
      raise exception 'mastery_lab: choose when the class meets' using errcode = '22023';
    end if;
    runs := p_runs;
    return;
  end if;
  if not v <@ array[11, 12, 13, 14] then
    raise exception 'mastery_lab: choose when the class meets' using errcode = '22023';
  end if;
  runs := case when v <@ array[11, 12] then 's1' when v <@ array[13, 14] then 's2' else 'year' end;
  -- Both quarters of a semester, or all four, is just that semester or the year.
  if cardinality(v) < 4 and v <> array[11, 12] and v <> array[13, 14] then
    quarters := v::smallint[];
  end if;
end;
$$;

create function private.clean_periods(p_labels text[])
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text[];
begin
  select coalesce(array_agg(l order by o), '{}') into v
    from (select btrim(x) as l, o from unnest(p_labels) with ordinality u(x, o)) s where l <> '';
  if cardinality(v) not between 1 and 20 then
    raise exception 'mastery_lab: a class needs 1 to 20 periods' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v) l where char_length(l) > 60) then
    raise exception 'mastery_lab: a period name can be up to 60 characters' using errcode = '22023';
  end if;
  if (select count(distinct lower(l)) from unnest(v) l) <> cardinality(v) then
    raise exception 'mastery_lab: each period needs a different name' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- A teacher's class, with its periods and their codes. The same name in the same year is the same class: the periods join it.
create function private.make_class(p_teacher_id uuid, p_name text, p_subject text, p_school_year text, p_labels text[],
                                   p_runs text default 'year', p_quarters smallint[] default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_labels text[] := private.clean_periods(p_labels);
  v_course public.courses;
  v_label  text;
  v_class  uuid;
begin
  if not private.user_has_role(p_teacher_id, 'teacher') then
    raise exception 'mastery_lab: choose a teacher' using errcode = '22023';
  end if;
  select * into v_course from public.courses co
   where co.teacher_id = p_teacher_id and co.school_year = p_school_year and co.archived_at is null and co.closed_at is null
     and private.course_name_key(co.name) = private.course_name_key(p_name)
   order by co.created_at, co.id limit 1 for no key update;
  if v_course.id is null then
    insert into public.courses (teacher_id, name, subject, school_year, runs, quarters)
    values (p_teacher_id, btrim(p_name), coalesce(nullif(btrim(p_subject), ''), 'chemistry'), p_school_year, p_runs, p_quarters)
    returning * into v_course;
  end if;
  foreach v_label in array v_labels loop
    if exists (select 1 from public.classes c where c.course_id = v_course.id and lower(btrim(coalesce(c.section, ''))) = lower(v_label)) then
      raise exception 'mastery_lab: % already has a period called "%"', v_course.name, v_label using errcode = '22023';
    end if;
    insert into public.classes (teacher_id, name, section, school_year, course_id)
    values (p_teacher_id, v_course.name, v_label, p_school_year, v_course.id)
    returning id into v_class;
    insert into public.class_join_codes (class_id, code) values (v_class, private.generate_join_code());
  end loop;
  return v_course.id;
end;
$$;

-- [{"name", "teacher_id" or null, "periods": [..], "runs", "quarters": [..] or null, "subject"}]: all of them, or none.
create function public.admin_make_classes(p_school_year text, p_classes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('admin');
  v_year    text := private.require_school_year(p_school_year);
  v_row     jsonb;
  v_n       integer := 0;
  v_made    uuid[] := '{}';
  v_waiting integer := 0;
  v_meets   record;
  v_labels  text[];
begin
  perform private.year_is_open(v_year);
  if v_year < private.current_school_year() then
    raise exception 'mastery_lab: that school year is over' using errcode = '55000';
  end if;
  if jsonb_typeof(p_classes) is distinct from 'array' or jsonb_array_length(p_classes) not between 1 and 500 then
    raise exception 'mastery_lab: add 1 to 500 classes' using errcode = '22023';
  end if;
  for v_row in select c.v from jsonb_array_elements(p_classes) with ordinality c(v, i) order by c.i loop
    v_n := v_n + 1;
    if char_length(btrim(coalesce(v_row ->> 'name', ''))) not between 1 and 120 then
      raise exception 'mastery_lab: line %: give the class a name', v_n using errcode = '22023';
    end if;
    begin
      select * into v_meets from private.meets_of(coalesce(v_row ->> 'runs', 'year'),
        array(select q::integer from jsonb_array_elements_text(nullif(v_row -> 'quarters', 'null'::jsonb)) q));
      v_labels := private.clean_periods(array(select l from jsonb_array_elements_text(nullif(v_row -> 'periods', 'null'::jsonb)) l));
      if v_row ->> 'teacher_id' is null then
        insert into public.planned_classes (school_year, name, subject, periods, runs, quarters, position)
        values (v_year, btrim(v_row ->> 'name'), coalesce(nullif(v_row ->> 'subject', ''), 'other'), v_labels, v_meets.runs, v_meets.quarters, v_n);
        v_waiting := v_waiting + 1;
      else
        v_made := v_made || private.make_class((v_row ->> 'teacher_id')::uuid, v_row ->> 'name', coalesce(nullif(v_row ->> 'subject', ''), 'other'), v_year,
                                               v_labels, v_meets.runs, v_meets.quarters);
      end if;
    exception when sqlstate '22023' then
      raise exception '%', replace(sqlerrm, 'mastery_lab: ', format('mastery_lab: line %s: ', v_n)) using errcode = '22023';
    end;
  end loop;
  -- The list that was being checked is now real.
  delete from public.planned_classes pc where pc.school_year = v_year and pc.checking;
  return jsonb_build_object('made', (select count(distinct m) from unnest(v_made) m), 'waiting', v_waiting);
end;
$$;

create function public.admin_planned_classes(p_school_year text default null, p_checking boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', pc.id, 'name', pc.name, 'subject', pc.subject, 'school_year', pc.school_year, 'periods', to_jsonb(pc.periods),
                   'runs', pc.runs, 'quarters', to_jsonb(pc.quarters), 'teacher_id', pc.teacher_id) order by pc.position, pc.name, pc.id), '[]'::jsonb)
            from public.planned_classes pc where pc.school_year = v_year and pc.checking = p_checking);
end;
$$;

create function public.admin_give_planned_class(p_planned_class_id uuid, p_teacher_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
  v     public.planned_classes;
begin
  delete from public.planned_classes pc where pc.id = p_planned_class_id and not pc.checking returning * into v;
  if v.id is null then
    raise exception 'mastery_lab: that class already has a teacher; reload the page' using errcode = '55000';
  end if;
  perform private.year_is_open(v.school_year);
  return private.make_class(p_teacher_id, v.name, v.subject, v.school_year, v.periods, v.runs, v.quarters);
end;
$$;

create function public.admin_drop_planned_class(p_planned_class_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('admin');
begin
  delete from public.planned_classes pc where pc.id = p_planned_class_id;
end;
$$;

-- Starts a year's list from another year's classes: names, teachers, periods and semesters. Nothing is made yet.
create function public.admin_start_list(p_school_year text, p_from_year text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_n    integer;
begin
  perform private.year_is_open(v_year);
  if p_from_year is null or p_from_year >= v_year then
    raise exception 'mastery_lab: choose an earlier school year to start from' using errcode = '22023';
  end if;
  delete from public.planned_classes pc where pc.school_year = v_year and pc.checking;
  insert into public.planned_classes (school_year, name, subject, periods, runs, quarters, teacher_id, checking, position)
  select v_year, co.name, co.subject, c.labels, co.runs, co.quarters, p.id, true,
         row_number() over (order by p.display_name, co.name, co.created_at, co.id)
    from public.courses co
    join public.profiles p on p.id = private.main_teacher(co.id)
    cross join lateral (select (array_agg(coalesce(nullif(btrim(k.section), ''), k.name) order by k.section, k.id))[1:20] as labels
                          from public.classes k where k.course_id = co.id and k.archived_at is null) c
   where co.school_year = p_from_year and co.archived_at is null and c.labels is not null;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Admin, Classes: a year's classes, with counts and never who. And what "Meets" needs to say before it changes.
create function public.admin_year_classes(p_school_year text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
begin
  return (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', co.id, 'name', co.name, 'teacher_id', p.id, 'teacher', p.display_name, 'runs', co.runs, 'quarters', to_jsonb(co.quarters),
                   'closed', co.closed_at is not null,
                   'periods', (select coalesce(jsonb_agg(coalesce(nullif(btrim(c.section), ''), c.name) order by c.section, c.id), '[]'::jsonb)
                                 from public.classes c where c.course_id = co.id and c.archived_at is null),
                   'students', (select count(distinct e.student_id) from public.classes c join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                                 where c.course_id = co.id and c.archived_at is null and not private.is_test_student(e.student_id)))
                   order by co.name, p.display_name, co.id), '[]'::jsonb)
            from public.courses co join public.profiles p on p.id = private.main_teacher(co.id)
           where co.school_year = v_year and co.archived_at is null);
end;
$$;

-- Its dates, and in which semester and quarter each thing is due (no titles).
create function public.admin_class_meets(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v_terms public.term_dates := private.terms_of(p_course_id);
begin
  if not exists (select 1 from public.courses co where co.id = p_course_id) then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'dates', private.terms_json(v_terms, null),
    'uses_quarters', private.semester_rules_of(p_course_id) ->> 'terms' = 'quarters',
    'due', case when v_terms.id is null then '[]'::jsonb else (
      select coalesce(jsonb_agg(distinct jsonb_build_object('item', d.activity_id, 'term', d.term, 'part', private.part_on(d.at, d.term, v_terms))), '[]'::jsonb)
        from (select i.activity_id, coalesce(x.due, x.opens) as at, private.term_on(coalesce(x.due, x.opens), v_terms) as term
                from private.item_terms(p_course_id, v_terms) i
                join lateral (
                  select s.due_at as due, s.opens_at as opens from public.assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.lab_assignments s where s.id = i.item_id
                  union all select s.closes_at, s.opens_at from public.assessment_assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.video_assignments s where s.id = i.item_id
                  union all select s.due_at, s.opens_at from public.hand_in_assignments s where s.id = i.item_id) x on true) d) end);
end;
$$;

create function public.admin_set_meets(p_course_id uuid, p_runs text, p_quarters integer[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('admin');
  v       public.courses;
  v_meets record;
begin
  select * into v from public.courses co where co.id = p_course_id for no key update;
  if v.id is null then
    perform private.deny();
  end if;
  select * into v_meets from private.meets_of(p_runs, p_quarters);
  if (v.runs, v.quarters) is not distinct from (v_meets.runs, v_meets.quarters) then
    return;
  end if;
  perform private.dates_can_change(array[p_course_id]);
  update public.courses co set runs = v_meets.runs, quarters = v_meets.quarters where co.id = p_course_id;
end;
$$;

-- What only an admin may do now ----------------------------------------------------
create function private.require_class_maker()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not private.user_has_role(v_uid, 'admin') then
    raise exception 'mastery_lab: your school''s admin makes the classes' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public.create_course(p_name text, p_subject text, p_school_year text, p_period_labels text[], p_late_policy jsonb DEFAULT NULL::jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid    uuid := private.require_class_maker();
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
$$;

create or replace function public.create_class(p_name text, p_section text, p_school_year text)
 returns uuid
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid    uuid := private.require_class_maker();
  v_year   text := coalesce(private.normalize_school_year(p_school_year), private.current_school_year());
  v_course uuid;
  v_name   text;
  v_id     uuid;
begin
  select co.id, co.name into v_course, v_name
    from public.courses co
   where co.teacher_id = v_uid
     and private.course_name_key(co.name) = private.course_name_key(p_name)
     and co.school_year = v_year
   order by co.created_at, co.id
   limit 1
   for no key update;
  if v_course is null then
    insert into public.courses (teacher_id, name, school_year)
    values (v_uid, btrim(p_name), v_year)
    returning id, name into v_course, v_name;
  end if;
  insert into public.classes (teacher_id, name, section, school_year, course_id)
  values (v_uid, v_name, nullif(btrim(p_section), ''), v_year, v_course)
  returning id into v_id;
  insert into public.class_join_codes (class_id, code) values (v_id, private.generate_join_code());
  return v_id;
end;
$$;

create or replace function public.set_course_runs(p_course_id uuid, p_runs text)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid uuid := private.require_class_maker();
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_runs is null or p_runs not in ('year', 's1', 's2') then
    raise exception 'mastery_lab: choose all year, Semester 1 or Semester 2' using errcode = '22023';
  end if;
  if not exists (select 1 from public.courses co where co.id = p_course_id and co.runs = p_runs) then
    perform private.dates_can_change(array[p_course_id]);
  end if;
  update public.courses co set runs = p_runs, quarters = null where co.id = p_course_id and co.runs <> p_runs;
end;
$$;

create or replace function public.update_course(p_course_id uuid, p_name text, p_subject text, p_school_year text)
 returns void
 language plpgsql
 security definer
 set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('all', jsonb_build_array(p_course_id));
  v_year text := private.require_school_year(p_school_year);
begin
  perform 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid for no key update;
  if not found then
    perform private.deny();
  end if;
  if not private.user_has_role(v_uid, 'admin')
     and exists (select 1 from public.courses co where co.id = p_course_id and co.school_year <> v_year) then
    raise exception 'mastery_lab: your school''s admin chooses a class''s school year' using errcode = '42501';
  end if;
  update public.courses co
     set name = btrim(p_name),
         subject = coalesce(nullif(btrim(p_subject), ''), co.subject),
         school_year = v_year
   where co.id = p_course_id;
  update public.classes c
     set name = btrim(p_name),
         school_year = v_year
   where c.course_id = p_course_id;
end;
$$;

revoke all on function
  private.meets_of(text, integer[]), private.clean_periods(text[]), private.make_class(uuid, text, text, text, text[], text, smallint[]),
  private.require_class_maker(), public.admin_make_classes(text, jsonb), public.admin_planned_classes(text, boolean),
  public.admin_give_planned_class(uuid, uuid), public.admin_drop_planned_class(uuid), public.admin_start_list(text, text),
  public.admin_set_meets(uuid, text, integer[]), public.admin_year_classes(text), public.admin_class_meets(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.admin_make_classes(text, jsonb), public.admin_planned_classes(text, boolean), public.admin_give_planned_class(uuid, uuid),
  public.admin_drop_planned_class(uuid), public.admin_start_list(text, text), public.admin_set_meets(uuid, text, integer[]),
  public.admin_year_classes(text), public.admin_class_meets(uuid)
  to authenticated;
