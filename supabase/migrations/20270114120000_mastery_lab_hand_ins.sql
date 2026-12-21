-- =============================================================================
-- Photo hand-in, step 1: the item, the student's pages, handing in
-- (docs/hand-in-grader-calendar-design.md, Part 1; queue batch H1).
--
-- On screen a `courses` row is a "class", a `classes` row is a "period".
--
-- What this migration does:
--   1. public.hand_ins: a Hand-in item (instructions, points, optional rubric
--      rows, an optional photo sharpness setting of its own).
--      public.activities: a new kind, 'handin', with hand_in_id.
--      courses.photo_sharpness: the class's sharpness check (Normal,
--      Relaxed, Off), the default every hand-in uses.
--   2. public.hand_in_assignments: a hand-in in one period (opens, optional
--      due, optional last time to hand in). public.hand_in_student_settings:
--      one student's own later due time.
--   3. public.hand_in_pages: a student's pages (draft until handed in), and
--      public.hand_in_versions: each time they hand in (on time or late,
--      the stitched PDF once it's made).
--   4. The private bucket hand-ins and its rules: a student adds files only
--      to their own draft folder for a hand-in they have open; the period's
--      teacher and the student read; nothing is ever replaced.
--   5. Read rules, the student view my_hand_ins, the teacher's
--      hand_in_cells (one row per student per period: handed in, late,
--      missing), and Needs attention's missing hand-ins.
--   6. Student Home ("Hide") and the calendar feed learn about hand-ins.
--   7. private.copy_hand_in, for "copy to next school year" when it's built:
--      the item and its settings, never students' pages or versions.
--
-- Ungraded for now (the grader comes in G1): nothing here reaches Grades.
-- Additive only: no existing row changes; replaced functions and views keep
-- their columns (student_missing_work gains one at the end). The database
-- can go live before the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Hand-ins, and the class's sharpness check
-- -----------------------------------------------------------------------------

alter table public.courses
  add column photo_sharpness text not null default 'normal' check (photo_sharpness in ('normal', 'relaxed', 'off'));

create table public.hand_ins (
  id               uuid primary key default gen_random_uuid(),
  teacher_id       uuid not null,
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  instructions     text not null default '' check (char_length(instructions) <= 10000),
  -- With rubric rows, the total of their points.
  points           numeric(6,2) not null default 10 check (points > 0 and points <= 1000),
  -- [{"title": "Setup", "points": 4}, ...], at most 20 rows.
  rubric           jsonb not null default '[]'::jsonb check (jsonb_typeof(rubric) = 'array' and jsonb_array_length(rubric) <= 20),
  -- Null: the class's setting (courses.photo_sharpness).
  photo_sharpness  text check (photo_sharpness is null or photo_sharpness in ('normal', 'relaxed', 'off')),
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint hand_ins_id_teacher_key unique (id, teacher_id),
  constraint hand_ins_teacher_fk foreign key (teacher_id) references public.profiles (id) on delete restrict
);
create index hand_ins_teacher_idx on public.hand_ins (teacher_id);

create trigger hand_ins_immutable
  before update on public.hand_ins
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('practice', 'lab', 'test', 'video', 'handin'));
alter table public.activities
  add column hand_in_id uuid unique references public.hand_ins (id) on delete restrict;
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'handin') = (hand_in_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'video_id', 'hand_in_id', 'created_at');

-- The caller's hand-in, locked for a change (or deny).
create function private.lock_own_hand_in(p_hand_in_id uuid, p_teacher_id uuid)
returns public.hand_ins
language plpgsql
set search_path = ''
as $$
declare
  v_item public.hand_ins;
begin
  select * into v_item from public.hand_ins h
   where h.id = p_hand_in_id and h.teacher_id = p_teacher_id
   for no key update;
  if v_item.id is null then
    perform private.deny();
  end if;
  return v_item;
end;
$$;

-- Rubric rows, checked and cleaned: [{"title", "points"}], titles 1-200
-- characters, points more than 0 and at most 1000 (hundredths).
create function private.clean_rubric(p_rubric jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_row jsonb;
  v_out jsonb := '[]'::jsonb;
  v_points numeric;
begin
  if p_rubric is null or jsonb_typeof(p_rubric) <> 'array' then
    raise exception 'mastery_lab: the rubric must be a list of rows' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rubric) > 20 then
    raise exception 'mastery_lab: a rubric can have at most 20 rows' using errcode = '22023';
  end if;
  for v_row in select * from jsonb_array_elements(p_rubric) loop
    if jsonb_typeof(v_row) <> 'object' or jsonb_typeof(v_row -> 'points') is distinct from 'number'
       or jsonb_typeof(v_row -> 'title') is distinct from 'string' then
      raise exception 'mastery_lab: each rubric row needs a name and points' using errcode = '22023';
    end if;
    if char_length(btrim(v_row ->> 'title')) not between 1 and 200 then
      raise exception 'mastery_lab: give each rubric row a name' using errcode = '22023';
    end if;
    v_points := (v_row ->> 'points')::numeric;
    if v_points <= 0 or v_points > 1000 or v_points <> round(v_points, 2) then
      raise exception 'mastery_lab: rubric points must be more than 0 and at most 1000' using errcode = '22023';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('title', btrim(v_row ->> 'title'), 'points', v_points));
  end loop;
  return v_out;
end;
$$;

-- A new hand-in in a unit (or No unit), at p_position or the end. Starts at
-- 10 points with no rubric, using the class's sharpness check. Returns its id.
create function public.new_hand_in(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_id    uuid;
  v_count integer;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
  end if;
  insert into public.hand_ins (teacher_id, title) values (v_uid, btrim(p_title)) returning id into v_id;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- Any of the hand-in's settings, saved as the teacher edits (only the keys
-- given): title, instructions, points, rubric (rows; [] = one points box),
-- photo_sharpness ('class' = the class's setting). With rubric rows the
-- points are their total. Returns the settings as saved.
create function public.save_hand_in(p_hand_in_id uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_item public.hand_ins;
  v_key  text;
  v_val  jsonb;
begin
  v_item := private.lock_own_hand_in(p_hand_in_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or char_length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
        end if;
        v_item.title := btrim(v_val #>> '{}');
      when 'instructions' then
        if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 10000 then
          raise exception 'mastery_lab: instructions can be at most 10,000 characters' using errcode = '22023';
        end if;
        v_item.instructions := v_val #>> '{}';
      when 'points' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <= 0 or (v_val #>> '{}')::numeric > 1000
           or (v_val #>> '{}')::numeric <> round((v_val #>> '{}')::numeric, 2) then
          raise exception 'mastery_lab: points must be more than 0 and at most 1000' using errcode = '22023';
        end if;
        v_item.points := (v_val #>> '{}')::numeric;
      when 'rubric' then
        v_item.rubric := private.clean_rubric(v_val);
      when 'photo_sharpness' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('class', 'normal', 'relaxed', 'off') then
          raise exception 'mastery_lab: the sharpness check is Normal, Relaxed or Off' using errcode = '22023';
        end if;
        v_item.photo_sharpness := nullif(v_val #>> '{}', 'class');
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  if jsonb_array_length(v_item.rubric) > 0 then
    select sum((r ->> 'points')::numeric) into v_item.points from jsonb_array_elements(v_item.rubric) r;
    if v_item.points > 1000 then
      raise exception 'mastery_lab: the rubric''s points can add up to at most 1000' using errcode = '22023';
    end if;
  end if;
  update public.hand_ins h
     set title = v_item.title, instructions = v_item.instructions, points = v_item.points,
         rubric = v_item.rubric, photo_sharpness = v_item.photo_sharpness, updated_at = now()
   where h.id = v_item.id;
  return jsonb_build_object('title', v_item.title, 'instructions', v_item.instructions, 'points', v_item.points,
                            'rubric', v_item.rubric, 'photo_sharpness', coalesce(v_item.photo_sharpness, 'class'));
end;
$$;

-- The class's sharpness check (Class settings).
create function public.save_photo_sharpness(p_course_id uuid, p_value text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_value is null or p_value not in ('normal', 'relaxed', 'off') then
    raise exception 'mastery_lab: the sharpness check is Normal, Relaxed or Off' using errcode = '22023';
  end if;
  update public.courses c set photo_sharpness = p_value where c.id = p_course_id;
  return p_value;
end;
$$;

-- Remove a hand-in nobody has added pages to; with pages, archive it instead.
create function public.remove_hand_in(p_hand_in_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  perform private.lock_own_hand_in(p_hand_in_id, v_uid);
  select * into v_act from public.activities a where a.hand_in_id = p_hand_in_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  if exists (select 1 from public.hand_in_pages p
               join public.hand_in_assignments ha on ha.id = p.assignment_id
              where ha.hand_in_id = p_hand_in_id) then
    raise exception 'mastery_lab: students have added pages to this hand-in; archive it instead' using errcode = '23514';
  end if;
  delete from public.hand_in_student_settings s
   using public.hand_in_assignments ha
   where ha.id = s.assignment_id and ha.hand_in_id = p_hand_in_id;
  delete from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.hand_ins h where h.id = p_hand_in_id;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

-- Archive or restore. Archived: hidden from students; their work stays.
create function public.set_hand_in_archived(p_hand_in_id uuid, p_archived boolean)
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
  perform private.lock_own_hand_in(p_hand_in_id, v_uid);
  update public.hand_ins h
     set archived_at = case when p_archived then coalesce(h.archived_at, now()) end, updated_at = now()
   where h.id = p_hand_in_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. A hand-in in a period, and one student's own due time
-- -----------------------------------------------------------------------------

create table public.hand_in_assignments (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null,
  hand_in_id   uuid not null,
  -- The period.
  class_id     uuid not null,
  opens_at     timestamptz not null,
  due_at       timestamptz,
  -- The last time to hand in (late included); null: any time.
  closes_at    timestamptz,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint hand_in_assignments_dates check (due_at is null or due_at > opens_at),
  constraint hand_in_assignments_close check (closes_at is null or (closes_at > opens_at and (due_at is null or closes_at >= due_at))),
  constraint hand_in_assignments_one_per_period unique (hand_in_id, class_id),
  constraint hand_in_assignments_id_class_key unique (id, class_id),
  constraint hand_in_assignments_id_class_teacher_key unique (id, class_id, teacher_id),
  constraint hand_in_assignments_class_fk foreign key (class_id, teacher_id)
    references public.classes (id, teacher_id) on delete restrict,
  constraint hand_in_assignments_item_fk foreign key (hand_in_id, teacher_id)
    references public.hand_ins (id, teacher_id) on delete restrict
);
create index hand_in_assignments_teacher_idx on public.hand_in_assignments (teacher_id);
create index hand_in_assignments_class_idx on public.hand_in_assignments (class_id);

create trigger hand_in_assignments_immutable
  before update on public.hand_in_assignments
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'hand_in_id', 'class_id', 'created_at');

create function private.tg_hand_in_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from (select a.course_id from public.activities a where a.hand_in_id = new.hand_in_id) then
    raise exception 'mastery_lab: a hand-in can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger hand_in_assignments_same_class
  before insert on public.hand_in_assignments
  for each row execute function private.tg_hand_in_assignments_same_class();

-- One student's own due time (later than the period's).
create table public.hand_in_student_settings (
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  due_at         timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (assignment_id, student_id),
  constraint hand_in_student_settings_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.hand_in_assignments (id, class_id, teacher_id) on delete restrict,
  constraint hand_in_student_settings_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index hand_in_student_settings_student_idx on public.hand_in_student_settings (student_id);

create trigger hand_in_student_settings_immutable
  before update on public.hand_in_student_settings
  for each row execute function private.tg_immutable_columns('assignment_id', 'class_id', 'teacher_id', 'student_id');

-- Plain checks shared by assign and update.
create function private.check_hand_in_dates(p_opens_at timestamptz, p_due_at timestamptz, p_closes_at timestamptz)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_opens_at is null then
    raise exception 'mastery_lab: choose when it opens' using errcode = '22023';
  end if;
  if p_due_at is not null and p_due_at <= p_opens_at then
    raise exception 'mastery_lab: the due time has to be after it opens' using errcode = '22023';
  end if;
  if p_closes_at is not null and (p_closes_at <= p_opens_at or (p_due_at is not null and p_closes_at < p_due_at)) then
    raise exception 'mastery_lab: the last time to hand in can''t be before the due time' using errcode = '22023';
  end if;
end;
$$;

-- The student's own due time: theirs if later, else the period's.
create function private.hand_in_due_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select greatest(ha.due_at, coalesce(ss.due_at, ha.due_at))
    from public.hand_in_assignments ha
    left join public.hand_in_student_settings ss on ss.assignment_id = ha.id and ss.student_id = p_student_id
   where ha.id = p_assignment_id;
$$;

-- The last time this student can hand in: the period's, moved later to
-- their own due time when that's later. Null: any time.
create function private.hand_in_close_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case when ha.closes_at is null then null
              else greatest(ha.closes_at, coalesce(ss.due_at, ha.closes_at)) end
    from public.hand_in_assignments ha
    left join public.hand_in_student_settings ss on ss.assignment_id = ha.id and ss.student_id = p_student_id
   where ha.id = p_assignment_id;
$$;

-- Assign a hand-in to one of its class's periods. Returns the period row's id.
create function public.assign_hand_in(p_hand_in_id uuid, p_class_id uuid, p_opens_at timestamptz, p_due_at timestamptz,
                                      p_closes_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_item public.hand_ins;
  v_id   uuid;
begin
  v_item := private.lock_own_hand_in(p_hand_in_id, v_uid);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for share;
  perform private.check_hand_in_dates(p_opens_at, p_due_at, p_closes_at);
  if v_item.archived_at is not null then
    raise exception 'mastery_lab: this hand-in is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id and ha.class_id = p_class_id) then
    raise exception 'mastery_lab: this hand-in is already assigned to that period' using errcode = '23505';
  end if;
  insert into public.hand_in_assignments (teacher_id, hand_in_id, class_id, opens_at, due_at, closes_at)
  values (v_uid, p_hand_in_id, p_class_id, p_opens_at, p_due_at, p_closes_at)
  returning id into v_id;
  return v_id;
end;
$$;

-- Change a period's dates. Students' own due times no later than the new
-- period due are dropped (they'd mean nothing). Versions already handed in
-- keep the on time/late they were given.
create function public.update_hand_in_assignment(p_assignment_id uuid, p_opens_at timestamptz, p_due_at timestamptz,
                                                 p_closes_at timestamptz default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_ha  public.hand_in_assignments;
begin
  select * into v_ha from public.hand_in_assignments ha
   where ha.id = p_assignment_id and ha.teacher_id = v_uid
   for no key update;
  if v_ha.id is null then
    perform private.deny();
  end if;
  perform private.check_hand_in_dates(p_opens_at, p_due_at, p_closes_at);
  if v_ha.archived_at is not null then
    raise exception 'mastery_lab: this period''s hand-in is archived' using errcode = '22023';
  end if;
  update public.hand_in_assignments ha
     set opens_at = p_opens_at, due_at = p_due_at, closes_at = p_closes_at
   where ha.id = v_ha.id;
  update public.hand_in_student_settings s set due_at = null, updated_at = now()
   where s.assignment_id = v_ha.id and s.due_at is not null and (p_due_at is null or s.due_at <= p_due_at);
end;
$$;

-- Archive or restore one period's hand-in.
create function public.set_hand_in_assignment_archived(p_assignment_id uuid, p_archived boolean)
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
  update public.hand_in_assignments ha
     set archived_at = case when p_archived then coalesce(ha.archived_at, now()) end
   where ha.id = p_assignment_id and ha.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- One student's later due time; null puts the period's back.
create function public.set_hand_in_student_due(p_assignment_id uuid, p_student_id uuid, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_ha  public.hand_in_assignments;
begin
  select * into v_ha from public.hand_in_assignments ha
   where ha.id = p_assignment_id and ha.teacher_id = v_uid
   for share;
  if v_ha.id is null
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = v_ha.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if p_due_at is not null then
    if v_ha.due_at is null then
      raise exception 'mastery_lab: give the period a due time first' using errcode = '22023';
    end if;
    if p_due_at <= v_ha.due_at then
      raise exception 'mastery_lab: a student''s own due time must be later than the period''s' using errcode = '22023';
    end if;
    if not exists (select 1 from public.class_enrollments e
                    where e.class_id = v_ha.class_id and e.student_id = p_student_id and e.status = 'active') then
      raise exception 'mastery_lab: the student is not in this period' using errcode = '22023';
    end if;
  end if;
  insert into public.hand_in_student_settings (assignment_id, class_id, teacher_id, student_id, due_at)
  values (v_ha.id, v_ha.class_id, v_uid, p_student_id, p_due_at)
  on conflict (assignment_id, student_id) do update set due_at = excluded.due_at, updated_at = now();
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Pages and versions
-- -----------------------------------------------------------------------------

-- Each time a student hands in. The PDF is stitched by the app after the row
-- exists: until then (or if stitching fails) the teacher sees the pages.
create table public.hand_in_versions (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  version        integer not null check (version between 1 and 100),
  handed_in_at   timestamptz not null default now(),
  -- The student's own due time when they handed in, and whether it was after it.
  due_at         timestamptz,
  late           boolean not null,
  page_count     integer not null check (page_count between 1 and 20),
  pdf_path       text check (pdf_path is null or char_length(pdf_path) <= 300),
  preview_path   text check (preview_path is null or char_length(preview_path) <= 300),
  stitch_status  text not null default 'pending' check (stitch_status in ('pending', 'done', 'failed')),
  stitch_tries   integer not null default 0 check (stitch_tries >= 0),
  stitched_at    timestamptz,
  -- How long stitching took (milliseconds), for the speed target.
  stitch_ms      integer check (stitch_ms is null or stitch_ms >= 0),
  constraint hand_in_versions_one unique (assignment_id, student_id, version),
  constraint hand_in_versions_id_student_key unique (id, student_id),
  constraint hand_in_versions_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.hand_in_assignments (id, class_id, teacher_id) on delete restrict,
  constraint hand_in_versions_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index hand_in_versions_student_idx on public.hand_in_versions (student_id);
create index hand_in_versions_class_idx on public.hand_in_versions (class_id);

create trigger hand_in_versions_immutable
  before update on public.hand_in_versions
  for each row execute function private.tg_immutable_columns(
    'id', 'assignment_id', 'class_id', 'teacher_id', 'student_id', 'version', 'handed_in_at', 'due_at', 'late', 'page_count');

-- A student's pages: their draft (version_id null) and, once handed in, the
-- pages of that version (never changed again).
create table public.hand_in_pages (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null,
  class_id       uuid not null,
  student_id     uuid not null,
  version_id     uuid,
  position       integer not null check (position between 1 and 20),
  rotation       smallint not null default 0 check (rotation in (0, 90, 180, 270)),
  -- 'image': a JPEG made in the browser; 'pdf': one page of a PDF the student chose.
  kind           text not null check (kind in ('image', 'pdf')),
  source         text not null check (source in ('file', 'camera', 'phone')),
  path           text not null check (char_length(path) <= 300),
  thumb_path     text check (thumb_path is null or char_length(thumb_path) <= 300),
  width          integer check (width is null or width between 1 and 20000),
  height         integer check (height is null or height between 1 and 20000),
  -- Measured in the browser (images only).
  sharpness      real,
  brightness     real check (brightness is null or brightness between 0 and 255),
  bytes          integer not null check (bytes between 1 and 15728640),
  created_at     timestamptz not null default now(),
  constraint hand_in_pages_assignment_fk foreign key (assignment_id, class_id)
    references public.hand_in_assignments (id, class_id) on delete restrict,
  constraint hand_in_pages_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict,
  constraint hand_in_pages_version_fk foreign key (version_id, student_id)
    references public.hand_in_versions (id, student_id) on delete restrict
);
create index hand_in_pages_draft_idx on public.hand_in_pages (assignment_id, student_id, position) where version_id is null;
create index hand_in_pages_version_idx on public.hand_in_pages (version_id, position);
create index hand_in_pages_path_idx on public.hand_in_pages (path);

create trigger hand_in_pages_immutable
  before update on public.hand_in_pages
  for each row execute function private.tg_immutable_columns(
    'id', 'assignment_id', 'class_id', 'student_id', 'kind', 'source', 'path', 'thumb_path', 'width', 'height',
    'sharpness', 'brightness', 'bytes', 'created_at');

-- A handed-in page never changes again.
create function private.tg_hand_in_pages_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.version_id is not null then
    raise exception 'mastery_lab: handed-in pages can''t change' using errcode = '23514';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger hand_in_pages_frozen
  before update or delete on public.hand_in_pages
  for each row execute function private.tg_hand_in_pages_frozen();

-- The student's open hand-in for a change: they're active in a live period
-- where it's open, and it isn't past their last time to hand in. Locks the
-- student's work on it (one change at a time).
create function private.lock_my_hand_in(p_assignment_id uuid, p_student_id uuid)
returns public.hand_in_assignments
language plpgsql
set search_path = ''
as $$
declare
  v_ha public.hand_in_assignments;
begin
  select ha.* into v_ha
    from public.hand_in_assignments ha
    join public.classes c on c.id = ha.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p_student_id and e.status = 'active'
    join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
   where ha.id = p_assignment_id and ha.archived_at is null and ha.opens_at <= now();
  if v_ha.id is null then
    perform private.deny();
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || p_assignment_id::text || ':' || p_student_id::text, 0));
  if private.hand_in_close_at(v_ha.id, p_student_id) <= now() then
    raise exception 'mastery_lab: hand-ins for this are closed' using errcode = '55000';
  end if;
  return v_ha;
end;
$$;

-- The folder for a student's draft: "<student>/<period hand-in>/draft/".
create function private.hand_in_draft_folder(p_assignment_id uuid, p_student_id uuid)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_student_id::text || '/' || p_assignment_id::text || '/draft/';
$$;

-- Adds a page the browser has uploaded to the student's draft, at the end.
-- p_page: {"path", "thumb_path", "kind", "source", "width", "height",
-- "sharpness", "brightness", "bytes"}. At most 20 pages. Returns its id.
create function public.add_hand_in_page(p_assignment_id uuid, p_page jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v_ha     public.hand_in_assignments;
  v_folder text;
  v_path   text := p_page ->> 'path';
  v_thumb  text := nullif(p_page ->> 'thumb_path', '');
  v_kind   text := p_page ->> 'kind';
  v_count  integer;
  v_id     uuid;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  v_folder := private.hand_in_draft_folder(v_ha.id, v_uid);
  if v_path is null or v_kind is null or v_kind not in ('image', 'pdf')
     or v_path !~ ('^' || v_folder || '[0-9a-f-]{36}\.' || case v_kind when 'pdf' then 'pdf' else 'jpg' end || '$')
     or (v_thumb is not null and v_thumb !~ ('^' || v_folder || '[0-9a-f-]{36}\.thumb\.jpg$'))
     or coalesce(p_page ->> 'source', '') not in ('file', 'camera', 'phone') then
    raise exception 'mastery_lab: that page didn''t upload properly; add it again' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = v_path)
     or (v_thumb is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = v_thumb)) then
    raise exception 'mastery_lab: that page didn''t upload properly; add it again' using errcode = '22023';
  end if;
  select count(*)::int into v_count from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  if v_count >= 20 then
    raise exception 'mastery_lab: a hand-in can have at most 20 pages' using errcode = '22023';
  end if;
  insert into public.hand_in_pages (assignment_id, class_id, student_id, position, kind, source, path, thumb_path,
                                    width, height, sharpness, brightness, bytes)
  values (v_ha.id, v_ha.class_id, v_uid, v_count + 1, v_kind, p_page ->> 'source', v_path, v_thumb,
          (p_page ->> 'width')::int, (p_page ->> 'height')::int,
          (p_page ->> 'sharpness')::real, (p_page ->> 'brightness')::real, (p_page ->> 'bytes')::int)
  returning id into v_id;
  return v_id;
end;
$$;

-- The draft's order and turns, all at once: p_pages = [{"id", "rotation"}]
-- listing every draft page in its new order.
create function public.arrange_hand_in_pages(p_assignment_id uuid, p_pages jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_ha  public.hand_in_assignments;
  v_ids uuid[];
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  if p_pages is null or jsonb_typeof(p_pages) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_pages) x
                 where coalesce((x ->> 'rotation')::int, -1) not in (0, 90, 180, 270)) then
    raise exception 'mastery_lab: reload the page and try again' using errcode = '22023';
  end if;
  select coalesce(array_agg((x ->> 'id')::uuid order by i), '{}') into v_ids
    from jsonb_array_elements(p_pages) with ordinality as t(x, i);
  if (select array_agg(p.id order by p.id) from public.hand_in_pages p
       where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null)
     is distinct from (select array_agg(u order by u) from unnest(v_ids) u) then
    raise exception 'mastery_lab: your pages changed in another window; reload the page' using errcode = '40001';
  end if;
  update public.hand_in_pages p
     set position = t.i, rotation = (t.x ->> 'rotation')::smallint
    from jsonb_array_elements(p_pages) with ordinality as t(x, i)
   where p.id = (t.x ->> 'id')::uuid;
end;
$$;

-- Removes a draft page. Returns the files nothing else uses any more (the
-- app deletes them).
create function public.remove_hand_in_page(p_page_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('student');
  v_page public.hand_in_pages;
begin
  select * into v_page from public.hand_in_pages p where p.id = p_page_id and p.student_id = v_uid;
  if v_page.id is null then
    perform private.deny();
  end if;
  perform private.lock_my_hand_in(v_page.assignment_id, v_uid);
  if v_page.version_id is not null then
    raise exception 'mastery_lab: handed-in pages can''t change' using errcode = '23514';
  end if;
  delete from public.hand_in_pages p where p.id = v_page.id;
  update public.hand_in_pages p set position = n.rn
    from (select p2.id, row_number() over (order by p2.position) as rn
            from public.hand_in_pages p2
           where p2.assignment_id = v_page.assignment_id and p2.student_id = v_uid and p2.version_id is null) n
   where p.id = n.id and p.position <> n.rn;
  return array(
    select f from unnest(array[v_page.path, v_page.thumb_path]) f
     where f is not null
       and not exists (select 1 from public.hand_in_pages p where p.path = f or p.thumb_path = f));
end;
$$;

-- Hand in the draft: a new version with its pages, on time or late by the
-- student's own due time. Returns {"version_id", "version", "late",
-- "page_count", "handed_in_at"}.
create function public.hand_in_work(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('student');
  v_ha      public.hand_in_assignments;
  v_count   integer;
  v_version integer;
  v_due     timestamptz;
  v_id      uuid;
  v_late    boolean;
  v_preview text;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  select count(*)::int into v_count from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  if v_count = 0 then
    raise exception 'mastery_lab: add a photo of each page first' using errcode = '22023';
  end if;
  select coalesce(max(v.version), 0) + 1 into v_version from public.hand_in_versions v
   where v.assignment_id = v_ha.id and v.student_id = v_uid;
  if v_version > 100 then
    raise exception 'mastery_lab: this has been handed in too many times' using errcode = '22023';
  end if;
  v_due := private.hand_in_due_at(v_ha.id, v_uid);
  v_late := v_due is not null and now() > v_due;
  select coalesce(p.thumb_path, case when p.kind = 'image' then p.path end) into v_preview
    from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null
   order by p.position limit 1;
  insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, due_at, late, page_count, preview_path)
  values (v_ha.id, v_ha.class_id, v_ha.teacher_id, v_uid, v_version, v_due, v_late, v_count, v_preview)
  returning id into v_id;
  update public.hand_in_pages p set version_id = v_id
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  return jsonb_build_object('version_id', v_id, 'version', v_version, 'late', v_late, 'page_count', v_count,
                            'handed_in_at', now());
end;
$$;

-- "Hand in again": a new draft that starts as a copy of the last version's
-- pages (the same files). Only when the draft is empty. Returns how many.
create function public.start_hand_in_again(p_assignment_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_ha  public.hand_in_assignments;
  v_n   integer;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  if exists (select 1 from public.hand_in_pages p
              where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null) then
    return 0;
  end if;
  insert into public.hand_in_pages (assignment_id, class_id, student_id, position, rotation, kind, source, path, thumb_path,
                                    width, height, sharpness, brightness, bytes)
  select p.assignment_id, p.class_id, p.student_id, p.position, p.rotation, p.kind, p.source, p.path, p.thumb_path,
         p.width, p.height, p.sharpness, p.brightness, p.bytes
    from public.hand_in_pages p
   where p.version_id = (select v.id from public.hand_in_versions v
                           where v.assignment_id = v_ha.id and v.student_id = v_uid
                           order by v.version desc limit 1);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- The version, for the stitch step: the student or the period's teacher.
create function private.hand_in_version_for_stitch(p_version_id uuid)
returns public.hand_in_versions
language plpgsql
set search_path = ''
as $$
declare
  v public.hand_in_versions;
begin
  select * into v from public.hand_in_versions x where x.id = p_version_id for no key update;
  if v.id is null or not (v.student_id = (select auth.uid()) or v.teacher_id = (select auth.uid())) then
    perform private.deny();
  end if;
  return v;
end;
$$;

-- The folder a version's PDF goes in: "<student>/<period hand-in>/v<n>/".
create function private.hand_in_version_folder(v public.hand_in_versions)
returns text
language sql
immutable
set search_path = ''
as $$
  select v.student_id::text || '/' || v.assignment_id::text || '/v' || v.version::text || '/';
$$;

-- The stitch step starts: counts a try. Refused once done or after 5 tries.
-- Returns the try's number (the PDF's file is "handin-<try>.pdf").
create function public.begin_hand_in_stitch(p_version_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.hand_in_versions;
begin
  perform private.require_user();
  v := private.hand_in_version_for_stitch(p_version_id);
  if v.stitch_status = 'done' or v.stitch_tries >= 5 then
    return null;
  end if;
  update public.hand_in_versions x set stitch_tries = x.stitch_tries + 1 where x.id = v.id;
  return v.stitch_tries + 1;
end;
$$;

-- The stitched PDF is in place (p_ok) or this try failed.
create function public.finish_hand_in_stitch(p_version_id uuid, p_ok boolean, p_pdf_path text, p_ms integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.hand_in_versions;
begin
  perform private.require_user();
  v := private.hand_in_version_for_stitch(p_version_id);
  if v.stitch_status = 'done' then
    return;
  end if;
  if p_ok then
    if p_pdf_path is null or p_pdf_path !~ ('^' || private.hand_in_version_folder(v) || 'handin-[0-9]+\.pdf$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = p_pdf_path) then
      raise exception 'mastery_lab: the PDF isn''t there' using errcode = '22023';
    end if;
    update public.hand_in_versions x
       set stitch_status = 'done', pdf_path = p_pdf_path, stitched_at = now(), stitch_ms = greatest(p_ms, 0)
     where x.id = v.id;
  else
    update public.hand_in_versions x set stitch_status = 'failed' where x.id = v.id;
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. The private bucket hand-ins
-- -----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hand-ins', 'hand-ins', false, 15728640,
        array['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'application/pdf'])
on conflict (id) do nothing;

-- The period hand-in id in a path's second part, or null when it isn't one.
create function private.hand_in_path_assignment(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case when split_part(p_name, '/', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 2)::uuid end;
$$;

-- Upload: a student's own draft page for a hand-in they have open
-- ("<me>/<period hand-in>/draft/<uuid>.jpg|.pdf|.thumb.jpg"), or a
-- version's PDF by the student or the period's teacher
-- ("<student>/<period hand-in>/v<n>/handin-<try>.pdf") while it isn't done.
create function private.can_upload_hand_in(p_name text)
returns boolean
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_parts text[] := string_to_array(p_name, '/');
  v_aid   uuid := private.hand_in_path_assignment(p_name);
  v_close timestamptz;
begin
  if v_uid is null or v_aid is null or cardinality(v_parts) <> 4 then
    return false;
  end if;
  if v_parts[3] = 'draft' then
    if v_parts[1] <> v_uid::text
       or v_parts[4] !~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.thumb\.jpg)$' then
      return false;
    end if;
    if not exists (
      select 1 from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ha.id = v_aid and ha.archived_at is null and ha.opens_at <= now()) then
      return false;
    end if;
    v_close := private.hand_in_close_at(v_aid, v_uid);
    return v_close is null or now() < v_close;
  end if;
  if v_parts[3] ~ '^v[0-9]{1,3}$' and v_parts[4] ~ '^handin-[0-9]+\.pdf$' then
    return exists (
      select 1 from public.hand_in_versions v
       where v.assignment_id = v_aid and v.student_id::text = v_parts[1]
         and v.version = substr(v_parts[3], 2)::int and v.stitch_status <> 'done'
         and (v.student_id = v_uid or v.teacher_id = v_uid));
  end if;
  return false;
end;
$$;

-- Read (and make a signed link): the student whose folder it is, or the
-- period's teacher.
create function private.can_read_hand_in(p_name text)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select (select auth.uid()) is not null and (
    split_part(p_name, '/', 1) = (select auth.uid())::text
    or exists (select 1 from public.hand_in_assignments ha
                where ha.id = private.hand_in_path_assignment(p_name) and ha.teacher_id = (select auth.uid())));
$$;

-- Delete: only the student's own draft files that no page uses any more.
create function private.can_remove_hand_in_file(p_name text)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select (select auth.uid()) is not null
     and split_part(p_name, '/', 1) = (select auth.uid())::text
     and split_part(p_name, '/', 3) = 'draft'
     and not exists (select 1 from public.hand_in_pages p where p.path = p_name or p.thumb_path = p_name);
$$;

create policy hand_ins_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'hand-ins' and private.can_upload_hand_in(name));
create policy hand_ins_read on storage.objects for select to authenticated
  using (bucket_id = 'hand-ins' and private.can_read_hand_in(name));
create policy hand_ins_remove on storage.objects for delete to authenticated
  using (bucket_id = 'hand-ins' and private.can_remove_hand_in_file(name));


-- -----------------------------------------------------------------------------
-- 5. Read rules, the student view, the teacher's cells, Needs attention
-- -----------------------------------------------------------------------------

-- A student in an active, live period where this hand-in is open. Priced as
-- slow, like every check row security asks, so rows are found by id first.
create function private.can_see_hand_in(p_hand_in_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select exists (
    select 1
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
     where ha.hand_in_id = p_hand_in_id and ha.archived_at is null and ha.opens_at <= now()
  );
$$;

alter table public.hand_ins enable row level security;
alter table public.hand_in_assignments enable row level security;
alter table public.hand_in_student_settings enable row level security;
alter table public.hand_in_pages enable row level security;
alter table public.hand_in_versions enable row level security;

create policy hand_ins_select on public.hand_ins
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_see_hand_in(id));

create policy hand_in_assignments_select on public.hand_in_assignments
  for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or (archived_at is null and opens_at <= now() and private.is_active_student(class_id)
        and private.can_see_hand_in(hand_in_id))
  );

create policy hand_in_student_settings_select on public.hand_in_student_settings
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy hand_in_pages_select on public.hand_in_pages
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy hand_in_versions_select on public.hand_in_versions
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- The student's open hand-ins in their active periods, with their own due
-- time and last time to hand in, and their latest version.
-- status: not_started · draft (pages, not handed in) · handed_in.
create view public.my_hand_ins
with (security_invoker = true) as
select
  ha.id as hand_in_assignment_id,
  ha.class_id,
  c.course_id,
  act.id as activity_id,
  act.unit_id,
  act.position as activity_position,
  h.id as hand_in_id,
  h.title,
  h.instructions,
  h.points,
  h.rubric,
  coalesce(h.photo_sharpness, co.photo_sharpness) as photo_sharpness,
  ha.opens_at,
  ha.due_at as class_due_at,
  private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
  private.hand_in_close_at(ha.id, ce.student_id) as close_at,
  lv.id as version_id,
  lv.version,
  lv.handed_in_at,
  lv.late,
  lv.page_count,
  (select count(*)::int from public.hand_in_pages p
    where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) as draft_pages,
  case when lv.id is not null then 'handed_in'
       when exists (select 1 from public.hand_in_pages p
                     where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) then 'draft'
       else 'not_started' end as status
from public.hand_in_assignments ha
join public.classes c on c.id = ha.class_id and c.archived_at is null
join public.courses co on co.id = c.course_id
join public.class_enrollments ce
  on ce.class_id = ha.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
join public.activities act on act.hand_in_id = h.id
left join lateral (
  select v.* from public.hand_in_versions v
   where v.assignment_id = ha.id and v.student_id = ce.student_id
   order by v.version desc limit 1) lv on true
where ha.archived_at is null and ha.opens_at <= now();

-- One row per student per period hand-in, this school year, for Results and
-- Needs attention (the teacher's own rows through row security).
-- status: handed_in · late (handed in after their due time) · missing (past
-- due, nothing handed in) · not_yet.
create view public.hand_in_cells
with (security_invoker = true) as
select
  ha.id as hand_in_assignment_id,
  ha.hand_in_id,
  ha.class_id,
  c.course_id,
  ha.teacher_id,
  ce.student_id,
  act.id as activity_id,
  ce.status as enrollment_status,
  (ha.archived_at is null and h.archived_at is null and c.archived_at is null) as live,
  private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
  lv.id as version_id,
  lv.version,
  lv.handed_in_at,
  lv.late,
  lv.page_count,
  lv.stitch_status,
  case when lv.id is not null then case when lv.late then 'late' else 'handed_in' end
       when private.hand_in_due_at(ha.id, ce.student_id) < now() then 'missing'
       else 'not_yet' end as status
from public.hand_in_assignments ha
join public.classes c on c.id = ha.class_id
join public.courses co on co.id = c.course_id
join public.hand_ins h on h.id = ha.hand_in_id
join public.activities act on act.hand_in_id = h.id
join public.class_enrollments ce on ce.class_id = ha.class_id
left join lateral (
  select v.* from public.hand_in_versions v
   where v.assignment_id = ha.id and v.student_id = ce.student_id
   order by v.version desc limit 1) lv on true
where co.school_year = private.current_school_year()
  and ha.opens_at <= now();

-- Needs attention: a missing hand-in (and a late one, as labs), with Mark as
-- helped. student_missing_work gains hand_in_assignment_id at the end.
alter table public.attention_dismissals
  add column hand_in_assignment_id uuid references public.hand_in_assignments (id) on delete restrict;
alter table public.attention_dismissals drop constraint attention_dismissals_target;
alter table public.attention_dismissals add constraint attention_dismissals_target check (
  (kind = 'missing' and class_id is null
     and num_nonnulls(assignment_id, lab_assignment_id, assessment_assignment_id, hand_in_assignment_id) = 1)
  or (kind = 'inactive' and class_id is not null and assignment_id is null and lab_assignment_id is null
      and assessment_assignment_id is null and hand_in_assignment_id is null)
);
create index attention_dismissals_missing_hand_in_idx
  on public.attention_dismissals (teacher_id, student_id, hand_in_assignment_id, dismissed_at)
  where kind = 'missing' and hand_in_assignment_id is not null;

create or replace view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
       'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id,
       (g.status = 'late') as late, null::uuid as assessment_assignment_id, false as paused,
       null::uuid as hand_in_assignment_id
from public.gradebook_cells g
where g.status in ('missing', 'late')
  and g.live
  and g.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = g.teacher_id and d.student_id = g.student_id
      and d.assignment_id = g.assignment_id
      and d.dismissed_at > case when g.status = 'late'
                                then greatest(g.effective_due_at, coalesce(g.last_activity_at, g.effective_due_at))
                                else g.effective_due_at end)
union all
select null::uuid, l.class_id, l.course_id, l.teacher_id, l.student_id, null::uuid, l.effective_due_at,
       'lab'::text, l.lab_assignment_id, l.activity_id,
       (l.status = 'late'), null::uuid, false, null::uuid
from public.lab_gradebook_cells l
where l.status in ('missing', 'late')
  and l.live
  and l.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = l.teacher_id and d.student_id = l.student_id
      and d.lab_assignment_id = l.lab_assignment_id
      and d.dismissed_at > case when l.status = 'late'
                                then greatest(l.effective_due_at, coalesce(l.last_handed_in_at, l.effective_due_at))
                                else l.effective_due_at end)
union all
select null::uuid, x.class_id, x.course_id, x.teacher_id, x.student_id, null::uuid, x.effective_close_at,
       'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id, false, null::uuid
from public.test_gradebook_cells x
where x.status = 'missing'
  and x.live
  and x.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = x.teacher_id and d.student_id = x.student_id
      and d.assessment_assignment_id = x.assessment_assignment_id
      and d.dismissed_at > x.effective_close_at)
union all
select null::uuid, x.class_id, x.course_id, x.teacher_id, x.student_id, null::uuid, x.effective_close_at,
       'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id, true, null::uuid
from public.test_gradebook_cells x
where x.status = 'in_progress'
  and x.paused_at is not null
  and now() >= x.effective_close_at
  and x.live
  and x.enrollment_status = 'active'
union all
select null::uuid, h.class_id, h.course_id, h.teacher_id, h.student_id, null::uuid, h.effective_due_at,
       'handin'::text, null::uuid, h.activity_id, (h.status = 'late'), null::uuid, false, h.hand_in_assignment_id
from public.hand_in_cells h
where h.status in ('missing', 'late')
  and h.live
  and h.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = h.teacher_id and d.student_id = h.student_id
      and d.hand_in_assignment_id = h.hand_in_assignment_id
      and d.dismissed_at > case when h.status = 'late'
                                then greatest(h.effective_due_at, h.handed_in_at)
                                else h.effective_due_at end);

-- Mark as helped for a missing (or late) hand-in.
create function public.dismiss_hand_in_attention(p_student_id uuid, p_hand_in_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (
    select 1 from public.hand_in_assignments ha
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = p_student_id
     where ha.id = p_hand_in_assignment_id and ha.teacher_id = v_uid) then
    perform private.deny();
  end if;
  insert into public.attention_dismissals (teacher_id, student_id, kind, hand_in_assignment_id)
  values (v_uid, p_student_id, 'missing', p_hand_in_assignment_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Student Home ("Hide") and the calendar feed
-- -----------------------------------------------------------------------------

alter table public.student_hidden_items drop constraint student_hidden_items_item_kind_check;
alter table public.student_hidden_items add constraint student_hidden_items_item_kind_check
  check (item_kind in ('practice', 'lab', 'video', 'handin'));

create or replace function private.my_item_due_at(p_kind text, p_item_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case p_kind
    when 'practice' then (
      select greatest(a.due_at, coalesce(sd.due_at, a.due_at))
        from public.assignments a
        join public.classes c on c.id = a.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = a.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = p_student_id
       where a.id = p_item_id and a.archived_at is null and a.opens_at <= now())
    when 'lab' then (
      select greatest(la.due_at, coalesce(sd.due_at, la.due_at))
        from public.lab_assignments la
        join public.classes c on c.id = la.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = la.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = p_student_id
       where la.id = p_item_id and la.archived_at is null and la.opens_at <= now())
    when 'video' then (
      select greatest(va.due_at, coalesce(ss.due_at, va.due_at))
        from public.video_assignments va
        join public.classes c on c.id = va.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = va.class_id and ce.student_id = p_student_id and ce.status = 'active'
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = p_student_id
       where va.id = p_item_id and va.archived_at is null and va.opens_at <= now())
    when 'handin' then (
      select private.hand_in_due_at(ha.id, p_student_id)
        from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments ce on ce.class_id = ha.class_id and ce.student_id = p_student_id and ce.status = 'active'
       where ha.id = p_item_id and ha.archived_at is null and ha.opens_at <= now())
  end;
$$;

create or replace function public.hide_past_due_items(p_kind text, p_item_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_n   integer;
begin
  if p_kind is null or p_kind not in ('practice', 'lab', 'video', 'handin') then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  if p_item_ids is null or cardinality(p_item_ids) > 200 then
    raise exception 'mastery_lab: at most 200 items at once' using errcode = '22023';
  end if;
  insert into public.student_hidden_items (student_id, item_kind, item_id)
  select v_uid, p_kind, i.id
    from (select distinct unnest(p_item_ids) as id) i
   where private.my_item_due_at(p_kind, i.id, v_uid) < now()
  on conflict (student_id, item_kind, item_id) do nothing;
  select count(*) into v_n from public.student_hidden_items h
   where h.student_id = v_uid and h.item_kind = p_kind and h.item_id = any (p_item_ids);
  return v_n;
end;
$$;

-- As in 20270105120000, plus hand-ins with a due time.
create or replace function public.calendar_feed(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_feed public.calendar_feeds;
  v_from timestamptz := now() - interval '14 days';
  v_to   timestamptz := now() + interval '60 days';
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    return null;
  end if;
  select * into v_feed from public.calendar_feeds f
   where f.token_hash = private.calendar_token_hash(p_token) and f.revoked_at is null;
  if v_feed.student_id is null then
    return null;
  end if;
  if v_feed.last_fetched_at is null or v_feed.last_fetched_at < now() - interval '5 minutes' then
    update public.calendar_feeds f set last_fetched_at = now() where f.student_id = v_feed.student_id;
  end if;

  return jsonb_build_object('generated_at', now(), 'events', coalesce((
    select jsonb_agg(e order by e->>'starts_at', e->>'id') from (
      -- Quizzes and tests: the student's own window and extra time.
      select jsonb_build_object(
               'kind', t.kind, 'id', aa.id, 'title', t.title, 'class', co.name, 'period', c.section,
               'starts_at', private.test_student_opens_at(aa.id, ce.student_id),
               'ends_at', nullif(private.test_student_close_at(aa.id, ce.student_id), 'infinity'::timestamptz)) as e
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and private.test_student_opens_at(aa.id, ce.student_id) between v_from and v_to
      union all
      -- Practice with a due time, once it has opened.
      select jsonb_build_object(
               'kind', 'practice', 'id', a.id, 'title', r.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(a.due_at, coalesce(sd.due_at, a.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.assignments a on a.class_id = c.id and a.archived_at is null and a.opens_at <= now()
        join public.reviews r on r.id = a.review_id
        left join public.assignment_student_deadlines sd on sd.assignment_id = a.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(a.due_at, coalesce(sd.due_at, a.due_at)) between v_from and v_to
      union all
      -- Labs with a due time, once opened (the app names the lab from lab_id).
      select jsonb_build_object(
               'kind', 'lab', 'id', la.id, 'title', null, 'lab_id', la.lab_id, 'class', co.name, 'period', c.section,
               'starts_at', greatest(la.due_at, coalesce(sd.due_at, la.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.lab_assignments la on la.class_id = c.id and la.archived_at is null and la.opens_at <= now()
        join public.activities act on act.id = la.activity_id and act.archived_at is null
        left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(la.due_at, coalesce(sd.due_at, la.due_at)) between v_from and v_to
      union all
      -- Videos with a due time, once opened.
      select jsonb_build_object(
               'kind', 'video', 'id', va.id, 'title', v.title, 'class', co.name, 'period', c.section,
               'starts_at', greatest(va.due_at, coalesce(ss.due_at, va.due_at)), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.video_assignments va on va.class_id = c.id and va.archived_at is null and va.opens_at <= now()
        join public.videos v on v.id = va.video_id and v.archived_at is null
        left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and greatest(va.due_at, coalesce(ss.due_at, va.due_at)) between v_from and v_to
      union all
      -- Hand-ins with a due time, once opened.
      select jsonb_build_object(
               'kind', 'handin', 'id', ha.id, 'title', h.title, 'class', co.name, 'period', c.section,
               'starts_at', private.hand_in_due_at(ha.id, ce.student_id), 'ends_at', null)
        from public.class_enrollments ce
        join public.classes c on c.id = ce.class_id and c.archived_at is null
        join public.courses co on co.id = c.course_id
        join public.hand_in_assignments ha on ha.class_id = c.id and ha.archived_at is null and ha.opens_at <= now()
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ce.student_id = v_feed.student_id and ce.status = 'active'
         and private.hand_in_due_at(ha.id, ce.student_id) between v_from and v_to
    ) x), '[]'::jsonb));
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Copy (for "copy to next school year", when it's built)
-- -----------------------------------------------------------------------------

-- A copy of a hand-in (title, instructions, points, rubric, sharpness
-- setting; never its periods, dates or students' pages and versions) in a
-- class and unit of the same teacher, at the end of that unit or at
-- p_position. Returns the new hand-in's id.
create function private.copy_hand_in(p_hand_in_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item  public.hand_ins;
  v_id    uuid;
  v_count integer;
begin
  select * into v_item from public.hand_ins h where h.id = p_hand_in_id;
  if v_item.id is null or not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_item.teacher_id) then
    perform private.deny();
  end if;
  insert into public.hand_ins (teacher_id, title, instructions, points, rubric, photo_sharpness)
  values (v_item.teacher_id, left(coalesce(p_title, v_item.title), 200), v_item.instructions, v_item.points,
          v_item.rubric, v_item.photo_sharpness)
  returning id into v_id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_item.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.hand_ins, public.hand_in_assignments, public.hand_in_student_settings,
              public.hand_in_pages, public.hand_in_versions
  from anon, authenticated, service_role;
grant select on public.hand_ins, public.hand_in_assignments, public.hand_in_student_settings,
                public.hand_in_pages, public.hand_in_versions
  to authenticated;
revoke all on public.my_hand_ins, public.hand_in_cells from anon, authenticated, service_role;
grant select on public.my_hand_ins, public.hand_in_cells to authenticated;

revoke all on function
  private.lock_own_hand_in(uuid, uuid),
  private.clean_rubric(jsonb),
  private.tg_hand_in_assignments_same_class(),
  private.check_hand_in_dates(timestamptz, timestamptz, timestamptz),
  private.hand_in_due_at(uuid, uuid),
  private.hand_in_close_at(uuid, uuid),
  private.tg_hand_in_pages_frozen(),
  private.lock_my_hand_in(uuid, uuid),
  private.hand_in_draft_folder(uuid, uuid),
  private.hand_in_version_for_stitch(uuid),
  private.hand_in_version_folder(public.hand_in_versions),
  private.hand_in_path_assignment(text),
  private.can_upload_hand_in(text),
  private.can_read_hand_in(text),
  private.can_remove_hand_in_file(text),
  private.can_see_hand_in(uuid),
  private.copy_hand_in(uuid, uuid, uuid, text, integer),
  public.new_hand_in(uuid, uuid, integer, text),
  public.save_hand_in(uuid, jsonb),
  public.save_photo_sharpness(uuid, text),
  public.remove_hand_in(uuid),
  public.set_hand_in_archived(uuid, boolean),
  public.assign_hand_in(uuid, uuid, timestamptz, timestamptz, timestamptz),
  public.update_hand_in_assignment(uuid, timestamptz, timestamptz, timestamptz),
  public.set_hand_in_assignment_archived(uuid, boolean),
  public.set_hand_in_student_due(uuid, uuid, timestamptz),
  public.add_hand_in_page(uuid, jsonb),
  public.arrange_hand_in_pages(uuid, jsonb),
  public.remove_hand_in_page(uuid),
  public.hand_in_work(uuid),
  public.start_hand_in_again(uuid),
  public.begin_hand_in_stitch(uuid),
  public.finish_hand_in_stitch(uuid, boolean, text, integer),
  public.dismiss_hand_in_attention(uuid, uuid)
from public, anon, authenticated, service_role;

-- Row security and storage helpers (called by the policies, as the signed-in user).
grant execute on function
  private.can_see_hand_in(uuid),
  private.can_upload_hand_in(text),
  private.can_read_hand_in(text),
  private.can_remove_hand_in_file(text),
  private.hand_in_due_at(uuid, uuid),
  private.hand_in_close_at(uuid, uuid)
to authenticated;
grant execute on function
  public.new_hand_in(uuid, uuid, integer, text),
  public.save_hand_in(uuid, jsonb),
  public.save_photo_sharpness(uuid, text),
  public.remove_hand_in(uuid),
  public.set_hand_in_archived(uuid, boolean),
  public.assign_hand_in(uuid, uuid, timestamptz, timestamptz, timestamptz),
  public.update_hand_in_assignment(uuid, timestamptz, timestamptz, timestamptz),
  public.set_hand_in_assignment_archived(uuid, boolean),
  public.set_hand_in_student_due(uuid, uuid, timestamptz),
  public.add_hand_in_page(uuid, jsonb),
  public.arrange_hand_in_pages(uuid, jsonb),
  public.remove_hand_in_page(uuid),
  public.hand_in_work(uuid),
  public.start_hand_in_again(uuid),
  public.begin_hand_in_stitch(uuid),
  public.finish_hand_in_stitch(uuid, boolean, text, integer),
  public.dismiss_hand_in_attention(uuid, uuid)
to authenticated;
