-- Notes: a class's slides, handout, answer key and videos, from files and
-- recordings a teacher already has (docs/notes-design.md; docs/review/own-notes.md).
--
-- One more kind of unit entry, kept with headings, text, links and files in
-- `unit_notes` (an `activities` row of kind 'notes' in the unit's one ordered
-- list), so the eye, moving, removing, closed classes and co-teachers work as
-- they do for a link. Its files are in `note_parts`, up to one of each:
--
-- - slides: what the teacher shows in class. Only the class's teachers read it.
-- - student (the handout): what students get, once the notes and their unit are shown.
--   Every period at once, less any the teacher has set to wait (`note_waits`).
-- - finished (the answer key): the handout filled in. A student reads it only once it's been given
--   to their period (`note_gives`), and only while the notes are shown.
--
-- A part is a Google file, kept as its provider and checked id (never a web
-- address), or one of the teacher's stored files. A stored file counts as a
-- use of its own kind for each part ('note_slides', 'note_student',
-- 'note_finished'), so opening the file follows the same rule as the part.
--
-- Its videos are in `note_videos`: any number, by link only (nothing is stored
-- here), each coming with the handout or with the answer key, and read as that is.
--
-- Nothing existing changes, and nothing here touches scores or attempts. The
-- functions that already know about entries are changed where they stand, from
-- the definitions the database has now.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.unit_notes drop constraint unit_notes_kind_check;
alter table public.unit_notes add constraint unit_notes_kind_check
  check (kind in ('heading', 'text', 'link', 'file', 'notes'));

alter table public.unit_notes drop constraint unit_notes_kind_fields;
alter table public.unit_notes add constraint unit_notes_kind_fields check (
  (kind = 'heading' and char_length(btrim(title)) >= 1 and body_html = '' and body_text = '' and url is null and file_id is null)
  or (kind = 'text' and title = '' and starts_on is null and ends_on is null and url is null and file_id is null)
  or (kind = 'link' and char_length(btrim(title)) >= 1 and url is not null and file_id is null
      and body_html = '' and body_text = '' and starts_on is null and ends_on is null)
  or (kind = 'file' and char_length(btrim(title)) >= 1 and file_id is not null and url is null
      and body_html = '' and body_text = '' and starts_on is null and ends_on is null)
  or (kind = 'notes' and char_length(btrim(title)) >= 1 and file_id is null and url is null
      and body_html = '' and body_text = '' and starts_on is null and ends_on is null)
);

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check
  check (kind in ('practice', 'lab', 'test', 'video', 'handin', 'resource', 'heading', 'text', 'link', 'file', 'notes'));
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'handin') = (hand_in_id is not null))
  and ((kind = 'resource') = (resource_id is not null))
  and ((kind in ('heading', 'text', 'link', 'file', 'notes')) = (note_id is not null))
  and (kind = 'lab' or archived_at is null)
);

create table public.note_parts (
  note_id    uuid not null references public.unit_notes (id) on delete cascade,
  part       text not null check (part in ('slides', 'student', 'finished')),
  teacher_id uuid not null references public.profiles (id) on delete restrict,
  provider   text,
  google_id  text,
  file_id    uuid references public.content_files (id) on delete restrict,
  -- What the last check of a Google file found: anyone with the link can open it, or not. Null: never checked.
  sharing    text check (sharing in ('open', 'closed', 'missing', 'unknown')),
  -- The teacher says everyone at their school can open it, which STEMwise can't check.
  school     boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (note_id, part),
  constraint note_parts_source check (
    (file_id is not null and provider is null and google_id is null and sharing is null and not school)
    or (file_id is null and google_id is not null and provider is not null
        and ((provider in ('docs', 'slides') and google_id ~ '^[de]:[A-Za-z0-9_-]{10,120}$')
             or (provider = 'drive' and google_id ~ '^[A-Za-z0-9_-]{10,120}$')))
  )
);
create index note_parts_file_idx on public.note_parts (file_id) where file_id is not null;

-- Recordings, in the teacher's order: a provider and its checked id, never a web address.
create table public.note_videos (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.unit_notes (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete restrict,
  position   integer not null,
  title      text not null check (char_length(btrim(title)) between 1 and 200),
  provider   text not null,
  video_id   text not null,
  start_seconds integer check (start_seconds between 0 and 86400),
  -- The part whose rule it follows.
  comes_with text not null check (comes_with in ('student', 'finished')),
  sharing    text not null check (sharing in ('open', 'closed', 'missing', 'unknown')),
  school     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint note_videos_source check (
    (provider = 'youtube' and video_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'vimeo' and video_id ~ '^[0-9]{1,12}(:[0-9A-Za-z]{4,40})?$')
    or (provider = 'loom' and video_id ~ '^[0-9a-f]{32}$')
    or (provider = 'drive' and video_id ~ '^[A-Za-z0-9_-]{10,120}$'))
);
create index note_videos_note_idx on public.note_videos (note_id, position);

-- The periods that have the answer key, and the videos that come with it.
create table public.note_gives (
  note_id    uuid not null references public.unit_notes (id) on delete cascade,
  class_id   uuid not null references public.classes (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete restrict,
  given_at   timestamptz not null default now(),
  primary key (note_id, class_id)
);
create index note_gives_class_idx on public.note_gives (class_id);

-- The periods that can't open the notes yet, though others can. No rows: every period, one added later too.
-- Once there's a row, a period added later waits as well (tg_new_period_waits).
-- A period that waits never has the answer key (set_notes_periods).
create table public.note_waits (
  note_id    uuid not null references public.unit_notes (id) on delete cascade,
  class_id   uuid not null references public.classes (id) on delete cascade,
  teacher_id uuid not null references public.profiles (id) on delete restrict,
  -- Nobody chose it: another period was given the notes first.
  by_default boolean not null default false,
  primary key (note_id, class_id)
);
create index note_waits_class_idx on public.note_waits (class_id);

-- ---------------------------------------------------------------------------
-- 2. Who can read what
-- ---------------------------------------------------------------------------

-- The class's teachers: its own, or one it's shared with. Asked only from the functions below.
create function private.teaches_note(p_note_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.unit_notes n
                  where n.id = p_note_id
                    and (n.teacher_id = (select auth.uid()) and not private.gave_away('note', n.id) or private.shares('note', n.id)));
$$;

-- Not every period that has this student waits for the notes. True for most notes: nobody waits.
create function private.note_open_to(p_note_id uuid, p_student_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select not exists (select 1 from public.note_waits w where w.note_id = p_note_id)
      or exists (select 1
                   from public.activities a
                   join public.classes c on c.course_id = a.course_id
                   join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                  where a.note_id = p_note_id and e.student_id = p_student_id
                    and not exists (select 1 from public.note_waits w where w.note_id = p_note_id and w.class_id = c.id));
$$;

-- The answer key: its teachers; a student in a period that has it, or their observer, while the notes and their unit are shown.
create function private.can_read_finished(p_note_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select private.teaches_note(p_note_id)
      or exists (select 1
                   from public.note_gives g
                   join public.unit_notes n on n.id = g.note_id and n.visible
                   join public.activities a on a.note_id = n.id
                   join public.classes c on c.id = g.class_id and c.course_id = a.course_id
                   join public.class_enrollments e on e.class_id = c.id and e.status = 'active'
                  where g.note_id = p_note_id and private.unit_shown(a.unit_id)
                    and not exists (select 1 from public.note_waits w where w.note_id = g.note_id and w.class_id = g.class_id)
                    and (e.student_id = (select auth.uid())
                         or (c.archived_at is null and private.user_has_role((select auth.uid()), 'parent')
                             and exists (select 1 from public.parent_links l where l.student_id = e.student_id and l.parent_id = (select auth.uid())))));
$$;

alter table public.note_parts enable row level security;
alter table public.note_gives enable row level security;
alter table public.note_waits enable row level security;
alter table public.note_videos enable row level security;

create policy note_parts_select on public.note_parts for select to authenticated
  using (teacher_id = (select auth.uid())
         or (part = 'student' and private.can_read_note(note_id))
         or (part = 'finished' and private.can_read_finished(note_id)));
create policy note_parts_shared on public.note_parts for select to authenticated
  using (teacher_id = any ((select private.shared_teacher_ids())::uuid[])
         and exists (select 1 from public.activities x where x.note_id = note_parts.note_id and x.course_id = any ((select private.shared_course_ids())::uuid[])));
create policy note_parts_moved on public.note_parts as restrictive for select to authenticated
  using (not (cardinality((select private.given_away_course_ids())) > 0 and private.gave_away('note', note_id)));

create policy note_videos_select on public.note_videos for select to authenticated
  using (teacher_id = (select auth.uid())
         or (comes_with = 'student' and private.can_read_note(note_id))
         or (comes_with = 'finished' and private.can_read_finished(note_id)));
create policy note_videos_shared on public.note_videos for select to authenticated
  using (teacher_id = any ((select private.shared_teacher_ids())::uuid[])
         and exists (select 1 from public.activities x where x.note_id = note_videos.note_id and x.course_id = any ((select private.shared_course_ids())::uuid[])));
create policy note_videos_moved on public.note_videos as restrictive for select to authenticated
  using (not (cardinality((select private.given_away_course_ids())) > 0 and private.gave_away('note', note_id)));

create policy note_gives_select on public.note_gives for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy note_gives_shared on public.note_gives for select to authenticated
  using (teacher_id = any ((select private.shared_teacher_ids())::uuid[]) and class_id = any ((select private.shared_class_ids())::uuid[]));
create policy note_gives_moved on public.note_gives as restrictive for select to authenticated
  using (not (cardinality((select private.given_away_course_ids())) > 0 and private.gave_away('note', note_id)));

create policy note_waits_select on public.note_waits for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy note_waits_shared on public.note_waits for select to authenticated
  using (teacher_id = any ((select private.shared_teacher_ids())::uuid[]) and class_id = any ((select private.shared_class_ids())::uuid[]));
create policy note_waits_moved on public.note_waits as restrictive for select to authenticated
  using (not (cardinality((select private.given_away_course_ids())) > 0 and private.gave_away('note', note_id)));

revoke all on public.note_parts, public.note_gives, public.note_waits, public.note_videos from public, anon, authenticated, service_role;
grant select on public.note_parts, public.note_gives, public.note_waits, public.note_videos to authenticated;

-- A stored file is used by its part, and read as the part is.
alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource', 'syllabus', 'note', 'hand_in', 'post', 'note_slides', 'note_student', 'note_finished'));

create function private.tg_note_part_file_use()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP in ('UPDATE', 'DELETE') then
    delete from public.content_file_uses u where u.item_kind = 'note_' || old.part and u.item_id = old.note_id;
  end if;
  if TG_OP in ('INSERT', 'UPDATE') and new.file_id is not null then
    insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
    values (new.file_id, 'note_' || new.part, new.note_id, new.teacher_id)
    on conflict do nothing;
  end if;
  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. What already knows about entries, changed where it stands
-- ---------------------------------------------------------------------------

-- Puts words in place of others in a function, exactly once.
create function pg_temp.change(p_function regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_was text := pg_get_functiondef(p_function);
begin
  if (length(v_was) - length(replace(v_was, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'notes: % isn''t as expected', p_function;
  end if;
  execute replace(v_was, p_old, p_new);
end;
$$;

-- A period that waits: its students don't see the notes in the class, or open them, and nor do their observers.
select pg_temp.change('private.can_read_note(uuid)',
  $o$n.visible and private.is_course_student(a.course_id)$o$,
  $n$n.visible and private.is_course_student(a.course_id) and private.note_open_to(n.id, (select auth.uid()))$n$);
select pg_temp.change('private.note_shown(uuid)',
  $o$select n.visible from$o$,
  $n$select n.visible and private.note_open_to(n.id, (select auth.uid())) from$n$);
select pg_temp.change('private.family_can_read(text, uuid)',
  $o$     where l.parent_id = $o$,
  $n$     where not (p_kind = 'note' and exists (select 1 from public.note_waits w where w.note_id = p_item_id and w.class_id = c.id))
       and l.parent_id = $n$);

-- Closed classes: a part or a period's copy closes with its notes.
select pg_temp.change('private.row_closed(text, jsonb)',
  $o$    when 'note' then return$o$,
  $n$    when 'note_id' then return coalesce((select private.course_closed(a.course_id) from public.activities a where a.note_id = (r ->> 'note_id')::uuid), false);
    when 'note' then return$n$);

select pg_temp.change('private.can_see_content_item(text, uuid)',
  $o$    -- The hand-in's teacher,$o$,
  $n$    when 'note_student' then private.can_read_note(p_item_id) or private.family_can_read('note', p_item_id)
    when 'note_finished' then private.can_read_finished(p_item_id)
    when 'note_slides' then private.teaches_note(p_item_id)
    -- The hand-in's teacher,$n$);

-- A copied class's notes use the same files and videos. Nobody has the answer key yet.
select pg_temp.change('private.copy_activity(uuid, uuid, uuid, uuid, integer)',
  $o$      from public.unit_notes x where x.id = a.note_id
    returning id into v_id;$o$,
  $n$      from public.unit_notes x where x.id = a.note_id
    returning id into v_id;
    insert into public.note_parts (note_id, part, teacher_id, provider, google_id, file_id, sharing, school)
    select v_id, p.part, v_owner, p.provider, p.google_id, p.file_id, p.sharing, p.school from public.note_parts p where p.note_id = a.note_id;
    insert into public.note_videos (note_id, teacher_id, position, title, provider, video_id, start_seconds, comes_with, sharing, school)
    select v_id, v_owner, w.position, w.title, w.provider, w.video_id, w.start_seconds, w.comes_with, w.sharing, w.school from public.note_videos w where w.note_id = a.note_id;$n$);

-- What students can study: notes with something in them for one of these periods.
select pg_temp.change('private.unit_study(uuid, uuid[])',
  $o$a.kind in ('link', 'file') and n.visible) x;$o$,
  $n$a.kind in ('link', 'file') and n.visible
      union all
      select 'notes', n.id, n.title, null, a."position"
        from public.activities a join public.unit_notes n on n.id = a.note_id
       where a.unit_id = p_unit_id and a.kind = 'notes' and n.visible
         and exists (select 1 from unnest(p_class_ids) k where not exists (select 1 from public.note_waits w where w.note_id = n.id and w.class_id = k))
         and exists (select 1 from (select p.part from public.note_parts p where p.note_id = n.id
                                    union all select w.comes_with from public.note_videos w where w.note_id = n.id) p
                      where (p.part = 'student'
                             or (p.part = 'finished' and exists (select 1 from public.note_gives g where g.note_id = n.id and g.class_id = any (p_class_ids)))))) x;$n$);

-- An observer reads what their student can.
select pg_temp.change('public.family_reading(uuid, uuid, text, uuid)',
  $o$n.visible and private.unit_shown(a.unit_id));
  end if;$o$,
  $n$n.visible and private.unit_shown(a.unit_id));
  elsif p_kind = 'notes' then
    return (select jsonb_build_object('title', n.title, 'body_html', '', 'file_id', null, 'parts', coalesce(x.parts, '[]'), 'videos', coalesce(v.videos, '[]'))
              from public.unit_notes n join public.activities a on a.note_id = n.id
              cross join lateral (select exists (select 1 from public.note_gives g
                                                  where g.note_id = n.id and g.class_id = any (private.family_periods(p_student_id, p_course_id))) as has) given
              cross join lateral (
                select jsonb_agg(jsonb_build_object('part', p.part, 'provider', p.provider, 'google_id', p.google_id, 'file_id', p.file_id)) as parts
                  from public.note_parts p
                 where p.note_id = n.id and (p.part = 'student' or (p.part = 'finished' and given.has))) x
              cross join lateral (
                select jsonb_agg(jsonb_build_object('id', w.id, 'title', w.title, 'provider', w.provider, 'video_id', w.video_id, 'start_seconds', w.start_seconds,
                                                    'comes_with', w.comes_with, 'sharing', w.sharing, 'school', w.school) order by w.position) as videos
                  from public.note_videos w
                 where w.note_id = n.id and (w.comes_with = 'student' or given.has)) v
             where n.id = p_id and n.kind = 'notes' and a.course_id = p_course_id and n.visible and private.unit_shown(a.unit_id)
               and exists (select 1 from unnest(private.family_periods(p_student_id, p_course_id)) k
                            where not exists (select 1 from public.note_waits w where w.note_id = n.id and w.class_id = k))
               and (x.parts is not null or v.videos is not null));
  end if;$n$);

create trigger a_closed_class before insert or update or delete on public.note_parts
  for each row execute function private.tg_closed_class('note_id');
create trigger a_closed_class before insert or update or delete on public.note_gives
  for each row execute function private.tg_closed_class('note_id');
create trigger a_closed_class before insert or update or delete on public.note_waits
  for each row execute function private.tg_closed_class('note_id');

-- Once some periods wait, one added to the class waits too, until the teacher gives it the notes.
create function private.tg_new_period_waits()
returns trigger
language plpgsql
set search_path = ''
as $f$
begin
  insert into public.note_waits (note_id, class_id, teacher_id)
  select a.note_id, new.id, n.teacher_id from public.activities a join public.unit_notes n on n.id = a.note_id
   where a.course_id = new.course_id and exists (select 1 from public.note_waits w where w.note_id = a.note_id)
  on conflict do nothing;
  return new;
end;
$f$;
revoke all on function private.tg_new_period_waits() from public, anon, authenticated, service_role;
create trigger new_period_waits after insert on public.classes for each row execute function private.tg_new_period_waits();
-- The same when two classes become one: each one's periods are new to the other's notes.
select pg_temp.change('public.merge_courses(uuid, uuid)',
  $o$  update public.classes c
     set course_id = v_into.id,$o$,
  $n$  insert into public.note_waits (note_id, class_id, teacher_id)
  select a.note_id, c.id, v_uid from public.activities a join public.classes c on c.course_id in (v_from.id, v_into.id) and c.course_id <> a.course_id
   where a.course_id in (v_from.id, v_into.id) and exists (select 1 from public.note_waits w where w.note_id = a.note_id)
  on conflict do nothing;
  update public.classes c
     set course_id = v_into.id,$n$);

create trigger a_closed_class before insert or update or delete on public.note_videos
  for each row execute function private.tg_closed_class('note_id');
create trigger note_parts_file_use after insert or update of file_id or delete on public.note_parts
  for each row execute function private.tg_note_part_file_use();
create trigger note_parts_immutable before update on public.note_parts
  for each row execute function private.tg_immutable_columns('note_id', 'part', 'teacher_id');
create trigger note_videos_immutable before update on public.note_videos
  for each row execute function private.tg_immutable_columns('id', 'note_id', 'teacher_id');

-- ---------------------------------------------------------------------------
-- 4. The teacher's changes
-- ---------------------------------------------------------------------------

create function private.has_answers(p_note_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.note_parts p where p.note_id = p_note_id and p.part = 'finished')
      or exists (select 1 from public.note_videos w where w.note_id = p_note_id and w.comes_with = 'finished');
$$;

-- Notes keep something in them; and once there's no answer key or video that comes with it, no period has it.
create function private.check_notes_left(p_note_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.note_parts p where p.note_id = p_note_id) and not exists (select 1 from public.note_videos w where w.note_id = p_note_id) then
    raise exception 'mastery_lab: notes need at least one file or video. Remove the notes instead' using errcode = '22023';
  end if;
  if not private.has_answers(p_note_id) then
    delete from public.note_gives g where g.note_id = p_note_id;
  end if;
end;
$$;

-- One part: {"provider", "google_id", "sharing", "school"} or {"file_id"}; null takes it out.
create function private.set_note_part(p_note_id uuid, p_part text, p_source jsonb, p_uid uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_file uuid := (p_source ->> 'file_id')::uuid;
begin
  if p_part is null or p_part not in ('slides', 'student', 'finished') then
    raise exception 'mastery_lab: that isn''t a part of the notes' using errcode = '22023';
  end if;
  if p_source is null or jsonb_typeof(p_source) = 'null' then
    delete from public.note_parts p where p.note_id = p_note_id and p.part = p_part;
    return;
  end if;
  if v_file is not null and not exists (select 1 from public.content_files f where f.id = v_file and f.teacher_id in (p_uid, (select auth.uid()))) then
    raise exception 'mastery_lab: that file isn''t one of yours. Upload it again' using errcode = '22023';
  end if;
  begin
    insert into public.note_parts as p (note_id, part, teacher_id, provider, google_id, file_id, sharing, school)
    values (p_note_id, p_part, p_uid,
            case when v_file is null then p_source ->> 'provider' end, case when v_file is null then p_source ->> 'google_id' end, v_file,
            case when v_file is null then p_source ->> 'sharing' end, v_file is null and coalesce((p_source ->> 'school')::boolean, false))
    on conflict (note_id, part) do update
       set provider = excluded.provider, google_id = excluded.google_id, file_id = excluded.file_id,
           sharing = excluded.sharing, school = excluded.school, updated_at = now();
  exception when check_violation then
    raise exception 'mastery_lab: that isn''t a link to a Google Doc, Google Slides or a file in Google Drive' using errcode = '22023';
  end;
end;
$$;

-- "+ New → Notes → Use my own files". p_parts: {"slides": …, "student": …, "finished": …}, any left out.
create function public.new_notes(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text, p_parts jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id, p_parts));
  v_id  uuid;
  r     record;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  perform private.check_link_fields(p_title, null, false);
  if p_parts is null or jsonb_typeof(p_parts) <> 'object'
     or not exists (select 1 from jsonb_each(p_parts) x where jsonb_typeof(x.value) = 'object') then
    raise exception 'mastery_lab: add at least one file' using errcode = '22023';
  end if;
  insert into public.unit_notes (teacher_id, kind, title) values (v_uid, 'notes', btrim(p_title)) returning id into v_id;
  perform private.add_note_activity(p_course_id, p_unit_id, p_position, 'notes', v_id, v_uid);
  for r in select x.key, x.value from jsonb_each(p_parts) x where jsonb_typeof(x.value) = 'object' loop
    perform private.set_note_part(v_id, r.key, r.value, v_uid);
  end loop;
  return v_id;
end;
$$;

create function private.lock_own_notes(p_note_id uuid, p_uid uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if (private.lock_own_note(p_note_id, p_uid)).kind <> 'notes' then
    raise exception 'mastery_lab: these aren''t notes' using errcode = '22023';
  end if;
end;
$$;

create function public.rename_notes(p_note_id uuid, p_title text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id));
  v_at  timestamptz := now();
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  perform private.check_link_fields(p_title, null, false);
  update public.unit_notes n set title = btrim(p_title), updated_at = v_at where n.id = p_note_id;
  return v_at;
end;
$$;

-- Another file for a part, or (null) none. The notes keep at least one.
create function public.save_notes_part(p_note_id uuid, p_part text, p_source jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_source));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  perform private.set_note_part(p_note_id, p_part, p_source, v_uid);
  perform private.check_notes_left(p_note_id);
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
end;
$$;

-- What a check of a Google file found, or the teacher's "everyone at my school can open it". Only if it's still that file.
create function public.save_notes_sharing(p_note_id uuid, p_part text, p_google_id text, p_sharing text, p_school boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  update public.note_parts p
     set sharing = coalesce(p_sharing, p.sharing), school = coalesce(p_school, p.school)
   where p.note_id = p_note_id and p.part = p_part and p.google_id = p_google_id;
end;
$$;

-- A new video (p_id null), or changes to one: any of {"title", "comes_with"},
-- and its link as {"provider", "video_id", "start_seconds", "sharing", "school"}.
create function public.save_notes_video(p_note_id uuid, p_id uuid, p_video jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_id, p_video));
  v_id  uuid := p_id;
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  if p_id is null then
    if (select count(*) from public.note_videos w where w.note_id = p_note_id) >= 100 then
      raise exception 'mastery_lab: these notes have 100 videos, which is the most they can have' using errcode = '22023';
    end if;
    insert into public.note_videos (note_id, teacher_id, position, title, provider, video_id, start_seconds, comes_with, sharing, school)
    values (p_note_id, v_uid, (select coalesce(max(w.position), 0) + 1 from public.note_videos w where w.note_id = p_note_id),
            btrim(p_video ->> 'title'), p_video ->> 'provider', p_video ->> 'video_id', (p_video ->> 'start_seconds')::integer,
            p_video ->> 'comes_with', p_video ->> 'sharing', coalesce((p_video ->> 'school')::boolean, false))
    returning id into v_id;
  else
    update public.note_videos w
       set title = coalesce(btrim(p_video ->> 'title'), w.title),
           comes_with = coalesce(p_video ->> 'comes_with', w.comes_with),
           provider = case when p_video ? 'video_id' then p_video ->> 'provider' else w.provider end,
           video_id = case when p_video ? 'video_id' then p_video ->> 'video_id' else w.video_id end,
           start_seconds = case when p_video ? 'video_id' then (p_video ->> 'start_seconds')::integer else w.start_seconds end,
           sharing = case when p_video ? 'video_id' then p_video ->> 'sharing' else w.sharing end,
           school = case when p_video ? 'video_id' then coalesce((p_video ->> 'school')::boolean, false) else w.school end,
           updated_at = now()
     where w.id = p_id and w.note_id = p_note_id;
    if not found then
      raise exception 'mastery_lab: that video isn''t in these notes any more. Reload the page' using errcode = '22023';
    end if;
  end if;
  perform private.check_notes_left(p_note_id);
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
  return v_id;
exception when check_violation or not_null_violation then
  raise exception 'mastery_lab: a video needs a title, and a link from Google Drive, YouTube, Vimeo or Loom' using errcode = '22023';
end;
$$;

create function public.remove_notes_video(p_note_id uuid, p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_id));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  delete from public.note_videos w where w.id = p_id and w.note_id = p_note_id;
  perform private.check_notes_left(p_note_id);
  update public.unit_notes n set updated_at = now() where n.id = p_note_id;
end;
$$;

-- The videos in this order. One added meanwhile, so not in the list, goes last.
create function public.order_notes_videos(p_note_id uuid, p_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_ids));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  update public.note_videos w
     set position = o.n
    from (select x.id, row_number() over (order by array_position(p_ids, x.id) nulls last, x.position, x.created_at) as n
            from public.note_videos x where x.note_id = p_note_id) o
   where w.id = o.id and w.position <> o.n;
end;
$$;

-- What a check of a video found, or the teacher's "everyone at my school can open it". Only if it's still that video.
create function public.save_notes_video_sharing(p_note_id uuid, p_id uuid, p_video_id text, p_sharing text, p_school boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_id));
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  update public.note_videos w
     set sharing = coalesce(p_sharing, w.sharing), school = coalesce(p_school, w.school)
   where w.id = p_id and w.note_id = p_note_id and w.video_id = p_video_id;
end;
$$;

-- Of these periods, those that can open the notes (their handout) and those that have the answer key: none while the notes are hidden.
create function private.notes_periods(p_note_id uuid, p_periods uuid[], out handout uuid[], out answers uuid[])
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(x.id order by x.id), '{}'),
         coalesce(array_agg(x.id order by x.id) filter (where exists (select 1 from public.note_gives g where g.note_id = p_note_id and g.class_id = x.id)), '{}')
    from (select distinct unnest(p_periods) as id) x
   where exists (select 1 from public.unit_notes n where n.id = p_note_id and n.visible)
     and not exists (select 1 from public.note_waits w where w.note_id = p_note_id and w.class_id = x.id);
$$;

-- For these periods: which can open the handout, and which have the answer key
-- (with the videos that come with each). A teacher with only some of the
-- class's periods sends theirs; the others stay as they are, and if the notes
-- were hidden the others wait.
-- p_was: what the page said it was, {"handout": [...], "answers": [...]}. If it's
-- something else by now, nothing changes: another teacher may have taken it back.
-- p_hide: Undo, where this same teacher's change had shown them. They're set, and
-- hidden, and the periods that change made wait by itself don't any more.
create function public.set_notes_periods(p_note_id uuid, p_periods uuid[], p_handout uuid[], p_answers uuid[], p_was jsonb, p_hide boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.act_teacher('edit', jsonb_build_array(p_note_id, p_periods, p_handout, p_answers, p_was));
  v_periods uuid[] := coalesce(p_periods, '{}');
  v_handout uuid[] := coalesce(p_handout, '{}');
  v_answers uuid[] := coalesce(p_answers, '{}');
  v_course  uuid;
  v_shown   boolean;
  v_before  uuid[];
  v_waited  boolean;
  v_wait    boolean;
  v_now     record;
begin
  perform private.lock_own_notes(p_note_id, v_uid);
  select a.course_id, n.visible into v_course, v_shown from public.activities a join public.unit_notes n on n.id = a.note_id where n.id = p_note_id;
  if exists (select 1 from unnest(v_periods) x where not exists (select 1 from public.classes c where c.id = x and c.course_id = v_course and c.archived_at is null)) then
    perform private.deny();
  end if;
  if not (v_handout <@ v_periods and v_answers <@ v_handout) then
    raise exception 'mastery_lab: a period with the answer key has the handout too' using errcode = '22023';
  end if;
  if cardinality(v_answers) > 0 and not private.has_answers(p_note_id) then
    raise exception 'mastery_lab: add an answer key first' using errcode = '22023';
  end if;
  select * into v_now from private.notes_periods(p_note_id, v_periods);
  if v_now.handout <> (select coalesce(array_agg(x::uuid order by x::uuid), '{}') from jsonb_array_elements_text(coalesce(p_was -> 'handout', '[]')) x)
     or v_now.answers <> (select coalesce(array_agg(x::uuid order by x::uuid), '{}') from jsonb_array_elements_text(coalesce(p_was -> 'answers', '[]')) x) then
    raise exception 'mastery_lab: who has these notes was changed somewhere else, so nothing changed here. Reload the page to see it as it is now' using errcode = '22023';
  end if;

  v_before := array(select w.class_id from public.note_waits w where w.note_id = p_note_id);
  v_waited := exists (select 1 from public.classes c where c.id = any (v_before) and c.course_id = v_course and c.archived_at is null);
  delete from public.note_waits w where w.note_id = p_note_id and w.class_id = any (v_handout);
  delete from public.note_gives g where g.note_id = p_note_id and g.class_id = any (v_periods) and g.class_id <> all (v_answers);
  insert into public.note_waits (note_id, class_id, teacher_id)
  select p_note_id, x, v_uid from (select distinct unnest(v_periods) as x) d where x <> all (v_handout)
  on conflict (note_id, class_id) do update set by_default = false;
  insert into public.note_gives (note_id, class_id, teacher_id)
  select p_note_id, x, v_uid from (select distinct unnest(v_answers) as x) d
  on conflict do nothing;

  if p_hide then
    delete from public.note_waits w where w.note_id = p_note_id and w.by_default and w.teacher_id = v_uid;
    update public.unit_notes n set visible = false, updated_at = now() where n.id = p_note_id and n.visible;
    return;
  end if;

  -- Hidden until now: the periods this teacher didn't choose for start out waiting.
  if not v_shown then
    insert into public.note_waits (note_id, class_id, teacher_id, by_default)
    select p_note_id, c.id, v_uid, true from public.classes c where c.course_id = v_course and c.archived_at is null and c.id <> all (v_periods)
    on conflict do nothing;
  end if;
  -- Once a period waits, one that's put away does too, so bringing it back gives it nothing by itself.
  -- When the last one stops waiting, it's every period again.
  v_wait := exists (select 1 from public.classes c join public.note_waits w on w.class_id = c.id and w.note_id = p_note_id
                     where c.course_id = v_course and c.archived_at is null);
  if v_wait and not (v_shown and v_waited) then
    insert into public.note_waits (note_id, class_id, teacher_id, by_default)
    select p_note_id, c.id, v_uid, true from public.classes c where c.course_id = v_course and c.archived_at is not null
    on conflict do nothing;
  elsif v_waited and not v_wait then
    delete from public.note_waits w where w.note_id = p_note_id and w.by_default;
  end if;

  -- No period at all: that's hidden, and who waited before still does.
  v_shown := exists (select 1 from public.classes c where c.course_id = v_course and c.archived_at is null
                                                     and not exists (select 1 from public.note_waits w where w.note_id = p_note_id and w.class_id = c.id));
  if not v_shown then
    delete from public.note_waits w where w.note_id = p_note_id and w.class_id <> all (v_before);
  end if;
  update public.unit_notes n set visible = v_shown, updated_at = now() where n.id = p_note_id and n.visible <> v_shown;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.tg_note_part_file_use() from public, anon, authenticated, service_role;
revoke all on function private.set_note_part(uuid, text, jsonb, uuid) from public, anon, authenticated, service_role;
revoke all on function private.has_answers(uuid) from public, anon, authenticated, service_role;
revoke all on function private.check_notes_left(uuid) from public, anon, authenticated, service_role;
revoke all on function private.lock_own_notes(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.teaches_note(uuid) from public, anon, authenticated, service_role;
revoke all on function private.note_open_to(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.notes_periods(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.can_read_finished(uuid) from public, anon, authenticated, service_role;
grant execute on function private.can_read_finished(uuid) to authenticated;

revoke all on function public.new_notes(uuid, uuid, integer, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.rename_notes(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.save_notes_part(uuid, text, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.save_notes_sharing(uuid, text, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.set_notes_periods(uuid, uuid[], uuid[], uuid[], jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function public.save_notes_video(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.remove_notes_video(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.order_notes_videos(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.save_notes_video_sharing(uuid, uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.new_notes(uuid, uuid, integer, text, jsonb) to authenticated;
grant execute on function public.rename_notes(uuid, text) to authenticated;
grant execute on function public.save_notes_part(uuid, text, jsonb) to authenticated;
grant execute on function public.save_notes_sharing(uuid, text, text, text, boolean) to authenticated;
grant execute on function public.set_notes_periods(uuid, uuid[], uuid[], uuid[], jsonb, boolean) to authenticated;
grant execute on function public.save_notes_video(uuid, uuid, jsonb) to authenticated;
grant execute on function public.remove_notes_video(uuid, uuid) to authenticated;
grant execute on function public.order_notes_videos(uuid, uuid[]) to authenticated;
grant execute on function public.save_notes_video_sharing(uuid, uuid, text, text, boolean) to authenticated;
