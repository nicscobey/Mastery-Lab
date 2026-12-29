-- Notes in the library (docs/library-design.md §9): slides, a handout and an
-- answer key that go with a lesson, put in a class as the teacher's own notes
-- made here (20271214230000).
--
--   private.library_notes         what each one holds, with its answers. Filled apart
--                                 from the migrations, as private.library_checks is.
--   unit_notes.library_id         which one some notes came from. Copying a class copies it.
--   library_notes_content         their slides, for a teacher to look over before adding.
--   add_library_notes             takes the class's lock; null when they're in the class
--                                 already. Otherwise makes the notes, last in the unit.
--                                 Students can't see them until the teacher shows them.
--   library_notes_state           everything in them a teacher can change, as one value.
--   library_notes_added           that value as it was when they were added.
--   undo_library_notes            takes them back while the value is the same, as
--                                 remove_unit_note does. Showing them changes it.
--
-- Undo: drop the three public functions, library_notes_state, the column and the two tables.

create table private.library_notes (
  id       text primary key check (id ~ '^notes-[a-z0-9-]{1,60}$'),
  content  jsonb not null check (jsonb_typeof(content -> 'slides') = 'array')
);
revoke all on table private.library_notes from public, anon, authenticated, service_role;

alter table public.unit_notes add column library_id text check (library_id ~ '^notes-[a-z0-9-]{1,60}$');

create table private.library_notes_added (
  note_id  uuid primary key references public.unit_notes (id) on delete cascade,
  state    text not null
);
revoke all on table private.library_notes_added from public, anon, authenticated, service_role;

-- Whole rows, but not where they are in the class or when they were last saved.
create function private.library_notes_state(p_note_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (select x.* from public.activities x where x.note_id = p_note_id),
       parts (part, row_) as (
         select 'notes', to_jsonb(n) - 'updated_at' from public.unit_notes n where n.id = p_note_id
         union all select 'place', to_jsonb(a) - '{unit_id,position,changed_at}'::text[] from a
         union all select 'slide', to_jsonb(x) - 'updated_at' from public.note_slides x where x.note_id = p_note_id
         union all select 'part', to_jsonb(x) from public.note_parts x where x.note_id = p_note_id
         union all select 'video', to_jsonb(x) from public.note_videos x where x.note_id = p_note_id
         union all select 'given', to_jsonb(x) from public.note_gives x where x.note_id = p_note_id
         union all select 'waits', to_jsonb(x) from public.note_waits x where x.note_id = p_note_id
         union all select 'typed', to_jsonb(w.slide_id) from public.note_writing w join public.note_slides x on x.id = w.slide_id where x.note_id = p_note_id
         union all select 'resource', to_jsonb(x) from public.resource_links x where x.activity_id in (select a.id from a)
         union all select 'unsaved', to_jsonb(x) from public.unsaved_edits x where x.item_id = p_note_id or x.item_id in (select a.id from a)
       )
  select md5(string_agg(part || row_::text, E'\n' order by part collate "C", row_::text collate "C")) from parts;
$$;
revoke all on function private.library_notes_state(uuid) from public, anon, authenticated, service_role;

create function public.library_notes_content(p_notes_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return (select l.content from private.library_notes l where l.id = p_notes_id);
end;
$$;

create function public.add_library_notes(p_course_id uuid, p_unit_id uuid, p_notes_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id));
  v_content jsonb;
  v_id      uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  select l.content into v_content from private.library_notes l where l.id = p_notes_id;
  if v_content is null then
    raise exception 'mastery_lab: those notes aren''t available yet' using errcode = '22023';
  end if;
  -- After the lock, in a statement of its own: it sees what whoever held the lock before added.
  if exists (select 1 from public.activities a join public.unit_notes n on n.id = a.note_id
              where a.course_id = p_course_id and a.archived_at is null and n.library_id = p_notes_id) then
    return null;
  end if;

  v_id := public.new_made_notes(p_course_id, p_unit_id, null, v_content ->> 'title');
  update public.unit_notes n set library_id = p_notes_id where n.id = v_id;
  -- Not the empty slide that new notes start with.
  delete from public.note_slides s where s.note_id = v_id;
  insert into public.note_slides (note_id, teacher_id, position, kind, section, title, body_html, blank_html, answer_html, on_handout, teaching)
  select v_id, v_uid, x.n::int, x.s ->> 'kind', coalesce(x.s ->> 'section', ''), coalesce(x.s ->> 'title', ''), coalesce(x.s ->> 'body_html', ''),
         coalesce(x.s ->> 'blank_html', ''), coalesce(x.s ->> 'answer_html', ''), coalesce((x.s ->> 'on_handout')::boolean, true), coalesce(x.s ->> 'teaching', '')
    from jsonb_array_elements(v_content -> 'slides') with ordinality x(s, n);
  insert into private.library_notes_added (note_id, state) values (v_id, private.library_notes_state(v_id));
  return (select a.id from public.activities a where a.note_id = v_id);
end;
$$;

create function public.undo_library_notes(p_activity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_activity_id));
  v_act public.activities;
begin
  select a.* into v_act from public.activities a join public.unit_notes n on n.id = a.note_id
   where a.id = p_activity_id and a.teacher_id = v_uid and n.library_id is not null;
  if v_act.id is null then
    perform private.deny();
  end if;
  -- The notes and then the class, as remove_unit_note locks them.
  perform private.lock_own_notes(v_act.note_id, v_uid);
  perform private.lock_own_course(v_act.course_id, v_uid);
  -- In a statement after the locks: it sees whatever was being saved. Notes that came with a copied class were never added here.
  if not exists (select 1 from private.library_notes_added l where l.note_id = v_act.note_id and l.state = private.library_notes_state(v_act.note_id)) then
    raise exception 'mastery_lab: these notes have been changed or shown since, so adding them can''t be undone; remove them from the unit instead' using errcode = '55000';
  end if;
  perform public.remove_unit_note(v_act.note_id);
end;
$$;

revoke all on function public.library_notes_content(text), public.add_library_notes(uuid, uuid, text), public.undo_library_notes(uuid) from public, anon;
grant execute on function public.library_notes_content(text), public.add_library_notes(uuid, uuid, text), public.undo_library_notes(uuid) to authenticated;
