-- =============================================================================
-- Gradebook categories and course defaults (docs/one-page-builder-design.md
-- §9.1, §9.3, §16 step 2).
--
-- Additive: two new tables, two new nullable or defaulted columns
-- (courses.weighted_categories, activities.category_id), two triggers on
-- activities inserts, and new functions. No existing function, policy or view
-- changes, and nothing that grades reads the categories yet: the per-period
-- "Graded / Not graded" choice still decides what counts until the builder
-- pages (steps 3, 4 and 9) replace it.
--
--   1. Tables: gradebook_categories, course_defaults; the two new columns.
--   2. Built-in defaults and checking a kind's settings.
--   3. New items copy the course defaults (triggers on activities).
--   4. Teacher RPCs: save_gradebook_categories, set_item_category,
--      course_defaults_of, save_course_defaults, course_draft_counts,
--      apply_course_defaults_to_drafts.
--   5. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------

-- With weights, a student's grade is the weighted mix of category averages;
-- without, total points. Nothing computes that yet (step 6).
alter table public.courses add column weighted_categories boolean not null default true;

create table public.gradebook_categories (
  id          uuid primary key default gen_random_uuid(),
  teacher_id  uuid not null,
  course_id   uuid not null,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  -- Percent of the grade; the total isn't forced to 100 (saving happens as
  -- the teacher types), the page says what's missing.
  weight      numeric(5, 2) not null default 0 check (weight between 0 and 100),
  position    integer not null check (position >= 1),
  created_at  timestamptz not null default now(),
  constraint gradebook_categories_id_course_key unique (id, course_id),
  constraint gradebook_categories_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);
create index gradebook_categories_course_idx on public.gradebook_categories (course_id, position);

create trigger gradebook_categories_immutable
  before update on public.gradebook_categories
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'course_id', 'created_at');

-- Null = Not graded (no category). The category must be in the item's class.
alter table public.activities add column category_id uuid;
alter table public.activities add constraint activities_category_fk
  foreign key (category_id, course_id) references public.gradebook_categories (id, course_id) on delete restrict;
create index activities_category_idx on public.activities (category_id) where category_id is not null;

-- What new items of each kind start with (§9.3). `settings` holds only keys
-- the teacher saved; course_defaults_of() fills in the built-in rest.
create table public.course_defaults (
  course_id   uuid not null,
  teacher_id  uuid not null,
  kind        text not null check (kind in ('assessment', 'practice', 'lab')),
  settings    jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  updated_at  timestamptz not null default now(),
  primary key (course_id, kind),
  constraint course_defaults_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete restrict
);

alter table public.gradebook_categories enable row level security;
alter table public.course_defaults enable row level security;

-- The teacher reads their own; every write goes through the RPCs below.
create policy gradebook_categories_select on public.gradebook_categories
  for select to authenticated using (teacher_id = (select auth.uid()));
create policy course_defaults_select on public.course_defaults
  for select to authenticated using (teacher_id = (select auth.uid()));


-- -----------------------------------------------------------------------------
-- 2. Built-in defaults and checking settings
-- -----------------------------------------------------------------------------

-- Only settings that exist today. The calculator, access code, attempts
-- allowed and "after the grade locks" join as their features are built.
create function private.builtin_course_defaults(p_kind text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'assessment' then jsonb_build_object(
      'category_id', null,
      'time_limit_minutes', 30,
      'shuffle_questions', true,
      'shuffle_choices', true,
      'reference_sheet_ids', jsonb_build_array('periodic-table'),
      'results_release', 'on_submit',
      'show_answers', false,
      'attempt_counts', 'highest')
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb)
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
  end;
$$;

-- The activities kind for a defaults kind, and back.
create function private.defaults_kind(p_activity_kind text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_activity_kind when 'test' then 'assessment' when 'practice' then 'practice' when 'lab' then 'lab' end;
$$;

-- Checks a kind's settings and returns them cleaned (only known keys). Any
-- bad value is refused rather than dropped, so the page shows the error.
create function private.clean_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_builtin jsonb := private.builtin_course_defaults(p_kind);
  v_out     jsonb := '{}'::jsonb;
  v_key     text;
  v_val     jsonb;
  v_sheet   text;
begin
  if v_builtin is null then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if not v_builtin ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
    case v_key
      when 'category_id' then
        if jsonb_typeof(v_val) <> 'null' and not (
             jsonb_typeof(v_val) = 'string'
             and (v_val #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and exists (select 1 from public.gradebook_categories g
                          where g.id = (v_val #>> '{}')::uuid and g.course_id = p_course_id)) then
          raise exception 'mastery_lab: that category isn''t in this class' using errcode = '22023';
        end if;
      when 'time_limit_minutes' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
           or (v_val #>> '{}')::numeric not between 1 and 300 then
          raise exception 'mastery_lab: the time limit is 1 to 300 minutes' using errcode = '22023';
        end if;
      when 'shuffle_questions', 'shuffle_choices', 'show_answers' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: invalid %', v_key using errcode = '22023';
        end if;
      when 'reference_sheet_ids' then
        if jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) > 20 then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        for v_sheet in select jsonb_array_elements_text(v_val) loop
          if v_sheet !~ '^[a-z][a-z0-9-]{0,39}$' then
            raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
          end if;
        end loop;
        -- Same order, no repeats.
        v_val := coalesce((select jsonb_agg(s order by first) from (
                   select s, min(o) as first from jsonb_array_elements_text(v_val) with ordinality as e(s, o) group by s) d),
                 '[]'::jsonb);
      when 'results_release' then
        if coalesce(v_val #>> '{}', '') not in ('on_submit', 'after_close', 'manual') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid results setting' using errcode = '22023';
        end if;
      when 'attempt_counts' then
        if coalesce(v_val #>> '{}', '') not in ('highest', 'latest') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid attempt setting' using errcode = '22023';
        end if;
      when 'lab_grading' then
        if coalesce(v_val #>> '{}', '') not in ('score', 'completion') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid lab grading' using errcode = '22023';
        end if;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$$;

-- A kind's settings: the built-ins with the teacher's saved values on top.
create function private.course_defaults_for(p_course_id uuid, p_kind text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select private.builtin_course_defaults(p_kind)
         || coalesce((select d.settings from public.course_defaults d where d.course_id = p_course_id and d.kind = p_kind), '{}'::jsonb);
$$;


-- -----------------------------------------------------------------------------
-- 3. New items copy the course defaults
-- -----------------------------------------------------------------------------

-- Every way an item is made (create_test, create_review, add_lab_activity,
-- copies) inserts its activities row, so the copy happens here: the category
-- before the insert, a test's own settings right after it. An insert that
-- names a category (a copy) keeps it.
create function private.tg_activities_default_category()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_cat text;
begin
  if new.category_id is null then
    v_cat := private.course_defaults_for(new.course_id, private.defaults_kind(new.kind)) ->> 'category_id';
    if v_cat is not null and exists (select 1 from public.gradebook_categories g where g.id = v_cat::uuid and g.course_id = new.course_id) then
      new.category_id := v_cat::uuid;
    end if;
  end if;
  return new;
end;
$$;

create trigger activities_default_category
  before insert on public.activities
  for each row execute function private.tg_activities_default_category();

create function private.tg_activities_test_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_set jsonb;
begin
  if new.kind = 'test' and new.assessment_id is not null then
    v_set := private.course_defaults_for(new.course_id, 'assessment');
    update public.assessments t
       set time_limit_minutes = (v_set ->> 'time_limit_minutes')::integer,
           shuffle_questions  = (v_set ->> 'shuffle_questions')::boolean,
           shuffle_choices    = (v_set ->> 'shuffle_choices')::boolean,
           attempt_counts     = v_set ->> 'attempt_counts'
     where t.id = new.assessment_id
       and t.status = 'draft'
       and not exists (select 1 from public.assessment_assignments aa where aa.assessment_id = t.id);
  end if;
  return null;
end;
$$;

create trigger activities_test_defaults
  after insert on public.activities
  for each row execute function private.tg_activities_test_defaults();


-- -----------------------------------------------------------------------------
-- 4. Teacher RPCs
-- -----------------------------------------------------------------------------

-- The whole category list, in order, as the page shows it (saved as the
-- teacher edits): p_categories = [{"id": uuid or null, "name", "weight"}].
-- A category left out is removed; if items are in it, p_moves must say
-- where they go ({"<removed id>": "<kept id>" or null for Not graded}).
-- Course defaults that pointed at it follow the same move. Returns the saved
-- list with ids.
create function public.save_gradebook_categories(
  p_course_id uuid, p_weighted boolean, p_categories jsonb, p_moves jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_item    jsonb;
  v_pos     integer;
  v_id      uuid;
  v_name    text;
  v_weight  numeric;
  v_keep    uuid[] := '{}';
  v_names   text[] := '{}';
  v_removed record;
  v_target  uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_weighted is null or p_categories is null or jsonb_typeof(p_categories) <> 'array'
     or jsonb_array_length(p_categories) > 20
     or p_moves is null or jsonb_typeof(p_moves) <> 'object' then
    raise exception 'mastery_lab: invalid categories' using errcode = '22023';
  end if;

  -- Check everything first.
  for v_item, v_pos in select e, o from jsonb_array_elements(p_categories) with ordinality as x(e, o) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'name') <> 'string'
       or jsonb_typeof(v_item -> 'weight') <> 'number' then
      raise exception 'mastery_lab: invalid categories' using errcode = '22023';
    end if;
    v_name := btrim(regexp_replace(v_item ->> 'name', '\s+', ' ', 'g'));
    if char_length(v_name) not between 1 and 60 then
      raise exception 'mastery_lab: a category needs a name (up to 60 characters)' using errcode = '22023';
    end if;
    if lower(v_name) = 'not graded' then
      raise exception 'mastery_lab: "Not graded" is already a choice' using errcode = '22023';
    end if;
    if lower(v_name) = any (v_names) then
      raise exception 'mastery_lab: two categories have the same name' using errcode = '22023';
    end if;
    v_names := v_names || lower(v_name);
    v_weight := (v_item ->> 'weight')::numeric;
    if v_weight < 0 or v_weight > 100 or v_weight <> round(v_weight, 2) then
      raise exception 'mastery_lab: a weight is 0 to 100' using errcode = '22023';
    end if;
    if jsonb_typeof(v_item -> 'id') = 'string' then
      begin
        v_id := (v_item ->> 'id')::uuid;
      exception when invalid_text_representation then
        perform private.deny();
      end;
      if not exists (select 1 from public.gradebook_categories g where g.id = v_id and g.course_id = p_course_id) then
        perform private.deny();
      end if;
      if v_id = any (v_keep) then
        raise exception 'mastery_lab: invalid categories' using errcode = '22023';
      end if;
      v_keep := v_keep || v_id;
    elsif coalesce(jsonb_typeof(v_item -> 'id'), 'null') <> 'null' then
      raise exception 'mastery_lab: invalid categories' using errcode = '22023';
    end if;
  end loop;

  -- Removed categories: move their items (and defaults) first.
  for v_removed in
    select g.id, (select count(*) from public.activities a where a.category_id = g.id) as items
      from public.gradebook_categories g
     where g.course_id = p_course_id and not (g.id = any (v_keep))
  loop
    v_target := null;
    if p_moves ? v_removed.id::text then
      if jsonb_typeof(p_moves -> v_removed.id::text) = 'string' then
        begin
          v_target := (p_moves ->> v_removed.id::text)::uuid;
        exception when invalid_text_representation then
          raise exception 'mastery_lab: invalid categories' using errcode = '22023';
        end;
        if not (v_target = any (v_keep)) then
          raise exception 'mastery_lab: items can only move to a category you keep' using errcode = '22023';
        end if;
      elsif jsonb_typeof(p_moves -> v_removed.id::text) <> 'null' then
        raise exception 'mastery_lab: invalid categories' using errcode = '22023';
      end if;
    elsif v_removed.items > 0 then
      raise exception 'mastery_lab: say where this category''s items go' using errcode = 'P0001';
    end if;
    update public.activities a set category_id = v_target where a.category_id = v_removed.id;
    update public.course_defaults d
       set settings = jsonb_set(d.settings, '{category_id}', coalesce(to_jsonb(v_target), 'null'::jsonb)),
           updated_at = now()
     where d.course_id = p_course_id and d.settings ->> 'category_id' = v_removed.id::text;
    delete from public.gradebook_categories g where g.id = v_removed.id;
  end loop;

  -- Save the list in order.
  for v_item, v_pos in select e, o from jsonb_array_elements(p_categories) with ordinality as x(e, o) loop
    v_name := btrim(regexp_replace(v_item ->> 'name', '\s+', ' ', 'g'));
    v_weight := (v_item ->> 'weight')::numeric;
    if jsonb_typeof(v_item -> 'id') = 'string' then
      update public.gradebook_categories g
         set name = v_name, weight = v_weight, position = v_pos
       where g.id = (v_item ->> 'id')::uuid;
    else
      insert into public.gradebook_categories (teacher_id, course_id, name, weight, position)
      values (v_uid, p_course_id, v_name, v_weight, v_pos);
    end if;
  end loop;

  update public.courses c set weighted_categories = p_weighted
   where c.id = p_course_id and c.weighted_categories is distinct from p_weighted;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'position', g.position) order by g.position)
      from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb);
end;
$$;

-- One item's category (null = Not graded).
create function public.set_item_category(p_activity_id uuid, p_category_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
begin
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid;
  if v_act.id is null then
    perform private.deny();
  end if;
  if p_category_id is not null and not exists (
       select 1 from public.gradebook_categories g where g.id = p_category_id and g.course_id = v_act.course_id) then
    perform private.deny();
  end if;
  update public.activities a set category_id = p_category_id
   where a.id = p_activity_id and a.category_id is distinct from p_category_id;
end;
$$;

-- All three kinds' settings for the page, built-ins filled in:
-- {"assessment": {...}, "practice": {...}, "lab": {...}}.
create function public.course_defaults_of(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'assessment', private.course_defaults_for(p_course_id, 'assessment'),
    'practice', private.course_defaults_for(p_course_id, 'practice'),
    'lab', private.course_defaults_for(p_course_id, 'lab'));
end;
$$;

-- Save some of a kind's settings (the page sends the one that changed).
-- Returns the kind's full settings.
create function public.save_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_clean jsonb;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  v_clean := private.clean_course_defaults(p_course_id, p_kind, p_settings);
  insert into public.course_defaults as d (course_id, teacher_id, kind, settings)
  values (p_course_id, v_uid, p_kind, v_clean)
  on conflict (course_id, kind) do update
    set settings = d.settings || excluded.settings, updated_at = now();
  return private.course_defaults_for(p_course_id, p_kind);
end;
$$;

-- Drafts: items no period has yet ("Apply to those drafts too…").
create function private.course_drafts(p_course_id uuid, p_kind text)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select a.id from public.activities a
   where a.course_id = p_course_id
     and a.kind = case p_kind when 'assessment' then 'test' else p_kind end
     and case a.kind
           when 'test' then exists (select 1 from public.assessments t where t.id = a.assessment_id and t.status = 'draft' and t.archived_at is null)
                        and not exists (select 1 from public.assessment_assignments aa where aa.assessment_id = a.assessment_id)
           when 'practice' then not exists (select 1 from public.assignments s where s.review_id = a.review_id)
           when 'lab' then a.archived_at is null and not exists (select 1 from public.lab_assignments la where la.activity_id = a.id)
           else false
         end;
$$;

create function public.course_draft_counts(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.courses c where c.id = p_course_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return jsonb_build_object(
    'assessment', (select count(*) from private.course_drafts(p_course_id, 'assessment')),
    'practice', (select count(*) from private.course_drafts(p_course_id, 'practice')),
    'lab', (select count(*) from private.course_drafts(p_course_id, 'lab')));
end;
$$;

-- Give a kind's drafts the current defaults: the category, and a test's
-- time limit, shuffles and which attempt counts. Per-period settings are
-- set when a period is assigned. Returns how many drafts changed.
create function public.apply_course_defaults_to_drafts(p_course_id uuid, p_kind text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_set  jsonb;
  v_cat  uuid;
  v_ids  uuid[];
  v_n    integer;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_kind is null or p_kind not in ('assessment', 'practice', 'lab') then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  v_set := private.course_defaults_for(p_course_id, p_kind);
  v_cat := (v_set ->> 'category_id')::uuid;

  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d);
  -- Lock them, then check again (a period may have been assigned meanwhile).
  perform 1 from public.activities a where a.id = any (v_ids) order by a.id for update;
  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d where d = any (v_ids));
  v_n := cardinality(v_ids);

  update public.activities a set category_id = v_cat
   where a.id = any (v_ids) and a.category_id is distinct from v_cat;
  if p_kind = 'assessment' then
    update public.assessments t
       set time_limit_minutes = (v_set ->> 'time_limit_minutes')::integer,
           shuffle_questions  = (v_set ->> 'shuffle_questions')::boolean,
           shuffle_choices    = (v_set ->> 'shuffle_choices')::boolean,
           attempt_counts     = v_set ->> 'attempt_counts',
           updated_at         = now()
      from public.activities a
     where a.id = any (v_ids) and t.id = a.assessment_id;
  end if;
  return v_n;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Privileges
-- -----------------------------------------------------------------------------

revoke all on public.gradebook_categories, public.course_defaults from anon, authenticated, service_role;
grant select on public.gradebook_categories, public.course_defaults to authenticated;

revoke all on function
  private.builtin_course_defaults(text),
  private.defaults_kind(text),
  private.clean_course_defaults(uuid, text, jsonb),
  private.course_defaults_for(uuid, text),
  private.tg_activities_default_category(),
  private.tg_activities_test_defaults(),
  private.course_drafts(uuid, text),
  public.save_gradebook_categories(uuid, boolean, jsonb, jsonb),
  public.set_item_category(uuid, uuid),
  public.course_defaults_of(uuid),
  public.save_course_defaults(uuid, text, jsonb),
  public.course_draft_counts(uuid),
  public.apply_course_defaults_to_drafts(uuid, text)
from public, anon, authenticated, service_role;

grant execute on function
  public.save_gradebook_categories(uuid, boolean, jsonb, jsonb),
  public.set_item_category(uuid, uuid),
  public.course_defaults_of(uuid),
  public.save_course_defaults(uuid, text, jsonb),
  public.course_draft_counts(uuid),
  public.apply_course_defaults_to_drafts(uuid, text)
to authenticated;
