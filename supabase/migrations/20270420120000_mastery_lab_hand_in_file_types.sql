-- What students can hand in: photos, PDF files, Word files (Nic, 2026-12-23;
-- docs/hand-in-file-types-design.md).
--
--   1. hand_ins.file_types, and the class's default for new hand-ins
--      (courses.hand_in_file_types). Both start at photos and PDF files, so
--      hand-ins already made work as before.
--   2. The teacher's functions save and copy it.
--   3. A page made from a Word file remembers the file itself
--      (hand_in_pages.original_path and original_name): the page is a picture,
--      like a photo, and the teacher can download the original.
--   4. A type the teacher isn't taking is refused when it's added. Pages
--      already added, or handed in, stay.
--   5. A Canvas import keeps the types each assignment took.
--
-- Database first: the old app keeps working. Undo: put the functions and the
-- view back, then drop the four columns.

-- ---------------------------------------------------------------------------
-- 1. The setting
-- ---------------------------------------------------------------------------

alter table public.courses
  add column hand_in_file_types text[] not null default '{photo,pdf}'
    check (cardinality(hand_in_file_types) between 1 and 3 and hand_in_file_types <@ array['photo', 'pdf', 'word']);
comment on column public.courses.hand_in_file_types is 'The file types new hand-ins start with.';

alter table public.hand_ins
  add column file_types text[] not null default '{photo,pdf}'
    check (cardinality(file_types) between 1 and 3 and file_types <@ array['photo', 'pdf', 'word']);
comment on column public.hand_ins.file_types is 'What students can hand in: photo, pdf, word.';

-- A list of types as sent: each once, in the usual order.
create function private.clean_file_types(p_types jsonb)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_out text[];
begin
  if p_types is null or jsonb_typeof(p_types) <> 'array'
     or exists (select 1 from jsonb_array_elements(p_types) x where x not in ('"photo"', '"pdf"', '"word"')) then
    raise exception 'mastery_lab: students can hand in photos, PDF files or Word files' using errcode = '22023';
  end if;
  v_out := array(select t from unnest(array['photo', 'pdf', 'word']) with ordinality as o(t, i)
                  where p_types ? t order by i);
  if cardinality(v_out) = 0 then
    raise exception 'mastery_lab: keep at least one file type, so students can hand something in' using errcode = '22023';
  end if;
  return v_out;
end;
$$;

-- The class's default for new hand-ins.
create function public.save_hand_in_file_types(p_course_id uuid, p_types jsonb)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_types text[];
begin
  perform private.lock_own_course(p_course_id, v_uid);
  v_types := private.clean_file_types(p_types);
  update public.courses c set hand_in_file_types = v_types where c.id = p_course_id;
  return v_types;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Making, saving and copying a hand-in
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.new_hand_in(p_course_id uuid, p_unit_id uuid, p_position integer, p_title text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid   uuid := private.require_role('teacher');
  v_id    uuid;
  v_count integer;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
  end if;
  insert into public.hand_ins (teacher_id, title, file_types)
  select v_uid, btrim(p_title), co.hand_in_file_types from public.courses co where co.id = p_course_id
  returning id into v_id;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_uid, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_hand_in(p_hand_in_id uuid, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid  uuid := private.require_role('teacher');
  v_item public.hand_ins;
  v_key  text;
  v_val  jsonb;
begin
  v_item := private.lock_own_hand_in(p_hand_in_id, v_uid);
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or char_length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: give the hand-in a title' using errcode = '22023';
        end if;
        v_item.title := btrim(v_val #>> '{}');
      when 'instructions' then
        if jsonb_typeof(v_val) <> 'string' or char_length(v_val #>> '{}') > 10000 then
          raise exception 'mastery_lab: instructions can be at most 10,000 characters' using errcode = '22023';
        end if;
        v_item.instructions := v_val #>> '{}';
      when 'instructions_html' then
        -- The one editor (Full); the old plain text is cleared once rich text is saved.
        if jsonb_typeof(v_val) not in ('string', 'null') or char_length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: instructions are too long (at most 20,000 characters with formatting)' using errcode = '22023';
        end if;
        v_item.instructions_html := nullif(v_val #>> '{}', '');
        v_item.instructions := '';
      when 'points' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <= 0 or (v_val #>> '{}')::numeric > 1000
           or (v_val #>> '{}')::numeric <> round((v_val #>> '{}')::numeric, 2) then
          raise exception 'mastery_lab: points must be more than 0 and at most 1000' using errcode = '22023';
        end if;
        v_item.points := (v_val #>> '{}')::numeric;
      when 'rubric' then
        v_item.rubric := private.clean_rubric(v_val);
      when 'photo_sharpness' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('class', 'normal', 'relaxed', 'off') then
          raise exception 'mastery_lab: the sharpness check is Normal, Relaxed or Off' using errcode = '22023';
        end if;
        v_item.photo_sharpness := nullif(v_val #>> '{}', 'class');
      when 'file_types' then
        v_item.file_types := private.clean_file_types(v_val);
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
  if jsonb_array_length(v_item.rubric) > 0 then
    select sum((r ->> 'points')::numeric) into v_item.points from jsonb_array_elements(v_item.rubric) r;
    if v_item.points > 1000 then
      raise exception 'mastery_lab: the rubric''s points can add up to at most 1000' using errcode = '22023';
    end if;
  end if;
  update public.hand_ins h
     set title = v_item.title, instructions = v_item.instructions, instructions_html = v_item.instructions_html, points = v_item.points,
         rubric = v_item.rubric, photo_sharpness = v_item.photo_sharpness, file_types = v_item.file_types, updated_at = now()
   where h.id = v_item.id;
  return jsonb_build_object('title', v_item.title, 'instructions', v_item.instructions, 'instructions_html', v_item.instructions_html, 'points', v_item.points,
                            'rubric', v_item.rubric, 'photo_sharpness', coalesce(v_item.photo_sharpness, 'class'),
                            'file_types', to_jsonb(v_item.file_types));
end;
$function$;

CREATE OR REPLACE FUNCTION private.copy_hand_in(p_hand_in_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_item  public.hand_ins;
  v_id    uuid;
  v_count integer;
begin
  select * into v_item from public.hand_ins h where h.id = p_hand_in_id;
  if v_item.id is null or not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_item.teacher_id) then
    perform private.deny();
  end if;
  insert into public.hand_ins (teacher_id, title, instructions, instructions_html, points, rubric, photo_sharpness, file_types)
  values (v_item.teacher_id, left(coalesce(p_title, v_item.title), 200), v_item.instructions, v_item.instructions_html, v_item.points,
          v_item.rubric, v_item.photo_sharpness, v_item.file_types)
  returning id into v_id;
  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, hand_in_id)
  values (v_item.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'handin', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Word files: the page keeps the file it came from
-- ---------------------------------------------------------------------------

alter table public.hand_in_pages
  add column original_path text check (original_path is null or char_length(original_path) <= 300),
  add column original_name text check (original_name is null or char_length(original_name) between 1 and 200),
  add constraint hand_in_pages_original check ((original_path is null) = (original_name is null) and (original_path is null or kind = 'image'));
comment on column public.hand_in_pages.original_path is 'The Word file this page was made from. Several pages share it.';
create index hand_in_pages_original_idx on public.hand_in_pages (original_path) where original_path is not null;

drop trigger hand_in_pages_immutable on public.hand_in_pages;
create trigger hand_in_pages_immutable
  before update on public.hand_in_pages
  for each row execute function private.tg_immutable_columns(
    'id', 'assignment_id', 'class_id', 'student_id', 'kind', 'source', 'path', 'thumb_path', 'width', 'height',
    'sharpness', 'brightness', 'bytes', 'created_at', 'original_path', 'original_name');

update storage.buckets
   set allowed_mime_types = array_append(allowed_mime_types, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
 where id = 'hand-ins'
   and not 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' = any (allowed_mime_types);

CREATE OR REPLACE FUNCTION private.can_upload_hand_in(p_name text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
declare
  v_uid   uuid := (select auth.uid());
  v_parts text[] := string_to_array(p_name, '/');
  v_aid   uuid := private.hand_in_path_assignment(p_name);
  v_close timestamptz;
begin
  if v_uid is null or v_aid is null or cardinality(v_parts) <> 4 then
    return false;
  end if;
  if v_parts[3] = 'draft' then
    if v_parts[1] <> v_uid::text
       or v_parts[4] !~ '^[0-9a-f-]{36}(\.jpg|\.pdf|\.docx|\.thumb\.jpg)$' then
      return false;
    end if;
    if not exists (
      select 1 from public.hand_in_assignments ha
        join public.classes c on c.id = ha.class_id and c.archived_at is null
        join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v_uid and e.status = 'active'
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
       where ha.id = v_aid and ha.archived_at is null and ha.opens_at <= now()) then
      return false;
    end if;
    if private.is_excused('handin', v_aid, v_uid) then
      return false;
    end if;
    v_close := private.hand_in_close_at(v_aid, v_uid);
    return v_close is null or now() < v_close;
  end if;
  if v_parts[3] ~ '^v[0-9]{1,3}$' and v_parts[4] ~ '^handin-[0-9]+\.pdf$' then
    return exists (
      select 1 from public.hand_in_versions v
       where v.assignment_id = v_aid and v.student_id::text = v_parts[1]
         and v.version = substr(v_parts[3], 2)::int and v.stitch_status <> 'done'
         and (v.student_id = v_uid or v.teacher_id = v_uid));
  end if;
  return false;
end;
$function$;

CREATE OR REPLACE FUNCTION private.can_remove_hand_in_file(p_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
  select ((select auth.uid()) is not null
     and split_part(p_name, '/', 1) = (select auth.uid())::text
     and split_part(p_name, '/', 3) = 'draft'
     and not exists (select 1 from public.hand_in_pages p where p.path = p_name or p.thumb_path = p_name or p.original_path = p_name))
    or exists (select 1 from public.test_students ts
                where ts.teacher_id = (select auth.uid()) and ts.student_id::text = split_part(p_name, '/', 1));
$function$;

-- Refuses a type the teacher isn't taking.
create function private.check_hand_in_type(p_hand_in_id uuid, p_type text)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from public.hand_ins h where h.id = p_hand_in_id and p_type = any (h.file_types)) then
    raise exception 'mastery_lab: your teacher isn''t taking % for this one; reload the page to see what you can hand in',
      case p_type when 'photo' then 'photos' when 'pdf' then 'PDF files' else 'Word files' end using errcode = '22023';
  end if;
end;
$$;

-- p_page also takes "original_path" and "original_name" (a page made from a Word file).
CREATE OR REPLACE FUNCTION public.add_hand_in_page(p_assignment_id uuid, p_page jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid    uuid := private.require_role('student');
  v_ha     public.hand_in_assignments;
  v_folder text;
  v_path   text := p_page ->> 'path';
  v_thumb  text := nullif(p_page ->> 'thumb_path', '');
  v_kind   text := p_page ->> 'kind';
  v_orig   text := nullif(p_page ->> 'original_path', '');
  v_name   text := left(nullif(btrim(p_page ->> 'original_name'), ''), 200);
  v_count  integer;
  v_id     uuid;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  v_folder := private.hand_in_draft_folder(v_ha.id, v_uid);
  if v_path is null or v_kind is null or v_kind not in ('image', 'pdf')
     or v_path !~ ('^' || v_folder || '[0-9a-f-]{36}\.' || case v_kind when 'pdf' then 'pdf' else 'jpg' end || '$')
     or (v_thumb is not null and v_thumb !~ ('^' || v_folder || '[0-9a-f-]{36}\.thumb\.jpg$'))
     or coalesce(p_page ->> 'source', '') not in ('file', 'camera', 'phone') then
    raise exception 'mastery_lab: that page didn''t upload properly; add it again' using errcode = '22023';
  end if;
  if (v_orig is null) <> (v_name is null)
     or (v_orig is not null and (v_kind <> 'image' or v_orig !~ ('^' || v_folder || '[0-9a-f-]{36}\.docx$')
         or not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = v_orig))) then
    raise exception 'mastery_lab: that Word file didn''t upload properly; add it again' using errcode = '22023';
  end if;
  perform private.check_hand_in_type(v_ha.hand_in_id, case when v_orig is not null then 'word' when v_kind = 'pdf' then 'pdf' else 'photo' end);
  if not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = v_path)
     or (v_thumb is not null and not exists (select 1 from storage.objects o where o.bucket_id = 'hand-ins' and o.name = v_thumb)) then
    raise exception 'mastery_lab: that page didn''t upload properly; add it again' using errcode = '22023';
  end if;
  select count(*)::int into v_count from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  if v_count >= 20 then
    raise exception 'mastery_lab: a hand-in can have at most 20 pages' using errcode = '22023';
  end if;
  insert into public.hand_in_pages (assignment_id, class_id, student_id, position, kind, source, path, thumb_path,
                                    width, height, sharpness, brightness, bytes, original_path, original_name)
  values (v_ha.id, v_ha.class_id, v_uid, v_count + 1, v_kind, p_page ->> 'source', v_path, v_thumb,
          (p_page ->> 'width')::int, (p_page ->> 'height')::int,
          (p_page ->> 'sharpness')::real, (p_page ->> 'brightness')::real, (p_page ->> 'bytes')::int, v_orig, v_name)
  returning id into v_id;
  return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_hand_in_page(p_page_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid  uuid := private.require_role('student');
  v_page public.hand_in_pages;
begin
  select * into v_page from public.hand_in_pages p where p.id = p_page_id and p.student_id = v_uid;
  if v_page.id is null then
    perform private.deny();
  end if;
  perform private.lock_my_hand_in(v_page.assignment_id, v_uid);
  if v_page.version_id is not null then
    raise exception 'mastery_lab: handed-in pages can''t change' using errcode = '23514';
  end if;
  delete from public.hand_in_pages p where p.id = v_page.id;
  update public.hand_in_pages p set position = n.rn
    from (select p2.id, row_number() over (order by p2.position) as rn
            from public.hand_in_pages p2
           where p2.assignment_id = v_page.assignment_id and p2.student_id = v_uid and p2.version_id is null) n
   where p.id = n.id and p.position <> n.rn;
  return array(
    select f from unnest(array[v_page.path, v_page.thumb_path, v_page.original_path]) f
     where f is not null
       and not exists (select 1 from public.hand_in_pages p where p.path = f or p.thumb_path = f or p.original_path = f));
end;
$function$;

CREATE OR REPLACE FUNCTION public.hand_in_work(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid     uuid := private.require_role('student');
  v_ha      public.hand_in_assignments;
  v_count   integer;
  v_version integer;
  v_due     timestamptz;
  v_id      uuid;
  v_late    boolean;
  v_preview text;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  select count(*)::int into v_count from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  if v_count = 0 then
    raise exception 'mastery_lab: add your work first' using errcode = '22023';
  end if;
  select coalesce(max(v.version), 0) + 1 into v_version from public.hand_in_versions v
   where v.assignment_id = v_ha.id and v.student_id = v_uid;
  if v_version > 100 then
    raise exception 'mastery_lab: this has been handed in too many times' using errcode = '22023';
  end if;
  v_due := private.hand_in_due_at(v_ha.id, v_uid);
  v_late := v_due is not null and now() > v_due;
  select coalesce(p.thumb_path, case when p.kind = 'image' then p.path end) into v_preview
    from public.hand_in_pages p
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null
   order by p.position limit 1;
  insert into public.hand_in_versions (assignment_id, class_id, teacher_id, student_id, version, due_at, late, page_count, preview_path)
  values (v_ha.id, v_ha.class_id, v_ha.teacher_id, v_uid, v_version, v_due, v_late, v_count, v_preview)
  returning id into v_id;
  update public.hand_in_pages p set version_id = v_id
   where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null;
  return jsonb_build_object('version_id', v_id, 'version', v_version, 'late', v_late, 'page_count', v_count,
                            'handed_in_at', now());
end;
$function$;

CREATE OR REPLACE FUNCTION public.start_hand_in_again(p_assignment_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_ha  public.hand_in_assignments;
  v_n   integer;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  if exists (select 1 from public.hand_in_pages p
              where p.assignment_id = v_ha.id and p.student_id = v_uid and p.version_id is null) then
    return 0;
  end if;
  insert into public.hand_in_pages (assignment_id, class_id, student_id, position, rotation, kind, source, path, thumb_path,
                                    width, height, sharpness, brightness, bytes, original_path, original_name)
  select p.assignment_id, p.class_id, p.student_id, p.position, p.rotation, p.kind, p.source, p.path, p.thumb_path,
         p.width, p.height, p.sharpness, p.brightness, p.bytes, p.original_path, p.original_name
    from public.hand_in_pages p
   where p.version_id = (select v.id from public.hand_in_versions v
                           where v.assignment_id = v_ha.id and v.student_id = v_uid
                           order by v.version desc limit 1);
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- A phone sends photos only.
CREATE OR REPLACE FUNCTION public.start_hand_in_phone(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid      uuid := private.require_role('student');
  v_ha       public.hand_in_assignments;
  v_token    text;
  v_code     text;
  v_alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_bytes    bytea;
  v_expires  timestamptz := now() + interval '15 minutes';
  v_try      integer := 0;
begin
  v_ha := private.lock_my_hand_in(p_assignment_id, v_uid);
  perform private.check_hand_in_type(v_ha.hand_in_id, 'photo');
  update public.hand_in_phone_codes c set stopped_at = now()
   where c.student_id = v_uid and c.assignment_id = v_ha.id and c.stopped_at is null;
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  loop
    v_try := v_try + 1;
    v_bytes := extensions.gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % length(v_alphabet)) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.hand_in_phone_codes c
                           where c.code_hash = private.hand_in_code_hash(v_code)
                             and c.stopped_at is null and c.expires_at > now())
           or v_try > 20;
  end loop;
  insert into public.hand_in_phone_codes (assignment_id, class_id, student_id, token_hash, code_hash, expires_at)
  values (v_ha.id, v_ha.class_id, v_uid, private.hand_in_code_hash(v_token), private.hand_in_code_hash(v_code), v_expires);
  return jsonb_build_object('token', v_token, 'code', substr(v_code, 1, 3) || ' ' || substr(v_code, 4, 3), 'expires_at', v_expires);
end;
$function$;

CREATE OR REPLACE FUNCTION public.add_hand_in_phone_page(p_token text, p_page jsonb, p_photo bytea, p_thumb bytea)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.hand_in_phone_codes := private.live_hand_in_phone_code(p_token);
  v_pages integer;
begin
  if v.id is null then
    raise exception 'mastery_lab: this code has stopped working; make a new one on your computer' using errcode = '55000';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('hand_in:' || v.assignment_id::text || ':' || v.student_id::text, 0));
  perform private.check_hand_in_type((select ha.hand_in_id from public.hand_in_assignments ha where ha.id = v.assignment_id), 'photo');
  if p_photo is null or p_thumb is null or substr(p_photo, 1, 3) <> '\xffd8ff'::bytea or substr(p_thumb, 1, 3) <> '\xffd8ff'::bytea then
    raise exception 'mastery_lab: that photo didn''t send properly; take it again' using errcode = '22023';
  end if;
  if octet_length(p_photo) > 4194304 then
    raise exception 'mastery_lab: that photo is too big; take it again' using errcode = '22023';
  end if;
  v_pages := (select count(*) from public.hand_in_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id and p.version_id is null)
           + (select count(*) from public.hand_in_phone_pages p
               where p.assignment_id = v.assignment_id and p.student_id = v.student_id);
  if v_pages >= 20 then
    raise exception 'mastery_lab: a hand-in can have at most 20 pages' using errcode = '22023';
  end if;
  insert into public.hand_in_phone_pages (code_id, assignment_id, student_id, photo, thumb, width, height, sharpness, brightness)
  values (v.id, v.assignment_id, v.student_id, p_photo, p_thumb,
          (p_page ->> 'width')::int, (p_page ->> 'height')::int,
          (p_page ->> 'sharpness')::real, (p_page ->> 'brightness')::real);
  return v_pages + 1;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. What students see
-- ---------------------------------------------------------------------------

create or replace view public.my_hand_ins with (security_invoker = true) as
 SELECT ha.id AS hand_in_assignment_id,
    ha.class_id,
    c.course_id,
    act.id AS activity_id,
    act.unit_id,
    act."position" AS activity_position,
    h.id AS hand_in_id,
    h.title,
    h.instructions,
    h.points,
    h.rubric,
    COALESCE(h.photo_sharpness, co.photo_sharpness) AS photo_sharpness,
    ha.opens_at,
    ha.due_at AS class_due_at,
    private.hand_in_due_at(ha.id, ce.student_id) AS effective_due_at,
    private.hand_in_close_at(ha.id, ce.student_id) AS close_at,
    lv.id AS version_id,
    lv.version,
    lv.handed_in_at,
    lv.late,
    lv.page_count,
    ( SELECT count(*)::integer AS count
           FROM hand_in_pages p
          WHERE p.assignment_id = ha.id AND p.student_id = ce.student_id AND p.version_id IS NULL) AS draft_pages,
        CASE
            WHEN lv.id IS NOT NULL THEN 'handed_in'::text
            WHEN (EXISTS ( SELECT 1
               FROM hand_in_pages p
              WHERE p.assignment_id = ha.id AND p.student_id = ce.student_id AND p.version_id IS NULL)) THEN 'draft'::text
            ELSE 'not_started'::text
        END AS status,
    h.instructions_html,
    (EXISTS ( SELECT 1
           FROM excused_work ew
          WHERE ew.activity_id = act.id AND ew.student_id = ce.student_id)) AS excused,
    h.file_types
   FROM hand_in_assignments ha
     JOIN classes c ON c.id = ha.class_id AND c.archived_at IS NULL
     JOIN courses co ON co.id = c.course_id
     JOIN class_enrollments ce ON ce.class_id = ha.class_id AND ce.student_id = (( SELECT auth.uid() AS uid)) AND ce.status = 'active'::enrollment_status
     JOIN hand_ins h ON h.id = ha.hand_in_id AND h.archived_at IS NULL
     JOIN activities act ON act.hand_in_id = h.id
     LEFT JOIN LATERAL ( SELECT v.id,
            v.assignment_id,
            v.class_id,
            v.teacher_id,
            v.student_id,
            v.version,
            v.handed_in_at,
            v.due_at,
            v.late,
            v.page_count,
            v.pdf_path,
            v.preview_path,
            v.stitch_status,
            v.stitch_tries,
            v.stitched_at,
            v.stitch_ms
           FROM hand_in_versions v
          WHERE v.assignment_id = ha.id AND v.student_id = ce.student_id
          ORDER BY v.version DESC
         LIMIT 1) lv ON true
  WHERE ha.archived_at IS NULL AND ha.opens_at <= now();

-- A change of file types tells a student who has the page open. The usual two
-- add nothing, so pages open during the release aren't told of a change.
CREATE OR REPLACE FUNCTION public.reading_version(p_kind text, p_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'resource' then (select md5(r.title || '|' || r.body_html) from public.resources r where r.id = p_id)
    when 'syllabus' then (select md5(s.body_html || '|' || s.show_grading || s.show_late || s.show_units)
                            from public.course_syllabi s where s.course_id = p_id)
    when 'handin' then (select md5(coalesce(h.instructions_html, '') || '|' || h.instructions || '|' || h.points || '|' || h.rubric
                                 || case when h.file_types = '{photo,pdf}' then '' else '|' || array_to_string(h.file_types, ',') end)
                          from public.hand_ins h join public.hand_in_assignments a on a.hand_in_id = h.id where a.id = p_id)
  end;
$function$;

-- ---------------------------------------------------------------------------
-- 5. An assignment from Canvas keeps the types Canvas took
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.import_course_page(p_import_id uuid, p_token uuid, p_item_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_notes  jsonb := '[]'::jsonb;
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
  v_kind := case when v_role = 'syllabus' then 'syllabus' when v_item.target = 'hand_in' then 'hand_in' else 'resource' end;

  -- Brought over before: the teacher may have changed it since, so it stays as it is.
  if v_kind = 'resource' then
    select l.target_id into v_id from public.canvas_links l
      join public.resources r on r.id = l.target_id
      join public.activities a on a.resource_id = r.id and a.course_id = v_course and a.archived_at is null
     where l.course_id = v_course and l.kind = 'resource' and l.source_id = v_item.source_id;
  elsif v_kind = 'hand_in' then
    select l.target_id into v_id from public.canvas_links l
      join public.hand_ins h on h.id = l.target_id and h.archived_at is null
      join public.activities a on a.hand_in_id = h.id and a.course_id = v_course
     where l.course_id = v_course and l.kind = 'hand_in' and l.source_id = v_item.source_id;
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
    if v_kind = 'hand_in' then
      v_id := public.new_hand_in(v_course, v_unit, null, coalesce(nullif(btrim(v_item.title), ''), 'Hand-in'));
      if jsonb_typeof(v_item.grade -> 'fileTypes') = 'array' then
        update public.hand_ins h set file_types = private.clean_file_types(v_item.grade -> 'fileTypes') where h.id = v_id;
      end if;
      -- An import before hand-ins came over made a resource of it: that one stays, and the report says so.
      if exists (select 1 from public.canvas_links l join public.activities a on a.resource_id = l.target_id and a.course_id = v_course and a.archived_at is null
                  where l.course_id = v_course and l.kind = 'resource' and l.source_id = v_item.source_id) then
        v_notes := '[{"code": "also-a-resource"}]'::jsonb;
      end if;
    else
      v_id := public.new_resource(v_course, v_unit, null, coalesce(nullif(btrim(v_item.title), ''), 'Page'));
      -- A resource has no score and takes no work.
      if v_item.grade ->> 'handsIn' = 'online' then
        v_notes := '[{"code": "needs-hand-in"}]'::jsonb;
      elsif coalesce((v_item.grade ->> 'points')::numeric, 0) > 0 and coalesce((v_item.grade ->> 'counts')::boolean, false) then
        v_notes := jsonb_build_array(jsonb_build_object('code', 'score-left-out', 'count', v_item.grade -> 'points'));
      end if;
    end if;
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
     set status = 'imported', result_id = v_id, result_kind = v_kind, notes = i.notes || v_notes
   where i.id = v_item.id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.clean_file_types(jsonb) from public, anon, authenticated, service_role;
revoke all on function private.check_hand_in_type(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.save_hand_in_file_types(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_hand_in_file_types(uuid, jsonb) to authenticated;
