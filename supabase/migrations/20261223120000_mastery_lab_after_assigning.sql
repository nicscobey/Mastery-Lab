-- =============================================================================
-- The assessment page after assigning (docs/one-page-builder-design.md §6,
-- §16 step 5).
--
-- Additive: one new function, nothing existing changes.
--
--   1. public.duplicate_assessment: "Duplicate to edit" and More › Duplicate.
--   2. Privileges.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Duplicate
-- -----------------------------------------------------------------------------

-- A new draft in the same class and unit, at the end of the unit, named
-- "Copy of <title>", with:
--   - every item setting (instructions, time limit, shuffles, one at a time,
--     going back, calculator, reference sheets, scores and answers, which
--     attempt counts, "Lock after N wrong codes") and its gradebook category;
--   - the same questions and random blocks, with the same points, in order.
--     Questions written "Only on this assessment" are copied into the new
--     draft's own hidden skill (choices, answer key, explanation); questions
--     from the class's skills are shared (a question the original holds out
--     of practice stays held by the original: a question has one hold);
--   - no access code (the copy gets its own if the teacher wants one), no
--     periods, no attempts.
-- Works for archived assessments too. The copy can be edited even when the
-- original is locked because students have started.
create function public.duplicate_assessment(p_assessment_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('teacher');
  v_src   public.assessments;
  v_act   public.activities;
  v_id    uuid;
  v_skill uuid;
  v_item  public.assessment_items;
  v_q     public.questions;
  v_new_q uuid;
  v_title text;
begin
  select * into v_src from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  v_act := private.test_activity(v_src.id);
  v_title := left('Copy of ' || v_src.title, 200);
  v_id := public.create_test(v_act.course_id, v_act.unit_id, v_title, v_src.kind);

  perform private.allow_test_writes();
  update public.assessments t set
    instructions = v_src.instructions,
    instructions_html = v_src.instructions_html,
    time_limit_minutes = v_src.time_limit_minutes,
    shuffle_questions = v_src.shuffle_questions,
    shuffle_choices = v_src.shuffle_choices,
    one_at_a_time = v_src.one_at_a_time,
    allow_back = v_src.allow_back,
    calculator = v_src.calculator,
    reference_sheet_ids = v_src.reference_sheet_ids,
    results_release = v_src.results_release,
    show_answers = v_src.show_answers,
    attempt_counts = v_src.attempt_counts,
    code_lock_after = v_src.code_lock_after,
    updated_at = now()
   where t.id = v_id
  returning t.test_only_objective_id into v_skill;
  update public.activities a set category_id = v_act.category_id where a.assessment_id = v_id;

  for v_item in select * from public.assessment_items i where i.assessment_id = v_src.id order by i.position loop
    if v_item.kind = 'random' then
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, objective_id, draw_count, points)
      values (v_id, v_uid, v_item.position, 'random', v_item.objective_id, v_item.draw_count, v_item.points);
      continue;
    end if;
    select * into v_q from public.questions q where q.id = v_item.question_id;
    if v_q.objective_id = v_src.test_only_objective_id then
      insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices, copied_from_id)
      values (v_uid, v_skill, v_q.prompt, v_q.status, v_q.shuffle_choices, v_q.id)
      returning id into v_new_q;
      insert into public.question_choices (question_id, body, position)
      select v_new_q, ch.body, ch.position from public.question_choices ch where ch.question_id = v_q.id;
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_new_q, nc.id, k.explanation
        from public.question_answer_keys k
        join public.question_choices oc on oc.id = k.correct_choice_id
        join public.question_choices nc on nc.question_id = v_new_q and nc.position = oc.position
       where k.question_id = v_q.id;
    else
      v_new_q := v_q.id;
    end if;
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_id, v_uid, v_item.position, 'question', v_new_q, v_item.points);
  end loop;
  return v_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Privileges
-- -----------------------------------------------------------------------------

revoke all on function public.duplicate_assessment(uuid) from public, anon, authenticated, service_role;
grant execute on function public.duplicate_assessment(uuid) to authenticated;
