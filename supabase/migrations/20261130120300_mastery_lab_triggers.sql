-- =============================================================================
-- Mastery Lab — 04: triggers (database-level backstops for invariants I1–I29)
--
-- Trigger functions live in "private", have no grants, and set search_path ''.
-- Deferred checks are CONSTRAINT TRIGGERs (DEFERRABLE INITIALLY DEFERRED) that
-- re-check current state at commit. Clients have no write privileges, so these
-- only fire for writes made by the SECURITY DEFINER functions or by privileged
-- SQL — which is exactly what they are meant to guard.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Generic trigger functions
-- -----------------------------------------------------------------------------

-- I18/I20/I24/I29: reject UPDATE and DELETE.
create function private.tg_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'mastery_lab: %.% is append-only (% rejected)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    using errcode = '55000';
end;
$$;

-- I29: reject DELETE (rows may still be updated by internal functions).
create function private.tg_no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'mastery_lab: rows in %.% are never deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME
    using errcode = '55000';
end;
$$;

-- I1/I12: columns named in TG_ARGV may never change.
create function private.tg_immutable_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c text;
begin
  foreach c in array TG_ARGV loop
    if (to_jsonb(new) -> c) is distinct from (to_jsonb(old) -> c) then
      raise exception 'mastery_lab: %.% cannot be changed', TG_TABLE_NAME, c using errcode = '55000';
    end if;
  end loop;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Sign-up (I3): every new auth user becomes a profile with the student role.
-- Sign-up metadata is deliberately ignored, so nobody can register as a teacher.
-- SECURITY DEFINER because it fires as supabase_auth_admin.
-- -----------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(split_part(coalesce(new.email, ''), '@', 1)), ''), 'Student'), 80)
  );
  insert into public.user_roles (user_id, role) values (new.id, 'student');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- Accounts (I2, I3, I28)
-- -----------------------------------------------------------------------------

create function private.tg_user_roles_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.role = 'teacher' and not exists (
    select 1 from public.teacher_invitations ti
    where ti.id = new.invitation_id and ti.accepted_by = new.user_id and ti.accepted_at is not null
  ) then
    raise exception 'mastery_lab: teacher role requires an invitation accepted by this user'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger user_roles_before_insert
  before insert on public.user_roles
  for each row execute function private.tg_user_roles_before_insert();
create trigger user_roles_append_only
  before update or delete on public.user_roles
  for each row execute function private.tg_append_only();

create function private.tg_teacher_invitations_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not private.user_has_role(new.created_by, 'admin') then
    raise exception 'mastery_lab: only admins create teacher invitations' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger teacher_invitations_before_insert
  before insert on public.teacher_invitations
  for each row execute function private.tg_teacher_invitations_before_insert();
create trigger teacher_invitations_immutable
  before update on public.teacher_invitations
  for each row execute function private.tg_immutable_columns(
    'id', 'email', 'code_hash', 'created_by', 'created_at', 'expires_at');
create trigger teacher_invitations_no_delete
  before delete on public.teacher_invitations
  for each row execute function private.tg_no_delete();

create trigger profiles_immutable
  before update on public.profiles
  for each row execute function private.tg_immutable_columns('id', 'created_at');

-- -----------------------------------------------------------------------------
-- Classes, join codes and enrollment (I4, I5, I23, I28)
-- -----------------------------------------------------------------------------

create trigger classes_immutable
  before update on public.classes
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'teacher_role', 'created_at');

-- I14 for classes: archiving requires every live graded assignment's
-- effective deadlines to have passed.
create function private.tg_classes_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    if exists (
      select 1 from public.assignments a
      where a.class_id = new.id and a.archived_at is null and a.mode = 'graded'
        and not private.graded_deadlines_passed(a.id)
    ) then
      raise exception 'mastery_lab: cannot archive a class while a live graded assignment has a deadline in the future'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger classes_before_update
  before update of archived_at on public.classes
  for each row execute function private.tg_classes_before_update();

create trigger class_join_codes_immutable
  before update on public.class_join_codes
  for each row execute function private.tg_immutable_columns('class_id');

-- I23 (deferred): an archived class never has an enabled join code.
create function private.tg_check_join_code_archived()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_class uuid;
begin
  if TG_TABLE_NAME = 'classes' then
    v_class := new.id;
  else
    v_class := new.class_id;
  end if;
  if exists (
    select 1 from public.classes c
    join public.class_join_codes j on j.class_id = c.id
    where c.id = v_class and c.archived_at is not null and j.enabled
  ) then
    raise exception 'mastery_lab: an archived class cannot have an enabled join code' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger class_join_codes_archived_check
  after insert or update on public.class_join_codes
  deferrable initially deferred
  for each row execute function private.tg_check_join_code_archived();
create constraint trigger classes_join_code_archived_check
  after update of archived_at on public.classes
  deferrable initially deferred
  for each row execute function private.tg_check_join_code_archived();

create trigger class_enrollments_immutable
  before update on public.class_enrollments
  for each row execute function private.tg_immutable_columns('class_id', 'student_id', 'student_role');
create trigger class_enrollments_no_delete
  before delete on public.class_enrollments
  for each row execute function private.tg_no_delete();

-- I4: a teacher can never be enrolled in their own class.
create function private.tg_class_enrollments_not_own_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.classes c where c.id = new.class_id and c.teacher_id = new.student_id) then
    raise exception 'mastery_lab: a teacher cannot enroll in their own class' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger class_enrollments_not_own_class
  before insert or update on public.class_enrollments
  for each row execute function private.tg_class_enrollments_not_own_class();

-- I5 (deferred): enrollment status always matches the latest event.
create function private.tg_check_enrollment_events()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_last public.enrollment_event;
begin
  select ev.event into v_last
  from public.class_enrollment_events ev
  where ev.class_id = new.class_id and ev.student_id = new.student_id
  order by ev.id desc
  limit 1;

  if v_last is null
     or (new.status = 'active' and v_last not in ('joined', 'restored'))
     or (new.status = 'removed' and v_last <> 'removed') then
    raise exception 'mastery_lab: enrollment status % does not match its latest event %', new.status, v_last
      using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger class_enrollments_event_check
  after insert or update on public.class_enrollments
  deferrable initially deferred
  for each row execute function private.tg_check_enrollment_events();

-- I5 + I28: valid transitions and the right actor.
create function private.tg_enrollment_events_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prev public.enrollment_event;
  v_teacher uuid;
begin
  select ev.event into v_prev
  from public.class_enrollment_events ev
  where ev.class_id = new.class_id and ev.student_id = new.student_id
  order by ev.id desc
  limit 1;

  if (new.event = 'joined' and v_prev is not null)
     or (new.event = 'removed' and (v_prev is null or v_prev = 'removed'))
     or (new.event = 'restored' and v_prev is distinct from 'removed') then
    raise exception 'mastery_lab: invalid enrollment transition % -> %', v_prev, new.event using errcode = '23514';
  end if;

  select c.teacher_id into v_teacher from public.classes c where c.id = new.class_id;
  if (new.event = 'joined' and new.actor_id <> new.student_id)
     or (new.event in ('removed', 'restored') and new.actor_id is distinct from v_teacher) then
    raise exception 'mastery_lab: invalid actor for enrollment event %', new.event using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger class_enrollment_events_before_insert
  before insert on public.class_enrollment_events
  for each row execute function private.tg_enrollment_events_before_insert();
create trigger class_enrollment_events_append_only
  before update or delete on public.class_enrollment_events
  for each row execute function private.tg_append_only();

-- -----------------------------------------------------------------------------
-- Objectives (I1, I8, I9)
-- -----------------------------------------------------------------------------

create trigger learning_objectives_immutable
  before update on public.learning_objectives
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'teacher_role');
create trigger learning_objectives_no_delete
  before delete on public.learning_objectives
  for each row execute function private.tg_no_delete();

-- P and R backstop when an objective's archived state changes.
create function private.tg_check_objective_archive()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_review uuid;
begin
  perform private.assert_pool_invariant(array[new.id]);
  for v_review in
    select distinct ro.review_id from public.review_objectives ro where ro.objective_id = new.id
  loop
    perform private.assert_review_integrity(v_review);
  end loop;
  return null;
end;
$$;

create constraint trigger learning_objectives_archive_check
  after update of archived_at on public.learning_objectives
  deferrable initially deferred
  for each row execute function private.tg_check_objective_archive();

-- -----------------------------------------------------------------------------
-- Questions, choices and answer keys (I6, I7, I8)
-- -----------------------------------------------------------------------------

create trigger questions_immutable
  before update on public.questions
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'created_at');

-- I6 freeze + P backstop lock (L4 exclusive on affected objectives).
create function private.tg_questions_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_issued_at is not null then
    if new.first_issued_at is distinct from old.first_issued_at then
      raise exception 'mastery_lab: first_issued_at cannot change once set' using errcode = '55000';
    end if;
    if new.prompt is distinct from old.prompt
       or new.objective_id is distinct from old.objective_id
       or new.revised_from_id is distinct from old.revised_from_id then
      raise exception 'mastery_lab: question % has been issued and is frozen', old.id using errcode = '55000';
    end if;
  elsif new.first_issued_at is not null and new.status <> 'active' then
    raise exception 'mastery_lab: only active questions can be issued' using errcode = '23514';
  end if;

  if new.status is distinct from old.status or new.objective_id is distinct from old.objective_id then
    perform 1 from public.learning_objectives lo
    where lo.id in (old.objective_id, new.objective_id)
    order by lo.id
    for no key update;
  end if;
  return new;
end;
$$;

create trigger questions_before_update
  before update on public.questions
  for each row execute function private.tg_questions_before_update();

create function private.tg_questions_before_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_issued_at is not null then
    raise exception 'mastery_lab: question % has been issued and cannot be deleted', old.id using errcode = '55000';
  end if;
  perform 1 from public.learning_objectives lo where lo.id = old.objective_id for no key update;
  return old;
end;
$$;

create trigger questions_before_delete
  before delete on public.questions
  for each row execute function private.tg_questions_before_delete();

-- I6: choices and answer keys of an issued question are frozen.
create function private.tg_question_children_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_question uuid;
begin
  if TG_OP = 'DELETE' then
    v_question := old.question_id;
  else
    v_question := new.question_id;
  end if;
  if exists (select 1 from public.questions q where q.id = v_question and q.first_issued_at is not null) then
    raise exception 'mastery_lab: choices and answer key of an issued question are frozen' using errcode = '55000';
  end if;
  if TG_OP = 'UPDATE' then
    if exists (select 1 from public.questions q where q.id = old.question_id and q.first_issued_at is not null) then
      raise exception 'mastery_lab: choices and answer key of an issued question are frozen' using errcode = '55000';
    end if;
  end if;
  if TG_OP = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger question_choices_frozen
  before insert or update or delete on public.question_choices
  for each row execute function private.tg_question_children_frozen();
create trigger question_answer_keys_frozen
  before insert or update or delete on public.question_answer_keys
  for each row execute function private.tg_question_children_frozen();
create trigger question_choices_immutable
  before update on public.question_choices
  for each row execute function private.tg_immutable_columns('id', 'question_id');
create trigger question_answer_keys_immutable
  before update on public.question_answer_keys
  for each row execute function private.tg_immutable_columns('question_id');

-- I7 (deferred): active questions have 2–6 choices and exactly one key.
create function private.tg_check_question_valid()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_TABLE_NAME = 'questions' then
    if TG_OP <> 'DELETE' then
      perform private.assert_question_valid(new.id);
    end if;
  elsif TG_OP = 'DELETE' then
    perform private.assert_question_valid(old.question_id);
  else
    perform private.assert_question_valid(new.question_id);
    if TG_OP = 'UPDATE' then
      perform private.assert_question_valid(old.question_id);
    end if;
  end if;
  return null;
end;
$$;

create constraint trigger questions_valid_check
  after insert or update on public.questions
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();
create constraint trigger question_choices_valid_check
  after insert or update or delete on public.question_choices
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();
create constraint trigger question_answer_keys_valid_check
  after insert or update or delete on public.question_answer_keys
  deferrable initially deferred
  for each row execute function private.tg_check_question_valid();

-- I8 (deferred): P after question status/objective changes and deletes.
create function private.tg_check_pool_questions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' then
    perform private.assert_pool_invariant(array[old.objective_id]);
  else
    perform private.assert_pool_invariant(array[old.objective_id, new.objective_id]);
  end if;
  return null;
end;
$$;

create constraint trigger questions_pool_check
  after update of status, objective_id or delete on public.questions
  deferrable initially deferred
  for each row execute function private.tg_check_pool_questions();

-- -----------------------------------------------------------------------------
-- Reviews (I1, I9)
-- -----------------------------------------------------------------------------

create trigger reviews_immutable
  before update on public.reviews
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'teacher_role');
create trigger reviews_no_delete
  before delete on public.reviews
  for each row execute function private.tg_no_delete();
create trigger review_objectives_immutable
  before update on public.review_objectives
  for each row execute function private.tg_immutable_columns('review_id', 'objective_id', 'teacher_id');

-- Backstop lock: adding an objective to a review takes L4 shared.
create function private.tg_review_objectives_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform 1 from public.learning_objectives lo where lo.id = new.objective_id for share;
  return new;
end;
$$;

create trigger review_objectives_before_insert
  before insert on public.review_objectives
  for each row execute function private.tg_review_objectives_before_insert();

-- I9 (deferred): R after review_objectives / reviews changes.
create function private.tg_check_review_integrity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_TABLE_NAME = 'reviews' then
    perform private.assert_review_integrity(new.id);
  elsif TG_OP = 'DELETE' then
    perform private.assert_review_integrity(old.review_id);
  else
    perform private.assert_review_integrity(new.review_id);
  end if;
  return null;
end;
$$;

create constraint trigger review_objectives_integrity_check
  after insert or update or delete on public.review_objectives
  deferrable initially deferred
  for each row execute function private.tg_check_review_integrity();
create constraint trigger reviews_integrity_check
  after insert or update of status, archived_at on public.reviews
  deferrable initially deferred
  for each row execute function private.tg_check_review_integrity();

-- -----------------------------------------------------------------------------
-- Assignments (I1, I8, I10, I12, I14, I29)
-- -----------------------------------------------------------------------------

-- Mode is fixed at creation (implementation-round decision).
create trigger assignments_immutable
  before update on public.assignments
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'review_id', 'class_id', 'mode', 'original_due_at', 'created_at',
    'mastery_window', 'mastery_window_required', 'consistency_window',
    'consistency_required', 'min_distinct_questions', 'mastery_method_version');

create function private.tg_assignments_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- first_finalized_at: set once, only when a result exists.
  if new.first_finalized_at is distinct from old.first_finalized_at then
    if old.first_finalized_at is not null then
      raise exception 'mastery_lab: first_finalized_at cannot change once set' using errcode = '55000';
    end if;
    if not exists (select 1 from public.assignment_results ar where ar.assignment_id = new.id) then
      raise exception 'mastery_lab: first_finalized_at requires a result' using errcode = '23514';
    end if;
  end if;

  -- I12: opens_at and questions_per_attempt are locked after the first attempt.
  if (new.opens_at is distinct from old.opens_at
      or new.questions_per_attempt is distinct from old.questions_per_attempt)
     and exists (select 1 from public.practice_attempts pa where pa.assignment_id = new.id) then
    raise exception 'mastery_lab: assignment settings are locked after the first attempt' using errcode = '55000';
  end if;

  -- I12: a graded due_at moves only later, and only inside extend_deadline()
  -- (which sets this transaction-local flag). Formative due_at is free.
  if new.due_at is distinct from old.due_at and new.mode = 'graded' then
    if coalesce(current_setting('mastery_lab.deadline_extension', true), '') <> new.id::text then
      raise exception 'mastery_lab: a graded deadline changes only through extend_deadline()' using errcode = '55000';
    end if;
    if new.due_at <= old.due_at then
      raise exception 'mastery_lab: deadlines can only be extended' using errcode = '23514';
    end if;
  end if;

  -- I14: archiving a graded assignment requires every effective deadline passed.
  if old.archived_at is null and new.archived_at is not null and new.mode = 'graded'
     and not private.graded_deadlines_passed(new.id) then
    raise exception 'mastery_lab: cannot archive a graded assignment before every effective deadline has passed'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assignments_before_update
  before update on public.assignments
  for each row execute function private.tg_assignments_before_update();

-- I29: an assignment row can only be deleted when it has no history.
create function private.tg_assignments_before_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_finalized_at is not null
     or exists (select 1 from public.practice_attempts x where x.assignment_id = old.id)
     or exists (select 1 from public.assignment_progress x where x.assignment_id = old.id)
     or exists (select 1 from public.assignment_results x where x.assignment_id = old.id)
     or exists (select 1 from public.assignment_student_deadlines x where x.assignment_id = old.id)
     or exists (select 1 from public.assignment_deadline_changes x where x.assignment_id = old.id) then
    raise exception 'mastery_lab: assignment_has_history' using errcode = '23503';
  end if;
  return old;
end;
$$;

create trigger assignments_before_delete
  before delete on public.assignments
  for each row execute function private.tg_assignments_before_delete();

-- I8 (deferred): P when an assignment is created or (un)archived.
create function private.tg_check_pool_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.assert_assignment_pool(new.id);
  return null;
end;
$$;

create constraint trigger assignments_pool_check
  after insert or update of archived_at on public.assignments
  deferrable initially deferred
  for each row execute function private.tg_check_pool_assignment();

-- I8 (deferred): P when a class is (un)archived.
create function private.tg_check_pool_class()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_assignment uuid;
begin
  for v_assignment in
    select a.id from public.assignments a where a.class_id = new.id
  loop
    perform private.assert_assignment_pool(v_assignment);
  end loop;
  return null;
end;
$$;

create constraint trigger classes_pool_check
  after update of archived_at on public.classes
  deferrable initially deferred
  for each row execute function private.tg_check_pool_class();

-- I10 (deferred): every existing assignment has at least one objective.
create function private.tg_check_assignment_has_objectives()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_assignment uuid;
begin
  if TG_OP = 'DELETE' then
    v_assignment := old.assignment_id;
  elsif TG_TABLE_NAME = 'assignments' then
    v_assignment := new.id;
  else
    v_assignment := new.assignment_id;
  end if;
  if exists (select 1 from public.assignments a where a.id = v_assignment)
     and not exists (select 1 from public.assignment_objectives ao where ao.assignment_id = v_assignment) then
    raise exception 'mastery_lab: assignment % must have at least one objective', v_assignment
      using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger assignments_has_objectives_check
  after insert on public.assignments
  deferrable initially deferred
  for each row execute function private.tg_check_assignment_has_objectives();

-- -----------------------------------------------------------------------------
-- Assignment objectives (I8, I10, I29)
-- -----------------------------------------------------------------------------

create function private.tg_assignment_objectives_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Backstop lock: L4 shared on the objective.
  perform 1 from public.learning_objectives lo where lo.id = new.objective_id for share;
  return new;
end;
$$;

create trigger assignment_objectives_before_insert
  before insert on public.assignment_objectives
  for each row execute function private.tg_assignment_objectives_before_insert();

create function private.tg_assignment_objectives_before_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_a uuid;
begin
  if TG_OP = 'UPDATE' then
    raise exception 'mastery_lab: an assignment''s objective list is immutable' using errcode = '55000';
  end if;
  v_a := old.assignment_id;
  if exists (select 1 from public.assignments a where a.id = v_a and a.first_finalized_at is not null)
     or exists (select 1 from public.practice_attempts x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_progress x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_results x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_student_deadlines x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_deadline_changes x where x.assignment_id = v_a) then
    raise exception 'mastery_lab: assignment_has_history' using errcode = '23503';
  end if;
  return old;
end;
$$;

create trigger assignment_objectives_before_change
  before update or delete on public.assignment_objectives
  for each row execute function private.tg_assignment_objectives_before_change();

create function private.tg_check_pool_assignment_objectives()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP <> 'DELETE' then
    perform private.assert_pool_invariant(array[new.objective_id]);
  end if;
  return null;
end;
$$;

create constraint trigger assignment_objectives_pool_check
  after insert or update on public.assignment_objectives
  deferrable initially deferred
  for each row execute function private.tg_check_pool_assignment_objectives();
create constraint trigger assignment_objectives_nonempty_check
  after delete on public.assignment_objectives
  deferrable initially deferred
  for each row execute function private.tg_check_assignment_has_objectives();

-- -----------------------------------------------------------------------------
-- Deadlines (I13, I28, N2)
-- -----------------------------------------------------------------------------

-- N2 branch + I13 + I28. Class-wide (student_id null) versus individual.
create function private.tg_deadline_changes_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_a record;
  v_teacher uuid;
begin
  -- L3 (already held by the extension functions).
  select a.*, c.archived_at as class_archived_at, c.teacher_id as class_teacher_id
    into v_a
  from public.assignments a
  join public.classes c on c.id = a.class_id
  where a.id = new.assignment_id
  for share of a;

  if v_a.archived_at is not null or v_a.class_archived_at is not null then
    raise exception 'mastery_lab: deadlines can only be extended on live assignments' using errcode = '23514';
  end if;
  if new.changed_by is distinct from v_a.class_teacher_id then
    raise exception 'mastery_lab: only the class teacher can extend deadlines' using errcode = '42501';
  end if;

  if new.student_id is null then
    -- Class-wide change.
    if exists (select 1 from public.assignment_results ar where ar.assignment_id = new.assignment_id) then
      raise exception 'mastery_lab: class-wide extensions are not allowed after any result is finalized'
        using errcode = '23514';
    end if;
    if new.previous_due_at is distinct from v_a.due_at then
      raise exception 'mastery_lab: previous_due_at must equal the current class deadline' using errcode = '23514';
    end if;
  else
    -- Individual change. The enrollment FK proves the row exists; this checks it is active.
    perform private.lock_student(new.assignment_id, new.student_id);
    if not exists (
      select 1 from public.class_enrollments e
      where e.class_id = new.class_id and e.student_id = new.student_id and e.status = 'active'
    ) then
      raise exception 'mastery_lab: individual extensions require an active enrollment' using errcode = '23514';
    end if;
    if exists (
      select 1 from public.assignment_results ar
      where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id
    ) then
      raise exception 'mastery_lab: the student''s result is already finalized' using errcode = '23514';
    end if;
    if new.previous_due_at is distinct from private.effective_due_at(new.assignment_id, new.student_id) then
      raise exception 'mastery_lab: previous_due_at must equal the student''s current effective deadline'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

create trigger assignment_deadline_changes_before_insert
  before insert on public.assignment_deadline_changes
  for each row execute function private.tg_deadline_changes_before_insert();
create trigger assignment_deadline_changes_append_only
  before update or delete on public.assignment_deadline_changes
  for each row execute function private.tg_append_only();

create trigger assignment_student_deadlines_immutable
  before update on public.assignment_student_deadlines
  for each row execute function private.tg_immutable_columns('assignment_id', 'student_id', 'class_id', 'assignment_mode');
create trigger assignment_student_deadlines_no_delete
  before delete on public.assignment_student_deadlines
  for each row execute function private.tg_no_delete();

-- Deferred: deadline columns agree with the audit trail.
create function private.assert_class_deadline_consistent(p_assignment_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_due timestamptz;
  v_expected timestamptz;
begin
  select a.due_at,
         coalesce((select d.new_due_at from public.assignment_deadline_changes d
                   where d.assignment_id = a.id and d.student_id is null
                   order by d.id desc limit 1),
                  a.original_due_at)
    into v_due, v_expected
  from public.assignments a
  where a.id = p_assignment_id and a.mode = 'graded';
  if found and v_due is distinct from v_expected then
    raise exception 'mastery_lab: class deadline does not match the latest class-wide change'
      using errcode = '23514';
  end if;
end;
$$;

create function private.assert_student_deadline_consistent(p_assignment_id uuid, p_student_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_latest timestamptz;
  v_row timestamptz;
begin
  select d.new_due_at into v_latest
  from public.assignment_deadline_changes d
  where d.assignment_id = p_assignment_id and d.student_id = p_student_id
  order by d.id desc limit 1;

  select sd.due_at into v_row
  from public.assignment_student_deadlines sd
  where sd.assignment_id = p_assignment_id and sd.student_id = p_student_id;

  if v_latest is distinct from v_row then
    raise exception 'mastery_lab: individual deadline does not match the latest individual change'
      using errcode = '23514';
  end if;
end;
$$;

create function private.tg_check_deadline_consistency()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_TABLE_NAME = 'assignments' then
    perform private.assert_class_deadline_consistent(new.id);
  elsif TG_TABLE_NAME = 'assignment_deadline_changes' then
    if new.student_id is null then
      perform private.assert_class_deadline_consistent(new.assignment_id);
    else
      perform private.assert_student_deadline_consistent(new.assignment_id, new.student_id);
    end if;
  else
    perform private.assert_student_deadline_consistent(new.assignment_id, new.student_id);
  end if;
  return null;
end;
$$;

create constraint trigger assignments_deadline_consistency
  after update of due_at on public.assignments
  deferrable initially deferred
  for each row execute function private.tg_check_deadline_consistency();
create constraint trigger assignment_deadline_changes_consistency
  after insert on public.assignment_deadline_changes
  deferrable initially deferred
  for each row execute function private.tg_check_deadline_consistency();
create constraint trigger assignment_student_deadlines_consistency
  after insert or update on public.assignment_student_deadlines
  deferrable initially deferred
  for each row execute function private.tg_check_deadline_consistency();

-- -----------------------------------------------------------------------------
-- Practice (I15, I16, I17, I19, I25, I26, I29)
-- -----------------------------------------------------------------------------

create trigger assignment_progress_immutable
  before update on public.assignment_progress
  for each row execute function private.tg_immutable_columns('assignment_id', 'student_id', 'class_id', 'assignment_mode');
create trigger assignment_progress_no_delete
  before delete on public.assignment_progress
  for each row execute function private.tg_no_delete();

create trigger practice_attempts_immutable
  before update on public.practice_attempts
  for each row execute function private.tg_immutable_columns(
    'id', 'assignment_id', 'class_id', 'student_id', 'started_at');
create trigger practice_attempts_no_delete
  before delete on public.practice_attempts
  for each row execute function private.tg_no_delete();

create function private.tg_practice_attempts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    if new.status <> 'in_progress' or not private.practice_available(new.assignment_id, new.student_id) then
      raise exception 'mastery_lab: practice is not available' using errcode = '23514';
    end if;
  else
    if new.status is distinct from old.status then
      if old.status <> 'in_progress' then
        raise exception 'mastery_lab: a finished attempt cannot change' using errcode = '55000';
      end if;
      if new.status = 'completed' and not private.practice_available(new.assignment_id, new.student_id) then
        raise exception 'mastery_lab: practice is not available' using errcode = '23514';
      end if;
    elsif new is distinct from old then
      raise exception 'mastery_lab: only an attempt''s status can change' using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;

create trigger practice_attempts_guard
  before insert or update on public.practice_attempts
  for each row execute function private.tg_practice_attempts_guard();

-- I15 + I17: items are only issued into an open attempt, for active
-- questions, with a choice order that is a permutation of the choices.
create function private.tg_attempt_items_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.practice_attempts pa
    where pa.id = new.attempt_id and pa.status = 'in_progress'
  ) or not private.practice_available(new.assignment_id, new.student_id) then
    raise exception 'mastery_lab: items can only be issued into an in-progress attempt while practice is available'
      using errcode = '23514';
  end if;
  if not exists (select 1 from public.questions q where q.id = new.question_id and q.status = 'active') then
    raise exception 'mastery_lab: only active questions can be issued' using errcode = '23514';
  end if;
  if (select array_agg(ch.id order by ch.id) from public.question_choices ch where ch.question_id = new.question_id)
     is distinct from
     (select array_agg(x order by x) from unnest(new.choice_order) as x) then
    raise exception 'mastery_lab: choice_order must be a permutation of the question''s choices'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger attempt_items_before_insert
  before insert on public.attempt_items
  for each row execute function private.tg_attempt_items_before_insert();
create trigger attempt_items_append_only
  before update or delete on public.attempt_items
  for each row execute function private.tg_append_only();

-- I15, I19, I25, I26 on every response.
create function private.tg_question_responses_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_prev_seq int;
  v_prev_at timestamptz;
  v_due_used timestamptz;
begin
  if not exists (
    select 1 from public.practice_attempts pa
    where pa.id = new.attempt_id and pa.status = 'in_progress'
  ) or not private.practice_available(new.assignment_id, new.student_id) then
    raise exception 'mastery_lab: responses require an in-progress attempt while practice is available'
      using errcode = '23514';
  end if;

  -- I25: gap-free response_seq; answered_at never decreases.
  select qr.response_seq, qr.answered_at into v_prev_seq, v_prev_at
  from public.question_responses qr
  where qr.assignment_id = new.assignment_id and qr.student_id = new.student_id
  order by qr.response_seq desc
  limit 1;
  if new.response_seq <> coalesce(v_prev_seq, 0) + 1 then
    raise exception 'mastery_lab: response_seq must be % (got %)', coalesce(v_prev_seq, 0) + 1, new.response_seq
      using errcode = '23514';
  end if;
  if v_prev_at is not null and new.answered_at < v_prev_at then
    raise exception 'mastery_lab: answered_at cannot be earlier than the previous response' using errcode = '23514';
  end if;

  -- I26: is_correct must match the frozen answer key.
  if new.is_correct is distinct from (
    select k.correct_choice_id = new.selected_choice_id
    from public.question_answer_keys k where k.question_id = new.question_id
  ) then
    raise exception 'mastery_lab: is_correct does not match the answer key' using errcode = '23514';
  end if;

  -- I19: nothing eligible may be added after a result exists.
  select ar.effective_due_at_used into v_due_used
  from public.assignment_results ar
  where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id;
  if v_due_used is not null and new.answered_at <= v_due_used then
    raise exception 'mastery_lab: cannot add an eligible response after finalization' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger question_responses_before_insert
  before insert on public.question_responses
  for each row execute function private.tg_question_responses_before_insert();
create trigger question_responses_append_only
  before update or delete on public.question_responses
  for each row execute function private.tg_append_only();

-- -----------------------------------------------------------------------------
-- Mastery, results and verification (I20, I21, I22, I27, I28)
-- -----------------------------------------------------------------------------

create trigger objective_mastery_immutable
  before update on public.objective_mastery
  for each row execute function private.tg_immutable_columns('assignment_id', 'student_id', 'objective_id');
create trigger objective_mastery_no_delete
  before delete on public.objective_mastery
  for each row execute function private.tg_no_delete();

-- I27: snapshot objective ids are distinct, assigned, and total matches.
create function private.tg_mastery_snapshots_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if cardinality(new.mastered_objective_ids)
     <> (select count(distinct x) from unnest(new.mastered_objective_ids) as x) then
    raise exception 'mastery_lab: duplicate objective in snapshot' using errcode = '23514';
  end if;
  if exists (
    select 1 from unnest(new.mastered_objective_ids) as x
    where not exists (select 1 from public.assignment_objectives ao
                      where ao.assignment_id = new.assignment_id and ao.objective_id = x)
  ) then
    raise exception 'mastery_lab: snapshot references an unassigned objective' using errcode = '23514';
  end if;
  if new.objectives_total <> (select count(*) from public.assignment_objectives ao
                              where ao.assignment_id = new.assignment_id) then
    raise exception 'mastery_lab: snapshot objectives_total is wrong' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger mastery_snapshots_before_insert
  before insert on public.mastery_snapshots
  for each row execute function private.tg_mastery_snapshots_before_insert();
create trigger mastery_snapshots_append_only
  before update or delete on public.mastery_snapshots
  for each row execute function private.tg_append_only();

create function private.tg_assignment_results_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.finalization_method = 'teacher' and new.finalized_by is distinct from
     (select c.teacher_id from public.classes c where c.id = new.class_id) then
    raise exception 'mastery_lab: results are finalized by the class teacher' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger assignment_results_before_insert
  before insert on public.assignment_results
  for each row execute function private.tg_assignment_results_before_insert();
create trigger assignment_results_immutable
  before update or delete on public.assignment_results
  for each row execute function private.tg_append_only();

-- first_finalized_at is set in the same transaction as the first result.
create function private.tg_assignment_results_after_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  update public.assignments a
     set first_finalized_at = new.finalized_at
   where a.id = new.assignment_id and a.first_finalized_at is null;
  return null;
end;
$$;

create trigger assignment_results_after_insert
  after insert on public.assignment_results
  for each row execute function private.tg_assignment_results_after_insert();

create trigger assignment_result_discrepancies_append_only
  before update or delete on public.assignment_result_discrepancies
  for each row execute function private.tg_append_only();

create function private.tg_discrepancy_reviews_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.assignment_results ar
    where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id and ar.verification_mismatch
  ) then
    raise exception 'mastery_lab: only flagged results can be acknowledged' using errcode = '23514';
  end if;
  if new.reviewed_by is distinct from (
    select c.teacher_id from public.assignment_results ar
    join public.classes c on c.id = ar.class_id
    where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id
  ) then
    raise exception 'mastery_lab: only the class teacher can acknowledge discrepancies' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger result_discrepancy_reviews_before_insert
  before insert on public.result_discrepancy_reviews
  for each row execute function private.tg_discrepancy_reviews_before_insert();
create trigger result_discrepancy_reviews_append_only
  before update or delete on public.result_discrepancy_reviews
  for each row execute function private.tg_append_only();

create function private.tg_grade_overrides_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_by is distinct from (
    select c.teacher_id from public.assignment_results ar
    join public.classes c on c.id = ar.class_id
    where ar.assignment_id = new.assignment_id and ar.student_id = new.student_id
  ) then
    raise exception 'mastery_lab: only the class teacher can override grades' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger grade_overrides_before_insert
  before insert on public.grade_overrides
  for each row execute function private.tg_grade_overrides_before_insert();
create trigger grade_overrides_append_only
  before update or delete on public.grade_overrides
  for each row execute function private.tg_append_only();
create trigger grade_override_internal_notes_append_only
  before update or delete on public.grade_override_internal_notes
  for each row execute function private.tg_append_only();

-- I21 (deferred): every override has exactly one internal note (the PK
-- guarantees at most one).
create function private.tg_check_override_note()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.grade_override_internal_notes n where n.override_id = new.id) then
    raise exception 'mastery_lab: grade override % has no internal note', new.id using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger grade_overrides_note_check
  after insert on public.grade_overrides
  deferrable initially deferred
  for each row execute function private.tg_check_override_note();
