-- Graded work always has a category (docs/class-grade-design.md, "Every graded
-- item has a category"). Once a class has gradebook categories:
--   1. nothing can become graded in a period while its item has no category;
--   2. an item that's graded in a period can't lose its category.
-- What's already graded with no category is left as it is: Grades lists it. No
-- stored score, grade or category changes here.

-- The item has no category, in a class that has some.
create function private.needs_category(p_activity_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.activities a
                  where a.id = p_activity_id and a.category_id is null
                    and exists (select 1 from public.gradebook_categories g where g.course_id = a.course_id));
$$;

-- Graded in a period that still has it. An assessment nobody has started
-- there doesn't hold it: its period follows the category (activities_test_graded).
create function private.item_is_graded(p_activity_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from public.activities a
     where a.id = p_activity_id
       and case a.kind
             when 'practice' then exists (select 1 from public.assignments x
                                           where x.review_id = a.review_id and x.archived_at is null and x.mode = 'graded')
             when 'lab' then exists (select 1 from public.lab_assignments x
                                      where x.activity_id = a.id and x.archived_at is null and x.graded)
             when 'test' then exists (select 1 from public.assessment_assignments x
                                       where x.assessment_id = a.assessment_id and x.archived_at is null and x.graded
                                         and exists (select 1 from public.assessment_attempts t where t.assignment_id = x.id))
             when 'video' then exists (select 1 from public.video_assignments x
                                        where x.video_id = a.video_id and x.archived_at is null)
                               and exists (select 1 from public.video_questions q where q.video_id = a.video_id and q.kind in ('choice', 'number') and q.graded)
             when 'handin' then exists (select 1 from public.hand_in_assignments x
                                         where x.hand_in_id = a.hand_in_id and x.archived_at is null)
             else false
           end);
$$;

-- A period's row that is, or becomes, graded work students can get. Changing
-- the dates of one that already was is always allowed.
create function private.tg_graded_needs_category()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_new      jsonb := to_jsonb(new);
  v_old      jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_activity uuid;
  v_what     text;
  v_always   boolean := false;
begin
  if tg_table_name = 'assignments' then
    v_what := 'practice';
    select a.id into v_activity from public.activities a where a.review_id = (v_new ->> 'review_id')::uuid;
  elsif tg_table_name = 'lab_assignments' then
    v_what := 'lab';
    v_activity := (v_new ->> 'activity_id')::uuid;
  elsif tg_table_name = 'assessment_assignments' then
    v_what := 'assessment';
    select a.id into v_activity from public.activities a where a.assessment_id = (v_new ->> 'assessment_id')::uuid;
  elsif tg_table_name = 'video_assignments' then
    v_what := 'video';
    select a.id into v_activity from public.activities a where a.video_id = (v_new ->> 'video_id')::uuid;
    v_always := exists (select 1 from public.video_questions q where q.video_id = (v_new ->> 'video_id')::uuid and q.kind in ('choice', 'number') and q.graded);
  else
    v_what := 'hand-in';
    select a.id into v_activity from public.activities a where a.hand_in_id = (v_new ->> 'hand_in_id')::uuid;
    v_always := true;
  end if;
  if not (v_always or coalesce(v_new ->> 'mode' = 'graded', (v_new ->> 'graded')::boolean, false))
     or v_new ->> 'archived_at' is not null then
    return new;
  end if;
  if v_old is not null and v_old ->> 'archived_at' is null
     and (v_always or coalesce(v_old ->> 'mode' = 'graded', (v_old ->> 'graded')::boolean, false)) then
    return new;
  end if;
  if private.needs_category(v_activity) then
    raise exception 'mastery_lab: pick a grade category for this % first, on its own page', v_what using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assignments_graded_needs_category
  before insert or update of mode, archived_at on public.assignments
  for each row execute function private.tg_graded_needs_category();
create trigger lab_assignments_graded_needs_category
  before insert or update of graded, archived_at on public.lab_assignments
  for each row execute function private.tg_graded_needs_category();
create trigger assessment_assignments_graded_needs_category
  before insert or update of graded, archived_at on public.assessment_assignments
  for each row execute function private.tg_graded_needs_category();
create trigger video_assignments_graded_needs_category
  before insert or update of archived_at on public.video_assignments
  for each row execute function private.tg_graded_needs_category();
create trigger hand_in_assignments_graded_needs_category
  before insert or update of archived_at on public.hand_in_assignments
  for each row execute function private.tg_graded_needs_category();

-- The first graded question of a video that periods already have.
create function private.tg_video_question_needs_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.graded and (tg_op = 'INSERT' or not old.graded)
     and not exists (select 1 from public.video_questions q where q.video_id = new.video_id and q.graded and q.id <> new.id)
     and exists (select 1 from public.video_assignments x where x.video_id = new.video_id and x.archived_at is null)
     and private.needs_category((select a.id from public.activities a where a.video_id = new.video_id)) then
    raise exception 'mastery_lab: pick a grade category for this video first, in its Settings, or untick Graded for the question'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger video_questions_graded_needs_category
  before insert or update of graded on public.video_questions
  for each row execute function private.tg_video_question_needs_category();

-- One item's category (null = Not graded). Unchanged but for the check.
create or replace function public.set_item_category(p_activity_id uuid, p_category_id uuid)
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
  if p_category_id is null and v_act.category_id is not null and private.item_is_graded(v_act.id) then
    raise exception 'mastery_lab: this is graded in a period, so it needs a category. Pick another one instead' using errcode = '23514';
  end if;
  update public.activities a set category_id = p_category_id
   where a.id = p_activity_id and a.category_id is distinct from p_category_id;
end;
$$;

-- The class's categories. Unchanged but for the check on graded items.
create or replace function public.save_gradebook_categories(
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
    -- Graded work goes to a category that stays (unless the class is left with none).
    if v_target is null and jsonb_array_length(p_categories) > 0
       and exists (select 1 from public.activities a where a.category_id = v_removed.id and private.item_is_graded(a.id)) then
      raise exception 'mastery_lab: some of these items are graded in a period, so move them to another category' using errcode = '23514';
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

revoke all on function private.needs_category(uuid) from public, anon, authenticated;
revoke all on function private.item_is_graded(uuid) from public, anon, authenticated;
revoke all on function private.tg_graded_needs_category() from public, anon, authenticated;
revoke all on function private.tg_video_question_needs_category() from public, anon, authenticated;
