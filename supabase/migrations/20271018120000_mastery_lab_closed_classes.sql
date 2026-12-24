-- Closed classes can be opened, not changed (docs/school-years-design.md §5, §6).
--
-- A closed class (courses.closed_at) stays where it is: its periods aren't
-- archived and its students stay in it, so every page that reads it still
-- does. What stops is writing. Rather than teach some 200 functions about it,
-- each table that holds a class's work, content or grades has one trigger,
-- private.tg_closed_class(), that refuses a change to a closed class made by a
-- signed-in person. Closing and reopening themselves set mastery_lab.closing
-- (private.allow_closing), and jobs with nobody signed in pass.
--
-- Still allowed: the class's color, and whether students see test questions.
-- A question or skill of a closed class that an open class shares can change.
--
-- After closing, students see their scores and notes on tests, not the
-- questions, unless the teacher shows them (class default, or per test).
--
-- 1. The guard   2. Test questions after closing   3. Lists that leave closed classes out
-- 4. Asking for a saved grade to change   5. Reminding teachers, and Home's new classes

-- 1. The guard ------------------------------------------------------------------

create function private.course_closed(p_course_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$ select coalesce((select co.closed_at is not null from public.courses co where co.id = p_course_id), false); $$;

create function private.class_closed(p_class_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((select co.closed_at is not null from public.classes c join public.courses co on co.id = c.course_id where c.id = p_class_id), false);
$$;

create function private.skill_closed(p_objective_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select co.closed_at is not null
           and not exists (select 1 from public.course_shared_skills s join public.courses o on o.id = s.course_id
                            where s.objective_id = lo.id and o.closed_at is null)
      from public.learning_objectives lo join public.courses co on co.id = lo.course_id
     where lo.id = p_objective_id), false);
$$;

-- p_how: how the row (as jsonb) leads to its class.
create function private.row_closed(p_how text, r jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  case p_how
    when 'self' then return r ->> 'closed_at' is not null;
    when 'course' then return private.course_closed((r ->> 'course_id')::uuid);
    when 'class' then return private.class_closed((r ->> 'class_id')::uuid);
    when 'activity' then return coalesce((select private.course_closed(a.course_id) from public.activities a where a.id = (r ->> 'activity_id')::uuid), false);
    when 'practice' then return coalesce((select private.class_closed(a.class_id) from public.assignments a where a.id = (r ->> 'assignment_id')::uuid), false);
    when 'attempt' then return coalesce((select private.class_closed(at.class_id) from public.assessment_attempts at where at.id = (r ->> 'attempt_id')::uuid), false);
    when 'waiver' then return coalesce((
      select bool_or(private.class_closed(x.class_id)) from (
        select a.class_id from public.assignments a where a.id = (r ->> 'assignment_id')::uuid
        union all select a.class_id from public.lab_assignments a where a.id = (r ->> 'lab_assignment_id')::uuid
        union all select a.class_id from public.assessment_assignments a where a.id = (r ->> 'assessment_assignment_id')::uuid
        union all select a.class_id from public.video_assignments a where a.id = (r ->> 'video_assignment_id')::uuid
        union all select a.class_id from public.hand_in_assignments a where a.id = (r ->> 'hand_in_assignment_id')::uuid) x), false);
    -- News sent to several classes can change while one of them is open.
    when 'post' then return coalesce((select bool_and(private.class_closed(p.class_id)) from public.class_post_periods p where p.post_id = (r ->> 'id')::uuid), false);
    when 'skill' then return private.course_closed((r ->> 'course_id')::uuid)
      -- A new one isn't in the table yet, so skill_closed() can't be asked.
      and not exists (select 1 from public.course_shared_skills k join public.courses o on o.id = k.course_id
                       where k.objective_id = (r ->> 'id')::uuid and o.closed_at is null);
    when 'question' then return private.skill_closed((r ->> 'objective_id')::uuid);
    when 'question_id' then return coalesce((select private.skill_closed(q.objective_id) from public.questions q where q.id = (r ->> 'question_id')::uuid), false);
    when 'review', 'review_id' then return coalesce((select private.course_closed(a.course_id) from public.activities a
                                                      where a.review_id = (r ->> case p_how when 'review' then 'id' else 'review_id' end)::uuid), false);
    when 'assessment', 'assessment_id' then return coalesce((select private.course_closed(a.course_id) from public.activities a
                                                      where a.assessment_id = (r ->> case p_how when 'assessment' then 'id' else 'assessment_id' end)::uuid), false);
    when 'video', 'video_id' then return coalesce((select private.course_closed(a.course_id) from public.activities a
                                                      where a.video_id = (r ->> case p_how when 'video' then 'id' else 'video_id' end)::uuid), false);
    when 'hand_in', 'hand_in_id' then return coalesce((select private.course_closed(a.course_id) from public.activities a
                                                      where a.hand_in_id = (r ->> case p_how when 'hand_in' then 'id' else 'hand_in_id' end)::uuid), false);
    when 'resource' then return coalesce((select private.course_closed(a.course_id) from public.activities a where a.resource_id = (r ->> 'id')::uuid), false);
    when 'note' then return coalesce((select private.course_closed(a.course_id) from public.activities a where a.note_id = (r ->> 'id')::uuid), false);
  end case;
end;
$$;

-- tg_argv[0]: private.row_closed's p_how; [1]: columns that may still change.
create function private.tg_closed_class()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ok text[] := coalesce(tg_argv[1], '{}')::text[];
begin
  if (select auth.uid()) is not null and coalesce(current_setting('mastery_lab.closing', true), '') <> 'on' then
    if tg_op = 'UPDATE' and (to_jsonb(new) - v_ok) = (to_jsonb(old) - v_ok) then
      return new;
    end if;
    if (tg_op <> 'INSERT' and private.row_closed(tg_argv[0], to_jsonb(old)))
       or (tg_op <> 'DELETE' and private.row_closed(tg_argv[0], to_jsonb(new))) then
      raise exception 'mastery_lab: this class is closed' using errcode = '55000';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger a_closed_class before insert or update or delete on public.units for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.activities for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.gradebook_categories for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_defaults for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_grading for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_late_policy for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_syllabi for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.classes for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_shared_skills for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.semester_items for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.term_dates for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.student_accommodations for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.rubrics for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.course_imports for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.star_extra_credit for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.assignments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.assessment_assignments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.lab_assignments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.video_assignments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_assignments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.practice_attempts for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.assessment_attempts for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.lab_attempts for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_versions for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_pages for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_grades for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_marks for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_self_scores for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.video_progress for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.video_answers for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.missed_practice_cards for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.missed_practice_skills for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.assessment_student_settings for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.video_student_settings for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_student_settings for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.assignment_student_deadlines for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.lab_student_deadlines for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.class_enrollments for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.student_group_sets for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.student_keep_apart for each row execute function private.tg_closed_class('course');
create trigger a_closed_class before insert or update or delete on public.student_groups for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.student_group_members for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.work_recipients for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.work_not_given for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.work_student_dates for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.work_who_next for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_groups for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.class_join_codes for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.attempt_item_voids for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.class_post_periods for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.hand_in_phone_codes for each row execute function private.tg_closed_class('class');
create trigger a_closed_class before insert or update or delete on public.grade_marks for each row execute function private.tg_closed_class('activity');
create trigger a_closed_class before insert or update or delete on public.score_changes for each row execute function private.tg_closed_class('activity');
create trigger a_closed_class before insert or update or delete on public.excused_work for each row execute function private.tg_closed_class('activity');
create trigger a_closed_class before insert or update or delete on public.resource_links for each row execute function private.tg_closed_class('activity');
create trigger a_closed_class before insert or update or delete on public.grade_overrides for each row execute function private.tg_closed_class('practice');
create trigger a_closed_class before insert or update or delete on public.assignment_objectives for each row execute function private.tg_closed_class('practice');
create trigger a_closed_class before insert or update or delete on public.assessment_answer_grades for each row execute function private.tg_closed_class('attempt');
create trigger a_closed_class before insert or update or delete on public.assessment_score_overrides for each row execute function private.tg_closed_class('attempt');
create trigger a_closed_class before insert or update or delete on public.late_waivers for each row execute function private.tg_closed_class('waiver');
create trigger a_closed_class before insert or update or delete on public.class_posts for each row execute function private.tg_closed_class('post');
create trigger a_closed_class before insert or update or delete on public.assessment_items for each row execute function private.tg_closed_class('assessment_id');
create trigger a_closed_class before insert or update or delete on public.assessment_access_codes for each row execute function private.tg_closed_class('assessment_id');
create trigger a_closed_class before insert or update or delete on public.assessment_question_holds for each row execute function private.tg_closed_class('assessment_id');
create trigger a_closed_class before insert or update or delete on public.review_objectives for each row execute function private.tg_closed_class('review_id');
create trigger a_closed_class before insert or update or delete on public.video_questions for each row execute function private.tg_closed_class('video_id');
create trigger a_closed_class before insert or update or delete on public.hand_in_rubrics for each row execute function private.tg_closed_class('hand_in_id');
create trigger a_closed_class before insert or update or delete on public.assessments for each row execute function private.tg_closed_class('assessment', '{show_questions_after_close,updated_at}');
create trigger a_closed_class before insert or update or delete on public.reviews for each row execute function private.tg_closed_class('review');
create trigger a_closed_class before insert or update or delete on public.resources for each row execute function private.tg_closed_class('resource');
create trigger a_closed_class before insert or update or delete on public.unit_notes for each row execute function private.tg_closed_class('note');
create trigger a_closed_class before insert or update or delete on public.videos for each row execute function private.tg_closed_class('video');
create trigger a_closed_class before insert or update or delete on public.hand_ins for each row execute function private.tg_closed_class('hand_in');
create trigger a_closed_class before insert or update or delete on public.learning_objectives for each row execute function private.tg_closed_class('skill');
create trigger a_closed_class before insert or update or delete on public.questions for each row execute function private.tg_closed_class('question');
create trigger a_closed_class before insert or update or delete on public.question_choices for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_answer_keys for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_specs for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_pictures for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_blank_keys for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_choice_keys for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_number_keys for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_number_rules for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.question_accepted_answers for each row execute function private.tg_closed_class('question_id');
create trigger a_closed_class before insert or update or delete on public.courses for each row execute function private.tg_closed_class('self', '{color,show_questions_after_close,updated_at}');

-- 2. Test questions after closing -------------------------------------------------

-- The class has closed and its teacher hasn't chosen to show this test's questions.
create function private.questions_put_away(p_assessment_assignment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select co.closed_at is not null and not coalesce(t.show_questions_after_close, co.show_questions_after_close)
      from public.assessment_assignments aa
      join public.assessments t on t.id = aa.assessment_id
      join public.classes c on c.id = aa.class_id
      join public.courses co on co.id = c.course_id
     where aa.id = p_assessment_assignment_id), false);
$$;

create or replace FUNCTION private.attempt_answers_shown(p_attempt_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce((
    select private.results_released(at.id) and aa.show_answers and not private.questions_put_away(aa.id)
           and (at.practice
                -- An ended class has closed for everyone.
                or private.class_closed(aa.class_id)
                or ((private.test_answers_open(aa.id)
                     or (aa.results_release = 'manual' and aa.results_released_at is not null))
                    -- §7: right answers only after the class's last attempt (or once it has
                    -- closed for them). An extra attempt a teacher allows one student (8c)
                    -- doesn't hide answers they've seen; a practice retake shows them.
                    and ((aa.attempts_allowed is not null
                          and private.test_attempts_used(aa.id, at.student_id) >= aa.attempts_allowed)
                         or now() >= private.test_student_close_at(aa.id, at.student_id))))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$function$;

create or replace FUNCTION private.can_see_question_picture(p_question_id uuid, p_place text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 1000
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.questions q where q.id = p_question_id and (q.teacher_id = (select auth.uid()) or private.shares('question', q.id)))
      or (p_place <> 'explanation'
          and (exists (select 1 from public.attempt_items ai
                        where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
               or exists (select 1 from public.missed_practice_cards mc
                           where mc.question_id = p_question_id and mc.student_id = (select auth.uid()))
               or exists (select 1 from public.assessment_attempt_items i
                           join public.assessment_attempts at on at.id = i.attempt_id
                           where i.question_id = p_question_id and i.student_id = (select auth.uid())
                             and not private.questions_put_away(at.assignment_id))))
      or (p_place = 'explanation'
          and exists (select 1 from public.question_responses r
                       where r.question_id = p_question_id and r.student_id = (select auth.uid())))
      or (p_place = 'explanation'
          and exists (select 1 from public.missed_practice_cards mc
                       where mc.question_id = p_question_id and mc.student_id = (select auth.uid()) and mc.answered_at is not null))
      or (p_place = 'explanation'
          and exists (select 1 from public.assessment_attempt_items i
                       where i.question_id = p_question_id and i.student_id = (select auth.uid())
                         and private.attempt_answers_shown(i.attempt_id)));
$function$;

create or replace FUNCTION private.can_read_question_passage(p_question_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER COST 1000
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.questions q where q.id = p_question_id and (q.teacher_id = (select auth.uid()) or private.shares('question', q.id)))
      or exists (select 1 from public.attempt_items ai
                  where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
      or exists (select 1 from public.missed_practice_cards mc
                  where mc.question_id = p_question_id and mc.student_id = (select auth.uid()))
      or exists (select 1 from public.assessment_attempt_items i
                  join public.assessment_attempts at on at.id = i.attempt_id
                  where i.question_id = p_question_id and i.student_id = (select auth.uid())
                    and not private.questions_put_away(at.assignment_id));
$function$;

create or replace FUNCTION public.get_assessment_result(p_attempt_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_aa  public.assessment_assignments;
  v_sc  public.assessment_attempt_scores;
  v_eff record;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null or not private.is_given(v_at.assignment_id, v_uid) then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  select * into v_aa from public.assessment_assignments aa where aa.id = v_at.assignment_id;
  if not private.results_released(v_at.id) then
    return jsonb_build_object('status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', false,
                              'being_graded', private.attempt_to_grade(v_at.id), 'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  select * into v_eff from private.test_attempt_score(v_at.id);
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_eff.points_earned, 'points_possible', v_eff.points_possible, 'score_percent', v_eff.score_percent,
    'overridden', v_eff.overridden,
    'practice', v_at.practice,
    'attempt_number', v_at.attempt_number,
    -- The year has closed and the teacher keeps the questions: the page says so.
    'questions_put_away', private.questions_put_away(v_aa.id),
    -- What the teacher wrote stays. One scored with a rubric comes with it, below.
    'notes', case when private.questions_put_away(v_aa.id) and v_aa.show_answers then (
      select jsonb_agg(jsonb_build_object('position', i.position, 'comment', g.comment) order by i.position)
        from public.assessment_attempt_items i
        join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id
       where i.attempt_id = v_at.id and nullif(btrim(g.comment), '') is not null
         and not exists (select 1 from public.question_specs s where s.question_id = i.question_id and s.spec ? 'rubric')) end,
    'answers', case when private.attempt_answers_shown(v_at.id) then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt, 'prompt_html', q.prompt_html,
               'points', i.points,
               'answer_type', q.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body, 'body_html', ch.body_html) order by o.n)
                                      from unnest(i.choice_order) with ordinality o(choice_id, n)
                                      join public.question_choices ch on ch.id = o.choice_id), '[]'::jsonb),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               -- All that apply: what was ticked, the right boxes and the part earned.
               'choice_ids', r.value->'choice_ids',
               'correct_choice_ids', case when q.answer_type = 'choices' then private.right_choice_ids(q.id) end,
               'part', (r.value->>'part')::numeric,
               -- Fill in the blanks: what was written, each blank right or wrong, the right answers.
               'blanks', case when q.answer_type = 'blanks' then private.blank_layout(q.id, v_at.id::text) end,
               'blank_answers', r.value->'blanks',
               'blank_results', r.value->'blank_results',
               'blanks_shown', case when q.answer_type = 'blanks' then private.blanks_shown(q.id) end,
               'earned', (r.value->>'points')::numeric,
               -- A number question: what was typed, the part that was off, and
               -- the right answer as practice shows it ("The answer: 0.250 M").
               'typed_answer', r.value->>'typed',
               'typed_unit', r.value->>'unit',
               'off_part', r.value->>'off_part',
               'number_answer', case when q.answer_type = 'number' then private.number_answer_shown(q.id) end,
               'ask', private.question_ask(q.id, q.answer_type, v_at.id::text || q.id::text),
               'placed', private.placed_marks(q.id, q.answer_type, (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id)),
               'given', (select an.given from public.assessment_answers an where an.attempt_id = i.attempt_id and an.question_id = i.question_id),
               -- What their own picks say, and the explanation; not on a question the teacher grades.
               'choice_feedback', private.picked_feedback(q.id, case when q.answer_type = 'choices'
                                    then array(select jsonb_array_elements_text(nullif(r.value -> 'choice_ids', 'null'::jsonb))::uuid)
                                    else array[(r.value ->> 'choice_id')::uuid] end),
               'explanation', case when q.answer_type not in ('written', 'paper') then k.explanation end,
               'explanation_html', case when q.answer_type not in ('written', 'paper') then k.explanation_html end,
               'ungraded', r.value ? 'ungraded' or r.value ? 'waiting',
               'comment', (select g.comment from public.assessment_answer_grades g where g.attempt_id = i.attempt_id and g.question_id = i.question_id),
               'rubric', (select jsonb_build_object('rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments)
                            from public.question_specs s
                            left join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id
                           where s.question_id = i.question_id and s.spec ? 'rubric'),
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end)
    -- Answers scored with a rubric: how each row went comes with the score, whether or not the answers are shown.
    || coalesce((
      select jsonb_build_object('rubrics', jsonb_agg(jsonb_build_object(
               'position', i.position, 'points', i.points, 'points_earned', g.points, 'comment', g.comment,
               'rubric', s.spec #> '{rubric,rubric}', 'earned', g.rubric_points, 'comments', g.rubric_comments) order by i.position))
        from public.assessment_attempt_items i
        join public.question_specs s on s.question_id = i.question_id and s.spec ? 'rubric'
        join public.assessment_answer_grades g on g.attempt_id = i.attempt_id and g.question_id = i.question_id and g.rubric_points is not null
       where i.attempt_id = v_at.id
      having count(*) > 0), '{}'::jsonb);
end;
$function$;

create or replace FUNCTION public.my_missed_skills(p_assignment_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid     uuid := private.require_role('student');
  v_attempt uuid := private.my_missed_attempt(p_assignment_id, v_uid);
  v_aa      public.assessment_assignments;
  v_t       public.assessments;
  v_set     boolean;
  v_until   timestamptz;
  v_shown   boolean;
  v_share   integer;
  v_score   record;
begin
  if v_attempt is null
     or not exists (select 1 from public.assessment_attempt_items i where i.attempt_id = v_attempt) then
    return null;
  end if;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id;
  select * into v_t from public.assessments t where t.id = v_aa.assessment_id;
  -- A score the teacher set stands: practice can't add to it.
  select g.overridden or private.score_typed_over(p_assignment_id, v_uid) into v_set from private.test_attempt_score(v_attempt) g;
  v_share := case when v_t.practice_missed and v_aa.graded and not coalesce(v_set, false)
                       and not exists (select 1 from public.excused_work ew join public.activities a on a.id = ew.activity_id
                                        where a.assessment_id = v_t.id and ew.student_id = v_uid)
                  then v_t.points_back else 0 end;
  if v_share > 0 then
    v_until := private.points_back_until(v_aa.teacher_id, private.scores_out_at(v_attempt), v_t.points_back_from, v_t.points_back_days);
  end if;
  v_shown := private.attempt_answers_shown(v_attempt);
  select * into v_score from private.test_counted_score(p_assignment_id, v_uid);
  return jsonb_build_object(
    'practice', v_t.practice_missed and not private.class_closed(v_aa.class_id),
    'busy', exists (select 1 from public.assessment_attempts at
                     where at.assignment_id = p_assignment_id and at.student_id = v_uid and at.status = 'in_progress'),
    'share', v_share,
    'until', v_until,
    'open', v_share > 0 and (v_until is null or now() <= v_until) and not private.test_term_closed(p_assignment_id),
    'back', private.points_back(v_attempt),
    'points_earned', v_score.points_earned, 'points_possible', v_score.points_possible, 'score_percent', v_score.score_percent,
    'other_lost', (select coalesce(sum(m.lost), 0) from private.missed_skills(v_attempt) m where not m.is_skill),
    'skills', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.objective_id, 'title', lo.title, 'lost', m.lost, 'possible', m.possible,
               'missed', cardinality(m.missed), 'questions', m.questions,
               -- Which questions: only once their answers are shown.
               'positions', case when v_shown then to_jsonb(m.missed) end,
               'ready', (select count(*) from (select 1 from private.missed_pool(p_assignment_id, v_uid, m.objective_id) limit 5) p) >= 5,
               'marks', to_jsonb(private.missed_marks(p_assignment_id, v_uid, m.objective_id)),
               'started', s.student_id is not null,
               'finished', s.finished_at is not null,
               'worth', round(m.lost * v_share / 100, 2),
               'earned', s.finished_at is not null and s.earns and v_share > 0
                         and s.finished_at <= coalesce(private.points_back_until(v_aa.teacher_id, s.scores_out_at, v_t.points_back_from,
                                                                                 v_t.points_back_days), 'infinity'::timestamptz))
               order by m.lost desc, lo.title)
        from private.missed_skills(v_attempt) m
        join public.learning_objectives lo on lo.id = m.objective_id
        left join public.missed_practice_skills s
               on s.assignment_id = p_assignment_id and s.student_id = v_uid and s.objective_id = m.objective_id
       where m.is_skill and m.lost > 0), '[]'::jsonb),
    -- The skills with nothing to practice, by name.
    'clean', coalesce((
      select jsonb_agg(lo.title order by lo.title)
        from private.missed_skills(v_attempt) m join public.learning_objectives lo on lo.id = m.objective_id
       where m.is_skill and m.lost = 0), '[]'::jsonb));
end;
$function$;

create function public.show_questions_after_close(p_course_id uuid, p_show boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('all', jsonb_build_array(p_course_id));
begin
  if p_show is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  update public.courses co set show_questions_after_close = p_show where co.id = p_course_id;
end;
$$;

-- p_show null: the same as the class.
create function public.show_test_questions_after_close(p_assessment_id uuid, p_show boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('all', jsonb_build_array(p_assessment_id));
begin
  update public.assessments t set show_questions_after_close = p_show where t.id = p_assessment_id and t.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- 3. Lists that leave closed classes out --------------------------------------------

create or replace FUNCTION public.work_to_grade()
 RETURNS TABLE(course_id uuid, class_id uuid, period text, course_name text, hand_in_id uuid, assessment_id uuid, activity_id uuid, title text, waiting integer, late integer, again integer, oldest_at timestamp with time zone, handed_in_at timestamp with time zone[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(distinct coalesce(v.source_version_id, v.id))::int,
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(distinct v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where (ha.teacher_id = v_uid or ha.class_id = any (private.shared_class_ids()))
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and private.is_given(ha.id, v.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and (at.teacher_id = v_uid or at.class_id = any (private.shared_class_ids()))
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and private.is_given(aa.id, at.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
     order by 12, 2, 5, 6;
end;
$function$;

create or replace FUNCTION public.teacher_dated_work()
 RETURNS TABLE(kind text, activity_id uuid, item_id uuid, assignment_id uuid, course_id uuid, course_name text, class_id uuid, period text, title text, lab_id text, test_kind text, opens_at timestamp with time zone, due_at timestamp with time zone, questions integer, total integer, done integer, working integer, left_name text, left_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    with items as (
      select 'practice'::text as kind, act.id as activity_id, a.review_id as item_id, a.id as assignment_id, a.class_id, r.title, null::text as lab_id, null::text as test_kind,
             a.opens_at, a.due_at, null::int as questions
        from public.assignments a
        join public.reviews r on r.id = a.review_id
        join public.classes c on c.id = a.class_id
        join public.activities act on act.review_id = a.review_id and act.course_id = c.course_id
       where (a.teacher_id = v_uid or a.class_id = any (private.home_class_ids())) and a.archived_at is null and a.due_at > now() - interval '1 day'
      union all
      select 'lab', act.id, act.id, la.id, la.class_id, '', la.lab_id, null, la.opens_at, la.due_at, null
        from public.lab_assignments la
        join public.activities act on act.id = la.activity_id and act.archived_at is null
       where (la.teacher_id = v_uid or la.class_id = any (private.home_class_ids())) and la.archived_at is null and la.due_at > now() - interval '1 day'
      union all
      select 'video', act.id, v.id, va.id, va.class_id, v.title, null, null, va.opens_at, va.due_at, null
        from public.video_assignments va
        join public.videos v on v.id = va.video_id and v.archived_at is null
        join public.activities act on act.video_id = v.id
       where (va.teacher_id = v_uid or va.class_id = any (private.home_class_ids())) and va.archived_at is null and va.due_at > now() - interval '1 day'
      union all
      select 'handin', act.id, h.id, ha.id, ha.class_id, h.title, null, null, ha.opens_at, ha.due_at, null
        from public.hand_in_assignments ha
        join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
        join public.activities act on act.hand_in_id = h.id
       where (ha.teacher_id = v_uid or ha.class_id = any (private.home_class_ids())) and ha.archived_at is null and ha.due_at > now() - interval '1 day'
      union all
      select 'test', act.id, t.id, aa.id, aa.class_id, t.title, null, t.kind::text, aa.opens_at, aa.closes_at,
             (select coalesce(sum(coalesce(i.draw_count, 1)), 0)::int from public.assessment_items i where i.assessment_id = t.id)
        from public.assessment_assignments aa
        join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
        join public.activities act on act.assessment_id = t.id
       where (aa.teacher_id = v_uid or aa.class_id = any (private.home_class_ids())) and aa.archived_at is null
         and (aa.closes_at > now() - interval '1 day' or aa.closes_at is null)
    )
    select i.kind, i.activity_id, i.item_id, i.assignment_id, co.id, co.name, c.id, coalesce(nullif(btrim(c.section), ''), c.name), i.title, i.lab_id,
           i.test_kind, i.opens_at, i.due_at, i.questions, n.total, n.done, n.working,
           case when n.working > 0 then l.name end, case when n.working > 0 then l.at end
      from items i
      join public.classes c on c.id = i.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null and co.school_year = private.current_school_year()
      cross join lateral (
        select count(*)::int as total,
               (count(*) filter (where case i.kind
                  when 'practice' then exists (select 1 from public.assignment_progress p where p.assignment_id = i.assignment_id and p.student_id = e.student_id and p.current_pct >= 100)
                  when 'lab' then exists (select 1 from public.lab_attempts x where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'handed_in')
                  when 'handin' then exists (select 1 from public.hand_in_versions v where v.assignment_id = i.assignment_id and v.student_id = e.student_id)
                  when 'video' then coalesce((select case when s.total > 0 then s.finished_at is not null else vp.completed_at is not null end
                                                from private.video_scores(i.assignment_id, e.student_id, null) s
                                                left join public.video_progress vp on vp.assignment_id = i.assignment_id and vp.student_id = e.student_id), false)
                  else exists (select 1 from public.assessment_attempts x
                                where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status <> 'in_progress' and not x.practice)
                       and not exists (select 1 from public.assessment_attempts x
                                        where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)
                end))::int as done,
               (count(*) filter (where i.kind = 'test' and exists (
                  select 1 from public.assessment_attempts x
                   where x.assignment_id = i.assignment_id and x.student_id = e.student_id and x.status = 'in_progress' and not x.practice)))::int as working
          from public.class_enrollments e
         where e.class_id = i.class_id and e.status = 'active' and not private.is_test_student(e.student_id)
           and private.is_given(i.assignment_id, e.student_id)
           and not exists (select 1 from public.excused_work ew where ew.activity_id = i.activity_id and ew.student_id = e.student_id)
           and not (i.kind = 'video' and exists (select 1 from public.video_student_settings vs
                                                  where vs.assignment_id = i.assignment_id and vs.student_id = e.student_id and vs.excused))) n
      left join lateral (
        select pr.display_name as name, ev.occurred_at as at
          from public.assessment_events ev
          join public.assessment_attempts x on x.id = ev.attempt_id and x.status = 'in_progress' and not x.practice
          join public.profiles pr on pr.id = ev.student_id
         where i.kind = 'test' and ev.assignment_id = i.assignment_id and ev.kind = 'left' and ev.occurred_at > now() - interval '1 hour'
           and not private.is_test_student(ev.student_id)
           and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
         order by ev.id desc limit 1) l on true
     order by coalesce(i.due_at, i.opens_at), i.title, 8, i.assignment_id;
end;
$function$;

create or replace FUNCTION public.my_upcoming_work()
 RETURNS TABLE(kind text, course_id uuid, unit_id uuid, activity_id uuid, item_position integer, title text, lab_id text, opens_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Practice the student's active period gets later.
  select 'practice', c.course_id, act.unit_id, act.id, act.position, r.title, null::text, private.opens_for(a.id, ce.student_id, a.opens_at)
    from public.class_enrollments ce
    join public.assignments a on a.class_id = ce.class_id
    join public.classes c on c.id = a.class_id
    join public.reviews r on r.id = a.review_id
    join public.activities act on act.course_id = c.course_id and act.review_id = a.review_id and act.archived_at is null
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and a.archived_at is null
     and c.archived_at is null and not private.course_closed(c.course_id)
     and private.is_given(a.id, ce.student_id) and private.opens_for(a.id, ce.student_id, a.opens_at) > now()
     and private.unit_shown(act.unit_id)
  union all
  -- Labs the student's active period gets later.
  select 'lab', c.course_id, act.unit_id, act.id, act.position, null::text, la.lab_id, private.opens_for(la.id, ce.student_id, la.opens_at)
    from public.class_enrollments ce
    join public.lab_assignments la on la.class_id = ce.class_id
    join public.classes c on c.id = la.class_id
    join public.activities act on act.id = la.activity_id
   where ce.student_id = (select auth.uid())
     and ce.status = 'active'
     and la.archived_at is null
     and act.archived_at is null
     and c.archived_at is null and not private.course_closed(c.course_id)
     and private.is_given(la.id, ce.student_id) and private.opens_for(la.id, ce.student_id, la.opens_at) > now()
     and private.unit_shown(act.unit_id);
$function$;

-- 4. Asking for a saved grade to change --------------------------------------------

-- Scores in a closed class don't move, so the teacher says what the grade
-- should be and why, and an admin approves it like any other (decide_semester_update).
create function public.ask_to_change_grade(p_course_id uuid, p_term integer, p_student_id uuid, p_percent numeric, p_letter text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.act_teacher('all', jsonb_build_array(p_course_id, p_student_id));
  v_reason text := btrim(p_reason);
  v_now    public.semester_grades;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if not private.course_closed(p_course_id) or not private.is_closed(p_course_id, p_term) then
    raise exception 'mastery_lab: the class is open, so its grades update by themselves' using errcode = '55000';
  end if;
  select * into v_now from public.semester_grades g
   where g.course_id = p_course_id and g.term = p_term and g.student_id = p_student_id and g.replaced_at is null;
  if v_now.id is null then
    perform private.deny();
  end if;
  if p_percent is null or p_percent < 0 or p_percent > 1000 or coalesce(char_length(v_reason), 0) not between 1 and 500 then
    raise exception 'mastery_lab: say what the grade should be, and why' using errcode = '22023';
  end if;
  delete from public.semester_grade_requests r
   where r.course_id = p_course_id and r.term = p_term and r.student_id = p_student_id and r.decided_at is null;
  insert into public.semester_grade_requests (course_id, term, student_id, percent, letter, detail, hidden)
  values (p_course_id, p_term, p_student_id, round(p_percent, 4), p_letter, v_now.detail || jsonb_build_object('reason', v_reason), v_now.hidden);
end;
$$;

-- Why a teacher asked is for the admin. A student's saved grade never carries it.
create function private.tg_grade_without_reason()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.detail := new.detail - 'reason';
  return new;
end;
$$;
revoke all on function private.tg_grade_without_reason() from public, anon, authenticated, service_role;
create trigger grade_without_reason before insert on public.semester_grades for each row execute function private.tg_grade_without_reason();

-- 5. Reminding teachers, and Home's new classes --------------------------------------

-- "Remind these teachers": a line in their News, for each class whose semester
-- is over and isn't marked ready. Returns how many classes.
alter table public.semester_closings add column reminded_at timestamptz;

create function public.admin_remind_teachers(p_term integer, p_school_year text default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('admin');
  v_year text := private.require_school_year(p_school_year);
  v_n    integer;
begin
  insert into public.semester_closings as k (course_id, term, reminded_at)
  select co.id, p_term, now()
    from public.courses co
    cross join lateral (select private.terms_of(co.id) as t) d
   where co.school_year = v_year and co.archived_at is null and co.closed_at is null
     and (d.t).id is not null and private.term_ended(d.t, p_term)
     and p_term in (select n.t from private.class_terms(co.id, d.t) n(t))
     and not exists (select 1 from public.semester_closings r where r.course_id = co.id and r.term = p_term and r.ready_at is not null)
  on conflict (course_id, term) do update set reminded_at = now();
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace FUNCTION public.teacher_news_events()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return jsonb_build_object(
    'left', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc)
        from (
          select at.id as attempt_id, pr.display_name as student, t.id as test_id, t.title, t.kind, c.id as class_id, co.id as course_id, co.name as course,
                 coalesce(nullif(btrim(c.section), ''), c.name) as period, max(ev.occurred_at) as at, count(*)::int as times
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            join public.classes c on c.id = aa.class_id and c.archived_at is null
            join public.courses co on co.id = c.course_id
            join public.assessment_events ev on ev.assignment_id = aa.id and ev.kind = 'left' and ev.occurred_at > now() - interval '14 days'
            join public.assessment_attempts at on at.id = ev.attempt_id and not at.practice
            join public.profiles pr on pr.id = ev.student_id
           where (aa.teacher_id = v_uid or aa.class_id = any (private.home_class_ids())) and not private.is_test_student(ev.student_id)
             and not exists (select 1 from public.assessment_events y where y.excuses_event_id = ev.id)
           group by at.id, pr.display_name, t.id, c.id, co.id
           order by 10 desc limit 50) x), '[]'::jsonb),
    'imports', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'course_id', i.course_id, 'course', co.name, 'status', i.status, 'at', i.finished_at) order by i.finished_at desc)
        from public.course_imports i join public.courses co on co.id = i.course_id
       where i.teacher_id = v_uid and i.status in ('done', 'failed') and i.finished_at > now() - interval '14 days'), '[]'::jsonb),
    -- An admin asks for a semester's grades to be marked ready.
    'reminders', coalesce((
      select jsonb_agg(jsonb_build_object('course_id', co.id, 'course', co.name, 'term', k.term, 'at', k.reminded_at) order by k.reminded_at desc)
        from public.semester_closings k join public.courses co on co.id = k.course_id
       where co.id in (select private.whole_course_ids(v_uid)) and co.archived_at is null and k.ready_at is null and k.reminded_at > now() - interval '14 days'), '[]'::jsonb));
end;
$function$;

-- "newclass": the class an admin added a teacher to, dismissed from Home.
alter table public.home_dismissals drop constraint home_dismissals_kind_check;
alter table public.home_dismissals add constraint home_dismissals_kind_check check (kind in ('help', 'check', 'grading', 'score', 'practice', 'observed', 'newclass'));

create or replace FUNCTION public.dismiss_from_home(p_kind text, p_item_key text, p_shown jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_user();
  v_id  uuid;
begin
  if p_kind is null or p_kind not in ('grading', 'score', 'practice', 'observed', 'newclass') or coalesce(char_length(p_item_key), 0) not between 1 and 200 then
    raise exception 'mastery_lab: unknown item' using errcode = '22023';
  end if;
  perform private.require_role(case when p_kind in ('grading', 'newclass') then 'teacher' when p_kind = 'observed' then 'parent' else 'student' end::public.app_role);
  insert into public.home_dismissals (user_id, kind, item_key, shown) values (v_uid, p_kind, p_item_key, coalesce(p_shown, '{}'::jsonb))
  on conflict on constraint home_dismissals_one do update
    set shown = excluded.shown, started_at = clock_timestamp(), dismissed_at = clock_timestamp()
  returning id into v_id;
  return v_id;
end;
$function$;

-- Grades, results and question numbers were read for the current school year only. A past class opens with all of
-- them now. The lists that say what to do (missing work, students who've gone quiet) stay with this year's open classes.
-- Each view is changed where it stands, so whatever else it has learned since comes along.
do $$
declare
  v     text;
  v_def text;
  v_new text;
  c_year constant text := '(co.school_year = private.current_school_year())';
begin
  -- In the same transaction the names have to print the same way, whatever the connection's path.
  perform set_config('search_path', '', true);
  foreach v in array array['gradebook_cells', 'lab_gradebook_cells', 'test_gradebook_cells', 'video_gradebook_cells', 'hand_in_cells', 'hand_in_gradebook_cells',
                           'skill_proficiency_by_period', 'skill_question_stats', 'student_inactive'] loop
    v_def := rtrim(pg_get_viewdef(format('public.%I', v)::regclass), ';');
    v_new := replace(v_def, c_year, case when v = 'student_inactive' then '((co.school_year = private.current_school_year()) AND (co.closed_at IS NULL))' else 'true' end);
    if v_new = v_def then
      raise exception 'the view % no longer reads one school year', v;
    end if;
    execute format('create or replace view public.%I with (security_invoker = true) as %s', v, v_new);
  end loop;
  execute format('create or replace view public.student_missing_work with (security_invoker = true) as
    select w.* from (%s) w
     where exists (select 1 from public.courses co where co.id = w.course_id and co.closed_at is null and co.school_year = private.current_school_year())',
    rtrim(pg_get_viewdef('public.student_missing_work'::regclass), ';'));
end;
$$;

-- Looking back, for a student and whoever observes them: each class's grade, and which year each class is from.
create function public.my_class_grades()
returns jsonb
language plpgsql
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

create function public.observed_class_years(p_student_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_student_id is null
     or not private.user_has_role(v_uid, 'parent')
     or not exists (select 1 from public.parent_links l where l.parent_id = v_uid and l.student_id = p_student_id) then
    return '{}'::jsonb;
  end if;
  return coalesce((select jsonb_object_agg(co.id, jsonb_build_object('school_year', co.school_year, 'closed_at', co.closed_at))
                     from public.courses co
                    where exists (select 1 from public.class_enrollments ce join public.classes c on c.id = ce.class_id and c.archived_at is null
                                   where c.course_id = co.id and ce.student_id = p_student_id and ce.status = 'active')), '{}'::jsonb);
end;
$$;

revoke all on function
  private.course_closed(uuid), private.class_closed(uuid), private.skill_closed(uuid), private.row_closed(text, jsonb), private.tg_closed_class(), private.tg_grade_without_reason(),
  private.questions_put_away(uuid), public.show_questions_after_close(uuid, boolean), public.show_test_questions_after_close(uuid, boolean),
  public.ask_to_change_grade(uuid, integer, uuid, numeric, text, text), public.admin_remind_teachers(integer, text),
  public.my_class_grades(), public.observed_class_years(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.show_questions_after_close(uuid, boolean), public.show_test_questions_after_close(uuid, boolean),
  public.ask_to_change_grade(uuid, integer, uuid, numeric, text, text), public.admin_remind_teachers(integer, text),
  public.my_class_grades(), public.observed_class_years(uuid)
  to authenticated;
