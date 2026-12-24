-- After a score, on the Grades page (docs/after-score-design.md).
--
-- An observer reads what my_missed_skills and my_missed_work give the student
-- they're linked to: the same skills, never sooner, and nothing to practice.
-- Needs 20270601120000 (the Grades page) and 20270610120000 (after a score).
-- Additive: the database can go first.

-- What the student's own function gives them. The caller has checked the link.
-- Asks as the student, then puts the caller back, as private.ask_as_student does.
create function private.ask_missed_as_student(p_student_id uuid, p_course_id uuid, p_assignment_id uuid default null)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
  v_sub    text := coalesce(current_setting('request.jwt.claim.sub', true), '');
  v_out    jsonb;
begin
  if p_student_id is null or p_course_id is null then
    raise exception 'mastery_lab: student and class are required' using errcode = '22023';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_student_id, 'role', 'authenticated')::text, true),
          set_config('request.jwt.claim.sub', p_student_id::text, true);
  v_out := case when p_assignment_id is null then public.my_missed_work(p_course_id)
                else public.my_missed_skills(p_assignment_id) end;
  perform set_config('request.jwt.claims', v_claims, true), set_config('request.jwt.claim.sub', v_sub, true);
  return v_out;
end;
$$;

-- Null for anyone not linked to this student, and for a quiz or test that
-- isn't in one of the student's periods of this class.
create function public.observer_missed_skills(p_student_id uuid, p_course_id uuid, p_assignment_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if p_assignment_id is null
     or not exists (select 1 from public.assessment_assignments aa
                     where aa.id = p_assignment_id and aa.class_id = any (private.family_periods(p_student_id, p_course_id))) then
    return null;
  end if;
  return private.ask_missed_as_student(p_student_id, p_course_id, p_assignment_id);
end;
$$;

create function public.observer_missed_work(p_student_id uuid, p_course_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if cardinality(private.family_periods(p_student_id, p_course_id)) = 0 then
    return null;
  end if;
  return private.ask_missed_as_student(p_student_id, p_course_id);
end;
$$;

revoke all on function
  private.ask_missed_as_student(uuid, uuid, uuid),
  public.observer_missed_skills(uuid, uuid, uuid),
  public.observer_missed_work(uuid, uuid)
from public, anon, authenticated, service_role;

grant execute on function
  public.observer_missed_skills(uuid, uuid, uuid),
  public.observer_missed_work(uuid, uuid)
to authenticated;
