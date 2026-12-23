-- Safer Assign (docs/safer-assign-design.md): taking an assignment back.
-- Assigning is undone by deleting the period's row, for as long as no student
-- has started it there. After that it can only be archived, which keeps the
-- work. Practice had delete_assignment; this does the same for every kind.
-- The page calls it from Undo and from a period's Unassign button.

create function public.unassign_period(p_kind text, p_assignment_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_class   uuid;
  v_started boolean;
  v_real    boolean;
  v_item    uuid;
begin
  if p_kind is null or p_kind not in ('practice', 'test', 'lab', 'video', 'handin') then
    raise exception 'mastery_lab: unknown kind of work' using errcode = '22023';
  end if;
  -- Theirs, whatever it is; someone else's and one that's gone look the same.
  select x.class_id into v_class from (
    select a.class_id from public.assignments a where p_kind = 'practice' and a.id = p_assignment_id and a.teacher_id = v_uid
    union all
    select a.class_id from public.assessment_assignments a where p_kind = 'test' and a.id = p_assignment_id and a.teacher_id = v_uid
    union all
    select a.class_id from public.lab_assignments a where p_kind = 'lab' and a.id = p_assignment_id and a.teacher_id = v_uid
    union all
    select a.class_id from public.video_assignments a where p_kind = 'video' and a.id = p_assignment_id and a.teacher_id = v_uid
    union all
    select a.class_id from public.hand_in_assignments a where p_kind = 'handin' and a.id = p_assignment_id and a.teacher_id = v_uid
  ) x;
  if v_class is null then
    perform private.deny();
  end if;

  -- The period, then the row, for update: a student starting at this moment
  -- either got there first (and is seen below) or finds it gone.
  perform 1 from public.classes c where c.id = v_class for share;
  if p_kind = 'practice' then
    perform 1 from public.assignments a where a.id = p_assignment_id for update;
  elsif p_kind = 'test' then
    perform 1 from public.assessment_assignments a where a.id = p_assignment_id for update;
  elsif p_kind = 'lab' then
    perform 1 from public.lab_assignments a where a.id = p_assignment_id for update;
  elsif p_kind = 'video' then
    perform 1 from public.video_assignments a where a.id = p_assignment_id for update;
  else
    perform 1 from public.hand_in_assignments a where a.id = p_assignment_id for update;
  end if;

  select count(*) > 0, coalesce(bool_or(not private.is_test_student(s.student_id)), false) into v_started, v_real from (
    select x.student_id from public.practice_attempts x where p_kind = 'practice' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.assignment_progress x where p_kind = 'practice' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.assessment_attempts x where p_kind = 'test' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.lab_attempts x where p_kind = 'lab' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.video_progress x where p_kind = 'video' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.video_answers x where p_kind = 'video' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.hand_in_versions x where p_kind = 'handin' and x.assignment_id = p_assignment_id
    union all
    select x.student_id from public.hand_in_pages x where p_kind = 'handin' and x.assignment_id = p_assignment_id
  ) s;
  if v_real then
    raise exception 'mastery_lab: a student has started this in that period' using errcode = '23503';
  end if;
  if v_started then
    raise exception 'mastery_lab: the test student has started this in that period' using errcode = '23503';
  end if;

  -- A grade can be there with nothing started: typed in Grades for work done on
  -- paper, or filled in. It belongs to the item and the student, not to the
  -- period's row, so it would stay behind, counting nowhere. So would an excuse.
  select a.id into v_item from public.activities a
   where (p_kind = 'practice' and a.review_id = (select x.review_id from public.assignments x where x.id = p_assignment_id))
      or (p_kind = 'test' and a.assessment_id = (select x.assessment_id from public.assessment_assignments x where x.id = p_assignment_id))
      or (p_kind = 'lab' and a.id = (select x.activity_id from public.lab_assignments x where x.id = p_assignment_id))
      or (p_kind = 'video' and a.video_id = (select x.video_id from public.video_assignments x where x.id = p_assignment_id))
      or (p_kind = 'handin' and a.hand_in_id = (select x.hand_in_id from public.hand_in_assignments x where x.id = p_assignment_id));
  if exists (
    select 1 from public.class_enrollments e
     where e.class_id = v_class
       and not private.is_test_student(e.student_id)
       and (exists (select 1 from public.score_changes g where g.activity_id = v_item and g.student_id = e.student_id)
            or exists (select 1 from public.grade_marks g where g.activity_id = v_item and g.student_id = e.student_id)
            or exists (select 1 from public.excused_work g where g.activity_id = v_item and g.student_id = e.student_id))) then
    raise exception 'mastery_lab: a student there has a grade for this' using errcode = '23503';
  end if;

  -- A waived late deduction would go with the row, without a word.
  if exists (select 1 from public.late_waivers w
              where p_assignment_id in (w.assignment_id, w.assessment_assignment_id, w.lab_assignment_id, w.video_assignment_id, w.hand_in_assignment_id)) then
    raise exception 'mastery_lab: this period has changes that would be lost' using errcode = '23503';
  end if;

  -- Anything else that hangs on the row (a student's own due time, a recorded
  -- date change) stops the delete, so nothing is lost silently.
  begin
    if p_kind = 'practice' then
      delete from public.assignment_objectives ao where ao.assignment_id = p_assignment_id;
      delete from public.assignments a where a.id = p_assignment_id;
    elsif p_kind = 'test' then
      delete from public.assessment_assignments a where a.id = p_assignment_id;
    elsif p_kind = 'lab' then
      delete from public.lab_assignments a where a.id = p_assignment_id;
    elsif p_kind = 'video' then
      delete from public.video_assignments a where a.id = p_assignment_id;
    else
      delete from public.hand_in_assignments a where a.id = p_assignment_id;
    end if;
  exception when foreign_key_violation or restrict_violation then
    raise exception 'mastery_lab: this period has changes that would be lost' using errcode = '23503';
  end;
end;
$$;
revoke all on function public.unassign_period(text, uuid) from public, anon;
grant execute on function public.unassign_period(text, uuid) to authenticated;
