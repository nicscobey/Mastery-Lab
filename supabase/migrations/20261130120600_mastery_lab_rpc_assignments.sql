-- =============================================================================
-- Mastery Lab — 07: public RPC functions — assignments and deadlines
-- Lock order: L1 class -> L2 review -> L3 assignment -> L4 objectives -> L5.
-- =============================================================================

create function public.create_assignment(
  p_review_id uuid,
  p_class_id uuid,
  p_mode public.assignment_mode,
  p_opens_at timestamptz,
  p_due_at timestamptz,
  p_questions_per_attempt integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
  v_failing uuid[];
begin
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid)
     or not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_mode is null or p_opens_at is null or p_questions_per_attempt is null then
    raise exception 'mastery_lab: mode, opens_at and questions_per_attempt are required' using errcode = '22023';
  end if;
  if p_mode = 'graded' and p_due_at is null then
    raise exception 'mastery_lab: graded assignments require a due date' using errcode = '22023';
  end if;

  perform 1 from public.classes c where c.id = p_class_id for share;                               -- L1 sh
  perform 1 from public.reviews r where r.id = p_review_id for share;                              -- L2 sh
  perform 1 from public.learning_objectives lo                                                     -- L4 sh, sorted
   where lo.id in (select ro.objective_id from public.review_objectives ro where ro.review_id = p_review_id)
   order by lo.id for share;

  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: class is archived' using errcode = '22023';
  end if;
  if not exists (select 1 from public.reviews r
                 where r.id = p_review_id and r.status = 'published' and r.archived_at is null) then
    raise exception 'mastery_lab: only published, non-archived reviews can be assigned' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignments a where a.review_id = p_review_id and a.class_id = p_class_id) then
    raise exception 'mastery_lab: this review is already assigned to this class; use duplicate_review for a retake'
      using errcode = '23505';
  end if;
  select array_agg(ro.objective_id order by ro.position) into v_failing
  from public.review_objectives ro
  where ro.review_id = p_review_id and not private.objective_pool_ok(ro.objective_id);
  if v_failing is not null then
    raise exception 'mastery_lab: objective(s) % are archived or have fewer than 10 active questions', v_failing
      using errcode = '23514';
  end if;

  insert into public.assignments (
    teacher_id, review_id, class_id, mode, opens_at, original_due_at, due_at, questions_per_attempt)
  values (
    v_uid, p_review_id, p_class_id, p_mode, p_opens_at,
    case when p_mode = 'graded' then p_due_at end, p_due_at, p_questions_per_attempt)
  returning id into v_id;

  insert into public.assignment_objectives (assignment_id, objective_id, teacher_id, position)
  select v_id, ro.objective_id, v_uid, ro.position
  from public.review_objectives ro where ro.review_id = p_review_id;
  return v_id;
end;
$$;

-- Mode is fixed at creation (implementation-round decision). Live
-- assignments only; locked after the first attempt.
create function public.update_assignment(p_assignment_id uuid, p_opens_at timestamptz, p_questions_per_attempt integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  if exists (select 1 from public.assignments a join public.classes c on c.id = a.class_id
             where a.id = p_assignment_id and (a.archived_at is not null or c.archived_at is not null)) then
    raise exception 'mastery_lab: assignment is not live' using errcode = '22023';
  end if;
  if exists (select 1 from public.practice_attempts pa where pa.assignment_id = p_assignment_id) then
    raise exception 'mastery_lab: assignment settings are locked after the first attempt' using errcode = '55000';
  end if;
  update public.assignments a
     set opens_at = p_opens_at, questions_per_attempt = p_questions_per_attempt
   where a.id = p_assignment_id;
end;
$$;

-- Formative only; the date is informational and may move in either direction.
create function public.set_formative_due_date(p_assignment_id uuid, p_due_at timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  if not exists (select 1 from public.assignments a join public.classes c on c.id = a.class_id
                 where a.id = p_assignment_id and a.mode = 'formative'
                   and a.archived_at is null and c.archived_at is null) then
    raise exception 'mastery_lab: only live formative assignments have an editable due date' using errcode = '22023';
  end if;
  update public.assignments a set due_at = p_due_at where a.id = p_assignment_id;
end;
$$;

-- Class-wide extension: graded, live, no results yet, later than the current
-- class deadline. Writes the audit row, moves due_at and recalculates progress.
create function public.extend_deadline(p_assignment_id uuid, p_new_due_at timestamptz, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_a record;
  v_student uuid;
begin
  select a.* into v_a from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_a.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_a.class_id for share;                             -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  for v_student in                                                                                 -- L5, sorted
    select p.student_id from public.assignment_progress p
    where p.assignment_id = p_assignment_id
    order by private.student_lock_key(p_assignment_id, p.student_id)
  loop
    perform private.lock_student(p_assignment_id, v_student);
  end loop;

  select a.* into v_a from public.assignments a where a.id = p_assignment_id;
  if v_a.mode <> 'graded' then
    raise exception 'mastery_lab: formative assignments have no deadline extensions' using errcode = '22023';
  end if;
  if v_a.archived_at is not null
     or exists (select 1 from public.classes c where c.id = v_a.class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: assignment is not live' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignment_results ar where ar.assignment_id = p_assignment_id) then
    raise exception 'mastery_lab: class-wide extensions are not allowed after any result is finalized'
      using errcode = '23514';
  end if;
  if p_new_due_at is null or p_new_due_at <= v_a.due_at then
    raise exception 'mastery_lab: the new deadline must be later than the current one' using errcode = '22023';
  end if;

  insert into public.assignment_deadline_changes (
    assignment_id, class_id, student_id, previous_due_at, new_due_at, reason, changed_by)
  values (p_assignment_id, v_a.class_id, null, v_a.due_at, p_new_due_at, btrim(p_reason), v_uid);

  -- Transaction-local flag checked by the assignments trigger (I12).
  perform set_config('mastery_lab.deadline_extension', p_assignment_id::text, true);
  update public.assignments a set due_at = p_new_due_at where a.id = p_assignment_id;
  perform set_config('mastery_lab.deadline_extension', '', true);

  for v_student in select p.student_id from public.assignment_progress p where p.assignment_id = p_assignment_id loop
    perform private.recompute_progress(p_assignment_id, v_student);
  end loop;
end;
$$;

-- Individual extension: graded, live, student active with no result, later
-- than the student's current effective deadline.
create function public.extend_student_deadline(
  p_assignment_id uuid,
  p_student_id uuid,
  p_new_due_at timestamptz,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_a record;
  v_eff timestamptz;
begin
  select a.* into v_a from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_a.id is null
     or not exists (select 1 from public.class_enrollments e
                    where e.class_id = v_a.class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_a.class_id for share;                             -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for share;                      -- L3 sh
  perform private.lock_student(p_assignment_id, p_student_id);                                     -- L5

  select a.* into v_a from public.assignments a where a.id = p_assignment_id;
  if v_a.mode <> 'graded' then
    raise exception 'mastery_lab: formative assignments have no deadline extensions' using errcode = '22023';
  end if;
  if v_a.archived_at is not null
     or exists (select 1 from public.classes c where c.id = v_a.class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: assignment is not live' using errcode = '22023';
  end if;
  if not exists (select 1 from public.class_enrollments e
                 where e.class_id = v_a.class_id and e.student_id = p_student_id and e.status = 'active') then
    raise exception 'mastery_lab: the student is not actively enrolled' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignment_results ar
             where ar.assignment_id = p_assignment_id and ar.student_id = p_student_id) then
    raise exception 'mastery_lab: the student''s result is already finalized' using errcode = '23514';
  end if;
  v_eff := private.effective_due_at(p_assignment_id, p_student_id);
  if p_new_due_at is null or p_new_due_at <= v_eff then
    raise exception 'mastery_lab: the new deadline must be later than the student''s current effective deadline'
      using errcode = '22023';
  end if;

  insert into public.assignment_deadline_changes (
    assignment_id, class_id, student_id, previous_due_at, new_due_at, reason, changed_by)
  values (p_assignment_id, v_a.class_id, p_student_id, v_eff, p_new_due_at, btrim(p_reason), v_uid);

  insert into public.assignment_student_deadlines (assignment_id, student_id, class_id, due_at)
  values (p_assignment_id, p_student_id, v_a.class_id, p_new_due_at)
  on conflict (assignment_id, student_id) do update
    set due_at = excluded.due_at, updated_at = now();

  perform private.recompute_progress(p_assignment_id, p_student_id);
end;
$$;

-- Rejects deletion whenever any history exists (design §5): attempts, progress,
-- results, individual deadlines or deadline changes, or first_finalized_at.
create function public.delete_assignment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_tables text[];
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for update;                     -- L3 (delete)

  select array_remove(array[
           case when exists (select 1 from public.practice_attempts x where x.assignment_id = p_assignment_id)
                then 'practice_attempts' end,
           case when exists (select 1 from public.assignment_progress x where x.assignment_id = p_assignment_id)
                then 'assignment_progress' end,
           case when exists (select 1 from public.assignment_results x where x.assignment_id = p_assignment_id)
                then 'assignment_results' end,
           case when exists (select 1 from public.assignment_student_deadlines x where x.assignment_id = p_assignment_id)
                then 'assignment_student_deadlines' end,
           case when exists (select 1 from public.assignment_deadline_changes x where x.assignment_id = p_assignment_id)
                then 'assignment_deadline_changes' end,
           case when exists (select 1 from public.assignments a
                             where a.id = p_assignment_id and a.first_finalized_at is not null)
                then 'assignments.first_finalized_at' end
         ], null)
    into v_tables;
  if cardinality(v_tables) > 0 then
    raise exception 'mastery_lab: assignment_has_history'
      using errcode = '23503',
            detail = format('Dependent records exist in: %s', array_to_string(v_tables, ', ')),
            hint = 'Archive the assignment instead.';
  end if;

  delete from public.assignment_objectives ao where ao.assignment_id = p_assignment_id;
  delete from public.assignments a where a.id = p_assignment_id;
end;
$$;

-- Stops all practice (in-progress attempts abandoned with reason
-- assignment_archived). Graded: every effective deadline must have passed.
create function public.archive_assignment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_student uuid;
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x

  if exists (select 1 from public.assignments a where a.id = p_assignment_id and a.archived_at is not null) then
    raise exception 'mastery_lab: assignment is already archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignments a where a.id = p_assignment_id and a.mode = 'graded')
     and not private.graded_deadlines_passed(p_assignment_id) then
    raise exception 'mastery_lab: a graded assignment can be archived only after every effective deadline has passed'
      using errcode = '23514';
  end if;

  for v_student in                                                                                 -- L5, sorted
    select pa.student_id from public.practice_attempts pa
    where pa.assignment_id = p_assignment_id and pa.status = 'in_progress'
    order by private.student_lock_key(p_assignment_id, pa.student_id)
  loop
    perform private.lock_student(p_assignment_id, v_student);
    perform private.abandon_attempts(p_assignment_id, v_student, 'assignment_archived');
  end loop;

  update public.assignments a set archived_at = clock_timestamp() where a.id = p_assignment_id;
end;
$$;

-- Class must not be archived; every assigned objective must satisfy P.
create function public.unarchive_assignment(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_failing uuid[];
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  perform 1 from public.learning_objectives lo                                                     -- L4 sh, sorted
   where lo.id in (select ao.objective_id from public.assignment_objectives ao where ao.assignment_id = p_assignment_id)
   order by lo.id for share;

  if not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.archived_at is not null) then
    raise exception 'mastery_lab: assignment is not archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = v_class and c.archived_at is not null) then
    raise exception 'mastery_lab: unarchive the class first' using errcode = '22023';
  end if;
  v_failing := private.assignment_pool_failures(p_assignment_id);
  if v_failing is not null then
    raise exception 'mastery_lab: objective(s) % are archived or have fewer than 10 active questions', v_failing
      using errcode = '23514';
  end if;

  update public.assignments a set archived_at = null where a.id = p_assignment_id;
end;
$$;
