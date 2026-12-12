-- =============================================================================
-- Who has seen the right answers (builder-2 review, after step 7).
--
-- Additive: one new teacher RPC, nothing else changes. "Allow another
-- attempt" warns the teacher when the student has already seen the right
-- answers for the assessment (it is still allowed).
--
-- "Seen" means the answers were on the student's result page: an attempt of
-- theirs whose result is released, and the answers rule of
-- get_assessment_result (20261225120000) holds for it now. Nothing records
-- page views, so a student counts once the answers were shown to them,
-- whether or not they opened the page.
-- =============================================================================

create function public.test_answers_seen(p_assignment_id uuid)
returns table (student_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
begin
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  if not v_aa.show_answers then
    return;
  end if;
  return query
    select distinct at.student_id
      from public.assessment_attempts at
     where at.assignment_id = v_aa.id
       and private.results_released(at.id)
       and (at.practice
            or ((private.test_answers_open(v_aa.id)
                 or (v_aa.results_release = 'manual' and v_aa.results_released_at is not null))
                and ((v_aa.attempts_allowed is not null
                      and private.test_attempts_used(v_aa.id, at.student_id) >= v_aa.attempts_allowed)
                     or now() >= private.test_student_close_at(v_aa.id, at.student_id))));
end;
$$;

revoke all on function public.test_answers_seen(uuid) from public, anon, authenticated, service_role;
grant execute on function public.test_answers_seen(uuid) to authenticated;
