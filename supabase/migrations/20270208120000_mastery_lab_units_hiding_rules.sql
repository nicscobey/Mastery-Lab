-- Two hiding rules for the Units page (answers of Dec 20, 2026; review doc
-- docs/review/units-hiding-rules.md).
--
-- 1. Graded practice nobody has started can be hidden before its due date.
--    Hiding a practice archives its period row (archive_assignment). Until
--    now a graded one was refused until every deadline had passed, so a grade
--    can't vanish while students are earning it. That still holds the moment
--    any student has done anything in it; with no student work at all there
--    is no grade to lose.
-- 2. A hidden heading or text leaves no trace for students: its placement row
--    in activities is no longer readable by them (before, a student in a shown
--    unit could read its id, kind and order, never its words).
--
-- Undo: re-run 20261130120300's tg_assignments_before_update, 20261130120600's
-- archive_assignment and 20270130120000's
-- activities_select policy, and drop the two private functions.

-- ---------------------------------------------------------------------------
-- 1. Has any student done anything in this period's practice?
-- ---------------------------------------------------------------------------

-- Every table that records a student's work or grade in a practice. Fails
-- closed: anything recorded counts as started. Not a definer: it's only
-- called inside archive_assignment and the row trigger, which already run as
-- the owner; anyone else reading it is refused by the grants.
create function private.assignment_started(p_assignment_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.assignments a where a.id = p_assignment_id and a.first_finalized_at is not null)
      or exists (select 1 from public.practice_attempts x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.practice_events x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_progress x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_results x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.carried_progress x where x.assignment_id = p_assignment_id or x.from_assignment_id = p_assignment_id)
      or exists (select 1 from public.attempt_item_voids x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.late_waivers x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.star_events x where x.assignment_id = p_assignment_id);
$$;

revoke all on function private.assignment_started(uuid) from public, anon, authenticated, service_role;

-- The same rule in the row trigger (I14), as in 20261130120300 otherwise.
create or replace function private.tg_assignments_before_update()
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

  -- I14: archiving a graded assignment requires every effective deadline
  -- passed, once any student has started it (20270208120000).
  if old.archived_at is null and new.archived_at is not null and new.mode = 'graded'
     and not private.graded_deadlines_passed(new.id)
     and private.assignment_started(new.id) then
    raise exception 'mastery_lab: cannot archive a graded assignment before every effective deadline has passed'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- As in 20261130120600, except that a graded practice nobody has started may
-- be archived before its deadlines. The check runs after the row lock, which
-- start_attempt's share lock waits on, so a first start can't slip between.
create or replace function public.archive_assignment(p_assignment_id uuid)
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
     and not private.graded_deadlines_passed(p_assignment_id)
     and private.assignment_started(p_assignment_id) then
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

-- ---------------------------------------------------------------------------
-- 2. A hidden heading or text: no placement row for students
-- ---------------------------------------------------------------------------

-- Is this heading or text shown? Fails closed: no note, not shown.
create function private.note_shown(p_note_id uuid)
returns boolean
language sql
stable security definer
cost 5000
set search_path = ''
as $$
  select coalesce((select n.visible from public.unit_notes n where n.id = p_note_id), false);
$$;

revoke all on function private.note_shown(uuid) from public, anon, authenticated, service_role;
grant execute on function private.note_shown(uuid) to authenticated;

drop policy activities_select on public.activities;
create policy activities_select on public.activities
  for select to authenticated
  using (teacher_id = (select auth.uid())
         or (private.is_course_student(course_id) and private.unit_shown(unit_id)
             and (note_id is null or private.note_shown(note_id))));
