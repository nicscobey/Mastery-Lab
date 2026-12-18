-- Canvas course import, phase 1 (docs/canvas-course-import-plan.md §4, §7).
--
-- A teacher uploads a Canvas course export to a private bucket. A background
-- job, signed in as that teacher, reads it into course_import_items (one row
-- per module, question bank and quiz). The teacher reviews the rows, then the
-- job makes the real units, skills, practice drafts and assessment drafts, one
-- row per transaction, so a job that stops half way carries on where it was.
--
-- Adds: 3 tables, 11 functions teachers call, 1 storage helper, 1 private
-- storage bucket with 3 policies. Changes no existing table, row or function.
-- Undo: drop the functions, the 3 tables, the storage policies and the bucket.

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

create table public.course_imports (
  id            uuid primary key default gen_random_uuid(),
  teacher_id    uuid not null,
  course_id     uuid not null,
  status        text not null default 'uploading'
                check (status in ('uploading', 'reading', 'review', 'importing', 'done', 'failed', 'canceled')),
  file_name     text not null check (char_length(file_name) between 1 and 255),
  -- The Canvas course it came from.
  source_id     text check (char_length(source_id) <= 100),
  source_title  text check (char_length(source_title) <= 200),
  -- What the course has that isn't a row in course_import_items (pages,
  -- assignments, counts), for the report.
  contents      jsonb not null default '{}'::jsonb check (octet_length(contents::text) <= 2000000),
  -- A message for the teacher when the status is failed.
  error         text check (char_length(error) <= 500),
  -- One job works on an import at a time; a job that dies loses its lease.
  lease_token   uuid,
  lease_until   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  finished_at   timestamptz,
  constraint course_imports_id_teacher_key unique (id, teacher_id),
  constraint course_imports_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);
create index course_imports_course_idx on public.course_imports (course_id, created_at desc);
create index course_imports_teacher_idx on public.course_imports (teacher_id, created_at desc);

create table public.course_import_items (
  id              uuid primary key default gen_random_uuid(),
  import_id       uuid not null,
  teacher_id      uuid not null,
  position        integer not null check (position >= 1),
  kind            text not null check (kind in ('unit', 'skill', 'quiz')),
  -- Canvas's id for the module, bank or quiz.
  source_id       text not null check (char_length(source_id) between 1 and 100),
  -- The name it will have, and the name it had in Canvas.
  title           text not null check (char_length(btrim(title)) between 1 and 200),
  source_title    text not null check (char_length(source_title) <= 200),
  -- The unit item (by source_id) this goes in; null = No unit.
  unit_source_id  text check (char_length(unit_source_id) <= 100),
  include         boolean not null default true,
  target          text check (target in ('practice', 'assessment')),
  -- Skills: combine with another skill in this import, or add to one the
  -- class already has. Units: use one the class already has.
  merge_into      uuid,
  existing_id     uuid,
  questions       integer not null default 0 check (questions >= 0),
  -- The questions (with their answers) and settings. Emptied when the import
  -- ends: from then on they live only in the class.
  content         jsonb not null default '{}'::jsonb check (octet_length(content::text) <= 4000000),
  notes           jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array' and octet_length(notes::text) <= 100000),
  -- Questions that can't come over: [{type, reason, preview}].
  skipped         jsonb not null default '[]'::jsonb check (jsonb_typeof(skipped) = 'array' and octet_length(skipped::text) <= 2000000),
  status          text not null default 'waiting' check (status in ('waiting', 'imported', 'skipped', 'failed')),
  result_id       uuid,
  result_kind     text check (result_kind in ('unit', 'skill', 'practice', 'assessment')),
  imported        integer not null default 0 check (imported >= 0),
  constraint course_import_items_source_key unique (import_id, kind, source_id),
  constraint course_import_items_position_key unique (import_id, position),
  constraint course_import_items_id_import_key unique (id, import_id),
  constraint course_import_items_import_fk foreign key (import_id, teacher_id)
    references public.course_imports (id, teacher_id) on delete cascade,
  constraint course_import_items_merge_fk foreign key (merge_into, import_id)
    references public.course_import_items (id, import_id) on delete cascade,
  constraint course_import_items_not_self_merge check (merge_into is null or merge_into <> id),
  constraint course_import_items_one_place check (merge_into is null or existing_id is null),
  constraint course_import_items_target_kind check ((kind = 'quiz') = (target is not null)),
  constraint course_import_items_merge_kind check (merge_into is null or kind = 'skill')
);
create index course_import_items_merge_idx on public.course_import_items (merge_into) where merge_into is not null;
create index course_import_items_teacher_idx on public.course_import_items (teacher_id);

-- What came from where, so importing the same course again doesn't copy it.
create table public.canvas_links (
  course_id   uuid not null,
  teacher_id  uuid not null,
  kind        text not null check (kind in ('unit', 'skill', 'question', 'practice', 'assessment')),
  source_id   text not null check (char_length(source_id) between 1 and 100),
  target_id   uuid not null,
  created_at  timestamptz not null default now(),
  primary key (course_id, kind, source_id),
  constraint canvas_links_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);
create index canvas_links_teacher_idx on public.canvas_links (teacher_id);

alter table public.course_imports enable row level security;
alter table public.course_import_items enable row level security;
alter table public.canvas_links enable row level security;
create policy course_imports_select on public.course_imports for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy course_import_items_select on public.course_import_items for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy canvas_links_select on public.canvas_links for select to authenticated
  using (teacher_id = (select auth.uid()));

revoke all on public.course_imports, public.course_import_items, public.canvas_links from anon, authenticated, service_role;
grant select on public.course_imports, public.course_import_items, public.canvas_links to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

-- The import, locked, if it's this teacher's and its class is open.
create function private.lock_course_import(p_import_id uuid, p_teacher_id uuid)
returns public.course_imports
language plpgsql
set search_path = ''
as $$
declare
  v_import public.course_imports;
begin
  select * into v_import from public.course_imports i
   where i.id = p_import_id and i.teacher_id = p_teacher_id
   for update;
  if v_import.id is null then
    perform private.deny();
  end if;
  if exists (select 1 from public.courses co where co.id = v_import.course_id and co.archived_at is not null) then
    raise exception 'mastery_lab: this class is archived' using errcode = '22023';
  end if;
  return v_import;
end;
$$;

-- The same, for the job: it must hold the lease, which this renews.
create function private.lock_course_import_job(p_import_id uuid, p_teacher_id uuid, p_token uuid, p_status text)
returns public.course_imports
language plpgsql
set search_path = ''
as $$
declare
  v_import public.course_imports;
begin
  v_import := private.lock_course_import(p_import_id, p_teacher_id);
  if v_import.status <> p_status or p_token is null or v_import.lease_token is distinct from p_token then
    raise exception 'mastery_lab: this import moved on without this job' using errcode = '55000';
  end if;
  update public.course_imports i
     set lease_until = clock_timestamp() + interval '60 seconds', updated_at = now()
   where i.id = p_import_id;
  return v_import;
end;
$$;

-- May this person put a file here? Only a teacher, only at
-- "<their id>/<import id>.zip", and only while that import waits for it.
create function private.can_upload_course_import(p_name text)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.course_imports i
     where i.teacher_id = (select auth.uid())
       and i.status = 'uploading'
       and p_name = i.teacher_id::text || '/' || i.id::text || '.zip');
$$;

-- A skill made from questions: each is made as the question editor makes it,
-- unless this class already has it from an earlier import.
-- p_active: ready for practice at once (a skill this import made). Otherwise
-- drafts, so a skill students already practice never changes by itself.
create function private.import_canvas_questions(p_course_id uuid, p_teacher_id uuid, p_objective_id uuid, p_questions jsonb, p_active boolean)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_q    jsonb;
  v_id   uuid;
  v_n    integer := 0;
  v_key  text;
begin
  if jsonb_typeof(coalesce(p_questions, 'null'::jsonb)) <> 'array' then
    return 0;
  end if;
  for v_q in select value from jsonb_array_elements(p_questions) loop
    v_key := nullif(left(v_q ->> 'sourceId', 100), '');
    if v_key is not null and exists (
         select 1 from public.canvas_links l join public.questions q on q.id = l.target_id and q.status <> 'archived'
          where l.course_id = p_course_id and l.kind = 'question' and l.source_id = v_key) then
      continue;
    end if;
    v_id := public.create_question(
      p_objective_id, v_q ->> 'prompt',
      array(select jsonb_array_elements_text(v_q -> 'choices')),
      (v_q ->> 'correct')::integer, v_q ->> 'explanation', coalesce((v_q ->> 'shuffle')::boolean, true));
    if p_active then
      update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
    end if;
    if v_key is not null then
      insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
      values (p_course_id, p_teacher_id, 'question', v_key, v_id)
      on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Starting, and the job's first half: reading the file
-- ---------------------------------------------------------------------------

-- A new import for one of the teacher's own classes. An earlier one that never
-- got as far as importing is set aside.
create function public.start_course_import(p_course_id uuid, p_file_name text)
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
  if exists (select 1 from public.courses co where co.id = p_course_id and co.archived_at is not null) then
    raise exception 'mastery_lab: this class is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.course_imports i where i.course_id = p_course_id and i.status = 'importing') then
    raise exception 'mastery_lab: an import is still running in this class' using errcode = '55000';
  end if;
  if (select count(*) from public.course_imports i
       where i.teacher_id = v_uid and i.created_at > now() - interval '1 day') >= 30 then
    raise exception 'mastery_lab: that''s a lot of imports for one day' using errcode = '54000';
  end if;
  delete from public.course_import_items x using public.course_imports i
   where x.import_id = i.id and i.course_id = p_course_id and i.status in ('uploading', 'reading', 'review', 'failed');
  update public.course_imports i set status = 'canceled', lease_token = null, lease_until = null, contents = '{}'::jsonb, updated_at = now()
   where i.course_id = p_course_id and i.status in ('uploading', 'reading', 'review', 'failed');
  insert into public.course_imports (teacher_id, course_id, file_name)
  values (v_uid, p_course_id, left(coalesce(nullif(btrim(p_file_name), ''), 'course.imscc'), 255))
  returning id into v_id;
  return v_id;
end;
$$;

-- The browser finished uploading: the job can read it.
create function public.course_import_uploaded(p_import_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status <> 'uploading' then
    raise exception 'mastery_lab: this import already has its file' using errcode = '55000';
  end if;
  update public.course_imports i set status = 'reading', updated_at = now() where i.id = p_import_id;
end;
$$;

-- A job asks to work on the import. Null when another job has it, or there's
-- nothing to do; a job that stopped loses it after a minute.
create function public.claim_course_import(p_import_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_token uuid := gen_random_uuid();
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status not in ('reading', 'importing') or v_import.lease_until > clock_timestamp() then
    return null;
  end if;
  update public.course_imports i
     set lease_token = v_token, lease_until = clock_timestamp() + interval '60 seconds', updated_at = now()
   where i.id = p_import_id;
  return jsonb_build_object('token', v_token, 'status', v_import.status, 'course_id', v_import.course_id);
end;
$$;

-- The job stores what it read, in pieces. The first piece clears what an
-- earlier try left; the last one opens the review.
create function public.stage_course_import(p_import_id uuid, p_token uuid, p_items jsonb, p_first boolean, p_last boolean, p_course jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_at integer;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'reading');
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 500 then
    raise exception 'mastery_lab: at most 500 items at a time' using errcode = '22023';
  end if;
  if p_first then
    delete from public.course_import_items x where x.import_id = p_import_id;
  end if;
  select coalesce(max(x.position), 0) into v_at from public.course_import_items x where x.import_id = p_import_id;
  if v_at + jsonb_array_length(p_items) > 4000 then
    raise exception 'mastery_lab: that course is too big to import at once' using errcode = '54000';
  end if;

  insert into public.course_import_items
    (import_id, teacher_id, position, kind, source_id, title, source_title, unit_source_id, include, target, existing_id, questions, content, notes, skipped)
  select p_import_id, v_uid, v_at + e.n::integer, e.v ->> 'kind', e.v ->> 'source_id',
         left(btrim(e.v ->> 'title'), 200), left(btrim(e.v ->> 'title'), 200),
         e.v ->> 'unit_source_id', coalesce((e.v ->> 'include')::boolean, true), e.v ->> 'target',
         -- A module goes into a unit the class already has by the same name (or from an earlier import).
         case when e.v ->> 'kind' = 'unit' then coalesce(
           (select u.id from public.canvas_links l join public.units u on u.id = l.target_id and u.course_id = v_import.course_id
             where l.course_id = v_import.course_id and l.kind = 'unit' and l.source_id = e.v ->> 'source_id'),
           (select u.id from public.units u
             where u.course_id = v_import.course_id and lower(btrim(u.title)) = lower(btrim(e.v ->> 'title'))
             order by u.position limit 1)) end,
         coalesce((e.v ->> 'questions')::integer, 0), coalesce(e.v -> 'content', '{}'::jsonb),
         coalesce(e.v -> 'notes', '[]'::jsonb), coalesce(e.v -> 'skipped', '[]'::jsonb)
    from jsonb_array_elements(p_items) with ordinality as e(v, n);

  if p_last then
    update public.course_imports i
       set status = 'review', lease_token = null, lease_until = null, error = null,
           source_id = left(p_course ->> 'id', 100), source_title = left(p_course ->> 'title', 200),
           contents = coalesce(p_course -> 'contents', '{}'::jsonb), updated_at = now()
     where i.id = p_import_id;
  end if;
end;
$$;

-- The file couldn't be read: say why.
create function public.fail_course_import(p_import_id uuid, p_token uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_course_import_job(p_import_id, v_uid, p_token, 'reading');
  delete from public.course_import_items x where x.import_id = p_import_id;
  update public.course_imports i
     set status = 'failed', error = left(coalesce(nullif(btrim(p_message), ''), 'The file couldn''t be read.'), 500),
         lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. The review
-- ---------------------------------------------------------------------------

-- Changes to some rows at once: include, title, target, unit_source_id,
-- merge_into (another skill here) or existing_id (a skill the class has).
create function public.save_course_import_choices(p_import_id uuid, p_item_ids uuid[], p_set jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_key text;
  v_val jsonb;
  v_text text;
  v_into uuid;
  v_kinds text[];
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status <> 'review' then
    raise exception 'mastery_lab: this import isn''t being reviewed' using errcode = '55000';
  end if;
  if p_item_ids is null or cardinality(p_item_ids) not between 1 and 4000
     or p_set is null or jsonb_typeof(p_set) <> 'object' then
    raise exception 'mastery_lab: invalid choices' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_item_ids) x
              where not exists (select 1 from public.course_import_items i where i.id = x and i.import_id = p_import_id)) then
    perform private.deny();
  end if;
  select array_agg(distinct i.kind) into v_kinds from public.course_import_items i where i.id = any (p_item_ids);

  for v_key, v_val in select * from jsonb_each(p_set) loop
    v_text := v_val #>> '{}';
    case v_key
      when 'include' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: invalid choice' using errcode = '22023';
        end if;
        update public.course_import_items i set include = v_text::boolean where i.id = any (p_item_ids);
        -- Leaving out a skill lets go of the ones combined into it.
        if not v_text::boolean then
          update public.course_import_items i set merge_into = null where i.merge_into = any (p_item_ids);
        end if;
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or char_length(btrim(v_text)) not between 1 and 200 or cardinality(p_item_ids) <> 1
           or ('unit' = any (v_kinds) and char_length(btrim(v_text)) > 120) then
          raise exception 'mastery_lab: a name is 1 to 200 characters (120 for a unit)' using errcode = '22023';
        end if;
        update public.course_import_items i set title = btrim(v_text) where i.id = any (p_item_ids);
      when 'target' then
        if coalesce(v_text, '') not in ('practice', 'assessment') or v_kinds <> array['quiz'] then
          raise exception 'mastery_lab: a quiz becomes practice or an assessment' using errcode = '22023';
        end if;
        update public.course_import_items i set target = v_text where i.id = any (p_item_ids);
      when 'unit_source_id' then
        if 'unit' = any (v_kinds) or (v_text is not null and not exists (
             select 1 from public.course_import_items i where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_text)) then
          raise exception 'mastery_lab: that unit isn''t in this import' using errcode = '22023';
        end if;
        update public.course_import_items i set unit_source_id = v_text where i.id = any (p_item_ids);
      when 'merge_into' then
        if v_kinds <> array['skill'] then
          raise exception 'mastery_lab: only skills can be combined' using errcode = '22023';
        end if;
        v_into := v_text::uuid;
        if v_into is not null then
          if not exists (select 1 from public.course_import_items i
                          where i.id = v_into and i.import_id = p_import_id and i.kind = 'skill' and i.merge_into is null)
             or v_into = any (p_item_ids) then
            raise exception 'mastery_lab: choose another skill to combine with' using errcode = '22023';
          end if;
          -- Skills already combined into one of these move along with it.
          update public.course_import_items i set merge_into = v_into where i.merge_into = any (p_item_ids);
          update public.course_import_items i set include = true where i.id = v_into;
        end if;
        update public.course_import_items i
           set merge_into = v_into, existing_id = null, include = case when v_into is null then i.include else true end
         where i.id = any (p_item_ids);
      when 'existing_id' then
        v_into := v_text::uuid;
        if v_kinds = array['skill'] then
          if v_into is not null and not exists (
               select 1 from public.learning_objectives lo
                where lo.id = v_into and lo.teacher_id = v_uid and lo.kind = 'skill' and lo.archived_at is null
                  and private.skill_in_course(lo.id, v_import.course_id)) then
            perform private.deny();
          end if;
        elsif v_kinds = array['unit'] then
          if v_into is not null and not exists (
               select 1 from public.units u where u.id = v_into and u.course_id = v_import.course_id) then
            perform private.deny();
          end if;
        else
          raise exception 'mastery_lab: invalid choice' using errcode = '22023';
        end if;
        update public.course_import_items i set existing_id = v_into, merge_into = null where i.id = any (p_item_ids);
      else
        raise exception 'mastery_lab: unknown choice %', v_key using errcode = '22023';
    end case;
  end loop;
  update public.course_imports i set updated_at = now() where i.id = p_import_id;
end;
$$;

-- Review done: the job makes the items.
create function public.begin_course_import(p_import_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status <> 'review' then
    raise exception 'mastery_lab: this import isn''t being reviewed' using errcode = '55000';
  end if;
  if not exists (select 1 from public.course_import_items i where i.import_id = p_import_id and i.include) then
    raise exception 'mastery_lab: choose at least one thing to import' using errcode = '22023';
  end if;
  update public.course_import_items i set status = 'skipped', content = '{}'::jsonb
   where i.import_id = p_import_id and not i.include;
  update public.course_imports i set status = 'importing', lease_token = null, lease_until = null, updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- Stop before anything is imported. Once importing starts it runs to the end:
-- everything it makes is a draft.
create function public.cancel_course_import(p_import_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status not in ('uploading', 'reading', 'review', 'failed') then
    raise exception 'mastery_lab: this import can''t be stopped now' using errcode = '55000';
  end if;
  delete from public.course_import_items x where x.import_id = p_import_id;
  update public.course_imports i
     set status = 'canceled', contents = '{}'::jsonb, lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The job's second half: making one item
-- ---------------------------------------------------------------------------

create function public.import_course_item(p_import_id uuid, p_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_import  public.course_imports;
  v_item    public.course_import_items;
  v_into    public.course_import_items;
  v_course  uuid;
  v_unit    uuid;
  v_id      uuid;
  v_new     boolean := false;
  v_n       integer := 0;
  v_notes   jsonb;
  v_block   jsonb;
  v_set     jsonb;
  v_skills  uuid[] := '{}';
  v_items   jsonb := '[]'::jsonb;
  v_q       uuid;
  v_own     jsonb := '[]'::jsonb;
  v_ask     integer;
  v_have    integer;
  v_short   integer := 0;
  v_gone    integer := 0;
  v_at      integer;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  -- Already made (a job that was cut off carries on from here).
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_notes := v_item.notes;

  if v_item.kind <> 'unit' and v_item.unit_source_id is not null then
    select i.result_id into v_unit from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_item.unit_source_id and i.status = 'imported';
    -- A teacher may have deleted the unit meanwhile.
    if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = v_course) then
      v_unit := null;
    end if;
  end if;

  if v_item.kind = 'unit' then
    select u.id into v_id from public.units u where u.id = v_item.existing_id and u.course_id = v_course;
    if v_id is null then
      v_id := public.create_unit(v_course, left(v_item.title, 120));
    else
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'existing-unit'));
    end if;

  elsif v_item.kind = 'skill' then
    if v_item.merge_into is not null then
      select * into v_into from public.course_import_items i where i.id = v_item.merge_into;
      v_id := v_into.result_id;
      if v_id is null then
        raise exception 'mastery_lab: the skill it was combined with wasn''t imported' using errcode = '22023';
      end if;
      v_new := v_into.notes @> '[{"code": "new-skill"}]'::jsonb;
    else
      select lo.id into v_id from public.learning_objectives lo
       where lo.id = coalesce(v_item.existing_id,
               (select l.target_id from public.canvas_links l
                 where l.course_id = v_course and l.kind = 'skill' and l.source_id = v_item.source_id))
         and lo.teacher_id = v_uid and lo.kind = 'skill' and lo.archived_at is null and private.skill_in_course(lo.id, v_course);
      if v_id is null then
        v_id := public.create_objective(v_course, v_unit, null, v_item.title, null);
        v_new := true;
        v_notes := v_notes || '[{"code": "new-skill"}]'::jsonb;
      end if;
    end if;
    v_n := private.import_canvas_questions(v_course, v_uid, v_id, v_item.content -> 'questions', v_new);
    if not v_new and v_n > 0 then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'added-as-drafts', 'count', v_n));
    end if;
    if jsonb_array_length(coalesce(v_item.content -> 'questions', '[]'::jsonb)) > v_n then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'already-here',
                   'count', jsonb_array_length(v_item.content -> 'questions') - v_n));
    end if;

  else -- a quiz
    select l.target_id into v_id from public.canvas_links l
      left join public.assessments t on l.kind = 'assessment' and t.id = l.target_id and t.archived_at is null
      left join public.reviews r on l.kind = 'practice' and r.id = l.target_id and r.archived_at is null
     where l.course_id = v_course and l.kind = v_item.target and l.source_id = v_item.source_id
       and coalesce(t.id, r.id) is not null;
    if v_id is not null then
      v_notes := v_notes || '[{"code": "quiz-already-here"}]'::jsonb;
    else
      v_set := v_item.content -> 'settings';
      -- The questions, in order. Banks become their skills; two blocks from
      -- one skill become one block, so a question can't come up twice.
      for v_block in select value from jsonb_array_elements(coalesce(v_item.content -> 'blocks', '[]'::jsonb)) loop
        if v_block ->> 'kind' = 'question' then
          v_own := v_own || jsonb_build_array(v_block -> 'question');
          v_items := v_items || jsonb_build_array(jsonb_build_object('own', jsonb_array_length(v_own)));
          continue;
        end if;
        select coalesce(m.result_id, b.result_id) into v_q
          from public.course_import_items b
          left join public.course_import_items m on m.id = b.merge_into
         where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId' and b.status = 'imported';
        select count(*) into v_have from public.questions q
         where q.objective_id = v_q and q.status = 'active' and not private.question_held(q.id);
        if v_q is null or v_have = 0 then
          v_gone := v_gone + 1;
          continue;
        end if;
        -- "All of them" is the bank's own count, not everything in a combined skill.
        v_ask := coalesce((v_block ->> 'count')::integer,
                          (select greatest(b.questions, 1) from public.course_import_items b
                            where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId'));
        v_skills := case when v_q = any (v_skills) then v_skills else v_skills || v_q end;
        select n - 1 into v_at from jsonb_array_elements(v_items) with ordinality as e(v, n) where e.v ->> 'objective_id' = v_q::text;
        if v_at is not null then
          v_items := jsonb_set(v_items, array[v_at::text, 'count'], to_jsonb((v_items -> v_at ->> 'count')::integer + v_ask));
        else
          v_items := v_items || jsonb_build_array(jsonb_build_object('kind', 'random', 'objective_id', v_q, 'count', v_ask,
                       'have', v_have, 'points', least(100, greatest(0.01, coalesce((v_block ->> 'points')::numeric, 1)))));
        end if;
      end loop;
      if v_gone > 0 then
        v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'bank-left-out', 'count', v_gone));
      end if;

      if jsonb_array_length(v_items) = 0 then
        v_notes := v_notes || '[{"code": "nothing-came"}]'::jsonb;
        update public.course_import_items i set status = 'skipped', notes = v_notes, content = '{}'::jsonb where i.id = v_item.id;
        return;
      end if;

      if v_item.target = 'practice' then
        -- Practice is made of skills: questions typed into the quiz itself become one.
        if jsonb_array_length(v_own) > 0 then
          v_q := public.create_objective(v_course, v_unit, null, left(v_item.title, 180) || ' questions', null);
          v_n := private.import_canvas_questions(v_course, v_uid, v_q, v_own, true);
          v_skills := v_skills || v_q;
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'own-skill', 'count', v_n));
        end if;
        v_id := public.create_review(v_course, v_unit, v_item.title, null);
        perform public.set_review_objectives(v_id, v_skills);
        if v_set ->> 'instructions' <> '' then
          perform public.save_practice_settings(v_id, jsonb_build_object('instructions_html', v_set ->> 'instructions'));
        end if;
        if v_set ->> 'calculator' is not null then
          perform public.save_practice_settings(v_id, jsonb_build_object('calculator', v_set ->> 'calculator'));
        end if;
        select count(*) into v_short from unnest(v_skills) s where not private.objective_pool_ok(s);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'skills-short', 'count', v_short));
        end if;
      else
        v_id := public.create_test(v_course, v_unit, v_item.title, 'quiz');
        if v_set ->> 'minutes' is null then
          v_notes := v_notes || '[{"code": "no-time-limit"}]'::jsonb;
        end if;
        v_set := jsonb_strip_nulls(jsonb_build_object(
          'instructions_html', nullif(v_set ->> 'instructions', ''),
          'time_limit_minutes', v_set -> 'minutes',
          'shuffle_questions', v_set -> 'shuffle_questions',
          'shuffle_choices', v_set -> 'shuffle_choices',
          'one_at_a_time', v_set -> 'one_at_a_time',
          'allow_back', v_set -> 'allow_back',
          'calculator', v_set -> 'calculator'));
        if v_set <> '{}'::jsonb then
          perform public.save_assessment_settings(v_id, v_set);
        end if;
        perform public.set_test_attempts(v_id, (v_item.content -> 'settings' ->> 'attempts')::integer, 'none');
        perform public.set_test_attempt_counts(v_id, coalesce(v_item.content -> 'settings' ->> 'attempt_counts', 'highest'));

        v_set := '[]'::jsonb;
        for v_block in select value from jsonb_array_elements(v_items) loop
          if v_block ? 'own' then
            v_q := public.create_test_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              (v_own -> ((v_block ->> 'own')::integer - 1) ->> 'correct')::integer,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          else
            v_ask := (v_block ->> 'count')::integer;
            v_have := (v_block ->> 'have')::integer;
            if v_ask > least(v_have, 50) then
              v_short := v_short + v_ask - least(v_have, 50);
              v_ask := least(v_have, 50);
            end if;
            v_set := v_set || jsonb_build_array((v_block - 'have') || jsonb_build_object('count', v_ask));
          end if;
        end loop;
        perform public.set_test_items(v_id, v_set);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'fewer-questions', 'count', v_short));
        end if;
      end if;
    end if;
  end if;

  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, case v_item.kind when 'quiz' then v_item.target else v_item.kind end, v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  update public.course_import_items i
     set status = 'imported', result_id = v_id, imported = v_n, notes = v_notes, content = '{}'::jsonb,
         result_kind = case v_item.kind when 'quiz' then v_item.target else v_item.kind end
   where i.id = v_item.id;
end;
$$;

-- One item couldn't be made. The rest carry on.
create function public.fail_course_item(p_import_id uuid, p_token uuid, p_item_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  update public.course_import_items i
     set status = 'failed', content = '{}'::jsonb,
         notes = i.notes || jsonb_build_array(jsonb_build_object('code', left(coalesce(p_code, 'failed'), 60)))
   where i.id = p_item_id and i.import_id = p_import_id and i.status = 'waiting';
end;
$$;

-- Everything is made, skipped or failed.
create function public.finish_course_import(p_import_id uuid, p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  if exists (select 1 from public.course_import_items i where i.import_id = p_import_id and i.status = 'waiting') then
    raise exception 'mastery_lab: some items aren''t imported yet' using errcode = '55000';
  end if;
  update public.course_import_items i set content = '{}'::jsonb where i.import_id = p_import_id;
  update public.course_imports i
     set status = 'done', lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Who can call what
-- ---------------------------------------------------------------------------

revoke all on function private.lock_course_import(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function private.lock_course_import_job(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function private.import_canvas_questions(uuid, uuid, uuid, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function private.can_upload_course_import(text) from public, anon, authenticated, service_role;
grant execute on function private.can_upload_course_import(text) to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'start_course_import(uuid, text)', 'course_import_uploaded(uuid)', 'claim_course_import(uuid)',
    'stage_course_import(uuid, uuid, jsonb, boolean, boolean, jsonb)', 'fail_course_import(uuid, uuid, text)',
    'save_course_import_choices(uuid, uuid[], jsonb)', 'begin_course_import(uuid)', 'cancel_course_import(uuid)',
    'import_course_item(uuid, uuid, uuid)', 'fail_course_item(uuid, uuid, uuid, text)', 'finish_course_import(uuid, uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated, service_role', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. The private bucket
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('course-imports', 'course-imports', false, 26214400, array['application/zip'])
on conflict (id) do nothing;

-- A teacher can add the one file their own import is waiting for, and read or
-- remove their own files. No one can replace a file: there's no update policy.
create policy course_imports_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'course-imports' and private.can_upload_course_import(name));
create policy course_imports_read on storage.objects for select to authenticated
  using (bucket_id = 'course-imports' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy course_imports_remove on storage.objects for delete to authenticated
  using (bucket_id = 'course-imports' and (storage.foldername(name))[1] = (select auth.uid())::text);
