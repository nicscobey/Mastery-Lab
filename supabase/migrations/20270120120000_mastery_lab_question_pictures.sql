-- Pictures in questions (docs/number-and-picture-questions-design.md, Part 2;
-- queue P1).
--
-- A picture is a file in the private bucket `question-pictures`
-- (<teacher_id>/<picture id>.webp) and a `question_pictures` row. The text
-- (the question, a choice or the explanation) holds a marker line
-- [[picture:<id>]] where the picture goes; the row says which file, its size
-- and its description. A picture's place is wherever its marker is.
--
-- Who can see a picture (its row, and a link to its file):
--   * the question's teacher;
--   * a student the question was dealt to, in practice or a test, except
--     explanation pictures, which wait until the student has answered the
--     question in practice (the only place a student sees an explanation).
-- Pictures join the I6 freeze: an issued question's pictures don't change.
-- A copy of a question (copied_from_id or revised_from_id) gets the same
-- pictures, pointing at the same files. A file is removed only when no
-- picture row points at it.
-- Nothing existing changes: no question has a picture until a teacher adds one.

-- ---------------------------------------------------------------------------
-- 1. The table
-- ---------------------------------------------------------------------------

create table public.question_pictures (
  question_id uuid not null references public.questions (id) on delete cascade,
  id          uuid not null,
  teacher_id  uuid not null references public.profiles (id) on delete restrict,
  place       text not null check (place in ('prompt', 'choice', 'explanation')),
  path        text not null check (char_length(path) between 1 and 200),
  width       integer not null check (width between 1 and 4000),
  height      integer not null check (height between 1 and 4000),
  alt_text    text not null default '' check (char_length(alt_text) <= 300),
  bytes       integer not null check (bytes between 1 and 2097152),
  created_at  timestamptz not null default now(),
  primary key (question_id, id)
);
create index question_pictures_path_idx on public.question_pictures (path);
create index question_pictures_teacher_idx on public.question_pictures (teacher_id);

alter table public.question_pictures enable row level security;

-- ---------------------------------------------------------------------------
-- 2. Who can see a picture
-- ---------------------------------------------------------------------------

create function private.can_see_question_picture(p_question_id uuid, p_place text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or (p_place <> 'explanation'
          and (exists (select 1 from public.attempt_items ai
                        where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
               or exists (select 1 from public.assessment_attempt_items i
                           where i.question_id = p_question_id and i.student_id = (select auth.uid()))))
      or (p_place = 'explanation'
          and exists (select 1 from public.question_responses r
                       where r.question_id = p_question_id and r.student_id = (select auth.uid())));
$$;

-- A file in the bucket: someone who can see any picture row pointing at it.
create function private.can_see_question_picture_file(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.question_pictures p
                  where p.path = p_name and private.can_see_question_picture(p.question_id, p.place));
$$;

-- A teacher, with room left in their 1 GB of pictures.
create function private.question_picture_upload_ok()
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select private.is_teacher()
     and (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) < 1073741824
            from storage.objects o
           where o.bucket_id = 'question-pictures' and (storage.foldername(o.name))[1] = (select auth.uid())::text);
$$;

-- Nothing points at the file any more.
create function private.question_picture_unused(p_name text)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select not exists (select 1 from public.question_pictures p where p.path = p_name);
$$;

create policy question_pictures_select on public.question_pictures
  for select to authenticated
  using (private.can_see_question_picture(question_id, place));

revoke all on table public.question_pictures from public, anon, authenticated, service_role;
grant select on table public.question_pictures to authenticated;

-- ---------------------------------------------------------------------------
-- 3. The bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('question-pictures', 'question-pictures', false, 2097152, array['image/webp', 'image/jpeg'])
on conflict (id) do nothing;

-- A teacher adds pictures only to their own folder, while they have room.
-- Nobody replaces a file (no update policy); one is removed only by its
-- teacher, and only once no question uses it.
create policy question_pictures_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'question-pictures'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.question_picture_upload_ok());
create policy question_pictures_read on storage.objects for select to authenticated
  using (bucket_id = 'question-pictures'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_see_question_picture_file(name)));
create policy question_pictures_remove on storage.objects for delete to authenticated
  using (bucket_id = 'question-pictures'
         and (storage.foldername(name))[1] = (select auth.uid())::text
         and private.question_picture_unused(name));

-- ---------------------------------------------------------------------------
-- 4. Saving a question's pictures
-- ---------------------------------------------------------------------------

-- The ids of the picture markers in a text, in order.
create function private.picture_markers(p_text text)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(m[1]::uuid order by n), '{}')
    from regexp_matches(coalesce(p_text, ''), '^\[\[picture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]\]\r?$', 'gn')
         with ordinality as r(m, n);
$$;

-- Sets a question's pictures to exactly these: [{id, path, width, height, alt}].
-- Every marker in the question's text needs one, and each one needs its
-- marker. A new file must be the caller's own, already uploaded. Returns the
-- files this question no longer uses that nothing else uses either, so the
-- page can remove them.
create function public.set_question_pictures(p_question_id uuid, p_pictures jsonb)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_q        public.questions;
  v_prompt   uuid[];
  v_choices  uuid[];
  v_expl     uuid[];
  v_all      uuid[];
  v_p        jsonb;
  v_id       uuid;
  v_path     text;
  v_old      text;
  v_bytes    bigint;
  v_ids      uuid[] := '{}';
  v_before   text[];
begin
  select * into v_q from public.questions q where q.id = p_question_id and q.teacher_id = v_uid for update;
  if v_q.id is null then
    perform private.deny();
  end if;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_q.objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_pictures, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_pictures) > 20 then
    raise exception 'mastery_lab: a question can have up to 20 pictures' using errcode = '22023';
  end if;

  v_prompt := private.picture_markers(v_q.prompt);
  select coalesce(array_agg(x order by ch.position, o.n), '{}') into v_choices
    from public.question_choices ch, unnest(private.picture_markers(ch.body)) with ordinality o(x, n)
   where ch.question_id = p_question_id;
  select private.picture_markers(k.explanation) into v_expl from public.question_answer_keys k where k.question_id = p_question_id;
  v_expl := coalesce(v_expl, '{}');
  v_all := v_prompt || v_choices || v_expl;
  if (select count(*) from unnest(v_all)) <> (select count(distinct x) from unnest(v_all) x) then
    raise exception 'mastery_lab: each picture can be in the question only once' using errcode = '22023';
  end if;

  select coalesce(array_agg(p.path), '{}') into v_before from public.question_pictures p where p.question_id = p_question_id;

  -- I6: an issued question's pictures are frozen, like its text.
  if v_q.first_issued_at is not null then
    if (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'width', p.width, 'height', p.height, 'alt', p.alt_text) order by p.id), '[]'::jsonb)
          from public.question_pictures p where p.question_id = p_question_id)
       is distinct from
       (select coalesce(jsonb_agg(jsonb_build_object('id', (e ->> 'id')::uuid, 'path', e ->> 'path', 'width', (e ->> 'width')::integer,
                                                     'height', (e ->> 'height')::integer, 'alt', coalesce(btrim(e ->> 'alt'), ''))
                                  order by (e ->> 'id')::uuid), '[]'::jsonb)
          from jsonb_array_elements(p_pictures) e) then
      raise exception 'mastery_lab: question % has been issued and is frozen', p_question_id using errcode = '55000';
    end if;
    return '{}';
  end if;

  for v_p in select value from jsonb_array_elements(p_pictures) loop
    begin
      v_id := (v_p ->> 'id')::uuid;
    exception when others then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end;
    if v_id is null or not (v_id = any (v_all)) then
      raise exception 'mastery_lab: a picture isn''t in the question any more; add it again' using errcode = '22023';
    end if;
    v_ids := v_ids || v_id;
    v_path := v_p ->> 'path';
    select p.path into v_old from public.question_pictures p where p.question_id = p_question_id and p.id = v_id;
    if v_old is distinct from v_path then
      -- A new file: the caller's own upload.
      select (o.metadata ->> 'size')::bigint into v_bytes
        from storage.objects o
       where o.bucket_id = 'question-pictures' and o.name = v_path
         and (storage.foldername(o.name))[1] = v_uid::text;
      if v_bytes is null then
        raise exception 'mastery_lab: a picture didn''t finish uploading; add it again' using errcode = '22023';
      end if;
    else
      select p.bytes into v_bytes from public.question_pictures p where p.question_id = p_question_id and p.id = v_id;
    end if;
    if coalesce((v_p ->> 'width')::integer, 0) not between 1 and 4000 or coalesce((v_p ->> 'height')::integer, 0) not between 1 and 4000 then
      raise exception 'mastery_lab: that picture couldn''t be saved; add it again' using errcode = '22023';
    end if;
    if char_length(coalesce(btrim(v_p ->> 'alt'), '')) > 300 then
      raise exception 'mastery_lab: a picture''s description can be at most 300 characters' using errcode = '22023';
    end if;
    insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    values (p_question_id, v_id, v_uid,
            case when v_id = any (v_prompt) then 'prompt' when v_id = any (v_choices) then 'choice' else 'explanation' end,
            v_path, (v_p ->> 'width')::integer, (v_p ->> 'height')::integer, coalesce(btrim(v_p ->> 'alt'), ''), greatest(1, least(v_bytes, 2097152)))
    on conflict (question_id, id) do update
       set place = excluded.place, path = excluded.path, width = excluded.width, height = excluded.height,
           alt_text = excluded.alt_text, bytes = excluded.bytes;
  end loop;
  if exists (select 1 from unnest(v_all) x where not (x = any (v_ids))) then
    raise exception 'mastery_lab: a picture in the question is missing; add it again' using errcode = '22023';
  end if;
  delete from public.question_pictures p where p.question_id = p_question_id and not (p.id = any (v_ids));

  return array(select distinct b from unnest(v_before) b
                where (storage.foldername(b))[1] = v_uid::text
                  and not exists (select 1 from public.question_pictures p where p.path = b));
end;
$$;

revoke all on function public.set_question_pictures(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.set_question_pictures(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Copies keep their pictures
-- ---------------------------------------------------------------------------

-- A question made as a copy (copy_skill, duplicate_assessment) or a revised
-- copy (duplicate_question) gets the same pictures, pointing at the same files.
-- It runs as whoever made the copy: only functions that run as their owner
-- (postgres) make questions.
create function private.tg_questions_copy_pictures()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  insert into public.question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
  select new.id, p.id, new.teacher_id, p.place, p.path, p.width, p.height, p.alt_text, p.bytes
    from public.question_pictures p
   where p.question_id = coalesce(new.revised_from_id, new.copied_from_id);
  return null;
end;
$$;

create trigger questions_copy_pictures after insert on public.questions
  for each row when (new.revised_from_id is not null or new.copied_from_id is not null)
  execute function private.tg_questions_copy_pictures();

revoke all on function private.tg_questions_copy_pictures() from public, anon, authenticated, service_role;
revoke all on function private.can_see_question_picture(uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.can_see_question_picture_file(text) from public, anon, authenticated, service_role;
revoke all on function private.question_picture_upload_ok() from public, anon, authenticated, service_role;
revoke all on function private.question_picture_unused(text) from public, anon, authenticated, service_role;
revoke all on function private.picture_markers(text) from public, anon, authenticated, service_role;
-- Policies run as the signed-in user: they call these. Priced as slow, so
-- the ids are looked up first (migration 20270101120000).
grant execute on function private.can_see_question_picture(uuid, text) to authenticated;
grant execute on function private.can_see_question_picture_file(text) to authenticated;
grant execute on function private.question_picture_upload_ok() to authenticated;
grant execute on function private.question_picture_unused(text) to authenticated;
