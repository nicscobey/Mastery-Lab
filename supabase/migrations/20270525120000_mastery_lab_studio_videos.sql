-- Canvas Studio videos (docs/canvas-course-import-plan.md §6). A Canvas export
-- holds only a Studio video's address, so the import makes a video lesson that
-- still needs its video: source 'needed', with no link. The teacher pastes one
-- (replace_video_link), and until then it can't be assigned, so students never
-- meet it. Every video there is today has a link and works as before. The
-- database goes live before the code.

-- ---------------------------------------------------------------------------
-- 1. A video lesson whose video is still to come
-- ---------------------------------------------------------------------------

alter table public.videos alter column url drop not null;
alter table public.videos drop constraint videos_source_check;
alter table public.videos add constraint videos_source_check check (source in ('youtube', 'vimeo', 'file', 'drive', 'needed'));
alter table public.videos drop constraint videos_provider_id;
alter table public.videos add constraint videos_provider_id check (coalesce(case source
    when 'youtube' then provider_id ~ '^[A-Za-z0-9_-]{11}$'
    when 'vimeo' then provider_id ~ '^[0-9]{1,12}(:[0-9A-Za-z]{4,40})?$'
    when 'drive' then provider_id ~ '^[A-Za-z0-9_-]{10,100}$'
    when 'needed' then provider_id is null and url is null and thumbnail_url is null
    else provider_id is null and url ~* '^https://[^\s?#]+\.(mp4|webm)([?#][^\s]*)?$'
  end, false) and (url is not null or source = 'needed'));
-- What it was in Canvas: {"quiz": it had questions, "points": what it was worth}. Null: not from Canvas Studio.
alter table public.videos add column from_canvas jsonb
  check (jsonb_typeof(from_canvas) = 'object' and octet_length(from_canvas::text) <= 500);

-- Made by an import that holds the class's lock (import_course_page).
create function private.new_video_to_fill(p_course_id uuid, p_teacher_id uuid, p_unit_id uuid, p_title text, p_canvas jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id     uuid;
  v_points numeric := case when jsonb_typeof(p_canvas -> 'points') = 'number' then (p_canvas ->> 'points')::numeric end;
begin
  insert into public.videos (teacher_id, title, source, from_canvas)
  values (p_teacher_id, left(btrim(p_title), 200), 'needed',
          jsonb_strip_nulls(jsonb_build_object(
            'quiz', coalesce(p_canvas -> 'quiz' = 'true'::jsonb, false),
            'points', case when v_points > 0 and v_points <= 10000 then v_points end)))
  returning id into v_id;
  perform private.apply_video_defaults(v_id, p_course_id);
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id)
  values (p_teacher_id, p_course_id, p_unit_id,
          (select count(*)::integer + 1 from public.activities a where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id),
          'video', v_id);
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- As in 20270105120000, but not before it has its video.
create or replace function public.assign_video(p_video_id uuid, p_class_id uuid, p_opens_at timestamptz, p_due_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_video public.videos;
  v_id    uuid;
begin
  v_video := private.lock_own_video(p_video_id, v_uid);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for share;
  perform private.check_video_dates(p_opens_at, p_due_at);
  if v_video.archived_at is not null then
    raise exception 'mastery_lab: this video is archived' using errcode = '22023';
  end if;
  if v_video.source = 'needed' then
    raise exception 'mastery_lab: add the video first, then assign it' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.video_assignments va where va.video_id = p_video_id and va.class_id = p_class_id) then
    raise exception 'mastery_lab: this video is already assigned to that period' using errcode = '23505';
  end if;
  insert into public.video_assignments (teacher_id, video_id, class_id, opens_at, due_at)
  values (v_uid, p_video_id, p_class_id, p_opens_at, p_due_at)
  returning id into v_id;
  return v_id;
end;
$$;

-- As in 20270211120000, and a copy remembers what it was in Canvas.
create or replace function private.copy_video(p_video_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_src   public.videos;
  v_id    uuid;
  v_count integer;
  v_q     public.video_questions;
  v_new_q uuid;
  v_src_course uuid;
begin
  select * into v_src from public.videos v where v.id = p_video_id;
  v_src_course := (select a.course_id from public.activities a where a.video_id = p_video_id);
  insert into public.videos (teacher_id, title, source, url, provider_id, thumbnail_url, duration_seconds,
                             start_seconds, end_seconds, note, skip_mode, max_speed, captions_on,
                             tries_per_question, later_try_credit, show_answer_after, rewatch_with_answers, from_canvas)
  values (v_src.teacher_id, left(coalesce(p_title, v_src.title), 200), v_src.source, v_src.url, v_src.provider_id,
          v_src.thumbnail_url, v_src.duration_seconds, v_src.start_seconds, v_src.end_seconds, v_src.note,
          v_src.skip_mode, v_src.max_speed, v_src.captions_on,
          v_src.tries_per_question, v_src.later_try_credit, v_src.show_answer_after, v_src.rewatch_with_answers, v_src.from_canvas)
  returning id into v_id;

  -- Its questions, choices and keys (a skill tag stays only if the skill is in the new class).
  for v_q in select * from public.video_questions q where q.video_id = p_video_id order by q.at_seconds, q.created_at loop
    insert into public.video_questions (video_id, teacher_id, at_seconds, kind, graded, prompt, points, objective_id,
                                        rewatch_from, feedback, bank_question_id, prompt_html, feedback_html)
    values (v_id, v_q.teacher_id, v_q.at_seconds, v_q.kind, v_q.graded, v_q.prompt, v_q.points,
            case when v_q.objective_id is not null and private.skill_in_course(v_q.objective_id, p_course_id)
                 then v_q.objective_id end,
            v_q.rewatch_from, v_q.feedback, v_q.bank_question_id, v_q.prompt_html, v_q.feedback_html)
    returning id into v_new_q;
    insert into public.video_question_choices (question_id, body, position, body_html)
    select v_new_q, c.body, c.position, c.body_html from public.video_question_choices c where c.question_id = v_q.id;
    insert into public.video_question_keys (question_id, teacher_id, correct_choice_id)
    select v_new_q, k.teacher_id, nc.id
      from public.video_question_keys k
      join public.video_question_choices oc on oc.id = k.correct_choice_id
      join public.video_question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
     where k.question_id = v_q.id;
    insert into public.video_question_number_keys (question_id, teacher_id, spec)
    select v_new_q, k.teacher_id, k.spec
      from public.video_question_number_keys k where k.question_id = v_q.id;
    insert into public.video_question_pictures (question_id, id, teacher_id, place, path, width, height, alt_text, bytes)
    select v_new_q, p.id, p.teacher_id, p.place, p.path, p.width, p.height, p.alt_text, p.bytes
      from public.video_question_pictures p where p.question_id = v_q.id;
  end loop;

  select count(*)::int into v_count from public.activities a
   where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id;
  if p_position is not null and p_position between 1 and v_count then
    update public.activities a set position = a.position + 1
     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id and a.position >= p_position;
  end if;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, video_id, category_id)
  values (v_src.teacher_id, p_course_id, p_unit_id,
          case when p_position is not null and p_position between 1 and v_count then p_position else v_count + 1 end,
          'video', v_id,
          (select a.category_id from public.activities a
            where a.video_id = p_video_id and a.course_id = p_course_id));
  perform private.renumber_activities(p_course_id, p_unit_id);
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. The import
-- ---------------------------------------------------------------------------

alter table public.course_import_items drop constraint course_import_items_target_check;
alter table public.course_import_items add constraint course_import_items_target_check
  check (target in ('practice', 'assessment', 'hand_in', 'resource', 'video'));
alter table public.course_import_items drop constraint course_import_items_target_kind;
alter table public.course_import_items add constraint course_import_items_target_kind check (
  case kind when 'quiz' then target is not null and target in ('practice', 'assessment')
            when 'page' then target is null or target in ('hand_in', 'resource', 'video')
            else target is null end);
alter table public.course_import_items drop constraint course_import_items_result_kind_check;
alter table public.course_import_items add constraint course_import_items_result_kind_check
  check (result_kind in ('unit', 'skill', 'practice', 'assessment', 'resource', 'syllabus', 'note', 'hand_in', 'video'));
alter table public.canvas_links drop constraint canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus', 'passage', 'note', 'hand_in', 'video'));

-- The next five are as in 20270405120000 (import_course_page: 20270420120000), plus video lessons.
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
          -- Only what was an assignment in Canvas. A Studio video: a video lesson or a
          -- resource, and one that sat in a page is only ever a video lesson.
          if coalesce(v_text, '') not in ('hand_in', 'resource', 'video')
             or exists (select 1 from public.course_import_items i where i.id = any (p_item_ids)
                         and (i.target is null
                           or (i.content ? 'video') and v_text = 'hand_in'
                           or not (i.content ? 'video') and v_text = 'video'
                           or i.content ->> 'role' = 'video' and v_text <> 'video')) then
            raise exception 'mastery_lab: this can''t become that' using errcode = '22023';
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
  v_kind := case when v_role = 'syllabus' then 'syllabus' when v_item.target in ('hand_in', 'video') then v_item.target else 'resource' end;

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
  elsif v_kind = 'video' then
    select l.target_id into v_id from public.canvas_links l
      join public.videos v on v.id = l.target_id and v.archived_at is null
      join public.activities a on a.video_id = v.id and a.course_id = v_course
     where l.course_id = v_course and l.kind = 'video' and l.source_id = v_item.source_id;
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
    elsif v_kind = 'video' then
      v_id := private.new_video_to_fill(v_course, v_uid, v_unit, coalesce(nullif(btrim(v_item.title), ''), 'Video'), v_item.content -> 'video');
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
  elsif v_item.result_kind = 'video' then
    -- Its instructions, as the lesson's note to students.
    update public.videos v set note = nullif(btrim(left(coalesce(p_text, ''), 5000)), ''), updated_at = now()
     where v.id = v_item.result_id and v.teacher_id = v_uid;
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

create or replace function private.import_graded_items(p_import_id uuid)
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
       or (i.result_kind = 'hand_in' and a.hand_in_id = i.result_id)
       or (i.result_kind = 'video' and a.video_id = i.result_id))
   where i.import_id = p_import_id and i.status = 'imported' and i.grade is not null
     and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb;
$$;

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
                     or (i.result_kind = 'video' and a.video_id = i.result_id)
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
     where i.import_id = p_import_id and (i.kind = 'quiz' or i.result_kind in ('hand_in', 'video')) and i.status = 'imported' and coalesce(i.published, false)
       and not i.notes @> '[{"code": "quiz-already-here"}]'::jsonb;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function private.new_video_to_fill(uuid, uuid, uuid, text, jsonb) from public, anon, authenticated, service_role;
