-- Rubrics (docs/rubrics-design.md; Nic, 2026-12-24).
--
--   1. What a rubric is: rows, each scored with levels, with points alone, or
--      with only a comment. One check for every place that keeps one.
--   2. public.rubrics: a class's own rubrics. Shared with no one, every
--      teacher, or chosen teachers, who can look and take a copy.
--   3. The teacher's functions, and merging two classes brings them along.
--
-- New tables and functions only, so the database can go first. How a rubric is
-- used on work is the next migration (20270702120000). Undo: put merge_courses
-- back (20261208120000), then drop what this makes.

-- ---------------------------------------------------------------------------
-- 1. What a rubric is
-- ---------------------------------------------------------------------------

-- {"name", "scoring": "points" | "feedback", "order": "high" | "low", "range", "rows": [
--    {"title", "desc", "kind": "levels" | "points" | "note", "points",
--     "levels": [{"name", "min", "max", "desc"}]}]}
-- Levels are kept highest first; "order" is only how they're shown. A row's
-- points are its highest level's, or 0 for a row that is only a comment.
create function private.valid_rubric_points(p_value jsonb)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if jsonb_typeof(p_value) is distinct from 'number' then
    raise exception 'mastery_lab: every level needs points' using errcode = '22023';
  end if;
  v := (p_value #>> '{}')::numeric;
  if v < 0 or v > 1000 or v <> round(v, 2) then
    raise exception 'mastery_lab: rubric points are from 0 to 1000, with at most 2 decimals' using errcode = '22023';
  end if;
  return trim_scale(v);
end;
$$;

create function private.valid_rubric(p_rubric jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name   text := btrim(regexp_replace(coalesce(p_rubric ->> 'name', ''), '\s+', ' ', 'g'));
  v_rows   jsonb := '[]'::jsonb;
  v_levels jsonb;
  v_row    jsonb;
  v_level  jsonb;
  v_kind   text;
  v_title  text;
  v_top    numeric;
  v_min    numeric;
  v_max    numeric;
begin
  if p_rubric is null or jsonb_typeof(p_rubric) <> 'object' or jsonb_typeof(p_rubric -> 'rows') is distinct from 'array' then
    raise exception 'mastery_lab: that rubric can''t be read' using errcode = '22023';
  end if;
  if char_length(v_name) not between 1 and 200 then
    raise exception 'mastery_lab: give the rubric a name' using errcode = '22023';
  end if;
  if coalesce(p_rubric ->> 'scoring', 'points') not in ('points', 'feedback') or coalesce(p_rubric ->> 'order', 'high') not in ('high', 'low') then
    raise exception 'mastery_lab: that rubric can''t be read' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rubric -> 'rows') not between 1 and 20 then
    raise exception 'mastery_lab: a rubric has 1 to 20 rows' using errcode = '22023';
  end if;
  for v_row in select r.v from jsonb_array_elements(p_rubric -> 'rows') with ordinality r(v, n) order by r.n loop
    if jsonb_typeof(v_row) <> 'object' then
      raise exception 'mastery_lab: that rubric can''t be read' using errcode = '22023';
    end if;
    v_title := btrim(regexp_replace(coalesce(v_row ->> 'title', ''), '\s+', ' ', 'g'));
    if char_length(v_title) not between 1 and 200 then
      raise exception 'mastery_lab: give each row a name' using errcode = '22023';
    end if;
    if char_length(coalesce(v_row ->> 'desc', '')) > 1000 then
      raise exception 'mastery_lab: a row''s note can have up to 1,000 characters' using errcode = '22023';
    end if;
    v_kind := coalesce(v_row ->> 'kind', 'points');
    v_levels := '[]'::jsonb;
    if v_kind = 'levels' then
      if jsonb_typeof(v_row -> 'levels') is distinct from 'array' or jsonb_array_length(v_row -> 'levels') not between 2 and 8 then
        raise exception 'mastery_lab: a row has 2 to 8 levels' using errcode = '22023';
      end if;
      v_top := 0;
      for v_level in select l.v from jsonb_array_elements(v_row -> 'levels') with ordinality l(v, n) order by l.n loop
        if jsonb_typeof(v_level) <> 'object' or char_length(coalesce(v_level ->> 'name', '')) > 60 or char_length(coalesce(v_level ->> 'desc', '')) > 1000 then
          raise exception 'mastery_lab: a level''s name can have up to 60 characters, and its description 1,000' using errcode = '22023';
        end if;
        v_min := private.valid_rubric_points(v_level -> 'min');
        v_max := private.valid_rubric_points(v_level -> 'max');
        if v_min > v_max then
          raise exception 'mastery_lab: a level''s points go from the lower number to the higher one' using errcode = '22023';
        end if;
        v_top := greatest(v_top, v_max);
        v_levels := v_levels || jsonb_build_object('name', btrim(coalesce(v_level ->> 'name', '')), 'min', v_min, 'max', v_max,
                                                   'desc', btrim(coalesce(v_level ->> 'desc', '')));
      end loop;
    elsif v_kind = 'points' then
      v_top := private.valid_rubric_points(v_row -> 'points');
    elsif v_kind = 'note' then
      v_top := 0;
    else
      raise exception 'mastery_lab: that rubric can''t be read' using errcode = '22023';
    end if;
    if v_kind <> 'note' and v_top <= 0 then
      raise exception 'mastery_lab: a row needs more than 0 points' using errcode = '22023';
    end if;
    v_rows := v_rows || jsonb_build_object('title', v_title, 'desc', btrim(coalesce(v_row ->> 'desc', '')), 'kind', v_kind,
                                           'points', v_top, 'levels', v_levels);
  end loop;
  if (select sum((r ->> 'points')::numeric) from jsonb_array_elements(v_rows) r) > 1000 then
    raise exception 'mastery_lab: the rubric''s points can add up to at most 1000' using errcode = '22023';
  end if;
  return jsonb_build_object('name', v_name, 'scoring', coalesce(p_rubric ->> 'scoring', 'points'), 'order', coalesce(p_rubric ->> 'order', 'high'),
                            'range', coalesce(p_rubric -> 'range' = 'true'::jsonb, false), 'rows', v_rows);
end;
$$;

create function private.rubric_total(p_rubric jsonb)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select coalesce(sum((r ->> 'points')::numeric), 0) from jsonb_array_elements(p_rubric -> 'rows') r;
$$;

-- ---------------------------------------------------------------------------
-- 2. A class's rubrics
-- ---------------------------------------------------------------------------

create table public.rubrics (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null references public.profiles (id) on delete cascade,
  course_id    uuid not null,
  -- As private.valid_rubric gives it.
  rubric       jsonb not null check (jsonb_typeof(rubric) = 'object' and octet_length(rubric::text) <= 400000),
  -- Who else can look at it and take a copy.
  shared       text not null default 'none' check (shared in ('none', 'school', 'some')),
  -- "Copied from AP Chemistry": the class or teacher it came from.
  copied_from  text check (char_length(copied_from) between 1 and 200),
  -- Put away: not offered any more; work that uses it keeps its own copy.
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint rubrics_id_teacher_key unique (id, teacher_id),
  constraint rubrics_course_fk foreign key (course_id, teacher_id) references public.courses (id, teacher_id) on delete cascade
);
create index rubrics_course_idx on public.rubrics (course_id);
create index rubrics_teacher_idx on public.rubrics (teacher_id);
create trigger rubrics_immutable
  before update on public.rubrics
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

-- The chosen teachers.
create table public.rubric_shares (
  rubric_id   uuid not null,
  owner_id    uuid not null,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (rubric_id, teacher_id),
  constraint rubric_shares_rubric_fk foreign key (rubric_id, owner_id) references public.rubrics (id, teacher_id) on delete cascade
);
create index rubric_shares_teacher_idx on public.rubric_shares (teacher_id);
create index rubric_shares_owner_idx on public.rubric_shares (owner_id);

-- "Start my next rubric this way".
create table public.rubric_starts (
  teacher_id  uuid primary key references public.profiles (id) on delete cascade,
  levels      integer not null check (levels between 2 and 5),
  names       text not null check (char_length(names) between 1 and 40),
  range       boolean not null,
  updated_at  timestamptz not null default now()
);

alter table public.rubrics enable row level security;
alter table public.rubric_shares enable row level security;
alter table public.rubric_starts enable row level security;
revoke all on public.rubrics, public.rubric_shares, public.rubric_starts from public, anon, authenticated, service_role;
grant select on public.rubrics, public.rubric_shares, public.rubric_starts to authenticated;
-- The teacher's own. Other teachers' come through shared_rubrics(), which says who made each.
create policy rubrics_select on public.rubrics for select to authenticated using (teacher_id = (select auth.uid()));
create policy rubric_shares_select on public.rubric_shares for select to authenticated using (owner_id = (select auth.uid()));
create policy rubric_starts_select on public.rubric_starts for select to authenticated using (teacher_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- 3. The teacher's functions
-- ---------------------------------------------------------------------------

create function private.lock_own_rubric(p_rubric_id uuid, p_uid uuid)
returns public.rubrics
language plpgsql
set search_path = ''
as $$
declare
  v public.rubrics;
begin
  select * into v from public.rubrics r where r.id = p_rubric_id and r.teacher_id = p_uid for update;
  if v.id is null then
    perform private.deny();
  end if;
  return v;
end;
$$;

-- Whether a teacher may look at someone else's rubric. Put away: no.
create function private.rubric_is_shared_with(p_rubric public.rubrics, p_uid uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_rubric.archived_at is null and p_rubric.teacher_id <> p_uid
     and (p_rubric.shared = 'school'
          or (p_rubric.shared = 'some' and exists (select 1 from public.rubric_shares s where s.rubric_id = p_rubric.id and s.teacher_id = p_uid)));
$$;

-- p_start: {"levels", "names", "range"} when the teacher ticked "Start my next rubric this way".
create function public.create_rubric(p_course_id uuid, p_rubric jsonb, p_start jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if (select count(*) from public.rubrics r where r.course_id = p_course_id) >= 200 then
    raise exception 'mastery_lab: a class can have up to 200 rubrics; delete one first' using errcode = '23514';
  end if;
  insert into public.rubrics (teacher_id, course_id, rubric) values (v_uid, p_course_id, private.valid_rubric(p_rubric)) returning id into v_id;
  if p_start is not null then
    insert into public.rubric_starts as s (teacher_id, levels, names, range)
    values (v_uid, (p_start ->> 'levels')::integer, p_start ->> 'names', (p_start ->> 'range')::boolean)
    on conflict (teacher_id) do update set levels = excluded.levels, names = excluded.names, range = excluded.range, updated_at = now();
  end if;
  return v_id;
end;
$$;

create function public.save_rubric(p_rubric_id uuid, p_rubric jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.rubrics := private.lock_own_rubric(p_rubric_id, private.require_role('teacher'));
begin
  update public.rubrics r set rubric = private.valid_rubric(p_rubric), updated_at = now() where r.id = v.id;
end;
$$;

-- A copy in each class: of the teacher's own rubric, or of one shared with them.
create function public.copy_rubric(p_rubric_id uuid, p_course_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v        public.rubrics;
  v_course uuid;
  v_from   text;
  v_name   text;
  v_id     uuid;
  v_out    uuid[] := '{}';
begin
  select * into v from public.rubrics r where r.id = p_rubric_id;
  if v.id is null or (v.teacher_id <> v_uid and not private.rubric_is_shared_with(v, v_uid)) then
    perform private.deny();
  end if;
  if coalesce(cardinality(p_course_ids), 0) not between 1 and 50 then
    raise exception 'mastery_lab: choose a class' using errcode = '22023';
  end if;
  for v_course in select distinct c from unnest(p_course_ids) c order by c loop
    perform private.lock_own_course(v_course, v_uid);
    if (select count(*) from public.rubrics r where r.course_id = v_course) >= 200 then
      raise exception 'mastery_lab: a class can have up to 200 rubrics; delete one first' using errcode = '23514';
    end if;
    v_name := v.rubric ->> 'name';
    if v_course = v.course_id then
      v_name := left(v_name, 193) || ' (copy)';
      v_from := v.copied_from;
    elsif v.teacher_id = v_uid then
      select left(co.name, 200) into v_from from public.courses co where co.id = v.course_id;
    else
      select p.display_name into v_from from public.profiles p where p.id = v.teacher_id;
    end if;
    insert into public.rubrics (teacher_id, course_id, rubric, copied_from)
    values (v_uid, v_course, v.rubric || jsonb_build_object('name', v_name), v_from) returning id into v_id;
    v_out := v_out || v_id;
  end loop;
  return v_out;
end;
$$;

create function public.share_rubric(p_rubric_id uuid, p_shared text, p_teacher_ids uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v     public.rubrics := private.lock_own_rubric(p_rubric_id, v_uid);
begin
  if p_shared is null or p_shared not in ('none', 'school', 'some') then
    raise exception 'mastery_lab: choose who can see it' using errcode = '22023';
  end if;
  if p_shared = 'some' then
    if coalesce(cardinality(p_teacher_ids), 0) not between 1 and 200 then
      raise exception 'mastery_lab: add at least one teacher' using errcode = '22023';
    end if;
    if exists (select 1 from unnest(p_teacher_ids) t where t is null or t = v_uid or not private.user_has_role(t, 'teacher')) then
      perform private.deny();
    end if;
  end if;
  update public.rubrics r set shared = p_shared where r.id = v.id;
  delete from public.rubric_shares s where s.rubric_id = v.id;
  if p_shared = 'some' then
    insert into public.rubric_shares (rubric_id, owner_id, teacher_id) select distinct v.id, v_uid, t from unnest(p_teacher_ids) t;
  end if;
end;
$$;

create function public.set_rubric_archived(p_rubric_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.rubrics := private.lock_own_rubric(p_rubric_id, private.require_role('teacher'));
begin
  update public.rubrics r set archived_at = case when p_archived then coalesce(r.archived_at, now()) end where r.id = v.id;
end;
$$;

-- Work that uses it keeps its own copy.
create function public.delete_rubric(p_rubric_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.rubrics := private.lock_own_rubric(p_rubric_id, private.require_role('teacher'));
begin
  delete from public.rubrics r where r.id = v.id;
end;
$$;

-- What other teachers shared with the caller: the rubric and who made it, nothing about their class.
create function public.shared_rubrics()
returns table (id uuid, rubric jsonb, teacher_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select r.id, r.rubric, p.display_name
      from public.rubrics r join public.profiles p on p.id = r.teacher_id
     where r.shared <> 'none' and r.teacher_id <> v_uid and private.rubric_is_shared_with(r, v_uid)
     order by lower(r.rubric ->> 'name'), p.display_name, r.id;
end;
$$;

-- The other teachers, to choose from.
create function public.other_teachers()
returns table (id uuid, name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select p.id, p.display_name from public.profiles p
      join public.user_roles ur on ur.user_id = p.id and ur.role = 'teacher'
     where p.id <> v_uid
     order by lower(p.display_name), p.id;
end;
$$;

-- As in 20261208120000, plus the class's rubrics.
create or replace function public.merge_courses(p_from_course_id uuid, p_into_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_from   public.courses;
  v_into   public.courses;
  v_clash  text;
  v_units  integer;
  v_acts   integer;
  v_skills integer;
begin
  if p_from_course_id = p_into_course_id then
    raise exception 'mastery_lab: choose two different classes' using errcode = '22023';
  end if;
  -- Lock both in id order, so two merges can't deadlock.
  perform 1 from public.courses co
   where co.id in (p_from_course_id, p_into_course_id) and co.teacher_id = v_uid
   order by co.id
   for no key update;
  select * into v_from from public.courses co where co.id = p_from_course_id and co.teacher_id = v_uid;
  select * into v_into from public.courses co where co.id = p_into_course_id and co.teacher_id = v_uid;
  if v_from.id is null or v_into.id is null then
    perform private.deny();
  end if;
  if v_from.school_year <> v_into.school_year then
    raise exception 'mastery_lab: classes from different school years can''t be merged' using errcode = '22023';
  end if;
  select coalesce(nullif(btrim(f.section), ''), btrim(f.name)) into v_clash
    from public.classes f
    join public.classes i
      on i.course_id = v_into.id
     and lower(coalesce(nullif(btrim(i.section), ''), btrim(i.name)))
       = lower(coalesce(nullif(btrim(f.section), ''), btrim(f.name)))
   where f.course_id = v_from.id
   order by 1
   limit 1;
  if v_clash is not null then
    raise exception 'mastery_lab: Both classes have a period called "%". Rename one first', v_clash
      using errcode = '22023';
  end if;

  update public.classes c
     set course_id = v_into.id,
         name = v_into.name,
         school_year = v_into.school_year
   where c.course_id = v_from.id;

  -- Units, after the other class's units.
  v_units := coalesce((select max(u.position) from public.units u where u.course_id = v_into.id), 0);
  update public.courses co set current_unit_id = null where co.id = v_from.id;
  update public.units u set course_id = v_into.id, position = u.position + v_units where u.course_id = v_from.id;

  -- Practice, in its units; No unit after the other class's No unit.
  v_acts := coalesce((select max(a.position) from public.activities a
                       where a.course_id = v_into.id and a.unit_id is null), 0);
  update public.activities a
     set course_id = v_into.id,
         position = case when a.unit_id is null then a.position + v_acts else a.position end
   where a.course_id = v_from.id;

  -- Skills. Shared between the two classes -> a plain skill of the merged
  -- class (it keeps its home placement).
  v_skills := private.skill_count(v_into.id, null, null);
  delete from public.course_shared_skills s
   using public.learning_objectives lo
   where lo.id = s.objective_id
     and ((s.course_id = v_from.id and lo.course_id = v_into.id)
       or (s.course_id = v_into.id and lo.course_id = v_from.id));
  update public.learning_objectives lo
     set course_id = v_into.id,
         position = case when lo.unit_id is null then lo.position + v_skills else lo.position end
   where lo.course_id = v_from.id;
  -- Shared with the first class from a third one -> shared with the merged
  -- class (unless it already is).
  insert into public.course_shared_skills (course_id, objective_id, teacher_id, unit_id, position, shared_at)
  select v_into.id, s.objective_id, s.teacher_id, s.unit_id,
         case when s.unit_id is null then s.position + v_skills else s.position end, s.shared_at
    from public.course_shared_skills s
   where s.course_id = v_from.id
  on conflict (course_id, objective_id) do nothing;
  delete from public.course_shared_skills s where s.course_id = v_from.id;

  update public.rubrics r set course_id = v_into.id where r.course_id = v_from.id;

  perform private.renumber_activities(v_into.id, null);
  perform private.renumber_skills(v_into.id, null);
end;
$$;

revoke all on function
  private.valid_rubric_points(jsonb), private.valid_rubric(jsonb), private.rubric_total(jsonb),
  private.lock_own_rubric(uuid, uuid), private.rubric_is_shared_with(public.rubrics, uuid),
  public.create_rubric(uuid, jsonb, jsonb), public.save_rubric(uuid, jsonb), public.copy_rubric(uuid, uuid[]),
  public.share_rubric(uuid, text, uuid[]), public.set_rubric_archived(uuid, boolean), public.delete_rubric(uuid),
  public.shared_rubrics(), public.other_teachers()
from public, anon, authenticated, service_role;

grant execute on function
  public.create_rubric(uuid, jsonb, jsonb), public.save_rubric(uuid, jsonb), public.copy_rubric(uuid, uuid[]),
  public.share_rubric(uuid, text, uuid[]), public.set_rubric_archived(uuid, boolean), public.delete_rubric(uuid),
  public.shared_rubrics(), public.other_teachers()
to authenticated;
