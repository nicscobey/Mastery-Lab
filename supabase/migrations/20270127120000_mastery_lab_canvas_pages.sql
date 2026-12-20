-- R5: Canvas pages, assignments, the syllabus and files come over
-- (docs/resources-design.md §6).
--
-- Pages become draft resources in their unit; the front page a pinned one;
-- assignments resources with their instructions; the syllabus fills the
-- Syllabus tab. The files they use were uploaded by the browser during
-- review (the teacher's own stored files, R2), and are listed on the import.
--
-- Two steps, so links between pages can point at what the import made:
-- import_course_page makes each one empty, then fill_course_page puts in its
-- text once every page has an address.
--
-- Nothing existing changes: earlier imports have no page items, and these
-- only add allowed values.

-- ---------------------------------------------------------------------------
-- 1. What an import can hold
-- ---------------------------------------------------------------------------

alter table public.course_import_items drop constraint course_import_items_kind_check;
alter table public.course_import_items add constraint course_import_items_kind_check
  check (kind in ('unit', 'skill', 'quiz', 'page'));
alter table public.course_import_items drop constraint course_import_items_result_kind_check;
alter table public.course_import_items add constraint course_import_items_result_kind_check
  check (result_kind in ('unit', 'skill', 'practice', 'assessment', 'resource', 'syllabus'));
alter table public.canvas_links drop constraint canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus'));

-- The export's files, as uploaded during review: path -> {"id": file} or
-- {"problem": "missing" | "unusable"}.
alter table public.course_imports add column files jsonb not null default '{}'::jsonb
  check (jsonb_typeof(files) = 'object');

-- ---------------------------------------------------------------------------
-- 2. Review: the files the browser uploaded
-- ---------------------------------------------------------------------------

create function public.save_course_import_files(p_import_id uuid, p_files jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_file   text;
  v_val    jsonb;
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status <> 'review' then
    raise exception 'mastery_lab: this import isn''t being reviewed' using errcode = '55000';
  end if;
  if jsonb_typeof(coalesce(p_files, 'null'::jsonb)) <> 'object' then
    raise exception 'mastery_lab: invalid files' using errcode = '22023';
  end if;
  for v_file, v_val in select * from jsonb_each(p_files) loop
    if char_length(v_file) not between 15 and 1000 or left(v_file, 14) <> 'web_resources/' or jsonb_typeof(v_val) <> 'object' then
      raise exception 'mastery_lab: invalid files' using errcode = '22023';
    end if;
    if v_val ? 'problem' then
      if v_val <> jsonb_build_object('problem', v_val ->> 'problem') or v_val ->> 'problem' not in ('missing', 'unusable') then
        raise exception 'mastery_lab: invalid files' using errcode = '22023';
      end if;
    else
      if v_val - 'id' <> '{}'::jsonb or jsonb_typeof(v_val -> 'id') <> 'string'
         or (v_val ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'mastery_lab: invalid files' using errcode = '22023';
      end if;
      -- The caller's own stored file.
      if not exists (select 1 from public.content_files f where f.id = (v_val ->> 'id')::uuid and f.teacher_id = v_uid) then
        raise exception 'mastery_lab: a file didn''t finish uploading' using errcode = '22023';
      end if;
    end if;
  end loop;
  update public.course_imports i set files = i.files || p_files, updated_at = now() where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Import: make each page (empty for now)
-- ---------------------------------------------------------------------------

create function public.import_course_page(p_import_id uuid, p_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_item   public.course_import_items;
  v_course uuid;
  v_unit   uuid;
  v_id     uuid;
  v_role   text;
  v_kind   text;
  v_s      public.course_syllabi;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id and i.kind = 'page' for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_role := v_item.content ->> 'role';
  v_kind := case when v_role = 'syllabus' then 'syllabus' else 'resource' end;

  -- Brought over before: the teacher may have changed it since, so it stays as it is.
  if v_kind = 'resource' then
    select l.target_id into v_id from public.canvas_links l
      join public.resources r on r.id = l.target_id
      join public.activities a on a.resource_id = r.id and a.course_id = v_course and a.archived_at is null
     where l.course_id = v_course and l.kind = 'resource' and l.source_id = v_item.source_id;
  else
    select s.id into v_id from public.course_syllabi s where s.course_id = v_course and btrim(s.body_text) <> '';
  end if;
  if v_id is not null then
    update public.course_import_items i
       set status = 'skipped', result_id = v_id, result_kind = v_kind,
           notes = i.notes || jsonb_build_array(jsonb_build_object('code', case v_kind when 'syllabus' then 'syllabus-already-written' else 'page-already-here' end)),
           content = jsonb_build_object('slug', i.content -> 'slug')
     where i.id = v_item.id;
    return;
  end if;

  if v_kind = 'syllabus' then
    v_s := private.own_syllabus(v_course, v_uid);
    v_id := v_s.id;
  else
    if v_item.unit_source_id is not null then
      select i.result_id into v_unit from public.course_import_items i
       where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_item.unit_source_id and i.status = 'imported';
      if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = v_course) then
        v_unit := null;
      end if;
    end if;
    v_id := public.new_resource(v_course, v_unit, null, coalesce(nullif(btrim(v_item.title), ''), 'Page'));
    -- The front page, and the class's files, stay at the top for students.
    if v_role = 'front' or v_item.source_id = 'files:class' then
      perform public.set_resource_pinned(v_id, true);
    end if;
  end if;

  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, v_kind, v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  -- The text comes next (fill_course_page), once every page has an address.
  update public.course_import_items i
     set status = 'imported', result_id = v_id, result_kind = v_kind
   where i.id = v_item.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Import: put in a page's text, its links now pointing at STEMwise
-- ---------------------------------------------------------------------------

create function public.fill_course_page(p_import_id uuid, p_token uuid, p_item_id uuid, p_html text, p_text text, p_notes jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_item   public.course_import_items;
  v_title  text;
  v_note   jsonb;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id and i.kind = 'page' for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  -- Done already, or not made.
  if v_item.status <> 'imported' or not (v_item.content ? 'html') then
    return;
  end if;
  if jsonb_typeof(coalesce(p_notes, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_notes, '[]'::jsonb)) > 20 then
    raise exception 'mastery_lab: invalid notes' using errcode = '22023';
  end if;
  for v_note in select * from jsonb_array_elements(coalesce(p_notes, '[]'::jsonb)) loop
    if jsonb_typeof(v_note) <> 'object' or jsonb_typeof(v_note -> 'code') <> 'string'
       or char_length(v_note ->> 'code') > 40 or v_note - 'code' - 'count' - 'text' <> '{}'::jsonb
       or char_length(coalesce(v_note ->> 'text', '')) > 300 then
      raise exception 'mastery_lab: invalid notes' using errcode = '22023';
    end if;
  end loop;

  if v_item.result_kind = 'syllabus' then
    perform public.save_syllabus(v_import.course_id, coalesce(p_html, ''), coalesce(p_text, ''));
  else
    -- The teacher may have removed it while the import ran.
    select r.title into v_title from public.resources r
      join public.activities a on a.resource_id = r.id and a.course_id = v_import.course_id
     where r.id = v_item.result_id and r.teacher_id = v_uid;
    if v_title is not null then
      perform public.save_resource(v_item.result_id, v_title, coalesce(p_html, ''), coalesce(p_text, ''));
    end if;
  end if;
  update public.course_import_items i
     set notes = i.notes || coalesce(p_notes, '[]'::jsonb), content = jsonb_build_object('slug', i.content -> 'slug')
   where i.id = v_item.id;
end;
$$;

-- finish_course_import refuses while a page still waits for its text.
create or replace function public.finish_course_import(p_import_id uuid, p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  if exists (select 1 from public.course_import_items i
              where i.import_id = p_import_id
                and (i.status = 'waiting' or (i.kind = 'page' and i.status = 'imported' and i.content ? 'html'))) then
    raise exception 'mastery_lab: some items aren''t imported yet' using errcode = '55000';
  end if;
  update public.course_import_items i set content = '{}'::jsonb where i.import_id = p_import_id;
  update public.course_imports i
     set status = 'done', lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Grants
-- ---------------------------------------------------------------------------

revoke all on function public.save_course_import_files(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function public.import_course_page(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.fill_course_page(uuid, uuid, uuid, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_course_import_files(uuid, jsonb) to authenticated;
grant execute on function public.import_course_page(uuid, uuid, uuid) to authenticated;
grant execute on function public.fill_course_page(uuid, uuid, uuid, text, text, jsonb) to authenticated;
