-- The Canvas import brings the grade setup (docs/canvas-grade-setup-design.md).
--
-- - Assignment groups become grade categories, with their weights and how many
--   lowest scores they drop; each item goes into its category, with its points.
-- - Canvas's late policy can become the class's.
-- - Canvas assignments students hand in, or that have a score, become
--   hand-ins instead of resources to read.
-- - Each item remembers its Canvas due date. Nothing is assigned: it only
--   fills in Due when the teacher assigns.
--
-- The teacher chooses all of it in the review. A class's own categories keep
-- their names, weights and drops, and its late policy is only replaced when
-- the teacher ticks that. No existing score, grade, item or period changes:
-- only items this import makes get a category and points, and they aren't
-- assigned to anyone. Earlier imports have no grade_setup, so for them
-- everything works as before. The database can (and must) go live before the
-- code; the code before this never sends a grade setup.

-- ---------------------------------------------------------------------------
-- 1. What an import can hold
-- ---------------------------------------------------------------------------

alter table public.course_import_items drop constraint course_import_items_target_check;
alter table public.course_import_items add constraint course_import_items_target_check
  check (target in ('practice', 'assessment', 'hand_in', 'resource'));
alter table public.course_import_items drop constraint course_import_items_target_kind;
alter table public.course_import_items add constraint course_import_items_target_kind check (
  case kind when 'quiz' then target is not null and target in ('practice', 'assessment')
            when 'page' then target is null or target in ('hand_in', 'resource')
            else target is null end);
alter table public.course_import_items drop constraint course_import_items_result_kind_check;
alter table public.course_import_items add constraint course_import_items_result_kind_check
  check (result_kind in ('unit', 'skill', 'practice', 'assessment', 'resource', 'syllabus', 'note', 'hand_in'));
-- Its place in Canvas's gradebook: {"group", "points", "dueAt", "type", "counts", "handsIn"}.
alter table public.course_import_items
  add column grade jsonb check (jsonb_typeof(grade) = 'object' and octet_length(grade::text) <= 2000);

-- {"weighted", "categories": [{"source_id", "canvas", "name", "weight", "drop", "include", "existing_id"}],
--  "late": a late policy or null, "use_late", "use_points", "use_due"}, and once it's done
-- "made": {"new", "joined", "items", "late", "due"}. Null: the export has none.
alter table public.course_imports
  add column grade_setup jsonb check (jsonb_typeof(grade_setup) = 'object' and octet_length(grade_setup::text) <= 200000);

alter table public.canvas_links drop constraint canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus', 'passage', 'note', 'hand_in'));
-- Kept here, where only the teacher can read it, until they assign the item.
alter table public.canvas_links add column due_at timestamptz;
comment on column public.canvas_links.due_at is 'When it was due in Canvas (moved to this school year if the teacher chose that). Only fills in Due when they assign it.';

-- ---------------------------------------------------------------------------
-- 2. Reading: the setup, fitted to the class
-- ---------------------------------------------------------------------------

-- What the review starts with. A class with no categories gets Canvas's. In one
-- that has some, a group joins the category of the same name, and a new one
-- starts at 0%, so the class's own weights still add up. The class's own late
-- policy stays unless the teacher asks for Canvas's.
create function private.fit_import_grades(p_course_id uuid, p_setup jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_has  boolean := exists (select 1 from public.gradebook_categories g where g.course_id = p_course_id);
  v_cats jsonb;
begin
  if p_setup is null or jsonb_typeof(p_setup) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(p_setup -> 'categories') is distinct from 'array' or jsonb_array_length(p_setup -> 'categories') > 200 then
    raise exception 'mastery_lab: invalid grade setup' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(c.v || jsonb_build_object(
           'existing_id', g.id,
           'weight', case when v_has then to_jsonb(0) else c.v -> 'weight' end) order by c.n), '[]'::jsonb)
    into v_cats
    from jsonb_array_elements(p_setup -> 'categories') with ordinality as c(v, n)
    left join lateral (select x.id from public.gradebook_categories x
                        where x.course_id = p_course_id and lower(btrim(x.name)) = lower(btrim(c.v ->> 'canvas')) order by x.position limit 1) g on true;
  return p_setup || jsonb_build_object(
    'categories', v_cats,
    'use_late', coalesce(jsonb_typeof(p_setup -> 'late') = 'object', false)
                and not exists (select 1 from public.course_late_policy lp
                                 where lp.course_id = p_course_id and (lp.applied_at is not null or lp.pending is not null)));
end;
$$;

-- As in 20270209120000, plus each item's grade and the setup.
create or replace function public.stage_course_import(p_import_id uuid, p_token uuid, p_items jsonb, p_first boolean, p_last boolean, p_course jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_at integer;
  v_shift integer;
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
    (import_id, teacher_id, position, kind, source_id, title, source_title, unit_source_id, include, target, existing_id, questions, content, notes, skipped,
     place, table_place, published, grade)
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
         coalesce(e.v -> 'notes', '[]'::jsonb), coalesce(e.v -> 'skipped', '[]'::jsonb),
         case when jsonb_typeof(e.v -> 'place') = 'number' then (e.v ->> 'place')::integer end,
         case when jsonb_typeof(e.v -> 'table_place') = 'number' then (e.v ->> 'table_place')::integer end,
         case when jsonb_typeof(e.v -> 'published') = 'boolean' then (e.v ->> 'published')::boolean end,
         case when jsonb_typeof(e.v -> 'grade') = 'object' then e.v -> 'grade' end
    from jsonb_array_elements(p_items) with ordinality as e(v, n);

  if p_last then
    v_shift := case when jsonb_typeof(p_course -> 'date_shift_days') = 'number'
                    then greatest(-3660, least(3660, (p_course ->> 'date_shift_days')::integer)) else 0 end;
    update public.course_imports i
       set status = 'review', lease_token = null, lease_until = null, error = null,
           source_id = left(p_course ->> 'id', 100), source_title = left(p_course ->> 'title', 200),
           contents = coalesce(p_course -> 'contents', '{}'::jsonb), date_shift_days = v_shift,
           grade_setup = private.fit_import_grades(v_import.course_id, p_course -> 'grade_setup'), updated_at = now()
     where i.id = p_import_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Review
-- ---------------------------------------------------------------------------

-- As in 20261231120000, plus a Canvas assignment's target: a hand-in or a resource.
create or replace function public.save_course_import_choices(p_import_id uuid, p_item_ids uuid[], p_set jsonb)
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
        if v_kinds = array['page'] then
          -- Only what was an assignment in Canvas.
          if coalesce(v_text, '') not in ('hand_in', 'resource')
             or exists (select 1 from public.course_import_items i where i.id = any (p_item_ids) and i.target is null) then
            raise exception 'mastery_lab: this becomes a hand-in or a resource' using errcode = '22023';
          end if;
        elsif coalesce(v_text, '') not in ('practice', 'assessment') or v_kinds <> array['quiz'] then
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

-- The teacher's choices: "categories": [{"source_id", "include", "name",
-- "weight", "existing_id"}] (any of the groups), "use_late", "use_points",
-- "use_due". What Canvas had stays as it was read.
create function public.save_course_import_grades(p_import_id uuid, p_set jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_import public.course_imports;
  v_setup  jsonb;
  v_key    text;
  v_val    jsonb;
  v_at     integer;
  v_old    jsonb;
begin
  v_import := private.lock_course_import(p_import_id, v_uid);
  if v_import.status <> 'review' or v_import.grade_setup is null then
    raise exception 'mastery_lab: this import isn''t being reviewed' using errcode = '55000';
  end if;
  if p_set is null or jsonb_typeof(p_set) <> 'object' then
    raise exception 'mastery_lab: invalid grade setup' using errcode = '22023';
  end if;
  v_setup := v_import.grade_setup;
  for v_key, v_val in select * from jsonb_each(p_set) loop
    if v_key in ('use_late', 'use_points', 'use_due') and jsonb_typeof(v_val) = 'boolean' then
      v_setup := jsonb_set(v_setup, array[v_key], case when v_key = 'use_late' and jsonb_typeof(v_setup -> 'late') is distinct from 'object' then 'false'::jsonb else v_val end);
    elsif v_key <> 'categories' or jsonb_typeof(v_val) <> 'array' or jsonb_array_length(v_val) > 200 then
      raise exception 'mastery_lab: invalid grade setup' using errcode = '22023';
    end if;
  end loop;
  for v_val in select e from jsonb_array_elements(coalesce(p_set -> 'categories', '[]'::jsonb)) as x(e) loop
    select c.n - 1, c.v into v_at, v_old
      from jsonb_array_elements(v_setup -> 'categories') with ordinality as c(v, n) where c.v ->> 'source_id' = v_val ->> 'source_id';
    if v_at is null or v_val - 'source_id' - 'include' - 'name' - 'weight' - 'existing_id' <> '{}'::jsonb
       or jsonb_typeof(v_val -> 'include') is distinct from 'boolean' or jsonb_typeof(v_val -> 'name') is distinct from 'string'
       or jsonb_typeof(v_val -> 'weight') is distinct from 'number' or coalesce(jsonb_typeof(v_val -> 'existing_id'), 'none') not in ('string', 'null') then
      raise exception 'mastery_lab: invalid grade setup' using errcode = '22023';
    end if;
    if char_length(btrim(v_val ->> 'name')) not between 1 and 60 then
      raise exception 'mastery_lab: a category needs a name (up to 60 characters)' using errcode = '22023';
    end if;
    if (v_val ->> 'weight')::numeric not between 0 and 100 or (v_val ->> 'weight')::numeric <> round((v_val ->> 'weight')::numeric, 2) then
      raise exception 'mastery_lab: a weight is 0 to 100' using errcode = '22023';
    end if;
    if v_val ->> 'existing_id' is not null
       and not exists (select 1 from public.gradebook_categories g where g.course_id = v_import.course_id and g.id::text = v_val ->> 'existing_id') then
      perform private.deny();
    end if;
    v_setup := jsonb_set(v_setup, array['categories', v_at::text], v_old || v_val);
  end loop;
  update public.course_imports i set grade_setup = v_setup, updated_at = now() where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Import: assignments as hand-ins
-- ---------------------------------------------------------------------------

-- As in 20270127120000, plus hand-ins.
create or replace function public.import_course_page(p_import_id uuid, p_token uuid, p_item_id uuid)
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
$$;

create or replace function public.fill_course_page(p_import_id uuid, p_token uuid, p_item_id uuid, p_html text, p_text text, p_notes jsonb)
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
  elsif v_item.result_kind = 'hand_in' then
    if exists (select 1 from public.hand_ins h where h.id = v_item.result_id and h.teacher_id = v_uid) then
      if char_length(coalesce(p_html, '')) > 20000 then
        p_notes := coalesce(p_notes, '[]'::jsonb) || '[{"code": "instructions-too-long"}]'::jsonb;
      else
        perform public.save_hand_in(v_item.result_id, jsonb_build_object('instructions_html', coalesce(p_html, '')));
      end if;
    end if;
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

-- ---------------------------------------------------------------------------
-- 5. The end: categories, points, the late policy and due dates
-- ---------------------------------------------------------------------------

-- What an import made that Canvas keeps in its gradebook.
create function private.import_graded_items(p_import_id uuid)
returns table (item_id uuid, activity_id uuid, kind text, result_id uuid, source_id text, grade jsonb)
language sql
stable
set search_path = ''
as $$
  select i.id, a.id, i.result_kind, i.result_id, i.source_id, i.grade
    from public.course_import_items i
    join public.course_imports m on m.id = i.import_id
    join public.activities a on a.course_id = m.course_id
     and ((i.result_kind = 'practice' and a.review_id = i.result_id)
       or (i.result_kind = 'assessment' and a.assessment_id = i.result_id)
       or (i.result_kind = 'hand_in' and a.hand_in_id = i.result_id))
   where i.import_id = p_import_id and i.status = 'imported' and i.grade is not null
     and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb;
$$;

-- Runs inside finish_course_import (the import's own teacher, holding its
-- lease). Only what this import made changes; what was already here keeps the
-- category and points the teacher gave it. Never stops an import for a name or
-- a count: a group whose name the class has by now joins that category, and
-- past 20 categories the rest are left out.
create function private.apply_import_grades(p_import_id uuid, p_teacher_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_import public.course_imports;
  v_setup  jsonb;
  v_course uuid;
  v_cat    jsonb;
  v_id     uuid;
  v_name   text;
  v_at     integer;
  v_fresh  boolean;
  v_new    integer := 0;
  v_joined integer := 0;
  v_items  integer := 0;
  v_due    integer := 0;
  v_late   boolean := false;
  v_map    jsonb := '{}'::jsonb;
  v_tz     text;
begin
  select * into v_import from public.course_imports i where i.id = p_import_id and i.teacher_id = p_teacher_id;
  if v_import.id is null then
    perform private.deny();
  end if;
  v_setup := v_import.grade_setup;
  v_course := v_import.course_id;
  if v_setup is null then
    return;
  end if;
  perform private.lock_own_course(v_course, p_teacher_id);

  -- Categories.
  select coalesce(max(g.position), 0), count(*) = 0 into v_at, v_fresh from public.gradebook_categories g where g.course_id = v_course;
  for v_cat in select c.v from jsonb_array_elements(v_setup -> 'categories') with ordinality as c(v, n)
                where (c.v ->> 'include')::boolean order by c.n loop
    v_name := left(btrim(regexp_replace(v_cat ->> 'name', '\s+', ' ', 'g')), 60);
    select g.id into v_id from public.gradebook_categories g
     where g.course_id = v_course and (g.id::text = v_cat ->> 'existing_id' or lower(btrim(g.name)) = lower(v_name))
     order by (g.id::text = v_cat ->> 'existing_id') desc nulls last limit 1;
    if v_id is not null then
      v_joined := v_joined + 1;
    elsif (select count(*) from public.gradebook_categories g where g.course_id = v_course) < 20 and v_name <> '' and lower(v_name) <> 'not graded' then
      v_at := v_at + 1;
      insert into public.gradebook_categories (teacher_id, course_id, name, weight, position, drop_lowest)
      values (p_teacher_id, v_course, v_name, (v_cat ->> 'weight')::numeric, v_at, least(20, greatest(0, coalesce((v_cat ->> 'drop')::integer, 0))))
      returning id into v_id;
      v_new := v_new + 1;
    end if;
    if v_id is not null then
      v_map := v_map || jsonb_build_object(v_cat ->> 'source_id', v_id);
    end if;
  end loop;
  if v_fresh and v_new > 0 then
    update public.courses c set weighted_categories = (v_setup ->> 'weighted')::boolean
     where c.id = v_course and c.weighted_categories is distinct from (v_setup ->> 'weighted')::boolean;
  end if;

  update public.activities a set category_id = (v_map ->> (x.grade ->> 'group'))::uuid
    from private.import_graded_items(p_import_id) x
   where a.id = x.activity_id and (x.grade ->> 'counts')::boolean and v_map ? (x.grade ->> 'group');
  get diagnostics v_items = row_count;

  -- Points. An assessment's are its questions'.
  if (v_setup ->> 'use_points')::boolean then
    update public.activities a set points = (x.grade ->> 'points')::numeric
      from private.import_graded_items(p_import_id) x
     where a.id = x.activity_id and x.kind = 'practice' and (x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000;
    update public.hand_ins h set points = (x.grade ->> 'points')::numeric, updated_at = now()
      from private.import_graded_items(p_import_id) x
     where h.id = x.result_id and x.kind = 'hand_in' and (x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000;
    update public.course_import_items i set notes = i.notes || '[{"code": "no-points"}]'::jsonb
      from private.import_graded_items(p_import_id) x
     where i.id = x.item_id and x.kind = 'hand_in' and not coalesce((x.grade ->> 'points')::numeric > 0 and (x.grade ->> 'points')::numeric <= 1000, false);
    update public.course_import_items i
       set notes = i.notes || jsonb_build_array(jsonb_build_object('code', 'points-differ', 'count', private.item_points(x.activity_id), 'total', x.grade -> 'points'))
      from private.import_graded_items(p_import_id) x
     where i.id = x.item_id and x.kind = 'assessment' and (x.grade ->> 'points')::numeric > 0
       and private.item_points(x.activity_id) <> (x.grade ->> 'points')::numeric;
  end if;

  -- Due dates, moved by whole weeks if the teacher chose that: the same time
  -- of day where the teacher is.
  if (v_setup ->> 'use_due')::boolean then
    v_tz := coalesce((select sc.time_zone from public.school_calendars sc where sc.teacher_id = p_teacher_id order by sc.school_year desc limit 1), 'America/Los_Angeles');
    update public.canvas_links l
       set due_at = ((x.grade ->> 'dueAt')::timestamptz at time zone v_tz + make_interval(days => v_import.date_shift_days)) at time zone v_tz
      from private.import_graded_items(p_import_id) x
     where l.course_id = v_course and l.kind = x.kind and l.source_id = x.source_id and l.target_id = x.result_id
       and x.grade ->> 'dueAt' is not null;
    get diagnostics v_due = row_count;
  end if;

  -- The late policy, through the same two steps as Class settings.
  if (v_setup ->> 'use_late')::boolean and jsonb_typeof(v_setup -> 'late') = 'object' then
    if public.save_late_policy_draft(v_course, v_setup -> 'late') -> 'pending' = 'true'::jsonb then
      perform public.apply_late_policy(v_course);
    end if;
    v_late := true;
  end if;

  update public.course_imports i
     set grade_setup = v_setup || jsonb_build_object('made', jsonb_build_object(
           'new', v_new, 'joined', v_joined, 'items', v_items, 'due', v_due, 'late', v_late))
   where i.id = p_import_id;
end;
$$;

-- As in 20270209120000, plus hand-ins.
create or replace function private.arrange_course_import(p_import_id uuid, p_teacher_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_import public.course_imports;
  v_unit   uuid;
  v_ids    uuid[];
begin
  select * into v_import from public.course_imports i where i.id = p_import_id and i.teacher_id = p_teacher_id;
  if v_import.id is null then
    perform private.deny();
  end if;

  -- Order: what the unit had before stays first; then what this import made,
  -- in Canvas's order (the table's, for a unit made from a home-page table).
  for v_unit in
    select distinct i.result_id from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'unit' and i.status = 'imported' and i.result_id is not null
  loop
    select array_agg(x.id order by x.ours, x.before_pos, x.k nulls last, x.position, x.id) into v_ids
      from (select a.id, a.position, coalesce(o.made, false) as ours,
                   case when coalesce(o.made, false) then null else a.position end as before_pos, o.k
              from public.activities a
              left join lateral (
                select true as made, case when i.unit_source_id like 't:%' then i.table_place else i.place end as k
                  from public.course_import_items i
                 where i.import_id = p_import_id and i.status = 'imported'
                   and ((i.result_kind = 'practice' and a.review_id = i.result_id)
                     or (i.result_kind = 'assessment' and a.assessment_id = i.result_id)
                     or (i.result_kind = 'resource' and a.resource_id = i.result_id)
                     or (i.result_kind = 'hand_in' and a.hand_in_id = i.result_id)
                     or (i.result_kind = 'note' and a.note_id = i.result_id))
                 limit 1) o on true
             where a.course_id = v_import.course_id and a.unit_id = v_unit) x;
    if v_ids is not null then
      update public.activities a set position = a.position + 1000000
       where a.course_id = v_import.course_id and a.unit_id = v_unit;
      update public.activities a set position = x.n::integer
        from unnest(v_ids) with ordinality as x(id, n)
       where a.id = x.id;
    end if;
  end loop;

  -- Units this import made: hidden, unless Canvas showed them and the teacher kept that.
  update public.units u
     set hidden = not (v_import.keep_published and coalesce(i.published, false)), shows_at = null
    from public.course_import_items i
   where i.import_id = p_import_id and i.kind = 'unit' and i.status = 'imported' and u.id = i.result_id
     and u.course_id = v_import.course_id and u.teacher_id = p_teacher_id
     and not i.notes @> '[{"code": "existing-unit"}]'::jsonb;

  if v_import.keep_published then
    -- Pages Canvas showed.
    update public.resources r
       set visible = true, updated_at = now()
      from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'page' and i.status = 'imported' and i.result_kind = 'resource'
       and coalesce(i.published, false) and r.id = i.result_id and r.teacher_id = p_teacher_id;
    -- Practice, assessments and hand-ins stay hidden: the report says which Canvas showed.
    update public.course_import_items i
       set notes = i.notes || '[{"code": "published-in-canvas"}]'::jsonb
     where i.import_id = p_import_id and (i.kind = 'quiz' or i.result_kind = 'hand_in') and i.status = 'imported' and coalesce(i.published, false)
       and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb;
  end if;
end;
$$;

-- As in 20270209120000, plus the grade setup.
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
  perform private.arrange_course_import(p_import_id, v_uid);
  perform private.apply_import_grades(p_import_id, v_uid);
  update public.course_import_items i set content = '{}'::jsonb where i.import_id = p_import_id;
  update public.course_imports i
     set status = 'done', lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.fit_import_grades(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.import_graded_items(uuid) from public, anon, authenticated, service_role;
revoke all on function private.apply_import_grades(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.save_course_import_grades(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_course_import_grades(uuid, jsonb) to authenticated;
