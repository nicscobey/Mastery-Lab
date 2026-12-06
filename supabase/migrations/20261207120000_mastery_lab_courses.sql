-- =============================================================================
-- Navigation redesign, phase 1: classes above periods
-- (docs/navigation-redesign-tech.md §1.1, §1.5, §2.1, §5).
--
-- On screen a `courses` row is a "class" (Honors Chemistry) and a `classes`
-- row is one of its "periods" (Period 3). Rosters, join codes, practice and
-- grading stay on `classes` and don't change.
--
-- What this migration does:
--   1. School-year helpers: normalize "26-27", "2026-2027", "2026/27"... to
--      "2026-27"; the current school year starts July 1.
--   2. public.courses (RLS on, teachers read their own; written only by RPCs).
--   3. classes.course_id, filled by a backfill: each teacher's periods with
--      the same name (ignoring case and spacing) and the same school year
--      (missing or unreadable = the current one) become one class. Then
--      NOT NULL.
--   4. A class is archived exactly when all of its periods are (trigger).
--   5. RPCs: create_course, update_course, merge_courses, update_period;
--      create_class now joins the matching class (or makes one), and
--      update_class refuses to move a period out of its class by renaming.
--   6. class_progress_summary gains course_id.
--
-- The class's name and school year are also kept on its periods
-- (classes.name, classes.school_year), so every existing screen and view
-- keeps showing the right labels. The RPCs below keep them in step.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. School years (§1.5)
-- -----------------------------------------------------------------------------

-- "2026-27" from "2026-27", "26-27", "2026-2027", "2026/27", "26/27",
-- "2026–27" (en or em dash), with optional spaces. Null for anything else,
-- including years that don't follow each other ("2026-28") or fall outside
-- 2000–2199.
create function private.normalize_school_year(p_value text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_parts text[];
  v_start integer;
  v_end   integer;
begin
  v_parts := regexp_match(btrim(coalesce(p_value, '')), '^([0-9]{2}|[0-9]{4})\s*[-/–—]\s*([0-9]{2}|[0-9]{4})$');
  if v_parts is null then
    return null;
  end if;
  v_start := v_parts[1]::integer;
  if length(v_parts[1]) = 2 then
    v_start := 2000 + v_start;
  end if;
  v_end := v_parts[2]::integer;
  if length(v_parts[2]) = 2 then
    v_end := (v_start / 100) * 100 + v_end;
    if v_end < v_start then
      v_end := v_end + 100;                -- "2099-00"
    end if;
  end if;
  if v_end <> v_start + 1 or v_start not between 2000 and 2199 then
    return null;
  end if;
  return v_start::text || '-' || lpad((v_end % 100)::text, 2, '0');
end;
$$;

-- The school year containing a date; a school year starts July 1.
create function private.school_year_for(p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select y::text || '-' || lpad(((y + 1) % 100)::text, 2, '0')
  from (select extract(year from p_date)::integer - case when extract(month from p_date) < 7 then 1 else 0 end as y) s;
$$;

create function private.current_school_year()
returns text
language sql
stable
set search_path = ''
as $$
  select private.school_year_for(current_date);
$$;

-- The grouping key for a class name: trimmed, lower case, runs of spaces
-- collapsed. Used by the backfill and by create_class, so both group alike.
create function private.course_name_key(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'));
$$;

-- -----------------------------------------------------------------------------
-- 2. Classes (courses)
-- -----------------------------------------------------------------------------

create table public.courses (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null,
  teacher_role  public.app_role not null default 'teacher' check (teacher_role = 'teacher'),
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  -- Filters the lab catalog (§4.1). The app holds the labels for these ids.
  subject       text not null default 'chemistry' check (subject in (
                  'chemistry', 'biology', 'physics', 'earth-science', 'math', 'computer-science', 'other')),
  -- Always normalized ("2026-27"; consecutive years).
  school_year   text not null check (
                  school_year ~ '^2[01][0-9]{2}-[0-9]{2}$'
                  and right(school_year, 2)::integer = (left(school_year, 4)::integer + 1) % 100),
  -- Set exactly when every period is archived (trigger below).
  archived_at   timestamptz,
  created_at    timestamptz not null default now(),
  constraint courses_id_teacher_key unique (id, teacher_id),
  constraint courses_teacher_role_fk foreign key (teacher_id, teacher_role)
    references public.user_roles (user_id, role) on delete restrict
);
create index courses_teacher_idx on public.courses (teacher_id);

create trigger courses_immutable
  before update on public.courses
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'teacher_role', 'created_at');

create trigger courses_no_delete
  before delete on public.courses
  for each row execute function private.tg_no_delete();

-- -----------------------------------------------------------------------------
-- 3. Periods belong to a class; backfill (§2.1)
-- -----------------------------------------------------------------------------

alter table public.classes add column course_id uuid;
alter table public.classes add constraint classes_course_fk
  foreign key (course_id, teacher_id) references public.courses (id, teacher_id) on delete restrict;
create index classes_course_idx on public.classes (course_id);

-- One class per (teacher, name key, school year). Its name is the earliest
-- period's name; it's archived if all of its periods are. Only periods without
-- a class are touched, so running this again changes nothing.
with keyed as (
  select c.id, c.teacher_id, btrim(c.name) as name, c.archived_at, c.created_at,
         private.course_name_key(c.name) as name_key,
         coalesce(private.normalize_school_year(c.school_year), private.current_school_year()) as year
  from public.classes c
  where c.course_id is null
),
grouped as (
  select teacher_id, name_key, year,
         (array_agg(name order by created_at, id))[1] as name,
         bool_and(archived_at is not null) as all_archived,
         max(archived_at) as last_archived_at,
         min(created_at) as first_created_at
  from keyed
  group by teacher_id, name_key, year
),
made as (
  insert into public.courses (teacher_id, name, school_year, archived_at, created_at)
  select teacher_id, name, year,
         case when all_archived then last_archived_at end,
         first_created_at
  from grouped
  returning id, teacher_id, name, school_year
)
update public.classes c
   set course_id = m.id,
       school_year = k.year
  from keyed k
  join made m
    on m.teacher_id = k.teacher_id
   and private.course_name_key(m.name) = k.name_key
   and m.school_year = k.year
 where c.id = k.id;

alter table public.classes alter column course_id set not null;

-- -----------------------------------------------------------------------------
-- 4. A class is archived exactly when all of its periods are
-- -----------------------------------------------------------------------------

create function private.sync_course_archived(p_course_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.courses co
     set archived_at = case
           when exists (select 1 from public.classes c where c.course_id = co.id and c.archived_at is null) then null
           else coalesce(co.archived_at,
                         (select max(c.archived_at) from public.classes c where c.course_id = co.id),
                         now())
         end
   where co.id = p_course_id;
$$;

create function private.tg_classes_sync_course()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.sync_course_archived(new.course_id);
  if TG_OP = 'UPDATE' and old.course_id is distinct from new.course_id then
    perform private.sync_course_archived(old.course_id);
  end if;
  return null;
end;
$$;

create trigger classes_sync_course
  after insert or update of archived_at, course_id on public.classes
  for each row execute function private.tg_classes_sync_course();

-- -----------------------------------------------------------------------------
-- 5. RPCs
-- -----------------------------------------------------------------------------

-- The school year a teacher typed: blank = the current one; anything that
-- can't be read is refused with a message the app shows.
create function private.require_school_year(p_value text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v text;
begin
  if nullif(btrim(coalesce(p_value, '')), '') is null then
    return private.current_school_year();
  end if;
  v := private.normalize_school_year(p_value);
  if v is null then
    raise exception 'mastery_lab: enter the school year like 2026-27' using errcode = '22023';
  end if;
  return v;
end;
$$;

-- A new class with its periods (one join code each). p_period_labels: 1–20
-- labels like "Period 3", each up to 60 characters, no repeats.
create function public.create_course(p_name text, p_subject text, p_school_year text, p_period_labels text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_year   text := private.require_school_year(p_school_year);
  v_labels text[];
  v_label  text;
  v_course uuid;
  v_class  uuid;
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
  return v_course;
end;
$$;

-- Rename a class, or change its subject or school year. Its periods' copies
-- of the name and year follow.
create function public.update_course(p_course_id uuid, p_name text, p_subject text, p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_year text := private.require_school_year(p_school_year);
begin
  perform 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_uid for no key update;
  if not found then
    perform private.deny();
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

-- Move every period of one class into another (same teacher, same school
-- year) and leave the first one empty, which archives it. For fixing a
-- grouping (§2.3). Nothing in practice or grading refers to the class.
create function public.merge_courses(p_from_course_id uuid, p_into_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_from  public.courses;
  v_into  public.courses;
  v_clash text;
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
  -- Period names must stay different within a class (compared as in
  -- create_course: trimmed, ignoring case). A period without a label is
  -- called by its class name. (The app adds the final period.)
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
end;
$$;

-- Rename one period ("Period 3"). Its class's name stays on it.
create function public.update_period(p_class_id uuid, p_label text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if char_length(btrim(coalesce(p_label, ''))) > 60 then
    raise exception 'mastery_lab: a period name can be up to 60 characters' using errcode = '22023';
  end if;
  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  update public.classes c
     set section = nullif(btrim(p_label), '')
   where c.id = p_class_id and c.teacher_id = v_uid;
end;
$$;

-- Unchanged signature. A new period joins the teacher's class with the same
-- name and school year (the backfill's rule), or a new class is made.
create or replace function public.create_class(p_name text, p_section text, p_school_year text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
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

-- Unchanged signature. The section (period label) can change; the name and
-- school year belong to the class, so they must still match it (rename the
-- class with update_course instead).
create or replace function public.update_class(p_class_id uuid, p_name text, p_section text, p_school_year text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_course public.courses;
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  select co.* into v_course
    from public.courses co join public.classes c on c.course_id = co.id
   where c.id = p_class_id;
  if private.course_name_key(p_name) <> private.course_name_key(v_course.name)
     or coalesce(private.normalize_school_year(p_school_year), private.current_school_year()) <> v_course.school_year then
    raise exception 'mastery_lab: rename the class or change its school year from My Classes' using errcode = '22023';
  end if;
  perform 1 from public.classes c where c.id = p_class_id for no key update;      -- L1 x
  update public.classes c
     set section = nullif(btrim(p_section), '')
   where c.id = p_class_id and c.teacher_id = v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. class_progress_summary gains course_id (appended, so the view's
--    existing columns are unchanged)
-- -----------------------------------------------------------------------------

create or replace view public.class_progress_summary
with (security_invoker = true) as
select
  c.id as class_id,
  c.teacher_id,
  c.name,
  c.section,
  c.school_year,
  (c.archived_at is not null) as archived,
  (select count(*) from public.class_enrollments e
    where e.class_id = c.id and e.status = 'active') as active_students,
  (select count(*) from public.assignments a
    where a.class_id = c.id and a.archived_at is null) as live_assignments,
  (select count(*) from public.class_enrollments e
    where e.class_id = c.id and e.status = 'active'
      and exists (select 1 from public.assignments a where a.class_id = c.id and a.archived_at is null)
      and not exists (
        select 1 from public.assignments a
        where a.class_id = c.id and a.archived_at is null
          and not exists (select 1 from public.assignment_progress p
                          where p.assignment_id = a.id and p.student_id = e.student_id and p.current_pct = 100))
  ) as students_fully_mastered,
  (select round(avg(coalesce(p.current_pct, 0)), 2)
     from public.class_enrollments e
     join public.assignments a on a.class_id = e.class_id and a.archived_at is null
     left join public.assignment_progress p on p.assignment_id = a.id and p.student_id = e.student_id
    where e.class_id = c.id and e.status = 'active') as average_current_pct,
  c.course_id
from public.classes c;

-- -----------------------------------------------------------------------------
-- RLS and privileges
-- -----------------------------------------------------------------------------

alter table public.courses enable row level security;

-- Teachers read their own classes. Students don't read this table yet; their
-- pages change in phase 6.
create policy courses_select on public.courses
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.courses from anon, authenticated, service_role;
grant select on public.courses to authenticated;

revoke all on function
  private.normalize_school_year(text),
  private.school_year_for(date),
  private.current_school_year(),
  private.course_name_key(text),
  private.sync_course_archived(uuid),
  private.tg_classes_sync_course(),
  private.require_school_year(text),
  public.create_course(text, text, text, text[]),
  public.update_course(uuid, text, text, text),
  public.merge_courses(uuid, uuid),
  public.update_period(uuid, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_course(text, text, text, text[]),
  public.update_course(uuid, text, text, text),
  public.merge_courses(uuid, uuid),
  public.update_period(uuid, text)
to authenticated;
