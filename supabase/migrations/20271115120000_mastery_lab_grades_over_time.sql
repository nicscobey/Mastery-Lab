-- =============================================================================
-- STEMwise: the graph of grades over time (docs/grades-page-design.md §4a).
--
--   private.grade_item_history  for each graded item a student sees: when it was first handed in, what
--                               practice was at its due date, and what the teacher changed, when
--   public.my_grades_page       as it was, plus that (`history`), the grade for missing work and when
--                               each extra credit began to count. An observer's functions ask this one,
--                               so they get exactly the same.
--   public.my_class_grades      my_grades_page for each of the student's classes, at once
--
-- Nothing is said about a score that isn't shared: not its changes, nor that it
-- has any. A change made between handing in and sharing is given the time of
-- the share, the first time the student could see it. Never a teacher's name
-- or note.
--
-- No score or grade changes, and nothing new is stored. Can (and must) go live
-- before the code.
-- =============================================================================

create function private.grade_item_history(p_student_id uuid, p_items jsonb, p_times jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with i as (
    select (x ->> 'item_id')::uuid as id, (x ->> 'activity_id')::uuid as activity_id, x ->> 'kind' as kind,
           (x -> 'released') = 'true'::jsonb as released,
           (p_times -> (x ->> 'item_id') ->> 'counted_at')::timestamptz as counted_at
      from jsonb_array_elements(p_items) x
     where (x -> 'graded') = 'true'::jsonb
  ), f as (
    select i.*,
           case i.kind
             when 'lab' then (select min(lt.ended_at) from public.lab_attempts lt
                               where lt.assignment_id = i.id and lt.student_id = p_student_id and lt.status = 'handed_in')
             when 'test' then (select min(at.submitted_at) from public.assessment_attempts at
                                where at.assignment_id = i.id and at.student_id = p_student_id and at.status <> 'in_progress' and not at.practice)
             when 'video' then (select min(va.answered_at) from public.video_answers va
                                 where va.assignment_id = i.id and va.student_id = p_student_id)
             when 'handin' then (select min(hv.handed_in_at) from public.hand_in_versions hv
                                  where hv.assignment_id = i.id and hv.student_id = p_student_id)
           end as first_at
      from i
  )
  select coalesce(jsonb_object_agg(f.id, jsonb_build_object(
           'first_at', f.first_at,
           'at_due', case when f.kind = 'practice' then (select ap.best_pct_before_due from public.assignment_progress ap
                                                          where ap.assignment_id = f.id and ap.student_id = p_student_id) end,
           'log', case when f.released then (
             select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'kind', l.kind, 'value', l.value) order by l.at, l.id), '[]'::jsonb)
               from (select g.id, g.kind, g.value,
                            case when g.logged_at >= f.first_at and g.logged_at < f.counted_at then f.counted_at else g.logged_at end as at
                       from public.grade_log g
                      where g.activity_id = f.activity_id and g.student_id = p_student_id and g.kind <> 'note') l)
             else '[]'::jsonb end)), '{}'::jsonb)
    from f;
$$;

create or replace function public.my_grades_page(p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('student');
  v       jsonb := public.my_class_grade(p_course_id);
  v_come  jsonb := '[]'::jsonb;
  v_times jsonb := private.grade_item_times(p_course_id, v_uid, v -> 'items');
begin
  -- An earlier year shows no grades.
  if (v -> 'current_year') = 'true'::jsonb then
    select coalesce(jsonb_agg(c), '[]'::jsonb) into v_come
      from jsonb_array_elements(private.grades_to_come(p_course_id, v_uid)) c
     where not exists (select 1 from jsonb_array_elements(v -> 'items') i where i ->> 'activity_id' = c ->> 'activity_id');
  end if;
  return v || jsonb_build_object(
    'closed', case when jsonb_typeof(v -> 'terms') = 'object' then public.my_semester_grades(p_course_id) else '[]'::jsonb end,
    'times', v_times,
    'history', private.grade_item_history(v_uid, v -> 'items', v_times),
    'missing_percent', private.missing_grade(private.late_policy(p_course_id)),
    -- When they first joined: work due before that was never missing.
    'joined_at', (select min(e.joined_at) from public.class_enrollments e join public.classes c on c.id = e.class_id
                   where c.course_id = p_course_id and e.student_id = v_uid),
    -- When each extra credit began to count; null when it has no date.
    'extra_at', (select coalesce(jsonb_object_agg(r.item_id, r.due_at), '{}'::jsonb)
                   from private.star_extra_credit_rows(p_course_id, v_uid) r
                  where exists (select 1 from jsonb_array_elements(v -> 'extra') x where x ->> 'id' = r.item_id::text)),
    'to_come', v_come,
    'comparisons', (select co.show_score_comparison from public.courses co where co.id = p_course_id),
    'hide_comparisons', coalesce((select g.hide_comparisons from public.grade_page_views g where g.user_id = v_uid), false),
    'seen_at', (select g.seen -> p_course_id::text from public.grade_page_views g where g.user_id = v_uid));
end;
$$;

create function public.my_class_grades()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('student');
  v_course uuid;
  v_out    jsonb := '{}'::jsonb;
begin
  for v_course in
    select distinct c.course_id
      from public.class_enrollments ce join public.classes c on c.id = ce.class_id and c.archived_at is null
     where ce.student_id = v_uid and ce.status = 'active'
  loop
    v_out := v_out || jsonb_build_object(v_course, public.my_grades_page(v_course));
  end loop;
  return v_out;
end;
$$;

revoke all on function
  private.grade_item_history(uuid, jsonb, jsonb),
  public.my_grades_page(uuid),
  public.my_class_grades()
from public, anon, authenticated, service_role;

grant execute on function
  public.my_grades_page(uuid),
  public.my_class_grades()
to authenticated;
