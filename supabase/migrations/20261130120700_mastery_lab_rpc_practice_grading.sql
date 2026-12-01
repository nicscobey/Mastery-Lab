-- =============================================================================
-- Mastery Lab — 08: public RPC functions — practice and grading
-- Correct answers are never returned for unanswered items. Grading, mastery
-- and finalization happen only here, server-side.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Practice
-- -----------------------------------------------------------------------------

-- Returns the existing in-progress attempt, or creates one and issues
-- questions. Items come back WITHOUT answers.
create function public.start_attempt(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_a record;
  v_attempt uuid;
begin
  select a.id, a.class_id, a.mode, a.questions_per_attempt into v_a
  from public.assignments a
  where a.id = p_assignment_id
    and exists (select 1 from public.class_enrollments e
                where e.class_id = a.class_id and e.student_id = v_uid and e.status = 'active');
  if v_a.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_a.class_id for share;                             -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for share;                      -- L3 sh
  perform private.lock_student(p_assignment_id, v_uid);                                            -- L5

  if not private.practice_available(p_assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;

  select pa.id into v_attempt
  from public.practice_attempts pa
  where pa.assignment_id = p_assignment_id and pa.student_id = v_uid and pa.status = 'in_progress';
  if v_attempt is not null then
    return private.attempt_payload(v_attempt, true);
  end if;

  -- Every attempt has a progress row.
  insert into public.assignment_progress (assignment_id, student_id, class_id, assignment_mode, effective_due_at,
                                          last_activity_at)
  values (p_assignment_id, v_uid, v_a.class_id, v_a.mode,
          private.effective_due_at(p_assignment_id, v_uid), clock_timestamp())
  on conflict (assignment_id, student_id) do update set last_activity_at = excluded.last_activity_at;

  insert into public.practice_attempts (assignment_id, class_id, student_id)
  values (p_assignment_id, v_a.class_id, v_uid)
  returning id into v_attempt;

  perform private.issue_questions(v_attempt, p_assignment_id, v_uid, v_a.questions_per_attempt);
  return private.attempt_payload(v_attempt, true);
end;
$$;

-- Read-only unless practice is available and the attempt is in progress; then
-- unanswered items are included (without answers). Otherwise only answered
-- items (with feedback) plus the unanswered count. Works for attempts with no
-- responses, after removal and after archiving.
create function public.get_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt record;
begin
  select pa.id, pa.assignment_id, pa.status into v_attempt
  from public.practice_attempts pa
  where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;
  return private.attempt_payload(
    p_attempt_id,
    v_attempt.status = 'in_progress' and private.practice_available(v_attempt.assignment_id, v_uid));
end;
$$;

-- Grades one answer server-side and returns immediate feedback.
create function public.submit_response(p_attempt_item_id uuid, p_choice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_item record;
  v_class uuid;
  v_prev_seq int;
  v_prev_at timestamptz;
  v_now timestamptz;
  v_correct_choice uuid;
  v_explanation text;
  v_response bigint;
  v_seq int;
  v_at timestamptz;
  v_is_correct boolean;
begin
  select ai.* into v_item from public.attempt_items ai where ai.id = p_attempt_item_id and ai.student_id = v_uid;
  if v_item.id is null then
    perform private.deny();
  end if;
  select a.class_id into v_class from public.assignments a where a.id = v_item.assignment_id;

  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = v_item.assignment_id for share;                 -- L3 sh
  perform private.lock_student(v_item.assignment_id, v_uid);                                       -- L5

  if not private.practice_available(v_item.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  if not exists (select 1 from public.practice_attempts pa
                 where pa.id = v_item.attempt_id and pa.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has ended' using errcode = '22023';
  end if;
  if exists (select 1 from public.question_responses qr where qr.attempt_item_id = p_attempt_item_id) then
    raise exception 'mastery_lab: this question has already been answered' using errcode = '22023';
  end if;
  if not exists (select 1 from public.question_choices ch
                 where ch.question_id = v_item.question_id and ch.id = p_choice_id) then
    raise exception 'mastery_lab: invalid choice' using errcode = '22023';
  end if;

  -- Revision 11 ordering: response_seq = previous + 1, and answered_at never
  -- goes backwards (greatest of the current clock and the previous response).
  select qr.response_seq, qr.answered_at into v_prev_seq, v_prev_at
  from public.question_responses qr
  where qr.assignment_id = v_item.assignment_id and qr.student_id = v_uid
  order by qr.response_seq desc
  limit 1;
  v_now := clock_timestamp();
  v_seq := coalesce(v_prev_seq, 0) + 1;
  v_at := greatest(v_now, coalesce(v_prev_at, v_now));

  select k.correct_choice_id, k.explanation into v_correct_choice, v_explanation
  from public.question_answer_keys k where k.question_id = v_item.question_id;
  v_is_correct := (p_choice_id = v_correct_choice);

  insert into public.question_responses (
    attempt_item_id, attempt_id, assignment_id, student_id, objective_id, question_id,
    selected_choice_id, is_correct, answered_at, response_seq)
  values (
    p_attempt_item_id, v_item.attempt_id, v_item.assignment_id, v_uid, v_item.objective_id,
    v_item.question_id, p_choice_id, v_is_correct, v_at, v_seq)
  returning id into v_response;

  perform private.recompute_progress(v_item.assignment_id, v_uid, v_response);

  return jsonb_build_object(
    'response_id', v_response,
    'is_correct', v_is_correct,
    'correct_choice_id', v_correct_choice,
    'explanation', v_explanation,
    'objective', (
      select jsonb_build_object(
        'objective_id', om.objective_id,
        'distinct_answered', om.distinct_answered,
        'window_correct', om.window_correct,
        'recent5_correct', om.recent5_correct,
        'is_mastered', om.is_mastered)
      from public.objective_mastery om
      where om.assignment_id = v_item.assignment_id and om.student_id = v_uid
        and om.objective_id = v_item.objective_id),
    'current_pct', (select p.current_pct from public.assignment_progress p
                    where p.assignment_id = v_item.assignment_id and p.student_id = v_uid),
    'best_pct_before_due', (select p.best_pct_before_due from public.assignment_progress p
                            where p.assignment_id = v_item.assignment_id and p.student_id = v_uid));
end;
$$;

create function public.complete_attempt(p_attempt_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
begin
  select pa.id, pa.assignment_id, pa.class_id into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  if not private.practice_available(v_attempt.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  update public.practice_attempts pa
     set status = 'completed', ended_reason = 'completed_by_student', ended_at = clock_timestamp()
   where pa.id = p_attempt_id and pa.status = 'in_progress';
  if not found then
    raise exception 'mastery_lab: this attempt has already ended' using errcode = '22023';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Grading
-- -----------------------------------------------------------------------------

-- Manual finalization (v1). Finalizes every eligible student whose effective
-- deadline has passed and who has no result yet. Idempotent.
create function public.finalize_assignment(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_student uuid;
  v_outcome text;
  v_finalized int := 0;
  v_already int := 0;
  v_pending int := 0;
  v_ineligible int := 0;
  v_mismatches int := 0;
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;

  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  if not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.mode = 'graded') then
    raise exception 'mastery_lab: formative assignments are never finalized' using errcode = '22023';
  end if;

  for v_student in                                                                                 -- L5, sorted
    select e.student_id from public.class_enrollments e
    where e.class_id = v_class
      and not exists (select 1 from public.assignment_results ar
                      where ar.assignment_id = p_assignment_id and ar.student_id = e.student_id)
    order by private.student_lock_key(p_assignment_id, e.student_id)
  loop
    perform private.lock_student(p_assignment_id, v_student);
    v_outcome := private.finalize_student_core(p_assignment_id, v_student, v_uid, 'teacher');
    case v_outcome
      when 'finalized' then
        v_finalized := v_finalized + 1;
        if exists (select 1 from public.assignment_results ar
                   where ar.assignment_id = p_assignment_id and ar.student_id = v_student
                     and ar.verification_mismatch) then
          v_mismatches := v_mismatches + 1;
        end if;
      when 'already_finalized' then v_already := v_already + 1;
      when 'pending' then v_pending := v_pending + 1;
      when 'ineligible' then v_ineligible := v_ineligible + 1;
    end case;
  end loop;

  return jsonb_build_object(
    'finalized', v_finalized,
    'already_finalized', v_already + (select count(*) from public.assignment_results ar
                                      where ar.assignment_id = p_assignment_id) - v_finalized,
    'pending', v_pending,
    'ineligible', v_ineligible,
    'mismatches', v_mismatches);
end;
$$;

-- Appends an override and its teacher-only internal note in one transaction.
-- p_override_pct = null clears any earlier override.
create function public.override_grade(
  p_assignment_id uuid,
  p_student_id uuid,
  p_override_pct numeric,
  p_internal_reason text,
  p_student_explanation text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_override bigint;
begin
  if not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_internal_reason is null or btrim(p_internal_reason) = '' then
    raise exception 'mastery_lab: an internal reason is required' using errcode = '22023';
  end if;

  perform 1 from public.assignments a where a.id = p_assignment_id for share;                      -- L3 sh
  perform private.lock_student(p_assignment_id, p_student_id);                                     -- L5

  if not exists (select 1 from public.assignment_results ar
                 where ar.assignment_id = p_assignment_id and ar.student_id = p_student_id) then
    raise exception 'mastery_lab: only finalized results can be overridden' using errcode = '22023';
  end if;

  insert into public.grade_overrides (assignment_id, student_id, override_pct, student_explanation, created_by)
  values (p_assignment_id, p_student_id, p_override_pct, nullif(btrim(p_student_explanation), ''), v_uid)
  returning id into v_override;
  insert into public.grade_override_internal_notes (override_id, internal_reason)
  values (v_override, btrim(p_internal_reason));
end;
$$;

create function public.acknowledge_result_discrepancy(p_assignment_id uuid, p_student_id uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid) then
    perform private.deny();
  end if;

  perform 1 from public.assignments a where a.id = p_assignment_id for share;                      -- L3 sh
  perform private.lock_student(p_assignment_id, p_student_id);                                     -- L5

  if not exists (select 1 from public.assignment_results ar
                 where ar.assignment_id = p_assignment_id and ar.student_id = p_student_id
                   and ar.verification_mismatch) then
    raise exception 'mastery_lab: this result is not flagged for review' using errcode = '22023';
  end if;
  insert into public.result_discrepancy_reviews (assignment_id, student_id, reviewed_by, note)
  values (p_assignment_id, p_student_id, v_uid, btrim(p_note));
end;
$$;
