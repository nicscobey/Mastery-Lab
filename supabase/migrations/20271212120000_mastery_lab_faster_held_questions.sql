-- "Is this question held for a quiz or test?" stays quick in big classes. Same
-- answers and access as before: only how they're worked out changes.
--
--   test_period_closes_for_all  went through every student in the period, for
--                               each held question. Only a student with
--                               settings of their own for the assessment, or
--                               extra time in the class, can close later than
--                               the period: now it reads only those.
--   question_held               a period that hasn't closed yet, or never
--                               does, holds its questions. That's read first,
--                               without going through any student.
--
-- `create or replace` keeps each function's owner and grants.
--
-- Undo: put back the two versions in 20270802120000 (test_period_closes_for_all)
-- and 20270411120000 (question_held).

create or replace function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice and private.is_given(at.assignment_id, at.student_id) and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           -- Everyone else closes with the period (private.test_student_close_at).
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from (select st.student_id from public.assessment_student_settings st where st.assignment_id = aa.id
                    union
                    select sa.student_id from public.classes c join public.student_accommodations sa on sa.course_id = c.course_id where c.id = aa.class_id) own
              join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = own.student_id
             where e.status = 'active' and private.is_given(aa.id, e.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice and private.is_given(at.assignment_id, at.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

create or replace function private.question_held(p_question_id uuid)
returns boolean
language plpgsql
stable
security definer
cost 5000
set search_path = ''
as $$
begin
  return exists (
    select 1
      from public.assessment_question_holds h
      join public.assessments t on t.id = h.assessment_id
     where h.question_id = p_question_id
       and h.released_at is null
       and t.archived_at is null
       and (h.waiting
            or exists (select 1 from public.assessment_items i
                        where i.assessment_id = t.id and i.question_id = p_question_id))
       and (not exists (select 1 from public.assessment_assignments aa
                         where aa.assessment_id = t.id and aa.archived_at is null)
            or exists (select 1 from public.assessment_assignments aa
                        where aa.assessment_id = t.id and aa.archived_at is null
                          and (aa.closes_at is null or aa.closes_at > now()))
            or exists (select 1 from public.assessment_assignments aa
                        where aa.assessment_id = t.id and aa.archived_at is null
                          and private.test_period_closes_for_all(aa.id) > now()))
  );
end;
$$;
