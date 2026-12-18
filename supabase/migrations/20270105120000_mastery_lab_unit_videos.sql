-- =============================================================================
-- Unit videos, step 1: video items with links, no questions yet
-- (docs/unit-videos-design.md; queue batch V1).
--
-- On screen a `courses` row is a "class", a `classes` row is a "period".
--
-- What this migration does:
--   1. public.videos: a linked video (YouTube, Vimeo, a direct .mp4/.webm
--      file, or Google Drive), its title, optional trim, the teacher's note
--      and the player settings (skipping ahead, fastest speed, captions).
--   2. public.activities: a new kind, 'video', with video_id. RPCs
--      new_video, save_video_settings, replace_video_link,
--      set_video_duration, remove_video, set_video_archived,
--      duplicate_video (and private.copy_video, for a later "copy to next
--      school year").
--   3. public.video_assignments: a video in one period (opens, optional
--      due). public.video_student_settings: one student's own due time.
--      RPCs assign_video, update_video_assignment,
--      set_video_assignment_archived, set_video_student_due.
--   4. public.video_progress: where a student is, the furthest point they
--      reached by watching, and how often each 5-second part was watched.
--      RPC save_video_progress (students only); mark_video_watched for
--      Google Drive videos, which can't be followed ("I've watched it").
--   5. Read rules, and the student view my_video_assignments.
--   6. Student Home ("Hide" past-due items) and the calendar feed learn
--      about videos.
--
-- Ungraded for now: nothing here reaches Grades, and nothing writes skill
-- status. Additive only: no existing row changes; replaced functions keep
-- their signatures. The database can go live before the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Videos
-- -----------------------------------------------------------------------------

create table public.videos (
  id                uuid primary key default gen_random_uuid(),
  teacher_id        uuid not null,
  title             text not null check (char_length(btrim(title)) between 1 and 200),
  -- Where it plays from. 'drive' plays as a plain embed (no tracking).
  source            text not null check (source in ('youtube', 'vimeo', 'file', 'drive')),
  -- The link as STEMwise rebuilt it (https only).
  url               text not null check (url ~ '^https://[^\s]+$' and char_length(url) <= 2000),
  -- The provider's id: YouTube video id, Vimeo "id" or "id:hash", Drive file id; null for files.
  provider_id       text,
  thumbnail_url     text check (thumbnail_url is null or (thumbnail_url ~ '^https://[^\s]+$' and char_length(thumbnail_url) <= 2000)),
  -- Whole seconds; null until known (YouTube's comes from the player).
  duration_seconds  integer check (duration_seconds is null or duration_seconds between 1 and 86400),
  -- "Play only part of it": both optional.
  start_seconds     integer check (start_seconds is null or start_seconds >= 0),
  end_seconds       integer check (end_seconds is null or end_seconds >= 1),
  note              text check (note is null or char_length(note) <= 5000),
  -- Skipping ahead: 'watched' = only to parts already watched; 'free'.
  skip_mode         text not null default 'watched' check (skip_mode in ('watched', 'free')),
  max_speed         numeric(3,2) not null default 2 check (max_speed in (1, 1.25, 1.5, 1.75, 2)),
  captions_on       boolean not null default true,
  archived_at       timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint videos_id_teacher_key unique (id, teacher_id),
  constraint videos_trim check (start_seconds is null or end_seconds is null or end_seconds > start_seconds),
  constraint videos_provider_id check (case source
    when 'youtube' then provider_id ~ '^[A-Za-z0-9_-]{11}$'
    when 'vimeo' then provider_id ~ '^[0-9]{1,12}(:[0-9A-Za-z]{4,40})?$'
    when 'drive' then provider_id ~ '^[A-Za-z0-9_-]{10,100}$'
    else provider_id is null and url ~* '^https://[^\s?#]+\.(mp4|webm)([?#][^\s]*)?$'
  end),
  constraint videos_teacher_fk foreign key (teacher_id) references public.profiles (id) on delete restrict
);
create index videos_teacher_idx on public.videos (teacher_id);

create trigger videos_immutable
  before update on public.videos
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('practice', 'lab', 'test', 'video'));
alter table public.activities
  add column video_id uuid unique references public.videos (id) on delete restrict;
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'video_id', 'created_at');

-- The caller's video, locked for a change (or deny).
create function private.lock_own_video(p_video_id uuid, p_teacher_id uuid)
returns public.videos
language plpgsql
set search_path = ''
as $$
declare
  v_video public.videos;
begin
  select * into v_video from public.videos v
   where v.id = p_video_id and v.teacher_id = p_teacher_id
   for no key update;
  if v_video.id is null then
    perform private.deny();
  end if;
  return v_video;
end;
$$;

-- Checks a link's parts the way the table does, with a plain message.
create function private.check_video_link(p_source text, p_url text, p_provider_id text, p_thumbnail_url text, p_duration integer)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_source is null or p_source not in ('youtube', 'vimeo', 'file', 'drive')
     or p_url is null or p_url !~ '^https://[^\s]+$' or char_length(p_url) > 2000
     or (p_thumbnail_url is not null and (p_thumbnail_url !~ '^https://[^\s]+$' or char_length(p_thumbnail_url) > 2000))
     or (p_duration is not null and p_duration not between 1 and 86400)
     or not coalesce(case p_source
          when 'youtube' then p_provider_id ~ '^[A-Za-z0-9_-]{11}$'
          when 'vimeo' then p_provider_id ~ '^[0-9]{1,12}(:[0-9A-Za-z]{4,40})?$'
          when 'drive' then p_provider_id ~ '^[A-Za-z0-9_-]{10,100}$'
          else p_provider_id is null and p_url ~* '^https://[^\s?#]+\.(mp4|webm)([?#][^\s]*)?$'
        end, false) then
    raise exception 'mastery_lab: that video link can''t be used' using errcode = '22023';
  end if;
end;
$$;

-- Adds a video to a unit (null = No unit): at p_position (1-based), or at
-- the end when that's null. Returns the video's id.
create function public.new_video(
  p_course_id uuid,
  p_unit_id uuid,
  p_position integer,
  p_source text,
  p_url text,
  p_provider_id text,
  p_title text,
  p_thumbnail_url text,
  p_duration integer,
  p_start integer,
  p_end integer
)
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
  perform private.check_video_link(p_source, p_url, p_provider_id, p_thumbnail_url, p_duration);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give the video a title' using errcode = '22023';
  end if;
  if (p_start is not null and p_start < 0) or (p_end is not null and p_end < 1)
     or (p_start is not null and p_end is not null and p_end <= p_start)
     or (p_duration is not null and (coalesce(p_start, 0) >= p_duration or coalesce(p_end, 0) > p_duration)) then
    raise exception 'mastery_lab: the end has to come after the start, inside the video' using errcode = '22023';
  end if;

  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds, start_seconds, end_seconds)
  values (v_uid, btrim(p_title), p_source, p_url, p_provider_id, p_thumbnail_url, p_duration, p_start, p_end)
  returning id into v_id;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- Any of the video's settings, saved as the teacher edits (only the keys
-- given): title, note ('' = none), start_seconds, end_seconds (null = from
-- the start / to the end), skip_mode, max_speed, captions_on.
create function public.save_video_settings(p_video_id uuid, p_settings jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_key   text;
  v_start integer;
  v_end   integer;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key in select jsonb_object_keys(p_settings) loop
    if v_key not in ('title', 'note', 'start_seconds', 'end_seconds', 'skip_mode', 'max_speed', 'captions_on') then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
  end loop;

  begin
    if p_settings ? 'title' then
      if jsonb_typeof(p_settings->'title') <> 'string' or char_length(btrim(p_settings->>'title')) not between 1 and 200 then
        raise exception 'mastery_lab: give the video a title' using errcode = '22023';
      end if;
      v_video.title := btrim(p_settings->>'title');
    end if;
    if p_settings ? 'note' then
      v_video.note := nullif(btrim(coalesce(p_settings->>'note', '')), '');
      if char_length(coalesce(v_video.note, '')) > 5000 then
        raise exception 'mastery_lab: the note can be at most 5000 characters' using errcode = '22023';
      end if;
    end if;
    if p_settings ? 'start_seconds' then
      v_video.start_seconds := nullif((p_settings->>'start_seconds')::integer, 0);
    end if;
    if p_settings ? 'end_seconds' then
      v_video.end_seconds := (p_settings->>'end_seconds')::integer;
    end if;
    if p_settings ? 'skip_mode' then
      if coalesce(p_settings->>'skip_mode', '') not in ('watched', 'free') then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      v_video.skip_mode := p_settings->>'skip_mode';
    end if;
    if p_settings ? 'max_speed' then
      if coalesce((p_settings->>'max_speed')::numeric, 0) not in (1, 1.25, 1.5, 1.75, 2) then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      v_video.max_speed := (p_settings->>'max_speed')::numeric;
    end if;
    if p_settings ? 'captions_on' then
      if jsonb_typeof(p_settings->'captions_on') <> 'boolean' then
        raise exception 'mastery_lab: invalid settings' using errcode = '22023';
      end if;
      v_video.captions_on := (p_settings->>'captions_on')::boolean;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end;

  v_start := v_video.start_seconds;
  v_end := v_video.end_seconds;
  if (v_start is not null and v_start < 0) or (v_end is not null and v_end < 1)
     or (v_start is not null and v_end is not null and v_end <= v_start)
     or (v_video.duration_seconds is not null
         and (coalesce(v_start, 0) >= v_video.duration_seconds or coalesce(v_end, 0) > v_video.duration_seconds)) then
    raise exception 'mastery_lab: the end has to come after the start, inside the video' using errcode = '22023';
  end if;

  update public.videos v
     set title = v_video.title, note = v_video.note, start_seconds = v_start, end_seconds = v_end,
         skip_mode = v_video.skip_mode, max_speed = v_video.max_speed, captions_on = v_video.captions_on,
         updated_at = now()
   where v.id = v_video.id;
end;
$$;

-- "Replace the video": a new link for the same item. The trim is cleared
-- (it belonged to the old video); the title, settings, periods and students'
-- progress stay.
create function public.replace_video_link(
  p_video_id uuid,
  p_source text,
  p_url text,
  p_provider_id text,
  p_thumbnail_url text,
  p_duration integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_video(p_video_id, v_uid);
  perform private.check_video_link(p_source, p_url, p_provider_id, p_thumbnail_url, p_duration);
  update public.videos v
     set source = p_source, url = p_url, provider_id = p_provider_id, thumbnail_url = p_thumbnail_url,
         duration_seconds = p_duration, start_seconds = null, end_seconds = null, updated_at = now()
   where v.id = p_video_id;
end;
$$;

-- The length, as the teacher's player reports it (YouTube doesn't say
-- before it plays). A trim that no longer fits is cleared.
create function public.set_video_duration(p_video_id uuid, p_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if p_seconds is null or p_seconds not between 1 and 86400 then
    raise exception 'mastery_lab: invalid length' using errcode = '22023';
  end if;
  if v_video.duration_seconds is not distinct from p_seconds then
    return;
  end if;
  update public.videos v
     set duration_seconds = p_seconds,
         start_seconds = case when v.start_seconds < p_seconds then v.start_seconds end,
         end_seconds = case when v.end_seconds <= p_seconds and coalesce(v.start_seconds, 0) < p_seconds then v.end_seconds end
   where v.id = p_video_id;
end;
$$;

-- Removes a video nobody has watched, with its period rows. After that, it
-- can only be archived.
create function public.remove_video(p_video_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  perform private.lock_own_video(p_video_id, v_uid);
  select * into v_act from public.activities a where a.video_id = p_video_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  if exists (select 1 from public.video_progress p
               join public.video_assignments va on va.id = p.assignment_id
              where va.video_id = p_video_id) then
    raise exception 'mastery_lab: students have started this video; archive it instead' using errcode = '23514';
  end if;
  delete from public.video_student_settings s
   using public.video_assignments va
   where va.id = s.assignment_id and va.video_id = p_video_id;
  delete from public.video_assignments va where va.video_id = p_video_id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.videos v where v.id = p_video_id;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

-- Archive or restore. Archived: hidden from students; their progress stays.
create function public.set_video_archived(p_video_id uuid, p_archived boolean)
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
  perform private.lock_own_video(p_video_id, v_uid);
  update public.videos v
     set archived_at = case when p_archived then coalesce(v.archived_at, now()) end
   where v.id = p_video_id;
end;
$$;

-- A copy of a video (its link, title, trim, note and settings; never its
-- periods, dates or students' progress) in a class and unit of the same
-- teacher, at the end of that unit or at p_position. Used by
-- duplicate_video and, when it's built, by "copy to next school year".
create function private.copy_video(p_video_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_src   public.videos;
  v_id    uuid;
  v_count integer;
begin
  select * into v_src from public.videos v where v.id = p_video_id;
  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds,
                             start_seconds, end_seconds, note, skip_mode, max_speed, captions_on)
  values (v_src.teacher_id, left(coalesce(p_title, v_src.title), 200), v_src.source, v_src.url, v_src.provider_id,
          v_src.thumbnail_url, v_src.duration_seconds, v_src.start_seconds, v_src.end_seconds, v_src.note,
          v_src.skip_mode, v_src.max_speed, v_src.captions_on)
  returning id into v_id;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id, category_id)
  values (v_src.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id,
          (select a.category_id from public.activities a
            where a.video_id = p_video_id and a.course_id = p_course_id));
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- "Duplicate": "Copy of …", right after the original.
create function public.duplicate_video(p_video_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_act   public.activities;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  select * into v_act from public.activities a where a.video_id = p_video_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  return private.copy_video(p_video_id, v_act.course_id, v_act.unit_id, 'Copy of ' || v_video.title, v_act.position + 1);
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. A video in a period, and one student's own due time
-- -----------------------------------------------------------------------------

create table public.video_assignments (
  id           uuid primary key default gen_random_uuid(),
  teacher_id   uuid not null,
  video_id     uuid not null,
  -- The period.
  class_id     uuid not null,
  opens_at     timestamptz not null,
  due_at       timestamptz,
  archived_at  timestamptz,
  created_at   timestamptz not null default now(),
  constraint video_assignments_dates check (due_at is null or due_at > opens_at),
  constraint video_assignments_one_per_period unique (video_id, class_id),
  constraint video_assignments_id_class_key unique (id, class_id),
  constraint video_assignments_id_class_teacher_key unique (id, class_id, teacher_id),
  constraint video_assignments_class_fk foreign key (class_id, teacher_id)
    references public.classes (id, teacher_id) on delete restrict,
  constraint video_assignments_video_fk foreign key (video_id, teacher_id)
    references public.videos (id, teacher_id) on delete restrict
);
create index video_assignments_teacher_idx on public.video_assignments (teacher_id);
create index video_assignments_class_idx on public.video_assignments (class_id);

create trigger video_assignments_immutable
  before update on public.video_assignments
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'video_id', 'class_id', 'created_at');

create function private.tg_video_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from (select a.course_id from public.activities a where a.video_id = new.video_id) then
    raise exception 'mastery_lab: a video can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger video_assignments_same_class
  before insert on public.video_assignments
  for each row execute function private.tg_video_assignments_same_class();

-- One student's own due time (later than the period's).
create table public.video_student_settings (
  assignment_id  uuid not null,
  class_id       uuid not null,
  teacher_id     uuid not null,
  student_id     uuid not null,
  due_at         timestamptz,
  updated_at     timestamptz not null default now(),
  primary key (assignment_id, student_id),
  constraint video_student_settings_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.video_assignments (id, class_id, teacher_id) on delete restrict,
  constraint video_student_settings_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index video_student_settings_student_idx on public.video_student_settings (student_id);

create trigger video_student_settings_immutable
  before update on public.video_student_settings
  for each row execute function private.tg_immutable_columns('assignment_id', 'class_id', 'teacher_id', 'student_id');

-- Plain checks shared by assign and update.
create function private.check_video_dates(p_opens_at timestamptz, p_due_at timestamptz)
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
end;
$$;

-- Assign a video to one of its class's periods. Returns the period row's id.
create function public.assign_video(p_video_id uuid, p_class_id uuid, p_opens_at timestamptz, p_due_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_id    uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for share;
  perform private.check_video_dates(p_opens_at, p_due_at);
  if v_video.archived_at is not null then
    raise exception 'mastery_lab: this video is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.video_assignments va where va.video_id = p_video_id and va.class_id = p_class_id) then
    raise exception 'mastery_lab: this video is already assigned to that period' using errcode = '23505';
  end if;
  insert into public.video_assignments (teacher_id, video_id, class_id, opens_at, due_at)
  values (v_uid, p_video_id, p_class_id, p_opens_at, p_due_at)
  returning id into v_id;
  return v_id;
end;
$$;

-- Change a period's dates. Students' own due times earlier than the new
-- period due are dropped (they'd mean nothing).
create function public.update_video_assignment(p_assignment_id uuid, p_opens_at timestamptz, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_va  public.video_assignments;
begin
  select * into v_va from public.video_assignments va
   where va.id = p_assignment_id and va.teacher_id = v_uid
   for no key update;
  if v_va.id is null then
    perform private.deny();
  end if;
  perform private.check_video_dates(p_opens_at, p_due_at);
  if v_va.archived_at is not null then
    raise exception 'mastery_lab: this period''s video is archived' using errcode = '22023';
  end if;
  update public.video_assignments va set opens_at = p_opens_at, due_at = p_due_at where va.id = v_va.id;
  update public.video_student_settings s set due_at = null, updated_at = now()
   where s.assignment_id = v_va.id and s.due_at is not null and (p_due_at is null or s.due_at <= p_due_at);
end;
$$;

-- Archive or restore one period's video.
create function public.set_video_assignment_archived(p_assignment_id uuid, p_archived boolean)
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
  update public.video_assignments va
     set archived_at = case when p_archived then coalesce(va.archived_at, now()) end
   where va.id = p_assignment_id and va.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- One student's later due time; null puts the period's back.
create function public.set_video_student_due(p_assignment_id uuid, p_student_id uuid, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_va  public.video_assignments;
begin
  select * into v_va from public.video_assignments va
   where va.id = p_assignment_id and va.teacher_id = v_uid
   for share;
  if v_va.id is null
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = v_va.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;
  if p_due_at is not null then
    if v_va.due_at is null then
      raise exception 'mastery_lab: give the period a due time first' using errcode = '22023';
    end if;
    if p_due_at <= v_va.due_at then
      raise exception 'mastery_lab: a student''s own due time must be later than the period''s' using errcode = '22023';
    end if;
    if not exists (select 1 from public.class_enrollments e
                    where e.class_id = v_va.class_id and e.student_id = p_student_id and e.status = 'active') then
      raise exception 'mastery_lab: the student is not in this period' using errcode = '22023';
    end if;
  end if;
  insert into public.video_student_settings (assignment_id, class_id, teacher_id, student_id, due_at)
  values (v_va.id, v_va.class_id, v_uid, p_student_id, p_due_at)
  on conflict (assignment_id, student_id) do update set due_at = excluded.due_at, updated_at = now();
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Watching progress
-- -----------------------------------------------------------------------------

-- One row per student and period video, made by their first save.
-- watch_counts[i] = how many times the 5-second part starting at (i-1)*5 s
-- was watched through its middle (for "Parts students rewatched").
create table public.video_progress (
  assignment_id     uuid not null,
  class_id          uuid not null,
  student_id        uuid not null,
  position_seconds  numeric(8,2) not null default 0 check (position_seconds >= 0),
  furthest_seconds  numeric(8,2) not null default 0 check (furthest_seconds >= 0),
  watch_counts      integer[] not null default '{}' check (cardinality(watch_counts) <= 17280),
  started_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- Watched to the end (to the end of the trim).
  completed_at      timestamptz,
  primary key (assignment_id, student_id),
  constraint video_progress_assignment_fk foreign key (assignment_id, class_id)
    references public.video_assignments (id, class_id) on delete restrict,
  constraint video_progress_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create index video_progress_student_idx on public.video_progress (student_id);

create trigger video_progress_immutable
  before update on public.video_progress
  for each row execute function private.tg_immutable_columns('assignment_id', 'class_id', 'student_id', 'started_at');
create trigger video_progress_no_delete
  before delete on public.video_progress
  for each row execute function private.tg_no_delete();

-- How far a student can have got by watching since they started: the speed
-- limit times the time since their first save, plus some slack. Used so a
-- forged save can't claim more than was possible (skipping limited).
create function private.video_reach_cap(p_start numeric, p_started_at timestamptz, p_max_speed numeric)
returns numeric
language sql
stable
set search_path = ''
as $$
  select p_start + extract(epoch from (now() - p_started_at)) * p_max_speed + 15;
$$;

-- A student's save while watching: where they are, and what they watched
-- since the last save as [from, to] pairs in seconds. Returns
-- {position, furthest, completed}. The furthest point grows only through
-- watched parts that start at or before it (or anywhere when skipping is
-- free), never faster than the speed limit allows since they started.
create function public.save_video_progress(p_assignment_id uuid, p_position numeric, p_segments jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('student');
  v_va       public.video_assignments;
  v_video    public.videos;
  v_prog     public.video_progress;
  v_start    numeric;
  v_end      numeric;
  v_seg      jsonb;
  v_from     numeric;
  v_to       numeric;
  v_furthest numeric;
  v_counts   integer[];
  v_b        integer;
  v_segs     numeric[][] := '{}';
  v_changed  boolean;
  v_i        integer;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = v_uid and e.status = 'active'
   where va.id = p_assignment_id and va.archived_at is null and va.opens_at <= now();
  if v_va.id is null then
    perform private.deny();
  end if;
  select * into v_video from public.videos v where v.id = v_va.video_id;
  if v_video.archived_at is not null then
    perform private.deny();
  end if;
  if v_video.source = 'drive' then
    raise exception 'mastery_lab: this video can''t save your place' using errcode = '22023';
  end if;
  if p_position is null or p_position < 0 or p_position > 86400
     or p_segments is null or jsonb_typeof(p_segments) <> 'array' or jsonb_array_length(p_segments) > 200 then
    raise exception 'mastery_lab: invalid progress' using errcode = '22023';
  end if;

  v_start := coalesce(v_video.start_seconds, 0);
  v_end := coalesce(v_video.end_seconds, v_video.duration_seconds);

  insert into public.video_progress (assignment_id, class_id, student_id, position_seconds, furthest_seconds)
  values (v_va.id, v_va.class_id, v_uid, v_start, v_start)
  on conflict (assignment_id, student_id) do nothing;
  select * into v_prog from public.video_progress p
   where p.assignment_id = v_va.id and p.student_id = v_uid
   for no key update;

  v_counts := v_prog.watch_counts;
  v_furthest := greatest(v_prog.furthest_seconds, v_start);

  -- Read, clamp and sort the watched parts.
  for v_seg in select * from jsonb_array_elements(p_segments) loop
    if jsonb_typeof(v_seg) <> 'array' or jsonb_array_length(v_seg) <> 2
       or jsonb_typeof(v_seg->0) <> 'number' or jsonb_typeof(v_seg->1) <> 'number' then
      raise exception 'mastery_lab: invalid progress' using errcode = '22023';
    end if;
    v_from := greatest((v_seg->>0)::numeric, v_start);
    v_to := (v_seg->>1)::numeric;
    if v_end is not null then
      v_to := least(v_to, v_end);
    end if;
    v_to := least(v_to, 86400);
    if v_to > v_from then
      v_segs := v_segs || array[[v_from, v_to]];
    end if;
  end loop;

  if cardinality(v_segs) > 0 then
    -- Watch counts: each 5-second part whose middle a segment covers.
    for v_i in 1 .. array_length(v_segs, 1) loop
      v_from := v_segs[v_i][1];
      v_to := v_segs[v_i][2];
      for v_b in (floor(v_from / 5))::int .. least((ceil(v_to / 5))::int, 17280) - 1 loop
        if v_b * 5 + 2.5 >= v_from and v_b * 5 + 2.5 < v_to then
          while coalesce(cardinality(v_counts), 0) < v_b + 1 loop
            v_counts := v_counts || 0;
          end loop;
          v_counts[v_b + 1] := v_counts[v_b + 1] + 1;
        end if;
      end loop;
    end loop;

    -- Furthest: grow through parts that start at or before it (2 s slack),
    -- repeating while it grows (parts can arrive in any order).
    loop
      v_changed := false;
      for v_i in 1 .. array_length(v_segs, 1) loop
        if (v_video.skip_mode = 'free' or v_segs[v_i][1] <= v_furthest + 2) and v_segs[v_i][2] > v_furthest then
          v_furthest := v_segs[v_i][2];
          v_changed := true;
        end if;
      end loop;
      exit when not v_changed;
    end loop;
  end if;

  if v_video.skip_mode = 'free' then
    v_furthest := greatest(v_furthest, least(p_position, coalesce(v_end, p_position)));
  else
    v_furthest := least(v_furthest, greatest(v_prog.furthest_seconds,
                          private.video_reach_cap(v_start, v_prog.started_at, v_video.max_speed)));
  end if;

  update public.video_progress p
     set position_seconds = least(greatest(p_position, v_start), coalesce(v_end, p_position)),
         furthest_seconds = v_furthest,
         watch_counts = v_counts,
         updated_at = now(),
         completed_at = coalesce(p.completed_at, case when v_end is not null and v_furthest >= v_end - 2 then now() end)
   where p.assignment_id = v_va.id and p.student_id = v_uid
  returning * into v_prog;

  return jsonb_build_object('position', v_prog.position_seconds, 'furthest', v_prog.furthest_seconds,
                            'completed', v_prog.completed_at is not null);
end;
$$;


-- Google Drive videos play in Drive's player, which STEMwise can't follow:
-- the student says when they've watched it.
create function public.mark_video_watched(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('student');
  v_va    public.video_assignments;
  v_video public.videos;
begin
  select va.* into v_va from public.video_assignments va
    join public.classes c on c.id = va.class_id and c.archived_at is null
    join public.class_enrollments e on e.class_id = va.class_id and e.student_id = v_uid and e.status = 'active'
   where va.id = p_assignment_id and va.archived_at is null and va.opens_at <= now();
  if v_va.id is null then
    perform private.deny();
  end if;
  select * into v_video from public.videos v where v.id = v_va.video_id;
  if v_video.archived_at is not null then
    perform private.deny();
  end if;
  if v_video.source <> 'drive' then
    raise exception 'mastery_lab: this video saves your place as you watch' using errcode = '22023';
  end if;
  insert into public.video_progress (assignment_id, class_id, student_id, completed_at)
  values (v_va.id, v_va.class_id, v_uid, now())
  on conflict (assignment_id, student_id) do update
    set completed_at = coalesce(public.video_progress.completed_at, now()), updated_at = now();
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Read rules and the student view
-- -----------------------------------------------------------------------------

-- A student in an active, live period where this video is open. Priced as
-- slow, like every check row security asks (migration 20270101120000), so a
-- video is looked up by id before this runs.
create function private.can_watch_video(p_video_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select exists (
    select 1
      from public.video_assignments va
      join public.classes c on c.id = va.class_id and c.archived_at is null
      join public.class_enrollments e on e.class_id = va.class_id and e.student_id = (select auth.uid()) and e.status = 'active'
      join public.videos v on v.id = va.video_id and v.archived_at is null
     where va.video_id = p_video_id and va.archived_at is null and va.opens_at <= now()
  );
$$;

alter table public.videos enable row level security;
alter table public.video_assignments enable row level security;
alter table public.video_student_settings enable row level security;
alter table public.video_progress enable row level security;

create policy videos_select on public.videos
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_watch_video(id));

create policy video_assignments_select on public.video_assignments
  for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or (archived_at is null and opens_at <= now() and private.is_active_student(class_id)
        and private.can_watch_video(video_id))
  );

create policy video_student_settings_select on public.video_student_settings
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

create policy video_progress_select on public.video_progress
  for select to authenticated
  using (student_id = (select auth.uid()) or private.is_class_teacher(class_id));

-- The student's open videos in their active periods, with their own due
-- time and progress. status: not_started · in_progress · watched.
create view public.my_video_assignments
with (security_invoker = true) as
select
  va.id as video_assignment_id,
  va.class_id,
  c.course_id,
  act.id as activity_id,
  act.unit_id,
  act.position as activity_position,
  v.id as video_id,
  v.title,
  v.source,
  v.url,
  v.provider_id,
  v.thumbnail_url,
  v.duration_seconds,
  v.start_seconds,
  v.end_seconds,
  v.note,
  v.skip_mode,
  v.max_speed,
  v.captions_on,
  va.opens_at,
  va.due_at as class_due_at,
  greatest(va.due_at, coalesce(ss.due_at, va.due_at)) as effective_due_at,
  p.position_seconds,
  p.furthest_seconds,
  p.started_at,
  p.updated_at as last_watched_at,
  p.completed_at,
  case when p.completed_at is not null then 'watched'
       when p.assignment_id is not null then 'in_progress'
       else 'not_started' end as status
from public.video_assignments va
join public.classes c on c.id = va.class_id and c.archived_at is null
join public.class_enrollments ce
  on ce.class_id = va.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
join public.videos v on v.id = va.video_id and v.archived_at is null
join public.activities act on act.video_id = v.id
left join public.video_student_settings ss on ss.assignment_id = va.id and ss.student_id = ce.student_id
left join public.video_progress p on p.assignment_id = va.id and p.student_id = ce.student_id
where va.archived_at is null and va.opens_at <= now();


-- -----------------------------------------------------------------------------
-- 5. Student Home ("Hide") and the calendar feed
-- -----------------------------------------------------------------------------

alter table public.student_hidden_items drop constraint student_hidden_items_item_kind_check;
alter table public.student_hidden_items add constraint student_hidden_items_item_kind_check
  check (item_kind in ('practice', 'lab', 'video'));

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
  if p_kind is null or p_kind not in ('practice', 'lab', 'video') then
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

-- As in 20261219120000, plus videos with a due time.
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
    ) x), '[]'::jsonb));
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.videos, public.video_assignments, public.video_student_settings, public.video_progress
  from anon, authenticated, service_role;
grant select on public.videos, public.video_assignments, public.video_student_settings, public.video_progress
  to authenticated;
revoke all on public.my_video_assignments from anon, authenticated, service_role;
grant select on public.my_video_assignments to authenticated;

revoke all on function
  private.lock_own_video(uuid, uuid),
  private.check_video_link(text, text, text, text, integer),
  private.copy_video(uuid, uuid, uuid, text, integer),
  private.tg_video_assignments_same_class(),
  private.check_video_dates(timestamptz, timestamptz),
  private.video_reach_cap(numeric, timestamptz, numeric),
  private.can_watch_video(uuid),
  public.new_video(uuid, uuid, integer, text, text, text, text, text, integer, integer, integer),
  public.save_video_settings(uuid, jsonb),
  public.replace_video_link(uuid, text, text, text, text, integer),
  public.set_video_duration(uuid, integer),
  public.remove_video(uuid),
  public.set_video_archived(uuid, boolean),
  public.duplicate_video(uuid),
  public.assign_video(uuid, uuid, timestamptz, timestamptz),
  public.update_video_assignment(uuid, timestamptz, timestamptz),
  public.set_video_assignment_archived(uuid, boolean),
  public.set_video_student_due(uuid, uuid, timestamptz),
  public.save_video_progress(uuid, numeric, jsonb),
  public.mark_video_watched(uuid)
from public, anon, authenticated, service_role;

-- RLS helper (called by the policies, as the signed-in user).
grant execute on function private.can_watch_video(uuid) to authenticated;
grant execute on function
  public.new_video(uuid, uuid, integer, text, text, text, text, text, integer, integer, integer),
  public.save_video_settings(uuid, jsonb),
  public.replace_video_link(uuid, text, text, text, text, integer),
  public.set_video_duration(uuid, integer),
  public.remove_video(uuid),
  public.set_video_archived(uuid, boolean),
  public.duplicate_video(uuid),
  public.assign_video(uuid, uuid, timestamptz, timestamptz),
  public.update_video_assignment(uuid, timestamptz, timestamptz),
  public.set_video_assignment_archived(uuid, boolean),
  public.set_video_student_due(uuid, uuid, timestamptz),
  public.save_video_progress(uuid, numeric, jsonb),
  public.mark_video_watched(uuid)
to authenticated;
