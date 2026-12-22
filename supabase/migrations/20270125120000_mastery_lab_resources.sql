-- Resources in units (docs/resources-design.md §4; queue R3).
--
-- A resource is a kind of unit item, next to practice, labs, assessments and
-- videos: a page the teacher writes in the Full editor (notes, a study guide,
-- a lab safety sheet). No grade, no due date. Draft until the teacher shows it
-- to students; then every student in the class (every period of its course)
-- can read it. A resource can be linked to other items in the same class
-- (a practice, an assessment, a lab or a video), and shows beside them for
-- students. One copy: editing it updates every place it shows.
--
-- Its text is rich text (sanitized by the app before saving, and again
-- whenever it's shown) and the same words in plain text, for "Search this
-- class". Files and pictures in it use R2's stored files; who can open them
-- follows the resource.
--
-- Nothing existing changes: there are no resources until a teacher adds one.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.resources (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  title       text not null check (char_length(title) between 1 and 200),
  body_html   text not null default '' check (char_length(body_html) <= 500000),
  body_text   text not null default '' check (char_length(body_text) <= 200000),
  visible     boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger resources_immutable
  before update on public.resources
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('practice', 'lab', 'test', 'video', 'resource'));
alter table public.activities
  add column resource_id uuid unique references public.resources (id) on delete restrict;
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and ((kind = 'video') = (video_id is not null))
  and ((kind = 'resource') = (resource_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'video_id', 'resource_id', 'created_at');

-- A resource shown beside another item of the same class.
create table public.resource_links (
  resource_id  uuid not null references public.resources (id) on delete cascade,
  activity_id  uuid not null references public.activities (id) on delete cascade,
  teacher_id   uuid not null references public.profiles (id) on delete cascade,
  position     integer not null default 1 check (position between 1 and 1000),
  primary key (resource_id, activity_id)
);
create index resource_links_activity_idx on public.resource_links (activity_id);

alter table public.resources enable row level security;
alter table public.resource_links enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Who can read a resource
-- ---------------------------------------------------------------------------

-- Its teacher; a student only once it's shown, and only in its class.
create function private.can_read_resource(p_resource_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select exists (select 1 from public.resources r where r.id = p_resource_id and r.teacher_id = (select auth.uid()))
      or exists (select 1 from public.resources r
                   join public.activities a on a.resource_id = r.id
                  where r.id = p_resource_id and r.visible and private.is_course_student(a.course_id));
$$;

create policy resources_select on public.resources
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_resource(id));

create policy resource_links_select on public.resource_links
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_read_resource(resource_id));

revoke all on table public.resources, public.resource_links from public, anon, authenticated, service_role;
grant select on table public.resources, public.resource_links to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Files and pictures in a resource (R2) follow the resource
-- ---------------------------------------------------------------------------

alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource'));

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
    else false
  end;
$$;

-- The item's rich text column: instructions_html, unless the trigger names another.
create or replace function private.tg_content_file_uses()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_kind   text := TG_ARGV[0];
  v_column text := coalesce(TG_ARGV[1], 'instructions_html');
begin
  if TG_OP = 'DELETE' then
    delete from public.content_file_uses u where u.item_kind = v_kind and u.item_id = old.id;
    return old;
  end if;
  delete from public.content_file_uses u where u.item_kind = v_kind and u.item_id = new.id;
  insert into public.content_file_uses (file_id, item_kind, item_id, teacher_id)
  select f.id, v_kind, new.id, new.teacher_id
    from public.content_files f
   where f.teacher_id = new.teacher_id
     and f.id in (select private.content_file_ids(to_jsonb(new) ->> v_column))
  on conflict do nothing;
  return new;
end;
$$;

create trigger resources_content_file_uses after insert or update of body_html on public.resources
  for each row execute function private.tg_content_file_uses('resource', 'body_html');
create trigger resources_content_file_uses_gone after delete on public.resources
  for each row execute function private.tg_content_file_uses('resource', 'body_html');

-- ---------------------------------------------------------------------------
-- 4. The teacher's changes
-- ---------------------------------------------------------------------------

create function private.lock_own_resource(p_resource_id uuid, p_teacher_id uuid)
returns public.resources
language plpgsql
set search_path = ''
as $$
declare
  v_r public.resources;
begin
  select * into v_r from public.resources r
   where r.id = p_resource_id and r.teacher_id = p_teacher_id
   for no key update;
  if v_r.id is null then
    perform private.deny();
  end if;
  return v_r;
end;
$$;

-- A copy of a resource into a course and unit, as a draft (for Duplicate,
-- and for a later copy to next school year).
create function private.copy_resource(p_resource_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id    uuid;
  v_count integer;
  v_r     public.resources;
begin
  select * into v_r from public.resources r where r.id = p_resource_id;
  insert into public.resources (teacher_id, title, body_html, body_text, visible)
  values (v_r.teacher_id, left(p_title, 200), v_r.body_html, v_r.body_text, false)
  returning id into v_id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, resource_id)
  values (v_r.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'resource', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- "+ New → Resource": a draft at the end of the unit (or at a position).
create function public.new_resource(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_id    uuid;
  v_count integer;
  v_title text := btrim(coalesce(p_title, ''));
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if char_length(v_title) not between 1 and 200 then
    raise exception 'mastery_lab: give the resource a title (up to 200 letters)' using errcode = '22023';
  end if;
  insert into public.resources (teacher_id, title) values (v_uid, v_title) returning id into v_id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, resource_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'resource', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- Saving the page: its title and its text (rich, sanitized by the app; and
-- the same words in plain text). Null leaves that part as it is.
create function public.save_resource(p_resource_id uuid, p_title text, p_body_html text, p_body_text text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_title text := btrim(p_title);
  v_at    timestamptz := now();
begin
  perform private.lock_own_resource(p_resource_id, v_uid);
  if p_title is not null and char_length(v_title) not between 1 and 200 then
    raise exception 'mastery_lab: give the resource a title (up to 200 letters)' using errcode = '22023';
  end if;
  if p_body_html is not null and char_length(p_body_html) > 500000 then
    raise exception 'mastery_lab: this resource is too long to save. Split it into two resources' using errcode = '22023';
  end if;
  update public.resources r
     set title = coalesce(v_title, r.title),
         body_html = coalesce(p_body_html, r.body_html),
         body_text = case when p_body_html is null then r.body_text else left(coalesce(p_body_text, ''), 200000) end,
         updated_at = v_at
   where r.id = p_resource_id;
  return v_at;
end;
$$;

-- "Show to students" / "Back to draft".
create function public.set_resource_visible(p_resource_id uuid, p_visible boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_resource(p_resource_id, v_uid);
  update public.resources r set visible = coalesce(p_visible, false), updated_at = now() where r.id = p_resource_id;
end;
$$;

-- Which items of its class it shows beside, in order. Only the teacher's own
-- items in the resource's class, never another resource.
create function public.set_resource_links(p_resource_id uuid, p_activity_ids uuid[])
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
                                   and a.kind <> 'resource')) then
    raise exception 'mastery_lab: link it only to practice, assessments, labs and videos in this class' using errcode = '22023';
  end if;
  delete from public.resource_links l where l.resource_id = p_resource_id;
  insert into public.resource_links (resource_id, activity_id, teacher_id, position)
  select p_resource_id, x.id, v_uid, min(x.n)::int
    from unnest(v_ids) with ordinality as x(id, n)
   group by x.id;
end;
$$;

create function public.duplicate_resource(p_resource_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_r   public.resources;
  v_act public.activities;
begin
  v_r := private.lock_own_resource(p_resource_id, v_uid);
  select * into v_act from public.activities a where a.resource_id = p_resource_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  return private.copy_resource(p_resource_id, v_act.course_id, v_act.unit_id, 'Copy of ' || v_r.title, v_act.position + 1);
end;
$$;

-- Removing a resource takes it off every item it was linked to. Its stored
-- files stay (they're removed only once nothing uses them).
create function public.remove_resource(p_resource_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  perform private.lock_own_resource(p_resource_id, v_uid);
  select * into v_act from public.activities a where a.resource_id = p_resource_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  delete from public.resource_links l where l.resource_id = p_resource_id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.resources r where r.id = p_resource_id;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;

revoke all on function private.can_read_resource(uuid) from public, anon, authenticated, service_role;
revoke all on function private.lock_own_resource(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.copy_resource(uuid, uuid, uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function private.can_read_resource(uuid) to authenticated;
revoke all on function public.new_resource(uuid, uuid, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.save_resource(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.set_resource_visible(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function public.set_resource_links(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.duplicate_resource(uuid) from public, anon, authenticated, service_role;
revoke all on function public.remove_resource(uuid) from public, anon, authenticated, service_role;
grant execute on function public.new_resource(uuid, uuid, integer, text) to authenticated;
grant execute on function public.save_resource(uuid, text, text, text) to authenticated;
grant execute on function public.set_resource_visible(uuid, boolean) to authenticated;
grant execute on function public.set_resource_links(uuid, uuid[]) to authenticated;
grant execute on function public.duplicate_resource(uuid) to authenticated;
grant execute on function public.remove_resource(uuid) to authenticated;
