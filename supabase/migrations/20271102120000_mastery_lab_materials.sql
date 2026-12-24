-- =============================================================================
-- Materials: everything in a class, in one list (docs/materials-design.md).
-- Needs 20271018120000.
--
--   1. When each thing last changed: activities.changed_at (a practice, lab,
--      assessment, video, hand-in, resource, heading, text, link or file) and
--      learning_objectives.changed_at (a skill, with its questions). Kept by
--      triggers, so every way of changing a thing counts, and nothing a
--      student does counts.
--   2. "Mark as not finished": a teacher's own note on a hidden thing.
--   3. Deleting a unit can move what's in it to another unit.
--
-- Nothing here changes a score, a grade, or what a student sees. The database
-- can go live before the app.
--
-- Undo: drop the functions and triggers made here, then the three columns.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. When it last changed
-- -----------------------------------------------------------------------------

alter table public.activities
  add column changed_at timestamptz not null default now(),
  add column not_finished boolean not null default false;
alter table public.learning_objectives add column changed_at timestamptz not null default now();

-- What's known about the things already there.
update public.activities a
   set changed_at = greatest(a.created_at,
     (select t.updated_at from public.assessments t where t.id = a.assessment_id),
     (select v.updated_at from public.videos v where v.id = a.video_id),
     (select h.updated_at from public.hand_ins h where h.id = a.hand_in_id),
     (select r.updated_at from public.resources r where r.id = a.resource_id),
     (select n.updated_at from public.unit_notes n where n.id = a.note_id),
     (select r.published_at from public.reviews r where r.id = a.review_id));
update public.learning_objectives lo
   set changed_at = coalesce(
     (select max(q.updated_at) from public.questions q where q.objective_id = lo.id),
     (select co.created_at from public.courses co where co.id = lo.course_id),
     lo.changed_at);

-- The thing itself: its unit, archiving, points. Not its place in the order:
-- moving one thing renumbers the others.
create function private.tg_changed_now()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.changed_at := now();
  return new;
end;
$$;
revoke all on function private.tg_changed_now() from public, anon, authenticated;

create trigger activities_changed
  before update on public.activities
  for each row
  when ((old.unit_id, old.archived_at, old.not_finished, old.points, old.category_id)
        is distinct from (new.unit_id, new.archived_at, new.not_finished, new.points, new.category_id))
  execute function private.tg_changed_now();

create trigger learning_objectives_changed
  before update on public.learning_objectives
  for each row
  when ((old.title, old.description, old.code, old.archived_at, old.unit_id)
        is distinct from (new.title, new.description, new.code, new.archived_at, new.unit_id))
  execute function private.tg_changed_now();

-- What's kept in another table. The first argument is the column of
-- activities that names the row, the second the row's own column. A closed
-- class stays as it is: showing a test's questions there is allowed, and isn't
-- a change to the test.
create function private.tg_activity_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := (case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end ->> tg_argv[1])::uuid;
begin
  execute format('update public.activities a set changed_at = now() where a.%I = $1 and a.changed_at <> now()
                    and not exists (select 1 from public.courses c where c.id = a.course_id and c.closed_at is not null)', tg_argv[0]) using v_id;
  return null;
end;
$$;
revoke all on function private.tg_activity_changed() from public, anon, authenticated;

create trigger reviews_changed after update on public.reviews
  for each row when (old.* is distinct from new.*) execute function private.tg_activity_changed('review_id', 'id');
create trigger assessments_changed after update on public.assessments
  for each row when (old.* is distinct from new.*) execute function private.tg_activity_changed('assessment_id', 'id');
create trigger hand_ins_changed after update on public.hand_ins
  for each row when (old.* is distinct from new.*) execute function private.tg_activity_changed('hand_in_id', 'id');
create trigger resources_changed after update on public.resources
  for each row when (old.* is distinct from new.*) execute function private.tg_activity_changed('resource_id', 'id');
create trigger unit_notes_changed after update on public.unit_notes
  for each row when (old.* is distinct from new.*) execute function private.tg_activity_changed('note_id', 'id');
-- Not a video's length or a problem playing it: the app notes those while it plays.
create trigger videos_changed after update on public.videos
  for each row when ((old.title, old.source, old.provider_id, old.note, old.archived_at, old.updated_at)
                     is distinct from (new.title, new.source, new.provider_id, new.note, new.archived_at, new.updated_at))
  execute function private.tg_activity_changed('video_id', 'id');

create trigger review_objectives_changed after insert or delete on public.review_objectives
  for each row execute function private.tg_activity_changed('review_id', 'review_id');

-- Assigning it, and its dates.
create trigger assignments_changed_new after insert on public.assignments
  for each row execute function private.tg_activity_changed('review_id', 'review_id');
create trigger assignments_changed after update on public.assignments
  for each row when ((old.opens_at, old.due_at, old.archived_at) is distinct from (new.opens_at, new.due_at, new.archived_at))
  execute function private.tg_activity_changed('review_id', 'review_id');
create trigger assessment_assignments_changed_new after insert on public.assessment_assignments
  for each row execute function private.tg_activity_changed('assessment_id', 'assessment_id');
create trigger assessment_assignments_changed after update on public.assessment_assignments
  for each row when ((old.opens_at, old.closes_at, old.archived_at) is distinct from (new.opens_at, new.closes_at, new.archived_at))
  execute function private.tg_activity_changed('assessment_id', 'assessment_id');
create trigger lab_assignments_changed_new after insert on public.lab_assignments
  for each row execute function private.tg_activity_changed('id', 'activity_id');
create trigger lab_assignments_changed after update on public.lab_assignments
  for each row when ((old.opens_at, old.due_at, old.archived_at) is distinct from (new.opens_at, new.due_at, new.archived_at))
  execute function private.tg_activity_changed('id', 'activity_id');
create trigger video_assignments_changed_new after insert on public.video_assignments
  for each row execute function private.tg_activity_changed('video_id', 'video_id');
create trigger video_assignments_changed after update on public.video_assignments
  for each row when ((old.opens_at, old.due_at, old.archived_at) is distinct from (new.opens_at, new.due_at, new.archived_at))
  execute function private.tg_activity_changed('video_id', 'video_id');
create trigger hand_in_assignments_changed_new after insert on public.hand_in_assignments
  for each row execute function private.tg_activity_changed('hand_in_id', 'hand_in_id');
create trigger hand_in_assignments_changed after update on public.hand_in_assignments
  for each row when ((old.opens_at, old.due_at, old.closes_at, old.archived_at) is distinct from (new.opens_at, new.due_at, new.closes_at, new.archived_at))
  execute function private.tg_activity_changed('hand_in_id', 'hand_in_id');

-- A skill, when its questions change. Giving a question to a student doesn't
-- touch updated_at, so it doesn't count.
create function private.tg_skill_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.learning_objectives lo set changed_at = now()
   where lo.id in (select r.objective_id from changed_rows r) and lo.changed_at <> now();
  return null;
end;
$$;
revoke all on function private.tg_skill_changed() from public, anon, authenticated;

create function private.tg_skill_question_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.learning_objectives lo set changed_at = now() where lo.id = new.objective_id and lo.changed_at <> now();
  return null;
end;
$$;
revoke all on function private.tg_skill_question_changed() from public, anon, authenticated;

create trigger questions_skill_changed_new after insert on public.questions
  referencing new table as changed_rows for each statement execute function private.tg_skill_changed();
create trigger questions_skill_changed after update on public.questions
  for each row when (old.updated_at is distinct from new.updated_at) execute function private.tg_skill_question_changed();

-- -----------------------------------------------------------------------------
-- 2. "Mark as not finished"
-- -----------------------------------------------------------------------------

-- Only the teachers see it, and it shows only while the thing is hidden.
create function public.set_not_finished(p_activity_id uuid, p_not_finished boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_activity_id));
begin
  update public.activities a set not_finished = coalesce(p_not_finished, false)
   where a.id = p_activity_id and a.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;
revoke all on function public.set_not_finished(uuid, boolean) from public, anon;
grant execute on function public.set_not_finished(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Deleting a unit: its things move to the end of another unit, in their order
-- -----------------------------------------------------------------------------

-- p_into_unit_id null: No unit, as delete_unit does.
create function public.delete_unit_into(p_unit_id uuid, p_into_unit_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.act_teacher('edit', jsonb_build_array(p_unit_id, p_into_unit_id));
  v_course uuid;
  v_acts   integer;
  v_skills integer;
begin
  select u.course_id into v_course from public.units u where u.id = p_unit_id and u.teacher_id = v_uid;
  if v_course is null then
    perform private.deny();
  end if;
  if p_into_unit_id is not null then
    perform private.lock_own_course(v_course, v_uid);
    perform private.require_unit_in_course(p_into_unit_id, v_course);
    if p_into_unit_id = p_unit_id then
      raise exception 'mastery_lab: choose another unit' using errcode = '22023';
    end if;
    v_acts := coalesce((select max(a.position) from public.activities a where a.course_id = v_course and a.unit_id = p_into_unit_id), 0);
    update public.activities a set unit_id = p_into_unit_id, position = a.position + v_acts where a.unit_id = p_unit_id;
    v_skills := private.skill_count(v_course, p_into_unit_id, null);
    update public.learning_objectives lo set unit_id = p_into_unit_id, position = lo.position + v_skills where lo.unit_id = p_unit_id;
    update public.course_shared_skills s set unit_id = p_into_unit_id, position = s.position + v_skills where s.unit_id = p_unit_id;
    perform private.renumber_activities(v_course, p_into_unit_id);
    perform private.renumber_skills(v_course, p_into_unit_id);
  end if;
  -- Empty now, or everything left goes to No unit.
  perform public.delete_unit(p_unit_id);
end;
$$;
revoke all on function public.delete_unit_into(uuid, uuid) from public, anon;
grant execute on function public.delete_unit_into(uuid, uuid) to authenticated;
