-- U2: Headings and Text in a unit's list, and a unit overview
-- (docs/units-page-design.md §2, §7; docs/review/unit-headings.md).
--
-- Two new kinds of unit entry, in the same ordered list as practice, labs,
-- assessments, videos and resources (an `activities` row each):
--
-- - Heading: a plain title ("Week 1"), with optional start and end dates.
-- - Text: a short note shown in the list itself ("Bring a calculator every
--   day"), rich text at the Short level (sanitized by the app before saving,
--   and again whenever it's shown), with the same words in plain text for
--   "Search this class".
--
-- Both are for the whole class (every period), like resources, and start
-- hidden: a student reads one only once the teacher shows it, its unit is
-- shown (U1), and they're in the class. Only the class's teacher writes them.
--
-- A unit also gains an optional overview (Full level rich text, under its
-- title; where Canvas module text lands on import later). Students read it
-- with the unit, so it follows the unit's own show/hide.
--
-- Nothing existing changes: there are no headings, text or overviews until a
-- teacher adds one. Nothing here touches scores, grades or attempts.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.unit_notes (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  kind        text not null check (kind in ('heading', 'text')),
  title       text not null default '' check (char_length(title) <= 200),
  body_html   text not null default '' check (char_length(body_html) <= 20000),
  body_text   text not null default '' check (char_length(body_text) <= 5000),
  starts_on   date,
  ends_on     date,
  visible     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- A heading has a title and maybe dates; text has neither.
  constraint unit_notes_kind_fields check (
    (kind = 'heading' and char_length(btrim(title)) >= 1 and body_html = '' and body_text = '')
    or (kind = 'text' and title = '' and starts_on is null and ends_on is null)
  ),
  constraint unit_notes_dates_order check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
create trigger unit_notes_immutable
  before update on public.unit_notes
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'kind', 'created_at');

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check
  check (kind in ('practice', 'lab', 'test', 'video', 'resource', 'heading', 'text'));
alter table public.activities
  add column note_id uuid unique references public.unit_notes (id) on delete restrict;
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'resource') = (resource_id is not null))
  and ((kind in ('heading', 'text')) = (note_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'video_id', 'resource_id', 'note_id', 'created_at');

alter table public.units
  add column overview_html text not null default '' check (char_length(overview_html) <= 200000),
  add column overview_text text not null default '' check (char_length(overview_text) <= 100000);

alter table public.unit_notes enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Who can read a heading or text
-- ---------------------------------------------------------------------------

-- Its teacher; a student only once it's shown, its unit is shown, and only in
-- its class. Fails closed: no activity row, no read.
create function private.can_read_note(p_note_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select exists (select 1 from public.unit_notes n where n.id = p_note_id and n.teacher_id = (select auth.uid()))
      or exists (select 1 from public.unit_notes n
                   join public.activities a on a.note_id = n.id
                  where n.id = p_note_id and n.visible and private.is_course_student(a.course_id)
                    and private.unit_shown(a.unit_id));
$$;

create policy unit_notes_select on public.unit_notes
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_note(id));

revoke all on table public.unit_notes from public, anon, authenticated, service_role;
grant select on table public.unit_notes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The teacher's changes
-- ---------------------------------------------------------------------------

create function private.lock_own_note(p_note_id uuid, p_teacher_id uuid)
returns public.unit_notes
language plpgsql
set search_path = ''
as $$
declare
  v_n public.unit_notes;
begin
  select * into v_n from public.unit_notes n
   where n.id = p_note_id and n.teacher_id = p_teacher_id
   for no key update;
  if v_n.id is null then
    perform private.deny();
  end if;
  return v_n;
end;
$$;

-- Plain words for a heading's title and dates (the app checks them first).
create function private.check_note_fields(p_kind text, p_title text, p_starts_on date, p_ends_on date)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_kind = 'heading' and char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give the heading a title (up to 200 letters)' using errcode = '22023';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'mastery_lab: the end date is before the start date. Pick a later end date' using errcode = '22023';
  end if;
end;
$$;

-- "+ Add → Heading" or "Text": hidden, at the end of the unit or at a position.
create function public.new_unit_note(
  p_course_id uuid, p_unit_id uuid, p_position integer, p_kind text,
  p_title text, p_body_html text, p_body_text text, p_starts_on date, p_ends_on date)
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
  if p_kind is null or p_kind not in ('heading', 'text') then
    raise exception 'mastery_lab: add a heading or text' using errcode = '22023';
  end if;
  perform private.check_note_fields(p_kind, p_title, p_starts_on, p_ends_on);
  if char_length(coalesce(p_body_html, '')) > 20000 then
    raise exception 'mastery_lab: this text is too long. Put longer writing in a resource' using errcode = '22023';
  end if;
  if p_kind = 'heading' then
    insert into public.unit_notes (teacher_id, kind, title, starts_on, ends_on)
    values (v_uid, 'heading', btrim(p_title), p_starts_on, p_ends_on)
    returning id into v_id;
  else
    insert into public.unit_notes (teacher_id, kind, body_html, body_text)
    values (v_uid, 'text', coalesce(p_body_html, ''), left(coalesce(p_body_text, ''), 5000))
    returning id into v_id;
  end if;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, note_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          p_kind, v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- Saving a heading (title; dates when p_set_dates) or text (its words).
-- Null leaves that part as it is.
create function public.save_unit_note(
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
  else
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
  end if;
  return v_at;
end;
$$;

-- The eye: shown to the whole class, or hidden.
create function public.set_unit_note_visible(p_note_id uuid, p_visible boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_note(p_note_id, v_uid);
  update public.unit_notes n set visible = coalesce(p_visible, false), updated_at = now() where n.id = p_note_id;
end;
$$;

create function public.remove_unit_note(p_note_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  perform private.lock_own_note(p_note_id, v_uid);
  select * into v_act from public.activities a where a.note_id = p_note_id;
  if v_act.id is not null then
    perform private.lock_own_course(v_act.course_id, v_uid);
    delete from public.activities a where a.id = v_act.id;
  end if;
  delete from public.unit_notes n where n.id = p_note_id;
  if v_act.id is not null then
    perform private.renumber_activities(v_act.course_id, v_act.unit_id);
  end if;
end;
$$;

-- A unit's overview (rich, sanitized by the app; and the same words in plain text).
create function public.save_unit_overview(p_unit_id uuid, p_html text, p_text text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  timestamptz := now();
begin
  if char_length(coalesce(p_html, '')) > 200000 then
    raise exception 'mastery_lab: this overview is too long. Put longer writing in a resource' using errcode = '22023';
  end if;
  update public.units u
     set overview_html = coalesce(p_html, ''), overview_text = left(coalesce(p_text, ''), 100000)
   where u.id = p_unit_id and u.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
  return v_at;
end;
$$;

-- As in 20270125120000, but a resource is shown beside work only: never
-- another resource, a heading or text.
create or replace function public.set_resource_links(p_resource_id uuid, p_activity_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_ids uuid[] := coalesce(p_activity_ids, '{}');
begin
  perform private.lock_own_resource(p_resource_id, v_uid);
  select * into v_act from public.activities a where a.resource_id = p_resource_id;
  if cardinality(v_ids) > 200 then
    raise exception 'mastery_lab: link it to fewer items' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_ids) as x(id)
              where not exists (select 1 from public.activities a
                                 where a.id = x.id and a.teacher_id = v_uid and a.course_id = v_act.course_id
                                   and a.kind in ('practice', 'lab', 'test', 'video'))) then
    raise exception 'mastery_lab: link it only to practice, assessments, labs and videos in this class' using errcode = '22023';
  end if;
  delete from public.resource_links l where l.resource_id = p_resource_id;
  insert into public.resource_links (resource_id, activity_id, teacher_id, position)
  select p_resource_id, x.id, v_uid, min(x.n)::int
    from unnest(v_ids) with ordinality as x(id, n)
   group by x.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.can_read_note(uuid) from public, anon, authenticated, service_role;
revoke all on function private.lock_own_note(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.check_note_fields(text, text, date, date) from public, anon, authenticated, service_role;
-- The read rule calls this as the reader.
grant execute on function private.can_read_note(uuid) to authenticated;

revoke all on function public.new_unit_note(uuid, uuid, integer, text, text, text, text, date, date) from public, anon, authenticated, service_role;
revoke all on function public.save_unit_note(uuid, text, text, text, boolean, date, date) from public, anon, authenticated, service_role;
revoke all on function public.set_unit_note_visible(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.remove_unit_note(uuid) from public, anon, authenticated, service_role;
revoke all on function public.save_unit_overview(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.new_unit_note(uuid, uuid, integer, text, text, text, text, date, date) to authenticated;
grant execute on function public.save_unit_note(uuid, text, text, text, boolean, date, date) to authenticated;
grant execute on function public.set_unit_note_visible(uuid, boolean) to authenticated;
grant execute on function public.remove_unit_note(uuid) to authenticated;
grant execute on function public.save_unit_overview(uuid, text, text) to authenticated;
