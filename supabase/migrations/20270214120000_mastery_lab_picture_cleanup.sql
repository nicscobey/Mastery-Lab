-- Cleaning up unused pictures and files (docs/review/picture-cleanup.md;
-- "Waiting for you" item 9, answered "clean up").
--
-- A picture uploaded in an editor but never saved, or brought in by a Canvas
-- import that was then cancelled, stays in storage and counts toward the
-- teacher's storage. Once a day (Vercel Cron, /api/picture-cleanup) STEMwise
-- removes the files nothing points at that are more than 2 days old, and
-- writes each one in a log the teacher reads beside their storage meter.
--
-- Only two buckets, named here and nowhere else: `question-pictures` (P1,
-- bank and video question pictures) and `content-files` (R2: pictures and
-- files in instructions, resources, the syllabus, unit File items, Canvas
-- pages). No other bucket is ever listed, claimed or removed from.
--
-- How a run goes (fails closed at every step: a check that can't read what
-- it needs raises, and nothing is removed):
--   1. claim_unused_files (anon, with the server's job key, the same key the
--      school calendar sync uses): picks files older than 2 days that
--      nothing points at, writes a claim for each (private.file_cleanup_claims)
--      and, for a content file, forgets its content_files row.
--   2. The app removes the claimed files through Supabase Storage (so the
--      stored bytes go too, not just the storage.objects rows). The bucket
--      lets anon remove a file only while it's claimed (10 minutes) and still
--      unused at that moment (checked again then).
--   3. finish_file_cleanup: each claimed file that's gone is logged for its
--      teacher; one still there (Storage refused, or it became used) is kept.
--
-- "Nothing points at it", for a file in a teacher's folder:
--   * question-pictures: no bank or video question picture row has its path
--     (private.question_picture_unused, as the bucket's remove rule), and no
--     Canvas import still under way lists it (course_imports.pictures);
--   * content-files: no use (content_file_uses: practice and assessment
--     instructions, resources, syllabi, unit File items), no row anywhere
--     that refers to it by a foreign key, no Canvas import under way lists
--     it (course_imports.files), and it wasn't added again (by hash) in the
--     last 2 days;
--   * and for both, belt and braces: its id (and a content file's hash)
--     appears in no text or JSON column of any table in public or private,
--     apart from the file's own content_files row, the cleanup's own log and
--     claims, and finished or cancelled imports' maps. A marker left in a
--     draft, a pending video edit, a passage, an answer: all count as used.
--   * Files whose name isn't one STEMwise makes (<teacher id>/<uuid>.webp or
--     .jpg; <teacher id>/<sha256>), or whose folder isn't a profile, are
--     never chosen.
-- The 2-day rule protects uploads in progress and import previews.
--
-- Changes to what exists: content_files gets last_added_at (now() for
-- existing rows, so nothing already stored is removed for 2 days after this
-- goes live), and register_content_file sets it when a teacher adds the same
-- file again. Nothing about scores, grades, attempts or answers changes.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

alter table public.content_files add column last_added_at timestamptz not null default now();

-- What was removed: one row a file, read by its teacher only.
create table public.file_cleanups (
  id          bigint generated always as identity primary key,
  teacher_id  uuid not null references public.profiles (id) on delete cascade,
  bucket_id   text not null check (bucket_id in ('question-pictures', 'content-files')),
  kind        text not null check (kind in ('picture', 'file')),
  file_name   text check (file_name is null or char_length(file_name) <= 200),
  bytes       bigint not null default 0 check (bytes >= 0),
  removed_at  timestamptz not null default now()
);
create index file_cleanups_teacher_idx on public.file_cleanups (teacher_id, removed_at desc);

alter table public.file_cleanups enable row level security;
create policy file_cleanups_select on public.file_cleanups
  for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on table public.file_cleanups from public, anon, authenticated, service_role;
grant select on table public.file_cleanups to authenticated;

-- Files picked for removal by a run, until it finishes.
create table private.file_cleanup_claims (
  bucket_id   text not null check (bucket_id in ('question-pictures', 'content-files')),
  name        text not null,
  teacher_id  uuid not null,
  kind        text not null check (kind in ('picture', 'file')),
  file_name   text,
  bytes       bigint not null default 0,
  claimed_at  timestamptz not null default now(),
  primary key (bucket_id, name)
);
alter table private.file_cleanup_claims enable row level security;
revoke all on table private.file_cleanup_claims from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. A teacher adding the same file again keeps it
-- ---------------------------------------------------------------------------

-- As in 20270124120000, and the same hash again marks the file as just added
-- (the editor holds it now, even if nothing is saved yet).
create or replace function public.register_content_file(p_sha256 text, p_name text, p_width integer, p_height integer)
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
    update public.content_files f set last_added_at = now() where f.id = v_id;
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
    update public.content_files f set last_added_at = now() where f.id = v_id;
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Is it pointed at?
-- ---------------------------------------------------------------------------

-- Of these tokens (file ids and hashes: hex and dashes only), the ones that
-- appear anywhere in a text or JSON column of a table in public or private,
-- except the file's own row, the cleanup's own tables and finished or
-- cancelled imports' maps (checked by the caller, by import status).
-- A table that can't be read raises: the run stops and removes nothing.
create function private.file_tokens_in_use(p_tokens text[])
returns setof text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_re    text;
  v_col   record;
  v_hits  text[];
  v_found text[] := '{}';
begin
  if coalesce(cardinality(p_tokens), 0) = 0 then
    return;
  end if;
  if exists (select 1 from unnest(p_tokens) t where t is null or t !~ '^[0-9a-f-]{32,64}$') then
    raise exception 'mastery_lab: invalid file token' using errcode = '22023';
  end if;
  v_re := '(' || array_to_string(p_tokens, '|') || ')';
  for v_col in
    select n.nspname as sch, c.relname as tbl, a.attname as col
      from pg_catalog.pg_attribute a
      join pg_catalog.pg_class c on c.oid = a.attrelid
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'private')
       and c.relkind in ('r', 'p', 'm')
       and a.attnum > 0 and not a.attisdropped
       and a.atttypid in ('text'::regtype, 'character varying'::regtype, 'jsonb'::regtype, 'json'::regtype,
                          'text[]'::regtype, 'character varying[]'::regtype, 'jsonb[]'::regtype)
       and not (n.nspname = 'public' and c.relname in ('content_files', 'file_cleanups'))
       and not (n.nspname = 'private' and c.relname = 'file_cleanup_claims')
       and not (n.nspname = 'public' and c.relname = 'course_imports' and a.attname in ('pictures', 'files'))
  loop
    execute format('select array_agg(distinct lower(m[1])) from %I.%I t, regexp_matches(t.%I::text, $1, ''gi'') m',
                   v_col.sch, v_col.tbl, v_col.col)
      using v_re into v_hits;
    v_found := v_found || coalesce(v_hits, '{}');
  end loop;
  return query select distinct x from unnest(v_found) x;
end;
$$;

-- Of these content file ids, the ones a row anywhere refers to by a foreign
-- key (content_file_uses, unit_notes.file_id, and any added later).
create function private.content_file_ids_referenced(p_ids uuid[])
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_fk   record;
  v_hits uuid[];
  v_all  uuid[] := '{}';
begin
  if coalesce(cardinality(p_ids), 0) = 0 then
    return;
  end if;
  for v_fk in
    select con.conrelid::regclass::text as tbl, a.attname as col
      from pg_catalog.pg_constraint con
      join pg_catalog.pg_attribute a on a.attrelid = con.conrelid and a.attnum = con.conkey[1]
     where con.contype = 'f' and con.confrelid = 'public.content_files'::regclass
  loop
    execute format('select array_agg(distinct t.%I) from %s t where t.%I = any ($1)', v_fk.col, v_fk.tbl, v_fk.col)
      using p_ids into v_hits;
    v_all := v_all || coalesce(v_hits, '{}');
  end loop;
  return query select distinct x from unnest(v_all) x;
end;
$$;

-- A Canvas import still under way (not done, not cancelled) lists this picture or file.
create function private.import_holds_file(p_bucket text, p_name text, p_file_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case p_bucket
    when 'question-pictures' then exists (
      select 1 from public.course_imports i, jsonb_each(i.pictures) e
       where i.status not in ('done', 'canceled') and e.value ->> 'path' = p_name)
    when 'content-files' then p_file_id is not null and exists (
      select 1 from public.course_imports i, jsonb_each(i.files) e
       where i.status not in ('done', 'canceled') and e.value ->> 'id' = p_file_id::text)
    else true
  end;
$$;

-- ---------------------------------------------------------------------------
-- 4. A run
-- ---------------------------------------------------------------------------

-- Each claimed file: gone from storage, logged for its teacher; still there,
-- kept (unclaimed). Only claims older than p_older_than.
create function private.settle_file_cleanup_claims(p_older_than interval)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_removed integer;
  v_bytes   bigint;
  v_kept    integer;
begin
  with gone as (
    delete from private.file_cleanup_claims c
     where c.claimed_at <= now() - p_older_than
       and not exists (select 1 from storage.objects o where o.bucket_id = c.bucket_id and o.name = c.name)
    returning c.*
  ), logged as (
    insert into public.file_cleanups (teacher_id, bucket_id, kind, file_name, bytes)
    select g.teacher_id, g.bucket_id, g.kind, g.file_name, g.bytes
      from gone g
     where exists (select 1 from public.profiles p where p.id = g.teacher_id)
    returning bytes
  )
  select count(*), coalesce(sum(bytes), 0) into v_removed, v_bytes from logged;
  delete from private.file_cleanup_claims c where c.claimed_at <= now() - p_older_than;
  get diagnostics v_kept = row_count;
  return jsonb_build_object('removed', v_removed, 'bytes', v_bytes, 'kept', v_kept);
end;
$$;

-- Step 1: claim the unused files older than 2 days (up to p_limit), all
-- teachers' or one teacher's. Returns what the app should remove.
create function public.claim_unused_files(p_key text, p_teacher_id uuid default null, p_limit integer default 100)
returns table (bucket_id text, name text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 100), 1), 200);
  v_tokens text[];
  v_used text[];
  v_refs uuid[];
begin
  perform private.check_calendar_sync_key(p_key);
  -- One run at a time.
  perform pg_advisory_xact_lock(hashtext('mastery_lab:file_cleanup'));
  -- A run that stopped part-way: settle its claims first.
  perform private.settle_file_cleanup_claims(interval '10 minutes');

  create temporary table if not exists pg_temp.cleanup_candidates (
    bucket_id text, name text, teacher_id uuid, token text, file_id uuid,
    kind text, file_name text, bytes bigint
  ) on commit drop;
  truncate pg_temp.cleanup_candidates;

  -- Question pictures: <teacher>/<picture id>.webp|.jpg, no picture row, no import under way.
  insert into pg_temp.cleanup_candidates
  select o.bucket_id, o.name, split_part(o.name, '/', 1)::uuid, lower(substring(o.name from '/([0-9a-fA-F-]{36})\.')),
         null, 'picture', null, coalesce((o.metadata ->> 'size')::bigint, 0)
    from storage.objects o
   where o.bucket_id = 'question-pictures'
     and o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(webp|jpe?g)$'
     and o.created_at < now() - interval '2 days'
     and (p_teacher_id is null or split_part(o.name, '/', 1) = p_teacher_id::text)
     and exists (select 1 from public.profiles p where p.id::text = split_part(o.name, '/', 1))
     and private.question_picture_unused(o.name)
     and not private.import_holds_file(o.bucket_id, o.name, null)
     and not exists (select 1 from private.file_cleanup_claims c where c.bucket_id = o.bucket_id and c.name = o.name)
   order by o.created_at
   limit v_limit;

  -- Content files: <teacher>/<sha256>; its row (if any) not used, not added again lately.
  insert into pg_temp.cleanup_candidates
  select o.bucket_id, o.name, split_part(o.name, '/', 1)::uuid, split_part(o.name, '/', 2), f.id,
         case when coalesce(f.mime, o.metadata ->> 'mimetype', '') like 'image/%' then 'picture' else 'file' end,
         f.name, coalesce(f.bytes, (o.metadata ->> 'size')::bigint, 0)
    from storage.objects o
    left join public.content_files f on f.path = o.name
   where o.bucket_id = 'content-files'
     and o.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{64}$'
     and o.created_at < now() - interval '2 days'
     and (p_teacher_id is null or split_part(o.name, '/', 1) = p_teacher_id::text)
     and exists (select 1 from public.profiles p where p.id::text = split_part(o.name, '/', 1))
     and (f.id is null or (f.teacher_id::text = split_part(o.name, '/', 1) and f.last_added_at < now() - interval '2 days'))
     and not exists (select 1 from public.content_file_uses u where u.file_id = f.id)
     and not private.import_holds_file(o.bucket_id, o.name, f.id)
     and not exists (select 1 from private.file_cleanup_claims c where c.bucket_id = o.bucket_id and c.name = o.name)
   order by o.created_at
   limit v_limit;

  -- Belt and braces: referred to by a foreign key, or named anywhere.
  select coalesce(array_agg(c.file_id), '{}') into v_refs from pg_temp.cleanup_candidates c where c.file_id is not null;
  delete from pg_temp.cleanup_candidates c
   where c.file_id in (select private.content_file_ids_referenced(v_refs));
  select coalesce(array_agg(t), '{}') into v_tokens
    from (select c.token as t from pg_temp.cleanup_candidates c
          union select c.file_id::text from pg_temp.cleanup_candidates c where c.file_id is not null) x;
  select coalesce(array_agg(u), '{}') into v_used from private.file_tokens_in_use(v_tokens) u;
  delete from pg_temp.cleanup_candidates c
   where c.token = any (v_used) or c.file_id::text = any (v_used);

  -- Claim them; a content file's row goes now, so the bucket's check (no row)
  -- refuses the removal if the teacher adds the same file again meanwhile.
  insert into private.file_cleanup_claims (bucket_id, name, teacher_id, kind, file_name, bytes)
  select c.bucket_id, c.name, c.teacher_id, c.kind, left(c.file_name, 200), c.bytes from pg_temp.cleanup_candidates c
  on conflict do nothing;
  delete from public.content_files f
   where f.id in (select c.file_id from pg_temp.cleanup_candidates c where c.file_id is not null);

  return query select c.bucket_id, c.name from pg_temp.cleanup_candidates c order by c.bucket_id, c.name;
end;
$$;

-- Step 3: log what's gone, keep what's still there.
create function public.finish_file_cleanup(p_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.check_calendar_sync_key(p_key);
  perform pg_advisory_xact_lock(hashtext('mastery_lab:file_cleanup'));
  return private.settle_file_cleanup_claims(interval '0');
end;
$$;

-- The bucket's rule for step 2: a claimed file (in the last 10 minutes) that
-- is still unused right now. Called by the storage policies below as anon.
create function public.file_cleanup_may_remove(p_bucket text, p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select p_bucket in ('question-pictures', 'content-files')
     and exists (select 1 from private.file_cleanup_claims c
                  where c.bucket_id = p_bucket and c.name = p_name and c.claimed_at > now() - interval '10 minutes')
     and case p_bucket
           when 'question-pictures' then private.question_picture_unused(p_name)
                                         and not private.import_holds_file(p_bucket, p_name, null)
           when 'content-files' then not exists (select 1 from public.content_files f where f.path = p_name)
           else false
         end;
$$;

create policy file_cleanup_read on storage.objects for select to anon
  using (bucket_id in ('question-pictures', 'content-files') and public.file_cleanup_may_remove(bucket_id, name));
create policy file_cleanup_remove on storage.objects for delete to anon
  using (bucket_id in ('question-pictures', 'content-files') and public.file_cleanup_may_remove(bucket_id, name));

-- ---------------------------------------------------------------------------
-- 5. What the teacher sees
-- ---------------------------------------------------------------------------

-- The last 5 days something was removed, newest first (school time):
-- [{day, pictures, files, bytes}].
create function public.my_file_cleanups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('day', d.day, 'pictures', d.pictures, 'files', d.files, 'bytes', d.bytes) order by d.day desc)
      from (select (c.removed_at at time zone 'America/Los_Angeles')::date as day,
                   count(*) filter (where c.kind = 'picture') as pictures,
                   count(*) filter (where c.kind = 'file') as files,
                   sum(c.bytes) as bytes
              from public.file_cleanups c
             where c.teacher_id = v_uid
             group by 1
             order by 1 desc
             limit 5) d), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Privileges
-- ---------------------------------------------------------------------------

revoke all on function private.file_tokens_in_use(text[]) from public, anon, authenticated, service_role;
revoke all on function private.content_file_ids_referenced(uuid[]) from public, anon, authenticated, service_role;
revoke all on function private.import_holds_file(text, text, uuid) from public, anon, authenticated, service_role;
revoke all on function private.settle_file_cleanup_claims(interval) from public, anon, authenticated, service_role;
revoke all on function public.claim_unused_files(text, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function public.finish_file_cleanup(text) from public, anon, authenticated, service_role;
revoke all on function public.file_cleanup_may_remove(text, text) from public, anon, authenticated, service_role;
revoke all on function public.my_file_cleanups() from public, anon, authenticated, service_role;
-- The daily job runs as anon with the job key; the bucket rule runs as anon.
grant execute on function public.claim_unused_files(text, uuid, integer) to anon;
grant execute on function public.finish_file_cleanup(text) to anon;
grant execute on function public.file_cleanup_may_remove(text, text) to anon;
grant execute on function public.my_file_cleanups() to authenticated;
