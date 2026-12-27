-- The held-question check as it was before migration 20271212120000, in its own schema, for faster-held-questions.test.mjs.
drop schema if exists held_before cascade;
create schema held_before;
grant usage on schema held_before to authenticated;
CREATE OR REPLACE FUNCTION held_before.test_period_closes_for_all(p_assignment_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice and private.is_given(at.assignment_id, at.student_id) and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(private.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active' and private.is_given(aa.id, e.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice and private.is_given(at.assignment_id, at.student_id)
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$function$
;
CREATE OR REPLACE FUNCTION held_before.question_held(p_question_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER COST 5000
 SET search_path TO ''
AS $function$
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
                          and held_before.test_period_closes_for_all(aa.id) > now()))
  );
end;
$function$
;
create view held_before.held_questions with (security_invoker = true) as
 SELECT h.question_id,
    q.objective_id,
    h.assessment_id,
    t.title AS assessment_title,
    (EXISTS ( SELECT 1
           FROM assessment_assignments aa
          WHERE aa.assessment_id = t.id AND aa.archived_at IS NULL)) AS assigned
   FROM assessment_question_holds h
     JOIN assessments t ON t.id = h.assessment_id
     JOIN questions q ON q.id = h.question_id
  WHERE (h.teacher_id = (( SELECT auth.uid() AS uid)) OR private.shares('question'::text, h.question_id)) AND held_before.question_held(h.question_id);
grant select on held_before.held_questions to authenticated;
