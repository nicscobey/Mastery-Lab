-- =============================================================================
-- Navigation redesign, phase 7: labs in units
-- (docs/redesign-phase-7-plan.md; docs/navigation-redesign-tech.md §1.3, §4.1;
-- docs/lab-attempts-design.md §7).
--
-- On screen a `courses` row is a "class" and a `classes` row is a "period".
--
-- What this migration does:
--   1. public.activities: a new kind, 'lab', with the catalog id in lab_id,
--      and archived_at (labs only; decision 10). RPCs add_lab_activity,
--      remove_lab_activity (nobody has started it) and
--      set_lab_activity_archived.
--   2. public.lab_assignments: a lab assigned to one period, with an open
--      date, a due date and Graded / Not graded (decisions 1-3). One per
--      period and activity. public.lab_student_deadlines: per-student
--      extensions for graded labs (decision 4). RPCs create_lab_assignment,
--      update_lab_assignment, set_lab_assignment_archived,
--      set_lab_student_deadline.
--   3. public.lab_attempts: the reserved assignment link is switched on. An
--      assigned attempt is always guided (decision 2). One attempt in
--      progress per student, lab, mode and assignment, so an assigned attempt
--      never abandons free play or another period's attempt.
--      start_lab_attempt accepts an assignment.
--   4. Read rules: teachers read their lab assignments; students read the
--      open ones in their active periods. The assignment's teacher reads its
--      attempts (also after the student leaves the period).
--   5. Views: lab_gradebook_cells (teachers only), my_lab_assignments
--      (students), and student_missing_work / student_inactive learn about
--      labs. attention_dismissals and dismiss_attention accept a lab.
--
-- Nothing the live app reads changes shape: existing views only gain columns
-- at the end, dismiss_attention gains a parameter with a default, and
-- start_lab_attempt keeps its signature.
--
-- Deploy order: this migration first, then the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 0. Which labs can be used (the catalog is code: lib/labs/registry.ts)
-- -----------------------------------------------------------------------------

-- The labs a teacher can add and a student can start. Coming-soon labs are
-- added here when they become available.
create function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in ('titration');
$$;


-- -----------------------------------------------------------------------------
-- 1. Labs as activities
-- -----------------------------------------------------------------------------

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('practice', 'lab'));

alter table public.activities
  add column lab_id text check (lab_id ~ '^[a-z][a-z0-9-]{1,40}$'),
  -- Labs only (practice archives through its review). Hidden from students;
  -- kept in Grades.
  add column archived_at timestamptz;

alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and (kind = 'lab' or archived_at is null)
);
-- For the lab assignment foreign key (its lab_id matches the activity's).
alter table public.activities add constraint activities_id_lab_key unique (id, lab_id);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'created_at');

-- Adds a lab from the catalog at the end of a unit (null = No unit). The same
-- lab can be in a class more than once (an intro and a review).
create function public.add_lab_activity(p_course_id uuid, p_unit_id uuid, p_lab_id text)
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
  if not coalesce(private.lab_is_available(p_lab_id), false) then
    raise exception 'mastery_lab: that lab isn''t available yet' using errcode = '22023';
  end if;

  insert into public.activities (teacher_id, course_id, unit_id, position, kind, lab_id)
  values (v_uid, p_course_id, p_unit_id,
          coalesce((select max(a.position) from public.activities a
                     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id), 0) + 1,
          'lab', p_lab_id)
  returning id into v_id;
  return v_id;
end;
$$;

-- Removes a lab nobody has started (decision 10), with its period
-- assignments and extensions. Once anyone has an attempt on it, or a missing
-- flag on it was marked as helped, it can only be archived.
create function public.remove_lab_activity(p_activity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  select * into v_act from public.activities a
   where a.id = p_activity_id and a.teacher_id = v_uid and a.kind = 'lab';
  if v_act.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.lab_assignments la where la.activity_id = v_act.id order by la.id for update;

  if exists (select 1 from public.lab_attempts lt
               join public.lab_assignments la on la.id = lt.assignment_id
              where la.activity_id = v_act.id)
     or exists (select 1 from public.attention_dismissals d
                  join public.lab_assignments la on la.id = d.lab_assignment_id
                 where la.activity_id = v_act.id) then
    raise exception 'mastery_lab: students have started this lab; archive it instead' using errcode = '23514';
  end if;

  delete from public.lab_student_deadlines sd
   using public.lab_assignments la
   where la.id = sd.lab_assignment_id and la.activity_id = v_act.id;
  delete from public.lab_assignments la where la.activity_id = v_act.id;
  delete from public.activities a where a.id = v_act.id;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

-- Archive or restore a lab in a class. Archived: hidden from students, and
-- its period assignments stop being live (no missing or inactive flags);
-- Grades keeps its history. Restoring brings the period assignments back as
-- they were.
create function public.set_lab_activity_archived(p_activity_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  select * into v_act from public.activities a
   where a.id = p_activity_id and a.teacher_id = v_uid and a.kind = 'lab';
  if v_act.id is null then
    perform private.deny();
  end if;
  if p_archived is null then
    raise exception 'mastery_lab: archived must be true or false' using errcode = '22023';
  end if;
  perform private.lock_own_course(v_act.course_id, v_uid);
  update public.activities a
     set archived_at = case when p_archived then coalesce(a.archived_at, now()) end
   where a.id = v_act.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Lab assignments (one per period) and per-student extensions
-- -----------------------------------------------------------------------------

create table public.lab_assignments (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null,
  activity_id  uuid not null,
  -- The period.
  class_id     uuid not null,
  -- Copied from the activity, so an attempt's lab can be checked against it.
  lab_id       text not null,
  opens_at     timestamptz not null,
  due_at       timestamptz,
  graded       boolean not null,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint lab_assignments_graded_due check (not graded or due_at is not null),
  constraint lab_assignments_dates check (due_at is null or due_at > opens_at),
  constraint lab_assignments_one_per_period unique (activity_id, class_id),
  constraint lab_assignments_id_class_key unique (id, class_id),
  constraint lab_assignments_id_class_lab_key unique (id, class_id, lab_id),
  constraint lab_assignments_class_fk foreign key (class_id, teacher_id)
    references public.classes (id, teacher_id) on delete restrict,
  constraint lab_assignments_activity_fk foreign key (activity_id, lab_id)
    references public.activities (id, lab_id) on delete restrict
);
create index lab_assignments_teacher_idx on public.lab_assignments (teacher_id);
create index lab_assignments_class_idx on public.lab_assignments (class_id);

create trigger lab_assignments_immutable
  before update on public.lab_assignments
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'activity_id', 'class_id', 'lab_id', 'created_at');

-- The period must belong to the lab's class (both move together in
-- merge_courses, and neither column can change afterwards).
create function private.tg_lab_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from (select a.course_id from public.activities a where a.id = new.activity_id) then
    raise exception 'mastery_lab: a lab can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger lab_assignments_same_class
  before insert on public.lab_assignments
  for each row execute function private.tg_lab_assignments_same_class();

-- A later deadline for one student on a graded lab.
create table public.lab_student_deadlines (
  lab_assignment_id  uuid not null,
  student_id         uuid not null,
  class_id           uuid not null,
  due_at             timestamptz not null,
  updated_at         timestamptz not null default now(),
  primary key (lab_assignment_id, student_id),
  constraint lab_student_deadlines_assignment_fk foreign key (lab_assignment_id, class_id)
    references public.lab_assignments (id, class_id) on delete restrict,
  constraint lab_student_deadlines_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index lab_student_deadlines_enrollment_idx on public.lab_student_deadlines (class_id, student_id);

-- Assign a lab to one of the class's periods.
create function public.create_lab_assignment(
  p_activity_id uuid,
  p_class_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_graded boolean
)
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
  select * into v_act from public.activities a
   where a.id = p_activity_id and a.teacher_id = v_uid and a.kind = 'lab';
  if v_act.id is null
     or not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_opens_at is null or p_graded is null then
    raise exception 'mastery_lab: an open date and graded or not are required' using errcode = '22023';
  end if;
  if p_graded and p_due_at is null then
    raise exception 'mastery_lab: a graded lab needs a due date' using errcode = '22023';
  end if;

  perform 1 from public.classes c where c.id = p_class_id for share;
  perform 1 from public.activities a where a.id = p_activity_id for share;

  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.activities a where a.id = p_activity_id and a.archived_at is not null) then
    raise exception 'mastery_lab: that lab is archived' using errcode = '22023';
  end if;
  if not private.lab_is_available(v_act.lab_id) then
    raise exception 'mastery_lab: that lab isn''t available yet' using errcode = '22023';
  end if;
  if exists (select 1 from public.lab_assignments la
              where la.activity_id = p_activity_id and la.class_id = p_class_id) then
    raise exception 'mastery_lab: this lab is already assigned to that period' using errcode = '23505';
  end if;

  insert into public.lab_assignments (teacher_id, activity_id, class_id, lab_id, opens_at, due_at, graded)
  values (v_uid, p_activity_id, p_class_id, v_act.lab_id, p_opens_at, p_due_at, p_graded)
  returning id into v_id;
  return v_id;
end;
$$;

-- Change the dates, and Graded / Not graded until the first attempt.
create function public.update_lab_assignment(
  p_lab_assignment_id uuid,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_graded boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_la  public.lab_assignments;
begin
  select * into v_la from public.lab_assignments la
   where la.id = p_lab_assignment_id and la.teacher_id = v_uid;
  if v_la.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_la.class_id for share;
  select * into v_la from public.lab_assignments la where la.id = p_lab_assignment_id for no key update;

  if v_la.archived_at is not null
     or exists (select 1 from public.classes c where c.id = v_la.class_id and c.archived_at is not null)
     or exists (select 1 from public.activities a where a.id = v_la.activity_id and a.archived_at is not null) then
    raise exception 'mastery_lab: this lab assignment is archived' using errcode = '22023';
  end if;
  if p_opens_at is null or p_graded is null then
    raise exception 'mastery_lab: an open date and graded or not are required' using errcode = '22023';
  end if;
  if p_graded and p_due_at is null then
    raise exception 'mastery_lab: a graded lab needs a due date' using errcode = '22023';
  end if;
  if p_graded is distinct from v_la.graded
     and exists (select 1 from public.lab_attempts lt where lt.assignment_id = v_la.id) then
    raise exception 'mastery_lab: students have started this lab, so graded or not can''t change'
      using errcode = '23514';
  end if;
  -- Not graded: per-student extensions no longer mean anything.
  if not p_graded then
    delete from public.lab_student_deadlines sd where sd.lab_assignment_id = v_la.id;
  end if;

  update public.lab_assignments la
     set opens_at = p_opens_at, due_at = p_due_at, graded = p_graded
   where la.id = v_la.id;
end;
$$;

-- Archive or restore one period's lab assignment.
create function public.set_lab_assignment_archived(p_lab_assignment_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_archived is null then
    raise exception 'mastery_lab: archived must be true or false' using errcode = '22023';
  end if;
  update public.lab_assignments la
     set archived_at = case when p_archived then coalesce(la.archived_at, now()) end
   where la.id = p_lab_assignment_id and la.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- A later deadline for one student on a graded lab; null removes it.
create function public.set_lab_student_deadline(p_lab_assignment_id uuid, p_student_id uuid, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_la  public.lab_assignments;
begin
  select * into v_la from public.lab_assignments la
   where la.id = p_lab_assignment_id and la.teacher_id = v_uid;
  if v_la.id is null
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = v_la.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  perform 1 from public.lab_assignments la where la.id = p_lab_assignment_id for share;
  select * into v_la from public.lab_assignments la where la.id = p_lab_assignment_id;

  if p_due_at is null then
    delete from public.lab_student_deadlines sd
     where sd.lab_assignment_id = v_la.id and sd.student_id = p_student_id;
    return;
  end if;
  if not v_la.graded then
    raise exception 'mastery_lab: only graded labs have extensions' using errcode = '22023';
  end if;
  if v_la.archived_at is not null
     or exists (select 1 from public.classes c where c.id = v_la.class_id and c.archived_at is not null)
     or exists (select 1 from public.activities a where a.id = v_la.activity_id and a.archived_at is not null) then
    raise exception 'mastery_lab: this lab assignment is archived' using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_enrollments e
                  where e.class_id = v_la.class_id and e.student_id = p_student_id and e.status = 'active') then
    raise exception 'mastery_lab: the student is not in this period' using errcode = '22023';
  end if;
  if p_due_at <= v_la.due_at then
    raise exception 'mastery_lab: an extension must be later than the period''s due date' using errcode = '22023';
  end if;

  insert into public.lab_student_deadlines (lab_assignment_id, student_id, class_id, due_at)
  values (v_la.id, p_student_id, v_la.class_id, p_due_at)
  on conflict (lab_assignment_id, student_id) do update
    set due_at = excluded.due_at, updated_at = now();
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Lab attempts: the assignment link
-- -----------------------------------------------------------------------------

alter table public.lab_attempts drop constraint lab_attempts_no_assignment_yet;
alter table public.lab_attempts
  add constraint lab_attempts_assignment_pair check ((assignment_id is null) = (class_id is null)),
  -- Assigned labs are always guided (decision 2).
  add constraint lab_attempts_assignment_guided check (assignment_id is null or mode = 'guided'),
  add constraint lab_attempts_assignment_fk foreign key (assignment_id, class_id, lab_id)
    references public.lab_assignments (id, class_id, lab_id) on delete restrict;
create index lab_attempts_assignment_idx on public.lab_attempts (assignment_id, student_id)
  where assignment_id is not null;

drop index public.lab_attempts_one_in_progress;
create unique index lab_attempts_one_in_progress
  on public.lab_attempts (student_id, lab_id, mode, assignment_id) nulls not distinct
  where status = 'in_progress';

-- The assignment link is part of an attempt's identity too.
create or replace function private.tg_lab_attempts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'in_progress' then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  if (new.id, new.student_id, new.student_role, new.lab_id, new.lab_version, new.mode, new.started_at,
      new.assignment_id, new.class_id)
     is distinct from
     (old.id, old.student_id, old.student_role, old.lab_id, old.lab_version, old.mode, old.started_at,
      old.assignment_id, old.class_id) then
    raise exception 'mastery_lab: a lab attempt''s identity can''t change' using errcode = '55000';
  end if;
  if new.last_event_seq < old.last_event_seq or new.revision < old.revision then
    raise exception 'mastery_lab: a lab attempt only moves forward' using errcode = '55000';
  end if;
  return new;
end;
$$;

-- The teacher of the lab assignment an attempt belongs to (they keep seeing
-- it after the student leaves the period, like practice in Grades).
create function private.is_lab_attempt_teacher(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.lab_attempts lt
    join public.lab_assignments la on la.id = lt.assignment_id
    where lt.id = p_attempt_id and la.teacher_id = (select auth.uid())
  );
$$;

-- Unchanged without an assignment. With one: the student is active in the
-- period, it's open and live, it's this lab, and the attempt is guided.
-- Attempts started before the assignment existed stay unlinked (decision 12).
create or replace function public.start_lab_attempt(
  p_lab_id text,
  p_lab_version text,
  p_mode public.lab_mode,
  p_start_new boolean default false,
  p_assignment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt public.lab_attempts;
  v_class uuid;
begin
  if not coalesce(private.lab_is_available(p_lab_id), false) then
    raise exception 'mastery_lab: unknown lab' using errcode = '22023';
  end if;
  if p_mode is null or p_lab_version is null or p_lab_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'mastery_lab: invalid lab attempt' using errcode = '22023';
  end if;

  if p_assignment_id is not null then
    select la.class_id into v_class
      from public.lab_assignments la
      join public.classes c on c.id = la.class_id
      join public.activities act on act.id = la.activity_id
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = v_uid and e.status = 'active'
     where la.id = p_assignment_id
       and la.archived_at is null and c.archived_at is null and act.archived_at is null
       and la.opens_at <= now();
    if v_class is null then
      perform private.deny();
    end if;
    if p_lab_id is distinct from (select la.lab_id from public.lab_assignments la where la.id = p_assignment_id) then
      raise exception 'mastery_lab: that assignment is a different lab' using errcode = '22023';
    end if;
    if p_mode <> 'guided' then
      raise exception 'mastery_lab: an assigned lab is done in guided mode' using errcode = '22023';
    end if;
  end if;

  -- One start at a time per student, lab, mode and assignment (two tabs
  -- pressing Enter together).
  perform pg_advisory_xact_lock(hashtextextended(
    'mastery_lab:lab:' || v_uid::text || ':' || p_lab_id || ':' || p_mode::text
      || ':' || coalesce(p_assignment_id::text, 'free'), 0));

  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.lab_id = p_lab_id and a.mode = p_mode and a.status = 'in_progress'
     and a.assignment_id is not distinct from p_assignment_id
   for update;
  if found and not coalesce(p_start_new, false) then
    return private.lab_attempt_payload(v_attempt.id, true, false);
  end if;
  if found then
    update public.lab_attempts a set status = 'abandoned', ended_at = clock_timestamp() where a.id = v_attempt.id;
  end if;

  insert into public.lab_attempts (student_id, lab_id, lab_version, mode, assignment_id, class_id)
  values (v_uid, p_lab_id, p_lab_version, p_mode, p_assignment_id, v_class)
  returning * into v_attempt;
  insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
  values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$$;

-- The assignment's teacher can open the report too (also after the student
-- left the period).
create or replace function public.get_lab_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
  v_teacher boolean;
begin
  select * into v_attempt from public.lab_attempts a where a.id = p_attempt_id;
  if not found then
    perform private.deny();
  end if;
  v_teacher := v_attempt.student_id <> v_uid
               and (private.teaches_student(v_attempt.student_id) or private.is_lab_attempt_teacher(p_attempt_id));
  if v_attempt.student_id <> v_uid and not v_teacher then
    perform private.deny();
  end if;
  return private.lab_attempt_payload(p_attempt_id, false, v_teacher or v_attempt.status = 'handed_in');
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Read rules
-- -----------------------------------------------------------------------------

alter table public.lab_assignments enable row level security;
alter table public.lab_student_deadlines enable row level security;

-- Teachers: their own. Students: open, live ones in their active periods.
create policy lab_assignments_select on public.lab_assignments
  for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or (archived_at is null and opens_at <= now() and private.is_active_student(class_id)
        and exists (select 1 from public.classes c
                     where c.id = lab_assignments.class_id and c.archived_at is null)
        and exists (select 1 from public.activities a
                     where a.id = lab_assignments.activity_id and a.archived_at is null))
  );

create policy lab_student_deadlines_select on public.lab_student_deadlines
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- Attempts on an assignment: also its teacher's.
drop policy lab_attempts_select on public.lab_attempts;
create policy lab_attempts_select on public.lab_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id)
         or (class_id is not null and private.is_class_teacher(class_id)));

drop policy lab_attempt_events_select on public.lab_attempt_events;
create policy lab_attempt_events_select on public.lab_attempt_events
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id)
         or private.is_lab_attempt_teacher(attempt_id));

drop policy lab_attempt_scores_select on public.lab_attempt_scores;
create policy lab_attempt_scores_select on public.lab_attempt_scores
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id)
         or private.is_lab_attempt_teacher(attempt_id));

drop policy lab_attempt_secrets_select on public.lab_attempt_secrets;
create policy lab_attempt_secrets_select on public.lab_attempt_secrets
  for select to authenticated
  using (
    (student_id = (select auth.uid()) and exists (
       select 1 from public.lab_attempts a where a.id = attempt_id and a.status = 'handed_in'))
    or private.teaches_student(student_id)
    or private.is_lab_attempt_teacher(attempt_id)
  );


-- -----------------------------------------------------------------------------
-- 5. Views
-- -----------------------------------------------------------------------------

-- One row per (lab assignment, student) where the student was in the period
-- while it was open: the same overlap, school-year and removed-student rules
-- as gradebook_cells. Teachers only (explicit teacher condition, migration 6).
--
-- Only scored, handed-in guided attempts on this assignment count. A hand-in
-- counts by its time (ended_at) against the student's deadline.
--
-- status:
--   missing      graded, past the student's deadline, nothing handed in by it
--   graded       graded and past the deadline: grade_pct = best score by it
--   handed_in    otherwise, something handed in
--   in_progress  otherwise, an attempt in progress
--   not_started  otherwise
-- late: graded, past the deadline, and a later hand-in beat the best score by
-- the deadline; late_pct is that score. The grade doesn't change (decision 5).
create view public.lab_gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    la.id as lab_assignment_id,
    la.teacher_id,
    c.course_id,
    la.class_id,
    la.activity_id,
    la.lab_id,
    act.unit_id,
    act.position as activity_position,
    la.graded,
    la.opens_at,
    la.due_at as class_due_at,
    (la.archived_at is null and act.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) end as effective_due_at
  from public.lab_assignments la
  join public.classes c on c.id = la.class_id
  join public.courses co on co.id = c.course_id
  join public.activities act on act.id = la.activity_id
  join public.class_enrollments ce on ce.class_id = la.class_id
  left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
  where co.school_year = private.current_school_year()
    and la.teacher_id = (select auth.uid())
), scored as (
  select cells.*,
         st.attempts, st.handed_in, st.in_progress, st.best_pct, st.best_pct_before_due, st.last_activity_at,
         rp.report_attempt_id
  from cells
  left join lateral (
    select count(*)::int as attempts,
           count(*) filter (where lt.status = 'handed_in')::int as handed_in,
           coalesce(bool_or(lt.status = 'in_progress'), false) as in_progress,
           max(s.total) as best_pct,
           max(s.total) filter (where cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at)
             as best_pct_before_due,
           max(lt.last_saved_at) as last_activity_at
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
  ) st on true
  -- The attempt "View report" opens: the one that counts, else the latest.
  left join lateral (
    select lt.id as report_attempt_id
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = cells.lab_assignment_id and lt.student_id = cells.student_id
    order by (s.total is not null and (cells.effective_due_at is null or lt.ended_at <= cells.effective_due_at)) desc,
             s.total desc nulls last, lt.started_at desc
    limit 1
  ) rp on true
), timed as (
  select scored.*,
         (graded and now() > effective_due_at) as past_due
  from scored
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = scored.class_id and ev.student_id = scored.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= coalesce(scored.effective_due_at, 'infinity'::timestamptz)
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= scored.opens_at)
)
select
  lab_assignment_id, teacher_id, course_id, class_id, activity_id, lab_id, unit_id, activity_position,
  graded, opens_at, class_due_at, effective_due_at, live, student_id, enrollment_status,
  attempts, handed_in, in_progress, best_pct, best_pct_before_due, last_activity_at, report_attempt_id,
  past_due,
  case
    when past_due and best_pct_before_due is null then 'missing'
    when past_due then 'graded'
    when best_pct is not null then 'handed_in'
    when in_progress then 'in_progress'
    else 'not_started'
  end as status,
  case when past_due then coalesce(best_pct_before_due, 0) end as grade_pct,
  coalesce(past_due and best_pct > coalesce(best_pct_before_due, 0), false) as late,
  case when past_due and best_pct > coalesce(best_pct_before_due, 0) then best_pct end as late_pct
from timed;

-- The signed-in student's open lab assignments in their active periods.
-- status: done (handed in; graded: by the deadline), late (graded, handed in
-- only after the deadline), missing (graded, past the deadline, nothing
-- handed in), in_progress, not_started. trials_done: trials recorded in the
-- attempt in progress ("Trial 2 of 3").
create view public.my_lab_assignments
with (security_invoker = true) as
with mine as (
  select
    la.id as lab_assignment_id,
    la.class_id,
    c.course_id,
    la.activity_id,
    act.unit_id,
    act.position as activity_position,
    la.lab_id,
    la.graded,
    la.opens_at,
    la.due_at as class_due_at,
    case when la.graded then greatest(la.due_at, coalesce(sd.due_at, la.due_at)) else la.due_at end
      as effective_due_at
  from public.lab_assignments la
  join public.classes c on c.id = la.class_id
  join public.activities act on act.id = la.activity_id
  join public.class_enrollments ce
    on ce.class_id = la.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
  where la.archived_at is null and act.archived_at is null and c.archived_at is null
    and la.opens_at <= now()
), with_work as (
  select mine.*,
         ip.in_progress_attempt_id, ip.trials_done,
         st.best_pct, st.best_pct_before_due, st.last_activity_at
  from mine
  left join lateral (
    select lt.id as in_progress_attempt_id, jsonb_array_length(lt.trials) as trials_done
    from public.lab_attempts lt
    where lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
      and lt.status = 'in_progress'
  ) ip on true
  left join lateral (
    select max(s.total) as best_pct,
           max(s.total) filter (where not mine.graded or lt.ended_at <= mine.effective_due_at)
             as best_pct_before_due,
           max(lt.last_saved_at) as last_activity_at
    from public.lab_attempts lt
    left join public.lab_attempt_scores s on s.attempt_id = lt.id
    where lt.assignment_id = mine.lab_assignment_id and lt.student_id = (select auth.uid())
  ) st on true
)
select
  lab_assignment_id, class_id, course_id, activity_id, unit_id, activity_position, lab_id, graded,
  opens_at, class_due_at, effective_due_at, in_progress_attempt_id, trials_done,
  best_pct, best_pct_before_due, last_activity_at,
  case
    when best_pct_before_due is not null then 'done'
    when best_pct is not null then 'late'
    when graded and now() > effective_due_at then 'missing'
    when in_progress_attempt_id is not null then 'in_progress'
    else 'not_started'
  end as status
from with_work;


-- Missing and inactive learn about labs --------------------------------------

alter table public.attention_dismissals
  add column lab_assignment_id uuid references public.lab_assignments (id) on delete restrict;
alter table public.attention_dismissals drop constraint attention_dismissals_target;
alter table public.attention_dismissals add constraint attention_dismissals_target check (
  (kind = 'missing' and class_id is null
     and ((assignment_id is not null and lab_assignment_id is null)
       or (assignment_id is null and lab_assignment_id is not null)))
  or (kind = 'inactive' and class_id is not null and assignment_id is null and lab_assignment_id is null)
);
create index attention_dismissals_missing_lab_idx
  on public.attention_dismissals (teacher_id, student_id, lab_assignment_id, dismissed_at)
  where kind = 'missing' and lab_assignment_id is not null;

-- Same as before, plus a missing lab (p_lab_assignment_id instead of
-- p_assignment_id). The old four-argument calls keep working.
drop function public.dismiss_attention(uuid, text, uuid, uuid);
create function public.dismiss_attention(
  p_student_id uuid,
  p_kind text,
  p_assignment_id uuid,
  p_class_id uuid,
  p_lab_assignment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_kind = 'missing' and p_assignment_id is not null and p_class_id is null and p_lab_assignment_id is null then
    if not exists (
      select 1 from public.assignments a
      join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
      where a.id = p_assignment_id and a.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif p_kind = 'missing' and p_lab_assignment_id is not null and p_assignment_id is null and p_class_id is null then
    if not exists (
      select 1 from public.lab_assignments la
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = p_student_id
      where la.id = p_lab_assignment_id and la.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif p_kind = 'inactive' and p_class_id is not null and p_assignment_id is null and p_lab_assignment_id is null then
    if not exists (
      select 1 from public.classes c
      join public.class_enrollments e on e.class_id = c.id and e.student_id = p_student_id
      where c.id = p_class_id and c.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  else
    raise exception 'mastery_lab: dismiss missing with a practice or a lab, or inactive with a period'
      using errcode = '22023';
  end if;

  insert into public.attention_dismissals (teacher_id, student_id, kind, assignment_id, class_id, lab_assignment_id)
  values (v_uid, p_student_id, p_kind, p_assignment_id, p_class_id, p_lab_assignment_id);
end;
$$;

-- Missing graded practice and labs. Same columns as before (practice rows
-- unchanged), plus kind ('practice' or 'lab'), lab_assignment_id and
-- activity_id at the end. Lab rows have no assignment_id or review_id.
create or replace view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
       'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id
from public.gradebook_cells g
where g.status = 'missing'
  and g.live
  and g.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = g.teacher_id and d.student_id = g.student_id
      and d.assignment_id = g.assignment_id and d.dismissed_at > g.effective_due_at)
union all
select null::uuid, l.class_id, l.course_id, l.teacher_id, l.student_id, null::uuid, l.effective_due_at,
       'lab'::text, l.lab_assignment_id, l.activity_id
from public.lab_gradebook_cells l
where l.status = 'missing'
  and l.live
  and l.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = l.teacher_id and d.student_id = l.student_id
      and d.lab_assignment_id = l.lab_assignment_id and d.dismissed_at > l.effective_due_at);

-- Inactive: as before, but work means answering practice or saving an
-- assigned lab in the class, and open work means open practice or an open,
-- live lab assignment. Same columns as before, plus last_lab_saved_at at the
-- end. A dismissal hides it until the student next does either.
create or replace view public.student_inactive
with (security_invoker = true) as
with enrolled as (
  select ce.class_id, c.course_id, c.teacher_id, ce.student_id,
         (select max(ev.occurred_at) from public.class_enrollment_events ev
           where ev.class_id = ce.class_id and ev.student_id = ce.student_id
             and ev.event in ('joined', 'restored')) as active_since
  from public.class_enrollments ce
  join public.classes c on c.id = ce.class_id
  join public.courses co on co.id = c.course_id
  where ce.status = 'active'
    and c.archived_at is null
    and co.school_year = private.current_school_year()
    and private.is_class_teacher(c.id)
), open_work as (
  select w.class_id, min(w.opens_at) as first_open_at
  from (
    select a.class_id, a.opens_at
    from public.assignments a
    where a.archived_at is null
      and a.opens_at <= now()
      and (a.due_at is null or a.due_at > now())
    union all
    select la.class_id, la.opens_at
    from public.lab_assignments la
    join public.activities act on act.id = la.activity_id
    where la.archived_at is null
      and act.archived_at is null
      and la.opens_at <= now()
      and (la.due_at is null or la.due_at > now())
  ) w
  group by w.class_id
), quiet as (
  select e.class_id, e.course_id, e.teacher_id, e.student_id, e.active_since,
         la.last_answered_at, ls.last_lab_saved_at,
         greatest(coalesce(la.last_answered_at, '-infinity'::timestamptz),
                  coalesce(ls.last_lab_saved_at, '-infinity'::timestamptz),
                  coalesce(e.active_since, '-infinity'::timestamptz),
                  o.first_open_at) as quiet_since
  from enrolled e
  join open_work o on o.class_id = e.class_id
  left join lateral (
    select max(qr.answered_at) as last_answered_at
    from public.question_responses qr
    join public.assignments a2 on a2.id = qr.assignment_id
    join public.classes c2 on c2.id = a2.class_id
    where c2.course_id = e.course_id and qr.student_id = e.student_id
  ) la on true
  left join lateral (
    select max(lt.last_saved_at) as last_lab_saved_at
    from public.lab_attempts lt
    join public.classes c3 on c3.id = lt.class_id
    where c3.course_id = e.course_id and lt.student_id = e.student_id
  ) ls on true
)
select q.class_id, q.course_id, q.teacher_id, q.student_id, q.last_answered_at, q.active_since, q.quiet_since,
       q.last_lab_saved_at
from quiet q
where q.quiet_since <= now() - interval '7 days'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'inactive' and d.teacher_id = q.teacher_id and d.student_id = q.student_id
      and d.class_id = q.class_id
      and d.dismissed_at > greatest(coalesce(q.last_answered_at, '-infinity'::timestamptz),
                                    coalesce(q.last_lab_saved_at, '-infinity'::timestamptz)));


-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.lab_assignments, public.lab_student_deadlines from anon, authenticated, service_role;
grant select on public.lab_assignments, public.lab_student_deadlines to authenticated;

revoke all on public.lab_gradebook_cells, public.my_lab_assignments from anon, authenticated, service_role;
grant select on public.lab_gradebook_cells, public.my_lab_assignments to authenticated;
-- Replaced views keep their grants; restated so this file reads on its own.
revoke all on public.student_missing_work, public.student_inactive from anon, authenticated, service_role;
grant select on public.student_missing_work, public.student_inactive to authenticated;

revoke all on function
  private.lab_is_available(text),
  private.tg_lab_assignments_same_class(),
  private.is_lab_attempt_teacher(uuid),
  public.add_lab_activity(uuid, uuid, text),
  public.remove_lab_activity(uuid),
  public.set_lab_activity_archived(uuid, boolean),
  public.create_lab_assignment(uuid, uuid, timestamptz, timestamptz, boolean),
  public.update_lab_assignment(uuid, timestamptz, timestamptz, boolean),
  public.set_lab_assignment_archived(uuid, boolean),
  public.set_lab_student_deadline(uuid, uuid, timestamptz),
  public.dismiss_attention(uuid, text, uuid, uuid, uuid)
from public, anon, authenticated, service_role;

-- RLS helper (called by the policies, as the signed-in user).
grant execute on function private.is_lab_attempt_teacher(uuid) to authenticated;
grant execute on function
  public.add_lab_activity(uuid, uuid, text),
  public.remove_lab_activity(uuid),
  public.set_lab_activity_archived(uuid, boolean),
  public.create_lab_assignment(uuid, uuid, timestamptz, timestamptz, boolean),
  public.update_lab_assignment(uuid, timestamptz, timestamptz, boolean),
  public.set_lab_assignment_archived(uuid, boolean),
  public.set_lab_student_deadline(uuid, uuid, timestamptz),
  public.dismiss_attention(uuid, text, uuid, uuid, uuid)
to authenticated;
