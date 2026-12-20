-- Files and pictures stored in STEMwise (docs/resources-design.md §3; queue R2).
--
-- A file is one object in the private bucket `content-files`, at
-- <teacher_id>/<sha256 of its bytes>, and one `content_files` row. The same
-- file uploaded twice by a teacher is stored once (the hash). Rich text holds
-- a file by id only, never a link: <div data-file-picture="<id>" …> for a
-- picture and <div data-file="<id>" …> for an attachment card. Links are made
-- on the server when a page is drawn, for the person looking, and expire.
--
-- Who can open a file: its teacher, and anyone who can see an item that
-- uses it, by the same checks as the item (a practice: private.can_read_review;
-- an assessment that isn't archived: private.can_read_test). Which items use
-- which files is kept by triggers on the items' rich text, so saving,
-- duplicating and copying to next school year all keep it right.
-- A file is removed only when nothing uses it.
--
-- Limits: 100 MB a file; 10 GB a teacher, question pictures included.
-- Allowed types: pictures, PDF, Office and OpenDocument files, text, CSV,
-- audio, video, zip. No SVG or HTML: nothing that could run in a page.
--
-- Nothing existing changes: no item uses a file until a teacher adds one.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.content_files (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  path        text not null unique check (char_length(path) between 1 and 200),
  name        text not null check (char_length(name) between 1 and 200),
  mime        text not null check (char_length(mime) between 1 and 120),
  bytes       bigint not null check (bytes between 1 and 104857600),
  width       integer check (width between 1 and 10000),
  height      integer check (height between 1 and 10000),
  created_at  timestamptz not null default now(),
  unique (teacher_id, sha256)
);

create table public.content_file_uses (
  file_id     uuid not null references public.content_files (id) on delete cascade,
  item_kind   text not null check (item_kind in ('review', 'assessment')),
  item_id     uuid not null,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  primary key (file_id, item_kind, item_id)
);
create index content_file_uses_item_idx on public.content_file_uses (item_kind, item_id);

alter table public.content_files enable row level security;
alter table public.content_file_uses enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Who can see a file
-- ---------------------------------------------------------------------------

create function private.can_see_content_item(p_kind text, p_item_id uuid)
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
    else false
  end;
$$;

create function private.can_see_content_file(p_file_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.content_files f where f.id = p_file_id and f.teacher_id = (select auth.uid()))
      or exists (select 1 from public.content_file_uses u
                  where u.file_id = p_file_id and private.can_see_content_item(u.item_kind, u.item_id));
$$;

create function private.can_see_content_object(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.content_files f where f.path = p_name and private.can_see_content_file(f.id));
$$;

-- What a teacher has stored: their files and their question pictures.
-- Called only from functions that run as their owner (the upload check, the meter).
create function private.storage_used(p_teacher_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce((select sum(f.bytes) from public.content_files f where f.teacher_id = p_teacher_id), 0)
       + coalesce((select sum((o.metadata ->> 'size')::bigint) from storage.objects o
                    where o.bucket_id = 'question-pictures' and (storage.foldername(o.name))[1] = p_teacher_id::text), 0)
       + coalesce((select sum((o.metadata ->> 'size')::bigint) from storage.objects o
                    where o.bucket_id = 'content-files' and (storage.foldername(o.name))[1] = p_teacher_id::text
                      and not exists (select 1 from public.content_files f where f.path = o.name)), 0);
$$;

-- A teacher, with room left in their 10 GB.
create function private.content_upload_ok()
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select private.is_teacher() and private.storage_used((select auth.uid())) < 10737418240;
$$;

-- Nothing points at the object any more (no row, or a row no item uses).
create function private.content_object_unused(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select not exists (select 1 from public.content_files f
                       join public.content_file_uses u on u.file_id = f.id
                      where f.path = p_name);
$$;

create policy content_files_select on public.content_files
  for select to authenticated
  using (teacher_id = (select auth.uid()) or private.can_see_content_file(id));

create policy content_file_uses_select on public.content_file_uses
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on table public.content_files, public.content_file_uses from public, anon, authenticated, service_role;
grant select on table public.content_files, public.content_file_uses to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-files', 'content-files', false, 104857600, array[
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'application/pdf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'text/plain', 'text/csv',
  'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm',
  'video/mp4', 'video/webm', 'video/quicktime',
  'application/zip', 'application/x-zip-compressed'
])
on conflict (id) do nothing;

-- A teacher adds files only to their own folder, while they have room.
-- Nobody replaces a file (no update policy); one is removed only by its
-- teacher, and only once nothing uses it.
create policy content_files_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'content-files'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.content_upload_ok());
create policy content_files_read on storage.objects for select to authenticated
  using (bucket_id = 'content-files'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_see_content_object(name)));
create policy content_files_remove on storage.objects for delete to authenticated
  using (bucket_id = 'content-files'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and private.content_object_unused(name));

-- ---------------------------------------------------------------------------
-- 4. Adding a file once it's uploaded
-- ---------------------------------------------------------------------------

-- After the upload: the row for the teacher's object <uid>/<sha256>, made
-- from what Storage recorded (its real size and type). The same hash again
-- gives the row already there. Returns the file's id.
create function public.register_content_file(p_sha256 text, p_name text, p_width integer, p_height integer)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_id   uuid;
  v_path text;
  v_size bigint;
  v_mime text;
  v_name text := left(regexp_replace(coalesce(p_name, ''), '[\u0000-\u001f\u007f/\\]', '', 'g'), 200);
begin
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'mastery_lab: that file could not be read. Try again' using errcode = '22023';
  end if;
  select f.id into v_id from public.content_files f where f.teacher_id = v_uid and f.sha256 = p_sha256;
  if v_id is not null then
    return v_id;
  end if;
  v_path := v_uid::text || '/' || p_sha256;
  select (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' into v_size, v_mime
    from storage.objects o where o.bucket_id = 'content-files' and o.name = v_path;
  if v_size is null then
    raise exception 'mastery_lab: the file didn''t finish uploading. Try again' using errcode = '22023';
  end if;
  if trim(v_name) = '' then
    v_name := 'file';
  end if;
  insert into public.content_files (teacher_id, sha256, path, name, mime, bytes, width, height)
  values (v_uid, p_sha256, v_path, trim(v_name), coalesce(v_mime, 'application/octet-stream'), v_size,
          case when p_width between 1 and 10000 then p_width end,
          case when p_height between 1 and 10000 then p_height end)
  on conflict (teacher_id, sha256) do nothing
  returning id into v_id;
  if v_id is null then
    select f.id into v_id from public.content_files f where f.teacher_id = v_uid and f.sha256 = p_sha256;
  end if;
  return v_id;
end;
$$;

-- What the teacher has stored, in bytes, and their limit.
create function public.my_storage()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object('used', private.storage_used(v_uid), 'limit', 10737418240::bigint);
end;
$$;

-- Removes a file nothing uses (its row); the page then removes the object.
create function public.forget_content_file(p_file_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_path text;
begin
  select f.path into v_path from public.content_files f where f.id = p_file_id and f.teacher_id = v_uid;
  if v_path is null then
    perform private.deny();
  end if;
  if exists (select 1 from public.content_file_uses u where u.file_id = p_file_id) then
    raise exception 'mastery_lab: that file is still used. Remove it from the pages that use it first' using errcode = '22023';
  end if;
  delete from public.content_files f where f.id = p_file_id;
  return v_path;
end;
$$;

revoke all on function public.register_content_file(text, text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function public.my_storage() from public, anon, authenticated, service_role;
revoke all on function public.forget_content_file(uuid) from public, anon, authenticated, service_role;
grant execute on function public.register_content_file(text, text, integer, integer) to authenticated;
grant execute on function public.my_storage() to authenticated;
grant execute on function public.forget_content_file(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Which items use which files (kept by the items' rich text)
-- ---------------------------------------------------------------------------

-- Every file id in rich text: pictures and attachment cards.
create function private.content_file_ids(p_html text)
returns setof uuid
language sql
immutable
set search_path = ''
as $$
  select distinct (m[1])::uuid
    from regexp_matches(coalesce(p_html, ''), 'data-file(?:-picture)?="([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"', 'g') as m;
$$;

-- Items change only through functions that run as their owner (saving
-- settings, duplicating, copying a class), so this runs with their rights.
-- Only the item's own teacher's files count: pasting another teacher's file
-- id gives nothing.
create function private.tg_content_file_uses()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_kind text := TG_ARGV[0];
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
     and f.id in (select private.content_file_ids(new.instructions_html))
  on conflict do nothing;
  return new;
end;
$$;

create trigger reviews_content_file_uses after insert or update of instructions_html on public.reviews
  for each row execute function private.tg_content_file_uses('review');
create trigger reviews_content_file_uses_gone after delete on public.reviews
  for each row execute function private.tg_content_file_uses('review');
create trigger assessments_content_file_uses after insert or update of instructions_html on public.assessments
  for each row execute function private.tg_content_file_uses('assessment');
create trigger assessments_content_file_uses_gone after delete on public.assessments
  for each row execute function private.tg_content_file_uses('assessment');

revoke all on function private.can_see_content_item(text, uuid) from public, anon, authenticated, service_role;
revoke all on function private.can_see_content_file(uuid) from public, anon, authenticated, service_role;
revoke all on function private.can_see_content_object(text) from public, anon, authenticated, service_role;
revoke all on function private.storage_used(uuid) from public, anon, authenticated, service_role;
revoke all on function private.content_upload_ok() from public, anon, authenticated, service_role;
revoke all on function private.content_object_unused(text) from public, anon, authenticated, service_role;
revoke all on function private.content_file_ids(text) from public, anon, authenticated, service_role;
revoke all on function private.tg_content_file_uses() from public, anon, authenticated, service_role;
-- Row and bucket policies call these as the signed-in user.
grant execute on function private.can_see_content_item(text, uuid) to authenticated;
grant execute on function private.can_see_content_file(uuid) to authenticated;
grant execute on function private.can_see_content_object(text) to authenticated;
grant execute on function private.content_upload_ok() to authenticated;
grant execute on function private.content_object_unused(text) to authenticated;
