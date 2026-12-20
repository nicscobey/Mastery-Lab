-- U6: the Canvas course import brings modules' headings and links, and
-- home pages that are tables (docs/units-page-design.md §5;
-- docs/review/canvas-units-import.md).
--
-- - A module's text headers become Headings and its web links Link items
--   (U2/U3's unit notes), in the module's order. Links into Canvas are never
--   kept. Indents are dropped.
-- - A front page table can become units: each row a dated Heading, its
--   words Text, its web links Links, and the items it links to under it.
--   The plan does the reading; the import makes the notes.
-- - Everything the import makes keeps its Canvas order in its unit.
-- - Visibility: everything the import makes starts hidden, units too (the
--   design's default), or "Keep what was published in Canvas": units,
--   headings, text, links and resources Canvas showed are shown. Practice
--   and assessments always arrive hidden: showing them means picking
--   periods and due dates (docs/canvas-course-import-plan.md §3: the import
--   assigns nothing), and the report says which were published.
-- - Dates in a table can move to this school year by whole weeks.
--
-- Adds only: import items can be notes (and remember where they sit and
-- whether Canvas showed them); an import remembers two choices. Existing
-- imports and their items keep today's behavior: no notes, no places (the
-- order step leaves them as they were made), keep_published false.
-- Redefines stage_course_import (reads the new fields) and
-- finish_course_import (orders and sets visibility before it ends). Nothing
-- here touches scores, grades or attempts.

-- ---------------------------------------------------------------------------
-- 1. What an import can hold
-- ---------------------------------------------------------------------------

alter table public.course_import_items drop constraint course_import_items_kind_check;
alter table public.course_import_items add constraint course_import_items_kind_check
  check (kind in ('unit', 'skill', 'quiz', 'page', 'note'));
alter table public.course_import_items drop constraint course_import_items_result_kind_check;
alter table public.course_import_items add constraint course_import_items_result_kind_check
  check (result_kind in ('unit', 'skill', 'practice', 'assessment', 'resource', 'syllabus', 'note'));
alter table public.course_import_items
  -- Its place in its Canvas module, and in a home-page table's unit (null: at the end).
  add column place integer check (place between 0 and 1000000),
  add column table_place integer check (table_place between 0 and 1000000),
  -- Published in Canvas (null: not known).
  add column published boolean;

-- The list keeps every kind earlier batches added, in whatever order they go live.
alter table public.canvas_links drop constraint if exists canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus', 'passage', 'note'));

alter table public.course_imports
  -- "Keep what was published in Canvas" (false: everything starts hidden).
  add column keep_published boolean not null default false,
  -- Days a table's dates move by (whole weeks, to this school year).
  add column date_shift_days integer not null default 0 check (date_shift_days between -3660 and 3660);

-- ---------------------------------------------------------------------------
-- 2. Reading: as in 20261231120000, plus places, published, and the dates' move
-- ---------------------------------------------------------------------------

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
     place, table_place, published)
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
         case when jsonb_typeof(e.v -> 'published') = 'boolean' then (e.v ->> 'published')::boolean end
    from jsonb_array_elements(p_items) with ordinality as e(v, n);

  if p_last then
    v_shift := case when jsonb_typeof(p_course -> 'date_shift_days') = 'number'
                    then greatest(-3660, least(3660, (p_course ->> 'date_shift_days')::integer)) else 0 end;
    update public.course_imports i
       set status = 'review', lease_token = null, lease_until = null, error = null,
           source_id = left(p_course ->> 'id', 100), source_title = left(p_course ->> 'title', 200),
           contents = coalesce(p_course -> 'contents', '{}'::jsonb), date_shift_days = v_shift, updated_at = now()
     where i.id = p_import_id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Review: the two choices
-- ---------------------------------------------------------------------------

-- "Everything starts hidden" / "Keep what was published in Canvas", and
-- whether a table's dates move to this school year. Null leaves one as it is.
create function public.save_course_import_options(p_import_id uuid, p_keep_published boolean, p_date_shift_days integer)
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
  if p_date_shift_days is not null and p_date_shift_days not between -3660 and 3660 then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  end if;
  update public.course_imports i
     set keep_published = coalesce(p_keep_published, i.keep_published),
         date_shift_days = coalesce(p_date_shift_days, i.date_shift_days),
         updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Import: a heading, text or link
-- ---------------------------------------------------------------------------

create function public.import_course_note(p_import_id uuid, p_token uuid, p_item_id uuid)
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
  v_note   text;
  v_url    text;
  v_host   text;
  v_canvas text;
  v_starts date;
  v_ends   date;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id and i.kind = 'note' for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_note := v_item.content ->> 'note';
  if v_note is null or v_note not in ('heading', 'text', 'link') then
    raise exception 'mastery_lab: invalid note' using errcode = '22023';
  end if;

  if v_item.unit_source_id is not null then
    select i.result_id into v_unit from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_item.unit_source_id and i.status = 'imported';
    if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = v_course) then
      v_unit := null;
    end if;
  end if;
  -- A heading, text or link belongs in its unit: without it, nothing is made.
  if v_unit is null then
    update public.course_import_items i
       set status = 'skipped', content = '{}'::jsonb, notes = i.notes || '[{"code": "unit-left-out"}]'::jsonb
     where i.id = v_item.id;
    return;
  end if;

  -- Brought over before, and still there: left as the teacher left it.
  select n.id into v_id from public.canvas_links l
    join public.unit_notes n on n.id = l.target_id
    join public.activities a on a.note_id = n.id and a.course_id = v_course
   where l.course_id = v_course and l.kind = 'note' and l.source_id = v_item.source_id;
  if v_id is not null then
    update public.course_import_items i
       set status = 'skipped', result_id = v_id, result_kind = 'note', content = '{}'::jsonb,
           notes = i.notes || '[{"code": "note-already-here"}]'::jsonb
     where i.id = v_item.id;
    return;
  end if;

  if v_note = 'heading' then
    v_starts := (v_item.content ->> 'starts_on')::date + v_import.date_shift_days;
    v_ends := (v_item.content ->> 'ends_on')::date + v_import.date_shift_days;
    if v_starts is null or v_ends < v_starts then
      v_ends := null;
    end if;
    v_id := public.new_unit_note(v_course, v_unit, null, 'heading', left(btrim(v_item.title), 200), null, null, v_starts, v_ends);
  elsif v_note = 'text' then
    v_id := public.new_unit_note(v_course, v_unit, null, 'text', null,
              left(coalesce(v_item.content ->> 'html', ''), 20000), left(coalesce(v_item.content ->> 'text', ''), 5000), null, null);
  else
    v_url := btrim(coalesce(v_item.content ->> 'url', ''));
    v_host := lower(substring(v_url from '^[A-Za-z]+://([^/?#:@]+)'));
    v_canvas := lower(substring(coalesce(v_import.contents ->> 'url', '') from '^[A-Za-z]+://([^/?#:@]+)'));
    -- Never a link into Canvas (the plan leaves those out; this makes sure).
    if v_url !~* '^https?://[^\s/?#]+' or char_length(v_url) > 2000 or v_host is null or position('$' in v_url) > 0
       or v_host ~ '(^|\.)(instructure|canvaslms)\.com$' or v_host = v_canvas then
      update public.course_import_items i
         set status = 'skipped', content = '{}'::jsonb, notes = i.notes || '[{"code": "link-left-out"}]'::jsonb
       where i.id = v_item.id;
      return;
    end if;
    v_id := public.new_unit_link(v_course, v_unit, null, left(btrim(v_item.title), 200), v_url);
  end if;
  -- "Keep what was published in Canvas".
  if v_import.keep_published and coalesce(v_item.published, false) then
    perform public.set_unit_note_visible(v_id, true);
  end if;

  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, 'note', v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  update public.course_import_items i
     set status = 'imported', result_id = v_id, result_kind = 'note', content = '{}'::jsonb
   where i.id = v_item.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. The end: Canvas's order in each unit, and who sees what
-- ---------------------------------------------------------------------------

-- Runs inside finish_course_import (the import's own teacher, holding its lease).
create function private.arrange_course_import(p_import_id uuid, p_teacher_id uuid)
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
    -- Practice and assessments stay hidden: the report says which Canvas showed.
    update public.course_import_items i
       set notes = i.notes || '[{"code": "published-in-canvas"}]'::jsonb
     where i.import_id = p_import_id and i.kind = 'quiz' and i.status = 'imported' and coalesce(i.published, false)
       and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb;
  end if;
end;
$$;

-- As in 20270127120000, plus the order and visibility step.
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
  update public.course_import_items i set content = '{}'::jsonb where i.import_id = p_import_id;
  update public.course_imports i
     set status = 'done', lease_token = null, lease_until = null, finished_at = now(), updated_at = now()
   where i.id = p_import_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.arrange_course_import(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.save_course_import_options(uuid, boolean, integer) from public, anon, authenticated, service_role;
revoke all on function public.import_course_note(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_course_import_options(uuid, boolean, integer) to authenticated;
grant execute on function public.import_course_note(uuid, uuid, uuid) to authenticated;
