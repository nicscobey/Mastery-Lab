-- U3: Link and File items in a unit's list (docs/units-page-design.md §2,
-- §7; docs/review/unit-links-files.md).
--
-- Two more kinds of unit entry, kept with U2's headings and text in
-- `unit_notes` (an `activities` row each, in the unit's one ordered list):
--
-- - Link: a title and a web address (http or https only). It opens in a new
--   tab; the list shows the site's name, worked out from the address.
-- - File: a title and one stored file (R2's `content_files`: the teacher's
--   own, uploaded with the same checks and storage meter). Students open it
--   in the browser's viewer, or download it.
--
-- Like headings and text they're for the whole class (every period) and
-- start hidden: a student reads one only once it's shown, its unit is shown
-- (U1), and they're in the class. A File item counts as a use of its file
-- (`content_file_uses`, item kind 'note'), so a student who can read the item
-- can open the file, and the file can't be forgotten while the item uses it.
-- Only the class's teacher writes them.
--
-- Nothing existing changes: there are no links or files in units until a
-- teacher adds one. Nothing here touches scores, grades or attempts.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.unit_notes drop constraint unit_notes_kind_check;
alter table public.unit_notes add constraint unit_notes_kind_check
  check (kind in ('heading', 'text', 'link', 'file'));
alter table public.unit_notes
  add column url text check (url is null or (char_length(url) between 8 and 2000 and url ~* '^https?://[^\s/?#]+')),
  add column file_id uuid references public.content_files (id) on delete restrict;
create index unit_notes_file_idx on public.unit_notes (file_id) where file_id is not null;

alter table public.unit_notes drop constraint unit_notes_kind_fields;
alter table public.unit_notes add constraint unit_notes_kind_fields check (
  (kind = 'heading' and char_length(btrim(title)) >= 1 and body_html = '' and body_text = '' and url is null and file_id is null)
  or (kind = 'text' and title = '' and starts_on is null and ends_on is null and url is null and file_id is null)
  or (kind = 'link' and char_length(btrim(title)) >= 1 and url is not null and file_id is null
      and body_html = '' and body_text = '' and starts_on is null and ends_on is null)
  or (kind = 'file' and char_length(btrim(title)) >= 1 and file_id is not null and url is null
      and body_html = '' and body_text = '' and starts_on is null and ends_on is null)
);

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check
  check (kind in ('practice', 'lab', 'test', 'video', 'resource', 'heading', 'text', 'link', 'file'));
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'resource') = (resource_id is not null))
  and ((kind in ('heading', 'text', 'link', 'file')) = (note_id is not null))
  and (kind = 'lab' or archived_at is null)
);

-- ---------------------------------------------------------------------------
-- 2. A File item is a use of its file: who can open it
-- ---------------------------------------------------------------------------

alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource', 'syllabus', 'note'));

-- As in 20270126120000, plus a unit's File item (read as the item is).
create or replace function private.can_see_content_item(p_kind text, p_item_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select case p_kind
    when 'review' then private.can_read_review(p_item_id)
    when 'assessment' then exists (select 1 from public.assessments a
                                    where a.id = p_item_id
                                      and (a.teacher_id = (select auth.uid())
                                           or (a.archived_at is null and private.can_read_test(a.id))))
    when 'resource' then private.can_read_resource(p_item_id)
    when 'syllabus' then private.can_read_syllabus(p_item_id)
    when 'note' then private.can_read_note(p_item_id)
    else false
  end;
$$;

-- Keeps a File item's one use in step with its file.
create function private.tg_note_file_use()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP in ('UPDATE', 'DELETE') then
    delete from public.content_file_uses u where u.item_kind = 'note' and u.item_id = old.id;
  end if;
  if TG_OP in ('INSERT', 'UPDATE') and new.file_id is not null then
    insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
    values (new.file_id, 'note', new.id, new.teacher_id)
    on conflict do nothing;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger unit_notes_file_use after insert or update of file_id or delete on public.unit_notes
  for each row execute function private.tg_note_file_use();

-- ---------------------------------------------------------------------------
-- 3. The teacher's changes
-- ---------------------------------------------------------------------------

-- Plain words for a link's or file's title and a link's address (the app checks first).
create function private.check_link_fields(p_title text, p_url text, p_needs_url boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give it a title (up to 200 letters)' using errcode = '22023';
  end if;
  if p_needs_url and (p_url is null or char_length(p_url) > 2000 or p_url !~* '^https?://[^\s/?#]+') then
    raise exception 'mastery_lab: enter a web address that starts with https://' using errcode = '22023';
  end if;
end;
$$;

-- Adds a link or file entry, hidden, at the end of the unit or at a position.
create function private.add_note_activity(p_course_id uuid, p_unit_id uuid, p_position integer, p_kind text, p_note_id uuid, p_uid uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, note_id)
  values (p_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          p_kind, p_note_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
end;
$$;

-- "+ Add → Link".
create function public.new_unit_link(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text, p_url text)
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
  perform private.check_link_fields(p_title, btrim(p_url), true);
  insert into public.unit_notes (teacher_id, kind, title, url)
  values (v_uid, 'link', btrim(p_title), btrim(p_url))
  returning id into v_id;
  perform private.add_note_activity(p_course_id, p_unit_id, p_position, 'link', v_id, v_uid);
  return v_id;
end;
$$;

-- "+ Add → File": one of the teacher's own stored files (uploaded first).
create function public.new_unit_file(p_course_id uuid, p_unit_id uuid, p_position integer, p_file_id uuid, p_title text)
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
  if not exists (select 1 from public.content_files f where f.id = p_file_id and f.teacher_id = v_uid) then
    raise exception 'mastery_lab: that file isn''t one of yours. Upload it again' using errcode = '22023';
  end if;
  perform private.check_link_fields(p_title, null, false);
  insert into public.unit_notes (teacher_id, kind, title, file_id)
  values (v_uid, 'file', btrim(p_title), p_file_id)
  returning id into v_id;
  perform private.add_note_activity(p_course_id, p_unit_id, p_position, 'file', v_id, v_uid);
  return v_id;
end;
$$;

-- A link's title and address, or a file's title. Null leaves that part as it is.
create function public.save_unit_link(p_note_id uuid, p_title text, p_url text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_n   public.unit_notes;
  v_at  timestamptz := now();
begin
  v_n := private.lock_own_note(p_note_id, v_uid);
  if v_n.kind not in ('link', 'file') then
    raise exception 'mastery_lab: this isn''t a link or a file' using errcode = '22023';
  end if;
  if v_n.kind = 'file' and p_url is not null then
    raise exception 'mastery_lab: a file has no web address' using errcode = '22023';
  end if;
  perform private.check_link_fields(coalesce(p_title, v_n.title), btrim(coalesce(p_url, v_n.url)), v_n.kind = 'link');
  update public.unit_notes n
     set title = btrim(coalesce(p_title, n.title)),
         url = case when n.kind = 'link' then btrim(coalesce(p_url, n.url)) else null end,
         updated_at = v_at
   where n.id = p_note_id;
  return v_at;
end;
$$;

-- As in 20270201120000, but only for headings and text (links and files are
-- saved by save_unit_link).
create or replace function public.save_unit_note(
  p_note_id uuid, p_title text, p_body_html text, p_body_text text,
  p_set_dates boolean, p_starts_on date, p_ends_on date)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_n   public.unit_notes;
  v_at  timestamptz := now();
  v_starts date;
  v_ends   date;
begin
  v_n := private.lock_own_note(p_note_id, v_uid);
  if v_n.kind = 'heading' then
    if p_body_html is not null then
      raise exception 'mastery_lab: a heading is a title only' using errcode = '22023';
    end if;
    v_starts := case when coalesce(p_set_dates, false) then p_starts_on else v_n.starts_on end;
    v_ends := case when coalesce(p_set_dates, false) then p_ends_on else v_n.ends_on end;
    perform private.check_note_fields('heading', coalesce(p_title, v_n.title), v_starts, v_ends);
    update public.unit_notes n
       set title = btrim(coalesce(p_title, n.title)), starts_on = v_starts, ends_on = v_ends, updated_at = v_at
     where n.id = p_note_id;
  elsif v_n.kind = 'text' then
    if p_title is not null or coalesce(p_set_dates, false) then
      raise exception 'mastery_lab: text has no title or dates. Add a heading for those' using errcode = '22023';
    end if;
    if char_length(coalesce(p_body_html, '')) > 20000 then
      raise exception 'mastery_lab: this text is too long. Put longer writing in a resource' using errcode = '22023';
    end if;
    update public.unit_notes n
       set body_html = coalesce(p_body_html, n.body_html),
           body_text = case when p_body_html is null then n.body_text else left(coalesce(p_body_text, ''), 5000) end,
           updated_at = v_at
     where n.id = p_note_id;
  else
    raise exception 'mastery_lab: change a link or file with its own Edit' using errcode = '22023';
  end if;
  return v_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.tg_note_file_use() from public, anon, authenticated, service_role;
revoke all on function private.check_link_fields(text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function private.add_note_activity(uuid, uuid, integer, text, uuid, uuid) from public, anon, authenticated, service_role;

revoke all on function public.new_unit_link(uuid, uuid, integer, text, text) from public, anon, authenticated, service_role;
revoke all on function public.new_unit_file(uuid, uuid, integer, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.save_unit_link(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.new_unit_link(uuid, uuid, integer, text, text) to authenticated;
grant execute on function public.new_unit_file(uuid, uuid, integer, uuid, text) to authenticated;
grant execute on function public.save_unit_link(uuid, text, text) to authenticated;
