-- =============================================================================
-- A class's bone list (docs/labs/dissection-lab.md)
-- =============================================================================
--   1. courses.bone_list: which bones and key parts the class learns in the
--      bone labs: one of three lists, with single names added or dropped.
--      Null is the Standard list. Copying a class copies it.
--   2. lab_attempts.bone_list: a bone lab's attempt keeps the list it was
--      started with, so changing the class's list never changes work that was
--      begun or scored. Attempts from before this have none, and are read as
--      they were; every new one has a list, whatever version the page sends.
--   3. save_bone_list: for a teacher who may change the class's settings.
--      lab_bone_list: the list a student's lab will use, for its start card.
--      class_bone_list: the class's list, and the work that uses it now, for its teachers.
--
-- Two columns that start empty; no stored attempt or score changes.
-- Deploy order: this migration first, then the app.
-- =============================================================================

-- {"list": "standard", "add": ["ulna"], "drop": []}. Which ids there are is
-- the app's to know (lib/labs/dissection/regions/): one it doesn't know does nothing.
create function private.is_bone_list(p_list jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    jsonb_typeof(p_list) = 'object'
    and p_list ?& array['list', 'add', 'drop']
    and (select count(*) from jsonb_object_keys(p_list)) = 3
    and p_list ->> 'list' in ('essentials', 'standard', 'extended')
    and case when jsonb_typeof(p_list -> 'add') = 'array' and jsonb_typeof(p_list -> 'drop') = 'array' then
      jsonb_array_length(p_list -> 'add') <= 200 and jsonb_array_length(p_list -> 'drop') <= 200
      -- Each name once: added or dropped, not both.
      and not exists (select 1 from jsonb_array_elements((p_list -> 'add') || (p_list -> 'drop')) x(id)
                       where jsonb_typeof(x.id) <> 'string' or (x.id #>> '{}') !~ '^[a-z]{1,30}( [a-z]{1,30})?$')
      and (select count(*) = count(distinct x.id) from jsonb_array_elements_text((p_list -> 'add') || (p_list -> 'drop')) x(id))
    else false end, false);
$$;
revoke all on function private.is_bone_list(jsonb) from public, anon, authenticated, service_role;

alter table public.courses add column bone_list jsonb;
alter table public.courses add constraint courses_bone_list_check check (bone_list is null or private.is_bone_list(bone_list));
comment on column public.courses.bone_list is 'The bones and key parts the class learns in the bone labs. Null: the Standard list.';

alter table public.lab_attempts add column bone_list jsonb;
comment on column public.lab_attempts.bone_list is 'A bone lab: the class''s bone list when the attempt was started. Null for other labs, and for bone labs started before there were lists.';

create function private.class_bone_list(p_class_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce((select co.bone_list from public.classes c join public.courses co on co.id = c.course_id where c.id = p_class_id),
                  '{"list": "standard", "add": [], "drop": []}'::jsonb);
$$;
revoke all on function private.class_bone_list(uuid) from public, anon, authenticated, service_role;

-- Set by the database when an attempt starts, whatever was sent; never changed after.
create function private.tg_lab_attempts_bone_list()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.bone_list := case when new.lab_id like 'dissection-%-bones' then private.class_bone_list(new.class_id) end;
  elsif new.bone_list is distinct from old.bone_list then
    raise exception 'mastery_lab: a lab attempt keeps its bone list' using errcode = '55000';
  end if;
  return new;
end;
$$;
revoke all on function private.tg_lab_attempts_bone_list() from public, anon, authenticated, service_role;
create trigger lab_attempts_bone_list before insert or update on public.lab_attempts
  for each row execute function private.tg_lab_attempts_bone_list();

-- As 20271214170000, with the attempt's bone list.
CREATE OR REPLACE FUNCTION private.lab_attempt_payload(p_attempt_id uuid, p_sim boolean, p_unknown boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'attempt_id', a.id,
    'student_id', a.student_id,
    'lab_id', a.lab_id,
    'lab_version', a.lab_version,
    'mode', a.mode,
    'status', a.status,
    'started_at', a.started_at,
    'last_saved_at', a.last_saved_at,
    'ended_at', a.ended_at,
    'revision', a.revision,
    'last_event_seq', a.last_event_seq,
    'trials', a.trials,
    'answers', a.answers,
    'bone_list', a.bone_list,
    'resume_state', a.resume_state,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seq', e.seq, 'at', e.client_at, 'received_at', e.received_at, 'type', e.type, 'detail', e.detail)
             order by e.seq)
      from public.lab_attempt_events e where e.attempt_id = a.id), '[]'::jsonb),
    'sim', case when p_sim then
      case when a.lab_id = 'unlabeled-jar' then (
        select jsonb_build_object('jar', j.jar, 'powder_g', j.powder_g, 'base_g', j.base_g)
        from private.jar_secrets j where j.attempt_id = a.id)
      when a.lab_id = 'density' then (
        select jsonb_build_object('start_water_ml', d.start_water_ml, 'samples', d.samples)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('c', s.concentration_m) from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'unknown', case when p_unknown then
      case when a.lab_id = 'unlabeled-jar' then (
        select jsonb_build_object('jar', j.jar, 'powder_g', j.powder_g, 'base_g', j.base_g)
        from private.jar_secrets j where j.attempt_id = a.id)
      when a.lab_id = 'density' then (
        select jsonb_build_object('metal', d.metal)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('concentration_m', s.concentration_m, 'seed', s.seed)
        from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'score', (
      select jsonb_build_object('scoring_version', sc.scoring_version, 'total', sc.total, 'areas', sc.areas, 'scored_at', sc.scored_at)
      from public.lab_attempt_scores sc where sc.attempt_id = a.id)
  ) || case when a.lab_id like 'lesson-%' then jsonb_build_object('lesson', jsonb_build_object(
    'draw', (
      select count(*) from public.lab_attempts b
       where b.student_id = a.student_id and b.lab_id = a.lab_id and (b.started_at, b.id) < (a.started_at, a.id)),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('number', l.number, 'question', l.question, 'answer', l.answer, 'at', l.answered_at) order by l.number)
        from public.lesson_answers l where l.attempt_id = a.id), '[]'::jsonb)
  )) else '{}'::jsonb end
  || case when private.lab_is_read(a.lab_id) then jsonb_build_object('reading', (
    select jsonb_build_object('points', r.points, 'note', r.note, 'read_at', r.read_at, 'version', r.version)
      from public.lab_readings r where r.attempt_id = a.id)) else '{}'::jsonb end
  from public.lab_attempts a where a.id = p_attempt_id;
$function$;

-- As 20271017120000 (copying a class), with the bone list.
create or replace function private.set_course_choices(p_course_id uuid, p_choices jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.courses co
     set (weighted_categories, game_quest, daily_star_goal, game_race, photo_sharpness, student_unit_view, grade_view, grades_by_period,
          student_unit_view_switch, show_letters, hand_in_file_types, answer_feedback, show_score_comparison, show_questions_after_close, bone_list)
       = (select n.weighted_categories, n.game_quest, n.daily_star_goal, n.game_race, n.photo_sharpness, n.student_unit_view, n.grade_view, n.grades_by_period,
                 n.student_unit_view_switch, n.show_letters, n.hand_in_file_types, n.answer_feedback, n.show_score_comparison, n.show_questions_after_close, n.bone_list
            from jsonb_populate_record(co, p_choices) n)
   where co.id = p_course_id;
$$;

-- The class's list, for every period. Null goes back to Standard.
-- `p_first`: only if nobody has picked one yet (adding the class's first bone lab). Answers the class's list as it is now.
create function public.save_bone_list(p_course_id uuid, p_list jsonb, p_first boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id, 'all');
  if p_list is not null and not private.is_bone_list(p_list) then
    raise exception 'mastery_lab: that isn''t a bone list' using errcode = '22023';
  end if;
  update public.courses co set bone_list = p_list where co.id = p_course_id and (not coalesce(p_first, false) or co.bone_list is null);
  return (select co.bone_list from public.courses co where co.id = p_course_id);
end;
$$;

-- What the student's lab will use: the list of the attempt they'd carry on with, else the class's.
create function public.lab_bone_list(p_assignment_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_class uuid;
  v_attempt public.lab_attempts;
begin
  select la.class_id into v_class
    from public.lab_assignments la
    join public.class_enrollments e on e.class_id = la.class_id and e.student_id = v_uid and e.status = 'active'
   where la.id = p_assignment_id and la.archived_at is null and private.open_to(la.id, v_uid, la.opens_at);
  if v_class is null then
    perform private.deny();
  end if;
  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.assignment_id = p_assignment_id and a.status = 'in_progress'
   order by a.started_at desc limit 1;
  return case when found then v_attempt.bone_list else private.class_bone_list(v_class) end;
end;
$$;

-- `list` is null until someone picks one (it's Standard until then). `assigned`: bone labs assigned to a period now.
-- `students`: how many have started or handed in one, in work a teacher assigned (never a Test student).
create function public.class_bone_list(p_course_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_course_teacher(p_course_id, 'see');
  return jsonb_build_object(
    'list', (select co.bone_list from public.courses co where co.id = p_course_id),
    'assigned', (select count(distinct a.id) from public.activities a
                   join public.lab_assignments la on la.activity_id = a.id
                   join public.classes c on c.id = la.class_id
                  where a.course_id = p_course_id and a.lab_id like 'dissection-%-bones'
                    and a.archived_at is null and la.archived_at is null and c.archived_at is null),
    'students', (select count(distinct t.student_id) from public.lab_attempts t
                   join public.lab_assignments la on la.id = t.assignment_id
                   join public.classes c on c.id = la.class_id
                  where c.course_id = p_course_id and t.lab_id like 'dissection-%-bones' and t.status <> 'abandoned'
                    and not exists (select 1 from public.test_students ts where ts.student_id = t.student_id)));
end;
$$;

revoke all on function public.save_bone_list(uuid, jsonb, boolean), public.lab_bone_list(uuid), public.class_bone_list(uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_bone_list(uuid, jsonb, boolean), public.lab_bone_list(uuid), public.class_bone_list(uuid) to authenticated;
