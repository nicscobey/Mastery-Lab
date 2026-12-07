-- =============================================================================
-- Navigation redesign, phase 2: units, and practice and skills inside a class
-- (docs/navigation-redesign-tech.md §1.2, §1.3, §1.3.1, §1.5, §1.6, §2.2, §2.3).
--
-- On screen a `courses` row is a "class", a `classes` row is a "period", a
-- `reviews` row is a "practice" and a `learning_objectives` row is a "skill".
--
-- What this migration does:
--   1. public.units: a class's units in the teacher's order.
--      courses.current_unit_id marks the "Current" one.
--   2. public.activities: one row per practice (tests and labs join in their
--      own phases), placing it in a class and a unit (null = "No unit") in
--      one shared order.
--   3. Skills gain course_id (their home class), unit_id, position and
--      copied_from_id; questions gain copied_from_id.
--   4. public.course_shared_skills: a skill shown in another of the same
--      teacher's classes, placed in that class's own units.
--   5. Same-class rules (triggers): a practice's skills are in its class
--      (home or shared with it); a practice is assigned only to periods of
--      its class; every practice has its activities row; a skill is never
--      "shared" with its own home class.
--   6. Backfill, private.place_existing_content(), safe to run again:
--      practice goes to the class it's assigned in, skills to the class that
--      uses them most and are shared with the others, practice assigned in
--      two classes is split. Everything starts in No unit, in title order.
--   7. RPCs. New: create_unit, rename_unit, reorder_units, delete_unit,
--      set_current_unit, move_activity, move_skill, share_skill,
--      unshare_skill, copy_skill. Changed: create_objective and create_review
--      gain versions that take a class and a unit; the old signatures stay
--      as wrappers (default class, No unit) until phase 3; duplicate_review
--      puts the copy right after the original; merge_courses also moves
--      units, practice and skills.
--   8. Statistics views under the school-year rule (§1.5):
--      skill_question_stats and skill_proficiency_by_period.
--
-- Unchanged: questions, answers, attempts, progress, results, deadlines,
-- grades, watch flags, labs, join codes, rosters.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Units
-- -----------------------------------------------------------------------------

create table public.units (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null,
  teacher_id  uuid not null,
  title       text not null check (char_length(btrim(title)) between 1 and 120),
  position    integer not null check (position >= 1),
  created_at  timestamptz not null default now(),
  -- Target for "same class" foreign keys.
  constraint units_id_course_key unique (id, course_id),
  constraint units_course_position_key unique (course_id, position) deferrable initially deferred,
  constraint units_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);
create index units_teacher_idx on public.units (teacher_id);

-- course_id changes only in merge_courses. Units can be deleted (delete_unit
-- first moves what's in them to No unit).
create trigger units_immutable
  before update on public.units
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

-- "Current" unit. Null = none marked. Deferred, so merge_courses can move
-- units between classes in one transaction.
alter table public.courses add column current_unit_id uuid;
alter table public.courses add constraint courses_current_unit_fk
  foreign key (current_unit_id, id) references public.units (id, course_id)
  on delete restrict deferrable initially deferred;
create index courses_current_unit_idx on public.courses (current_unit_id) where current_unit_id is not null;

-- -----------------------------------------------------------------------------
-- 2. Activities: practice (later tests and labs) in one order per unit
-- -----------------------------------------------------------------------------

create table public.activities (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null,
  course_id   uuid not null,
  -- Null = No unit.
  unit_id     uuid,
  position    integer not null check (position >= 1),
  -- Tests (phase 8) and labs add their kind and column then.
  kind        text not null default 'practice' check (kind in ('practice')),
  review_id   uuid unique,
  created_at  timestamptz not null default now(),
  constraint activities_kind_columns check ((kind = 'practice') = (review_id is not null)),
  constraint activities_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict,
  constraint activities_unit_fk foreign key (unit_id, course_id)
    references public.units (id, course_id) on delete restrict deferrable initially deferred,
  constraint activities_review_fk foreign key (review_id, teacher_id)
    references public.reviews (id, teacher_id) on delete restrict,
  -- One order per unit, and one for No unit.
  constraint activities_order_key unique nulls not distinct (course_id, unit_id, position)
    deferrable initially deferred
);
create index activities_teacher_idx on public.activities (teacher_id);
create index activities_unit_idx on public.activities (unit_id, course_id) where unit_id is not null;

create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'kind', 'review_id', 'created_at');

-- -----------------------------------------------------------------------------
-- 3. Skills and questions
-- -----------------------------------------------------------------------------

alter table public.learning_objectives
  add column course_id      uuid,                                    -- home class; NOT NULL after the backfill
  add column unit_id        uuid,                                    -- null = No unit
  add column position       integer not null default 1 check (position >= 1),
  add column copied_from_id uuid;
alter table public.learning_objectives
  add constraint learning_objectives_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict,
  add constraint learning_objectives_unit_fk foreign key (unit_id, course_id)
    references public.units (id, course_id) on delete restrict deferrable initially deferred,
  add constraint learning_objectives_copied_from_fk foreign key (copied_from_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict,
  add constraint learning_objectives_not_self_copy check (copied_from_id is null or copied_from_id <> id);
create index learning_objectives_course_idx on public.learning_objectives (course_id, unit_id);
create index learning_objectives_unit_idx on public.learning_objectives (unit_id) where unit_id is not null;
create index learning_objectives_copied_from_idx on public.learning_objectives (copied_from_id) where copied_from_id is not null;

alter table public.questions
  add column copied_from_id uuid;
alter table public.questions
  add constraint questions_copied_from_fk foreign key (copied_from_id, teacher_id)
    references public.questions (id, teacher_id) on delete restrict,
  add constraint questions_not_self_copy check (copied_from_id is null or copied_from_id <> id);
create index questions_copied_from_idx on public.questions (copied_from_id) where copied_from_id is not null;

create trigger learning_objectives_copied_from_immutable
  before update on public.learning_objectives
  for each row execute function private.tg_immutable_columns('copied_from_id');
create trigger questions_copied_from_immutable
  before update on public.questions
  for each row execute function private.tg_immutable_columns('copied_from_id');

-- -----------------------------------------------------------------------------
-- 4. Skills shared with another of the teacher's classes
-- -----------------------------------------------------------------------------

create table public.course_shared_skills (
  -- The class it's shared WITH (never its home class; checked below).
  course_id     uuid not null,
  objective_id  uuid not null,
  teacher_id    uuid not null,
  -- Its place in that class: null = No unit.
  unit_id       uuid,
  position      integer not null check (position >= 1),
  shared_at     timestamptz not null default now(),
  primary key (course_id, objective_id),
  -- Same teacher on both sides, so only a teacher's own classes.
  constraint course_shared_skills_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict,
  constraint course_shared_skills_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict,
  constraint course_shared_skills_unit_fk foreign key (unit_id, course_id)
    references public.units (id, course_id) on delete restrict deferrable initially deferred
);
create index course_shared_skills_objective_idx on public.course_shared_skills (objective_id, teacher_id);
create index course_shared_skills_unit_idx on public.course_shared_skills (unit_id) where unit_id is not null;
create index course_shared_skills_teacher_idx on public.course_shared_skills (teacher_id);

create trigger course_shared_skills_immutable
  before update on public.course_shared_skills
  for each row execute function private.tg_immutable_columns('course_id', 'objective_id', 'teacher_id', 'shared_at');

-- Skill order inside a unit spans learning_objectives (home) and
-- course_shared_skills (shared), so it can't be one unique constraint; the
-- RPCs keep it 1..n with private.renumber_skills.

-- -----------------------------------------------------------------------------
-- 5. Same-class rules
-- -----------------------------------------------------------------------------

-- The class a practice belongs to.
create function private.course_of_review(p_review_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select a.course_id from public.activities a where a.review_id = p_review_id;
$$;

-- A skill is in a class when that's its home class or it's shared with it.
create function private.skill_in_course(p_objective_id uuid, p_course_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.learning_objectives lo
                  where lo.id = p_objective_id and lo.course_id = p_course_id)
      or exists (select 1 from public.course_shared_skills s
                  where s.objective_id = p_objective_id and s.course_id = p_course_id);
$$;

-- A practice's skills are in its class.
create function private.tg_review_objectives_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.skill_in_course(new.objective_id, private.course_of_review(new.review_id)) then
    raise exception 'mastery_lab: that skill isn''t in this practice''s class. Share it with the class first'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger review_objectives_same_class
  before insert on public.review_objectives
  for each row execute function private.tg_review_objectives_same_class();

-- Skills added to a practice already given to a period are in that period's class.
create function private.tg_assignment_objectives_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.skill_in_course(
       new.objective_id,
       (select c.course_id from public.assignments a join public.classes c on c.id = a.class_id
         where a.id = new.assignment_id)) then
    raise exception 'mastery_lab: that skill isn''t in this period''s class. Share it with the class first'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assignment_objectives_same_class
  before insert on public.assignment_objectives
  for each row execute function private.tg_assignment_objectives_same_class();

-- A practice is assigned only to periods of its own class.
create function private.tg_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from private.course_of_review(new.review_id) then
    raise exception 'mastery_lab: a practice can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assignments_same_class
  before insert on public.assignments
  for each row execute function private.tg_assignments_same_class();

-- assignments.review_id stays fixed, except while the backfill splits a
-- practice between classes (it sets this transaction-local flag, like
-- extend_deadline does for deadlines). Same columns as before otherwise.
create function private.tg_assignments_review_fixed()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.review_id is distinct from old.review_id
     and coalesce(current_setting('mastery_lab.split_practice', true), '') <> 'on' then
    raise exception 'mastery_lab: assignments.review_id cannot be changed' using errcode = '55000';
  end if;
  return new;
end;
$$;

drop trigger assignments_immutable on public.assignments;
create trigger assignments_immutable
  before update on public.assignments
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'class_id', 'mode', 'original_due_at', 'created_at',
    'mastery_window', 'mastery_window_required', 'consistency_window',
    'consistency_required', 'min_distinct_questions', 'mastery_method_version');
create trigger assignments_review_fixed
  before update of review_id on public.assignments
  for each row execute function private.tg_assignments_review_fixed();

-- Every practice has its activities row (created in the same transaction).
-- Deferred checks fire at commit as the caller, so they run as definer
-- (migration 13).
create function private.tg_check_review_has_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.activities a where a.review_id = new.id) then
    raise exception 'mastery_lab: practice % isn''t in a class', new.id using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger reviews_activity_check
  after insert on public.reviews
  deferrable initially deferred
  for each row execute function private.tg_check_review_has_activity();

-- A skill is never "shared" with its own home class.
create function private.tg_check_shared_skill()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_objective uuid;
begin
  if TG_TABLE_NAME = 'learning_objectives' then
    v_objective := new.id;
  else
    v_objective := new.objective_id;
  end if;
  if exists (select 1 from public.course_shared_skills s
               join public.learning_objectives lo on lo.id = s.objective_id
              where s.objective_id = v_objective and s.course_id = lo.course_id) then
    raise exception 'mastery_lab: a skill can''t be shared with its own class' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger course_shared_skills_not_home_check
  after insert or update on public.course_shared_skills
  deferrable initially deferred
  for each row execute function private.tg_check_shared_skill();
create constraint trigger learning_objectives_shared_home_check
  after update of course_id on public.learning_objectives
  deferrable initially deferred
  for each row execute function private.tg_check_shared_skill();

-- -----------------------------------------------------------------------------
-- Ordering helpers (used by the backfill and the RPCs)
-- -----------------------------------------------------------------------------

-- Units 1..n in their current order.
create function private.renumber_units(p_course_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.units u
     set position = n.n
    from (select x.id, row_number() over (order by x.position, x.id)::int as n
            from public.units x where x.course_id = p_course_id) n
   where u.id = n.id and u.position <> n.n;
$$;

-- Activities of one unit (null = No unit) 1..n in their current order.
create function private.renumber_activities(p_course_id uuid, p_unit_id uuid)
returns void
language sql
set search_path = ''
as $$
  update public.activities a
     set position = n.n
    from (select x.id, row_number() over (order by x.position, x.id)::int as n
            from public.activities x
           where x.course_id = p_course_id and x.unit_id is not distinct from p_unit_id) n
   where a.id = n.id and a.position <> n.n;
$$;

-- Skills of one unit (null = No unit), home and shared together, 1..n in
-- their current order (ties by title).
create function private.renumber_skills(p_course_id uuid, p_unit_id uuid)
returns void
language sql
set search_path = ''
as $$
  with placed as (
    select true as home, lo.id, lo.position, lo.title
      from public.learning_objectives lo
     where lo.course_id = p_course_id and lo.unit_id is not distinct from p_unit_id
    union all
    select false, s.objective_id, s.position, lo.title
      from public.course_shared_skills s
      join public.learning_objectives lo on lo.id = s.objective_id
     where s.course_id = p_course_id and s.unit_id is not distinct from p_unit_id
  ), numbered as (
    select p.home, p.id, row_number() over (order by p.position, lower(p.title), p.id)::int as n
      from placed p
  ), home_updated as (
    update public.learning_objectives lo
       set position = n.n
      from numbered n
     where n.home and lo.id = n.id and lo.position <> n.n
    returning 1
  )
  update public.course_shared_skills s
     set position = n.n
    from numbered n
   where not n.home and s.objective_id = n.id and s.course_id = p_course_id and s.position <> n.n;
$$;

-- How many skills a unit (null = No unit) holds, not counting one skill.
create function private.skill_count(p_course_id uuid, p_unit_id uuid, p_except uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select ((select count(*) from public.learning_objectives lo
            where lo.course_id = p_course_id and lo.unit_id is not distinct from p_unit_id
              and lo.id is distinct from p_except)
        + (select count(*) from public.course_shared_skills s
            where s.course_id = p_course_id and s.unit_id is not distinct from p_unit_id
              and s.objective_id is distinct from p_except))::int;
$$;

-- -----------------------------------------------------------------------------
-- 6. Backfill (§2.2). Runs once below; safe to run again (it only places
--    what isn't placed yet).
-- -----------------------------------------------------------------------------

create function private.place_existing_content()
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_row  record;
  v_copy uuid;
begin
  -- a. A teacher with practice or skills but no class gets "My class" (no
  --    periods yet; they rename it and add periods).
  insert into public.courses (teacher_id, name, school_year)
  select t.teacher_id, 'My class', private.current_school_year()
    from (select teacher_id from public.reviews
          union
          select teacher_id from public.learning_objectives) t
   where not exists (select 1 from public.courses co where co.teacher_id = t.teacher_id);

  -- Each teacher's fallback class: open before archived, then most periods,
  -- then most recently created.
  drop table if exists pg_temp.backfill_default_course;
  create temp table backfill_default_course as
  select distinct on (co.teacher_id) co.teacher_id, co.id as course_id
    from public.courses co
   order by co.teacher_id,
            (co.archived_at is null) desc,
            (select count(*) from public.classes c where c.course_id = co.id) desc,
            co.created_at desc,
            co.id;

  -- b. Practice: the class with the most of its periods (ties: most recently
  --    created class), else the fallback class. Appended to No unit by title.
  with assigned as (
    select a.review_id, c.course_id, co.created_at, count(distinct c.id) as periods
      from public.assignments a
      join public.classes c on c.id = a.class_id
      join public.courses co on co.id = c.course_id
     group by a.review_id, c.course_id, co.created_at
  ), home as (
    select distinct on (x.review_id) x.review_id, x.course_id
      from assigned x
     order by x.review_id, x.periods desc, x.created_at desc, x.course_id
  ), placed as (
    select rv.id as review_id, rv.teacher_id, rv.title, coalesce(h.course_id, d.course_id) as course_id
      from public.reviews rv
      left join home h on h.review_id = rv.id
      left join pg_temp.backfill_default_course d on d.teacher_id = rv.teacher_id
     where not exists (select 1 from public.activities x where x.review_id = rv.id)
  )
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
  select p.teacher_id, p.course_id, null,
         coalesce((select max(x.position) from public.activities x
                    where x.course_id = p.course_id and x.unit_id is null), 0)
           + row_number() over (partition by p.course_id order by lower(p.title), p.review_id)::int,
         'practice', p.review_id
    from placed p;

  -- c. Skills. A practice "uses" a skill in its own class and in every class
  --    it's assigned in (it's split there in d); so does a period's practice
  --    for a skill added to it. Home = the class with the most practice using
  --    it (ties: most recently created class); unused skills go to the
  --    fallback class. Every other class that uses it gets a share.
  drop table if exists pg_temp.backfill_skill_uses;
  create temp table backfill_skill_uses as
  select distinct u.objective_id, u.course_id, u.review_id
    from (
      select ro.objective_id, x.course_id, ro.review_id
        from public.review_objectives ro
        join public.activities x on x.review_id = ro.review_id
      union all
      select ro.objective_id, c.course_id, ro.review_id
        from public.review_objectives ro
        join public.assignments a on a.review_id = ro.review_id
        join public.classes c on c.id = a.class_id
      union all
      select ao.objective_id, c.course_id, a.review_id
        from public.assignment_objectives ao
        join public.assignments a on a.id = ao.assignment_id
        join public.classes c on c.id = a.class_id
    ) u;

  with counted as (
    select u.objective_id, u.course_id, co.created_at, count(*) as uses
      from pg_temp.backfill_skill_uses u
      join public.courses co on co.id = u.course_id
     group by u.objective_id, u.course_id, co.created_at
  ), home as (
    select distinct on (x.objective_id) x.objective_id, x.course_id
      from counted x
     order by x.objective_id, x.uses desc, x.created_at desc, x.course_id
  )
  update public.learning_objectives lo
     set course_id = coalesce(h.course_id, d.course_id),
         unit_id = null,
         position = 1
    from public.learning_objectives src
    left join home h on h.objective_id = src.id
    left join pg_temp.backfill_default_course d on d.teacher_id = src.teacher_id
   where lo.id = src.id and lo.course_id is null;

  insert into public.course_shared_skills (course_id, objective_id, teacher_id, unit_id, position)
  select distinct u.course_id, u.objective_id, lo.teacher_id, null::uuid, 1
    from pg_temp.backfill_skill_uses u
    join public.learning_objectives lo on lo.id = u.objective_id
   where u.course_id <> lo.course_id
  on conflict (course_id, objective_id) do nothing;

  -- d. Split: a practice assigned in a class other than its own gets a copy
  --    there (title, description, skills, status), and that class's
  --    assignments point to the copy. Students' work hangs off the
  --    assignments rows, which don't otherwise change. assignments.review_id
  --    is otherwise fixed (assignments_review_fixed), so this step sets the
  --    flag that allows it, for this transaction only.
  if exists (select 1 from public.assignments a
               join public.classes c on c.id = a.class_id
               join public.activities x on x.review_id = a.review_id
              where x.course_id <> c.course_id) then
    perform set_config('mastery_lab.split_practice', 'on', true);
    for v_row in
      select distinct a.review_id, c.course_id
        from public.assignments a
        join public.classes c on c.id = a.class_id
        join public.activities x on x.review_id = a.review_id
       where x.course_id <> c.course_id
       order by a.review_id, c.course_id
    loop
      insert into public.reviews (teacher_id, title, description, status, published_at, archived_at)
      select rv.teacher_id, rv.title, rv.description, rv.status, rv.published_at, rv.archived_at
        from public.reviews rv where rv.id = v_row.review_id
      returning id into v_copy;
      insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
      select rv.teacher_id, v_row.course_id, null,
             coalesce((select max(x.position) from public.activities x
                        where x.course_id = v_row.course_id and x.unit_id is null), 0) + 1,
             'practice', v_copy
        from public.reviews rv where rv.id = v_copy;
      insert into public.review_objectives (review_id, objective_id, teacher_id, position)
      select v_copy, ro.objective_id, ro.teacher_id, ro.position
        from public.review_objectives ro where ro.review_id = v_row.review_id;
      update public.assignments a
         set review_id = v_copy
       where a.review_id = v_row.review_id
         and a.class_id in (select c.id from public.classes c where c.course_id = v_row.course_id);
    end loop;
    perform set_config('mastery_lab.split_practice', '', true);
  end if;

  -- e. Skills in No unit: title order where new (everything placed here
  --    starts at position 1, so it sorts by title after anything already
  --    numbered).
  for v_row in select co.id from public.courses co loop
    perform private.renumber_skills(v_row.id, null);
  end loop;

  drop table pg_temp.backfill_skill_uses;
  drop table pg_temp.backfill_default_course;
end;
$$;

select private.place_existing_content();

-- Run the deferred checks on the backfilled rows now (same-class, orders,
-- unit foreign keys), so a problem stops the migration here, and so the
-- ALTER TABLEs below don't meet pending trigger events.
set constraints all immediate;

alter table public.learning_objectives alter column course_id set not null;

-- -----------------------------------------------------------------------------
-- 7. RPCs
-- -----------------------------------------------------------------------------

-- Lock one of the caller's classes for a change to its order (or deny).
create function private.lock_own_course(p_course_id uuid, p_teacher_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.courses co
   where co.id = p_course_id and co.teacher_id = p_teacher_id
   for no key update;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- A unit of that class, or null for No unit.
create function private.require_unit_in_course(p_unit_id uuid, p_course_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_unit_id is not null
     and not exists (select 1 from public.units u where u.id = p_unit_id and u.course_id = p_course_id) then
    raise exception 'mastery_lab: that unit isn''t in this class' using errcode = '22023';
  end if;
end;
$$;

create function private.require_unit_title(p_title text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 120 then
    raise exception 'mastery_lab: a unit name needs 1 to 120 characters' using errcode = '22023';
  end if;
  return btrim(p_title);
end;
$$;

-- Units ---------------------------------------------------------------------

-- A new unit at the end of the class's list.
create function public.create_unit(p_course_id uuid, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_title text := private.require_unit_title(p_title);
  v_id    uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  insert into public.units (course_id, teacher_id, title, position)
  values (p_course_id, v_uid, v_title,
          coalesce((select max(u.position) from public.units u where u.course_id = p_course_id), 0) + 1)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.rename_unit(p_unit_id uuid, p_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_title text := private.require_unit_title(p_title);
begin
  update public.units u set title = v_title where u.id = p_unit_id and u.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- p_unit_ids: every unit of the class, once, in the new order.
create function public.reorder_units(p_course_id uuid, p_unit_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_unit_ids is null
     or exists (select 1 from unnest(p_unit_ids) x where x is null)
     or cardinality(p_unit_ids) <> (select count(distinct x) from unnest(p_unit_ids) x)
     or (select coalesce(array_agg(u.id order by u.id), '{}') from public.units u where u.course_id = p_course_id)
        is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(p_unit_ids) x) then
    raise exception 'mastery_lab: list each of the class''s units once' using errcode = '22023';
  end if;
  update public.units u
     set position = x.ord::int
    from unnest(p_unit_ids) with ordinality as x(id, ord)
   where u.id = x.id and u.position <> x.ord::int;
end;
$$;

-- Its practice and skills move to the end of No unit, in their order.
-- Nothing else changes; a current unit stops being current.
create function public.delete_unit(p_unit_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_course uuid;
  v_acts   integer;
  v_skills integer;
begin
  select u.course_id into v_course from public.units u where u.id = p_unit_id and u.teacher_id = v_uid;
  if v_course is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(v_course, v_uid);

  v_acts := coalesce((select max(a.position) from public.activities a
                       where a.course_id = v_course and a.unit_id is null), 0);
  update public.activities a
     set unit_id = null, position = a.position + v_acts
   where a.unit_id = p_unit_id;

  v_skills := private.skill_count(v_course, null, null);
  update public.learning_objectives lo
     set unit_id = null, position = lo.position + v_skills
   where lo.unit_id = p_unit_id;
  update public.course_shared_skills s
     set unit_id = null, position = s.position + v_skills
   where s.unit_id = p_unit_id;

  update public.courses co set current_unit_id = null where co.id = v_course and co.current_unit_id = p_unit_id;
  delete from public.units u where u.id = p_unit_id;

  perform private.renumber_units(v_course);
  perform private.renumber_activities(v_course, null);
  perform private.renumber_skills(v_course, null);
end;
$$;

-- Mark a unit "Current"; null clears it.
create function public.set_current_unit(p_course_id uuid, p_unit_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  update public.courses co set current_unit_id = p_unit_id where co.id = p_course_id;
end;
$$;

-- Placing practice and skills ------------------------------------------------

-- Move an activity to position p_position (1 = first; null = last) of a
-- unit of its class (null = No unit). Drag, ↑/↓ and "Move to…" all use this.
create function public.move_activity(p_activity_id uuid, p_unit_id uuid, p_position integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_n   integer;
  v_pos integer;
begin
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_act.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, v_act.course_id);

  select count(*) into v_n from public.activities a
   where a.course_id = v_act.course_id and a.unit_id is not distinct from p_unit_id and a.id <> v_act.id;
  v_pos := least(greatest(coalesce(p_position, v_n + 1), 1), v_n + 1);

  -- The other activities there become 1..n with a gap at v_pos.
  update public.activities a
     set position = o.n + case when o.n >= v_pos then 1 else 0 end
    from (select x.id, row_number() over (order by x.position, x.id)::int as n
            from public.activities x
           where x.course_id = v_act.course_id and x.unit_id is not distinct from p_unit_id
             and x.id <> v_act.id) o
   where a.id = o.id;
  update public.activities a set unit_id = p_unit_id, position = v_pos where a.id = v_act.id;

  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
  perform private.renumber_activities(v_act.course_id, p_unit_id);
end;
$$;

-- Move a skill within one class: its home class, or a class it's shared
-- with (each class has its own place for it).
create function public.move_skill(p_objective_id uuid, p_course_id uuid, p_unit_id uuid, p_position integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_home boolean;
  v_from uuid;
  v_n    integer;
  v_pos  integer;
begin
  if not exists (select 1 from public.learning_objectives lo
                  where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);

  select true, lo.unit_id into v_home, v_from
    from public.learning_objectives lo where lo.id = p_objective_id and lo.course_id = p_course_id;
  if v_home is null then
    select false, s.unit_id into v_home, v_from
      from public.course_shared_skills s where s.objective_id = p_objective_id and s.course_id = p_course_id;
  end if;
  if v_home is null then
    raise exception 'mastery_lab: that skill isn''t in this class' using errcode = '22023';
  end if;

  v_n := private.skill_count(p_course_id, p_unit_id, p_objective_id);
  v_pos := least(greatest(coalesce(p_position, v_n + 1), 1), v_n + 1);

  -- The other skills there (home and shared) become 1..n with a gap at v_pos.
  with others as (
    select true as home, lo.id, lo.position, lo.title
      from public.learning_objectives lo
     where lo.course_id = p_course_id and lo.unit_id is not distinct from p_unit_id and lo.id <> p_objective_id
    union all
    select false, x.objective_id, x.position, lo.title
      from public.course_shared_skills x
      join public.learning_objectives lo on lo.id = x.objective_id
     where x.course_id = p_course_id and x.unit_id is not distinct from p_unit_id and x.objective_id <> p_objective_id
  ), numbered as (
    select o.home, o.id,
           (row_number() over (order by o.position, lower(o.title), o.id))::int as n
      from others o
  ), slotted as (
    select n.home, n.id, n.n + case when n.n >= v_pos then 1 else 0 end as pos from numbered n
  ), home_updated as (
    update public.learning_objectives lo set position = sl.pos
      from slotted sl where sl.home and lo.id = sl.id
    returning 1
  )
  update public.course_shared_skills x set position = sl.pos
    from slotted sl
   where not sl.home and x.objective_id = sl.id and x.course_id = p_course_id;

  if v_home then
    update public.learning_objectives lo set unit_id = p_unit_id, position = v_pos where lo.id = p_objective_id;
  else
    update public.course_shared_skills s set unit_id = p_unit_id, position = v_pos
     where s.objective_id = p_objective_id and s.course_id = p_course_id;
  end if;

  perform private.renumber_skills(p_course_id, v_from);
  perform private.renumber_skills(p_course_id, p_unit_id);
end;
$$;

-- Sharing and copying a skill (§1.3.1) ----------------------------------------

-- Show a skill in another of the teacher's classes, at the end of a unit
-- there (null = No unit). Same skill, same questions.
create function public.share_skill(p_objective_id uuid, p_course_id uuid, p_unit_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_lo  public.learning_objectives;
begin
  select * into v_lo from public.learning_objectives lo where lo.id = p_objective_id and lo.teacher_id = v_uid;
  if v_lo.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if v_lo.course_id = p_course_id then
    raise exception 'mastery_lab: this skill already belongs to that class' using errcode = '22023';
  end if;
  if v_lo.archived_at is not null then
    raise exception 'mastery_lab: archived skills can''t be shared' using errcode = '22023';
  end if;
  if exists (select 1 from public.course_shared_skills s
              where s.objective_id = p_objective_id and s.course_id = p_course_id) then
    raise exception 'mastery_lab: this skill is already shared with that class' using errcode = '22023';
  end if;
  insert into public.course_shared_skills (course_id, objective_id, teacher_id, unit_id, position)
  values (p_course_id, p_objective_id, v_uid, p_unit_id,
          private.skill_count(p_course_id, p_unit_id, null) + 1);
end;
$$;

-- Take a shared skill out of a class. Refused while that class's practice
-- uses it (a practice's skills, or a skill added to a period's practice).
create function public.unshare_skill(p_objective_id uuid, p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_unit uuid;
begin
  if not exists (select 1 from public.learning_objectives lo
                  where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  -- L4 x: waits for, and then blocks, adding this skill to a practice.
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for no key update;

  select s.unit_id into v_unit
    from public.course_shared_skills s where s.objective_id = p_objective_id and s.course_id = p_course_id;
  if not found then
    raise exception 'mastery_lab: this skill isn''t shared with that class' using errcode = '22023';
  end if;
  if exists (select 1 from public.review_objectives ro
               join public.activities a on a.review_id = ro.review_id
              where ro.objective_id = p_objective_id and a.course_id = p_course_id)
     or exists (select 1 from public.assignment_objectives ao
                  join public.assignments a on a.id = ao.assignment_id
                  join public.classes c on c.id = a.class_id
                 where ao.objective_id = p_objective_id and c.course_id = p_course_id) then
    raise exception 'mastery_lab: practice in that class uses this skill, so it stays shared there'
      using errcode = '23514';
  end if;

  delete from public.course_shared_skills s where s.objective_id = p_objective_id and s.course_id = p_course_id;
  perform private.renumber_skills(p_course_id, v_unit);
end;
$$;

-- A separate copy of a skill in one of the teacher's classes, at the end of
-- a unit there (null = No unit): its name, description and its active and
-- draft questions (choices, answer key, explanation, shuffle setting,
-- status). Archived questions aren't copied. The copy has no answers yet.
create function public.copy_skill(p_objective_id uuid, p_course_id uuid, p_unit_id uuid)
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
    select q.id, q.prompt, q.status, q.shuffle_choices
      from public.questions q
     where q.objective_id = p_objective_id and q.status in ('draft', 'active')
     order by q.created_at, q.id
  loop
    insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id)
    values (v_uid, v_id, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id)
    returning id into v_new_q;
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

-- Creating skills and practice in a class --------------------------------------

-- The class the old, class-less signatures put things in: the teacher's
-- open class with the most periods (ties: most recently created; the
-- backfill's rule), or "My class", made now if they have none.
create function private.default_course(p_teacher_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select co.id into v_id
    from public.courses co
   where co.teacher_id = p_teacher_id
   order by (co.archived_at is null) desc,
            (select count(*) from public.classes c where c.course_id = co.id) desc,
            co.created_at desc,
            co.id
   limit 1;
  if v_id is null then
    insert into public.courses (teacher_id, name, school_year)
    values (p_teacher_id, 'My class', private.current_school_year())
    returning id into v_id;
  end if;
  return v_id;
end;
$$;

-- A new skill at the end of a unit (null = No unit) of one of the
-- teacher's classes.
create function public.create_objective(
  p_course_id uuid, p_unit_id uuid, p_code text, p_title text, p_description text)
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
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  insert into public.learning_objectives (teacher_id, course_id, unit_id, position, code, title, description)
  values (v_uid, p_course_id, p_unit_id, private.skill_count(p_course_id, p_unit_id, null) + 1,
          nullif(btrim(p_code), ''), btrim(p_title), nullif(btrim(p_description), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- A new practice at the end of a unit (null = No unit) of one of the
-- teacher's classes.
create function public.create_review(p_course_id uuid, p_unit_id uuid, p_title text, p_description text)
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
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  insert into public.reviews (teacher_id, title, description)
  values (v_uid, btrim(p_title), nullif(btrim(p_description), ''))
  returning id into v_id;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
  values (v_uid, p_course_id, p_unit_id,
          coalesce((select max(a.position) from public.activities a
                     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id), 0) + 1,
          'practice', v_id);
  return v_id;
end;
$$;

-- The old signatures, kept so the live app works between this migration and
-- the app deploy: they put the new skill or practice in the teacher's
-- default class, under No unit. Drop them in phase 3, once nothing calls
-- them (docs/navigation-redesign-tech.md).
create or replace function public.create_objective(p_code text, p_title text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.create_objective(
    private.default_course(private.require_role('teacher')), null, p_code, p_title, p_description);
end;
$$;

create or replace function public.create_review(p_title text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  return public.create_review(
    private.default_course(private.require_role('teacher')), null, p_title, p_description);
end;
$$;

-- Unchanged signature. Copies a practice (any state) as a new draft, right
-- after the original in the same class and unit. Used for retakes.
create or replace function public.duplicate_review(p_review_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_id  uuid;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  select * into v_act from public.activities a where a.review_id = p_review_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.reviews r where r.id = p_review_id for share;                              -- L2 sh

  insert into public.reviews (teacher_id, title, description)
  select v_uid, r.title, r.description from public.reviews r where r.id = p_review_id
  returning id into v_id;

  update public.activities a
     set position = a.position + 1
   where a.course_id = v_act.course_id and a.unit_id is not distinct from v_act.unit_id
     and a.position > v_act.position;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
  values (v_uid, v_act.course_id, v_act.unit_id, v_act.position + 1, 'practice', v_id);

  insert into public.review_objectives (review_id, objective_id, teacher_id, position)
  select v_id, ro.objective_id, v_uid, ro.position
  from public.review_objectives ro where ro.review_id = p_review_id;
  return v_id;
end;
$$;

-- Merging classes moves their content too (§2.3) -------------------------------

-- Unchanged signature and checks. Also moves the first class's units (after
-- the other class's units), practice and skills (in their units; No unit
-- after the other class's No unit). A skill shared between the two becomes
-- a plain skill of the merged class. The emptied class has no current unit.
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

  perform private.renumber_activities(v_into.id, null);
  perform private.renumber_skills(v_into.id, null);
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Statistics, current school year only (§1.5)
--
-- Both count only periods whose class is in the current school year and
-- neither the period nor the class is archived. A row with class_id null
-- is the whole class (all of those periods together).
-- -----------------------------------------------------------------------------

-- Per question, per class and per period: answers, correct answers, and the
-- most-picked wrong choice.
create view public.skill_question_stats
with (security_invoker = true) as
with answered as (
  select co.id as course_id, c.id as class_id, qr.objective_id, qr.question_id,
         qr.selected_choice_id, qr.is_correct
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
    join public.courses co on co.id = c.course_id
   where co.school_year = private.current_school_year()
     and co.archived_at is null
     and c.archived_at is null
), totals as (
  select x.course_id, x.class_id, x.objective_id, x.question_id,
         count(*)::int as answers,
         count(*) filter (where x.is_correct)::int as correct
    from answered x
   group by grouping sets ((x.course_id, x.class_id, x.objective_id, x.question_id),
                           (x.course_id, x.objective_id, x.question_id))
), wrong as (
  select x.course_id, x.class_id, x.question_id, x.selected_choice_id, count(*)::int as picks
    from answered x
   where not x.is_correct
   group by grouping sets ((x.course_id, x.class_id, x.question_id, x.selected_choice_id),
                           (x.course_id, x.question_id, x.selected_choice_id))
)
select t.course_id,
       t.class_id,
       t.objective_id,
       t.question_id,
       t.answers,
       t.correct,
       w.selected_choice_id as top_wrong_choice_id,
       coalesce(w.picks, 0) as top_wrong_picks
  from totals t
  left join lateral (
    select wc.selected_choice_id, wc.picks
      from wrong wc
     where wc.course_id = t.course_id
       and wc.class_id is not distinct from t.class_id
       and wc.question_id = t.question_id
     order by wc.picks desc, wc.selected_choice_id
     limit 1
  ) w on true;

-- Per skill, per class and per period: active students in periods where
-- the skill is assigned, and how many of them are proficient in it in any
-- of their period's practice.
create view public.skill_proficiency_by_period
with (security_invoker = true) as
with per_student as (
  select co.id as course_id, c.id as class_id, ao.objective_id, e.student_id,
         bool_or(coalesce(om.is_mastered, false)) as proficient
    from public.courses co
    join public.classes c on c.course_id = co.id
    join public.assignments a on a.class_id = c.id
    join public.assignment_objectives ao on ao.assignment_id = a.id
    join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
    left join public.objective_mastery om
      on om.assignment_id = a.id and om.student_id = e.student_id and om.objective_id = ao.objective_id
   where co.school_year = private.current_school_year()
     and co.archived_at is null
     and c.archived_at is null
   group by co.id, c.id, ao.objective_id, e.student_id
)
select p.course_id,
       p.class_id,
       p.objective_id,
       count(*)::int as active_students,
       count(*) filter (where p.proficient)::int as proficient_students
  from per_student p
 group by grouping sets ((p.course_id, p.class_id, p.objective_id), (p.course_id, p.objective_id));

-- -----------------------------------------------------------------------------
-- RLS and privileges
-- -----------------------------------------------------------------------------

alter table public.units                enable row level security;
alter table public.activities           enable row level security;
alter table public.course_shared_skills enable row level security;

-- Teachers read their own. Students don't read these yet (phase 6).
create policy units_select on public.units
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy activities_select on public.activities
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy course_shared_skills_select on public.course_shared_skills
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.units, public.activities, public.course_shared_skills
  from anon, authenticated, service_role;
grant select on public.units, public.activities, public.course_shared_skills to authenticated;

revoke all on public.skill_question_stats, public.skill_proficiency_by_period
  from anon, authenticated, service_role;
grant select on public.skill_question_stats, public.skill_proficiency_by_period to authenticated;

revoke all on function
  private.course_of_review(uuid),
  private.skill_in_course(uuid, uuid),
  private.tg_review_objectives_same_class(),
  private.tg_assignment_objectives_same_class(),
  private.tg_assignments_same_class(),
  private.tg_assignments_review_fixed(),
  private.tg_check_review_has_activity(),
  private.tg_check_shared_skill(),
  private.renumber_units(uuid),
  private.renumber_activities(uuid, uuid),
  private.renumber_skills(uuid, uuid),
  private.skill_count(uuid, uuid, uuid),
  private.place_existing_content(),
  private.lock_own_course(uuid, uuid),
  private.require_unit_in_course(uuid, uuid),
  private.require_unit_title(text),
  private.default_course(uuid),
  public.create_unit(uuid, text),
  public.rename_unit(uuid, text),
  public.reorder_units(uuid, uuid[]),
  public.delete_unit(uuid),
  public.set_current_unit(uuid, uuid),
  public.move_activity(uuid, uuid, integer),
  public.move_skill(uuid, uuid, uuid, integer),
  public.share_skill(uuid, uuid, uuid),
  public.unshare_skill(uuid, uuid),
  public.copy_skill(uuid, uuid, uuid),
  public.create_objective(uuid, uuid, text, text, text),
  public.create_review(uuid, uuid, text, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_unit(uuid, text),
  public.rename_unit(uuid, text),
  public.reorder_units(uuid, uuid[]),
  public.delete_unit(uuid),
  public.set_current_unit(uuid, uuid),
  public.move_activity(uuid, uuid, integer),
  public.move_skill(uuid, uuid, uuid, integer),
  public.share_skill(uuid, uuid, uuid),
  public.unshare_skill(uuid, uuid),
  public.copy_skill(uuid, uuid, uuid),
  public.create_objective(uuid, uuid, text, text, text),
  public.create_review(uuid, uuid, text, text)
to authenticated;

-- The statistics views run as the signed-in teacher (security_invoker), so
-- the teacher needs the school-year functions they call. Both only read
-- the date.
grant execute on function private.current_school_year(), private.school_year_for(date) to authenticated;
