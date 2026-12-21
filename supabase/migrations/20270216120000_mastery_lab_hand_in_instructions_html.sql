-- =============================================================================
-- STEMwise: hand-in instructions in the one editor (roadmap "New ideas
-- (2026-12-21)"; docs/resources-design.md §1a: instructions are Full level).
--
--   1. hand_ins.instructions_html (null = not written in the editor yet; the
--      old plain `instructions` still shows until the teacher edits them).
--   2. save_hand_in takes 'instructions_html' (and clears the plain text);
--      copy_hand_in copies it.
--   3. my_hand_ins gains instructions_html (added at the end).
--   4. Pictures and files in the instructions are uses (content_file_uses,
--      kind 'hand_in'), so the cleanup of unused files keeps them, and a
--      student who can see the hand-in can open them.
--
-- Today's behavior is unchanged until a teacher edits instructions. Nothing
-- about students' pages, versions or scores changes.
-- =============================================================================

alter table public.hand_ins
  add column instructions_html text check (instructions_html is null or char_length(instructions_html) <= 20000);

create or replace function public.save_hand_in(p_hand_in_id uuid, p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
         rubric = v_item.rubric, photo_sharpness = v_item.photo_sharpness, updated_at = now()
   where h.id = v_item.id;
  return jsonb_build_object('title', v_item.title, 'instructions', v_item.instructions, 'instructions_html', v_item.instructions_html, 'points', v_item.points,
                            'rubric', v_item.rubric, 'photo_sharpness', coalesce(v_item.photo_sharpness, 'class'));
end;
$$;

create or replace function private.copy_hand_in(p_hand_in_id uuid, p_course_id uuid, p_unit_id uuid, p_title text, p_position integer)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_item  public.hand_ins;
  v_id    uuid;
  v_count integer;
begin
  select * into v_item from public.hand_ins h where h.id = p_hand_in_id;
  if v_item.id is null or not exists (select 1 from public.courses co where co.id = p_course_id and co.teacher_id = v_item.teacher_id) then
    perform private.deny();
  end if;
  insert into public.hand_ins (teacher_id, title, instructions, instructions_html, points, rubric, photo_sharpness)
  values (v_item.teacher_id, left(coalesce(p_title, v_item.title), 200), v_item.instructions, v_item.instructions_html, v_item.points,
          v_item.rubric, v_item.photo_sharpness)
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
$$;

create or replace view public.my_hand_ins
with (security_invoker = true) as
select
  ha.id as hand_in_assignment_id,
  ha.class_id,
  c.course_id,
  act.id as activity_id,
  act.unit_id,
  act.position as activity_position,
  h.id as hand_in_id,
  h.title,
  h.instructions,
  h.points,
  h.rubric,
  coalesce(h.photo_sharpness, co.photo_sharpness) as photo_sharpness,
  ha.opens_at,
  ha.due_at as class_due_at,
  private.hand_in_due_at(ha.id, ce.student_id) as effective_due_at,
  private.hand_in_close_at(ha.id, ce.student_id) as close_at,
  lv.id as version_id,
  lv.version,
  lv.handed_in_at,
  lv.late,
  lv.page_count,
  (select count(*)::int from public.hand_in_pages p
    where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) as draft_pages,
  case when lv.id is not null then 'handed_in'
       when exists (select 1 from public.hand_in_pages p
                     where p.assignment_id = ha.id and p.student_id = ce.student_id and p.version_id is null) then 'draft'
       else 'not_started' end as status,
  h.instructions_html
from public.hand_in_assignments ha
join public.classes c on c.id = ha.class_id and c.archived_at is null
join public.courses co on co.id = c.course_id
join public.class_enrollments ce
  on ce.class_id = ha.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
join public.activities act on act.hand_in_id = h.id
left join lateral (
  select v.* from public.hand_in_versions v
   where v.assignment_id = ha.id and v.student_id = ce.student_id
   order by v.version desc limit 1) lv on true
where ha.archived_at is null and ha.opens_at <= now();


-- 4. Files in the instructions --------------------------------------------------

alter table public.content_file_uses drop constraint content_file_uses_item_kind_check;
alter table public.content_file_uses add constraint content_file_uses_item_kind_check
  check (item_kind in ('review', 'assessment', 'resource', 'syllabus', 'note', 'hand_in'));

create or replace function private.can_see_content_item(p_kind text, p_item_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select case p_kind
    when 'review' then private.can_read_review(p_item_id)
    when 'assessment' then exists (select 1 from public.assessments a
                                    where a.id = p_item_id
                                      and (a.teacher_id = (select auth.uid())
                                           or (a.archived_at is null and private.can_read_test(a.id))))
    when 'resource' then private.can_read_resource(p_item_id)
    when 'syllabus' then private.can_read_syllabus(p_item_id)
    when 'note' then private.can_read_note(p_item_id)
    -- The hand-in's teacher, or a student who can see it (opened, in an active period, its unit shown).
    when 'hand_in' then exists (select 1 from public.hand_ins h
                                 where h.id = p_item_id
                                   and (h.teacher_id = (select auth.uid()) or private.can_see_hand_in(h.id)))
    else false
  end;
$$;

create trigger hand_ins_content_file_uses after insert or update of instructions_html on public.hand_ins
  for each row execute function private.tg_content_file_uses('hand_in', 'instructions_html');
create trigger hand_ins_content_file_uses_gone after delete on public.hand_ins
  for each row execute function private.tg_content_file_uses('hand_in', 'instructions_html');
