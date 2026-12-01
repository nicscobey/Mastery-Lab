-- =============================================================================
-- Mastery Lab — 16: adding and removing an assignment's objectives
--
-- Approved change (2026-12-01); design in docs/assignment-objectives-design.md.
--
--   * add_assignment_objectives: practice assignments any time while live;
--     graded assignments only before any student has history. Recalculates
--     every affected student's progress (new denominator).
--   * remove_assignment_objective: only before any history (the existing
--     assignment_objectives_before_change trigger also enforces this) and
--     never the last objective (existing deferred check).
--   * assignment_objectives.added_at / added_by: null = assigned with the
--     review.
--
-- Unchanged: rows are never updated (trigger), the pool rule P, replay,
-- finalization and grading. RPCs: 50 -> 52.
-- =============================================================================

alter table public.assignment_objectives
  add column added_at timestamptz,
  add column added_by uuid references public.profiles (id) on delete restrict;

-- Same test as the assignment_has_history guards (design §5.5).
create function private.assignment_has_history(p_assignment_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (select 1 from public.assignments a where a.id = p_assignment_id and a.first_finalized_at is not null)
      or exists (select 1 from public.practice_attempts x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_progress x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_results x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_student_deadlines x where x.assignment_id = p_assignment_id)
      or exists (select 1 from public.assignment_deadline_changes x where x.assignment_id = p_assignment_id);
$$;

create function public.add_assignment_objectives(p_assignment_id uuid, p_objective_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_a record;
  r record;
begin
  select a.id, a.class_id, a.mode into v_a
  from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_a.id is null then
    perform private.deny();
  end if;
  if p_objective_ids is null or cardinality(p_objective_ids) = 0
     or exists (select 1 from unnest(p_objective_ids) as x where x is null)
     or cardinality(p_objective_ids) <> (select count(distinct x) from unnest(p_objective_ids) as x) then
    raise exception 'mastery_lab: objective ids must be non-null and distinct' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_objective_ids) as x
    where not exists (select 1 from public.learning_objectives lo where lo.id = x and lo.teacher_id = v_uid)
  ) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_a.class_id for share;                             -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  perform 1 from public.learning_objectives lo                                                     -- L4 sh, sorted
   where lo.id = any (p_objective_ids) order by lo.id for share;

  if exists (select 1 from public.assignments a join public.classes c on c.id = a.class_id
             where a.id = p_assignment_id and (a.archived_at is not null or c.archived_at is not null)) then
    raise exception 'mastery_lab: assignment is not live' using errcode = '22023';
  end if;
  if exists (select 1 from public.assignment_objectives ao
             where ao.assignment_id = p_assignment_id and ao.objective_id = any (p_objective_ids)) then
    raise exception 'mastery_lab: an objective is already in this assignment' using errcode = '22023';
  end if;
  if exists (select 1 from public.learning_objectives lo
             where lo.id = any (p_objective_ids) and not private.objective_pool_ok(lo.id)) then
    raise exception 'mastery_lab: objective(s) are archived or have fewer than 10 active questions' using errcode = '23514';
  end if;
  if v_a.mode = 'graded' and private.assignment_has_history(p_assignment_id) then
    raise exception 'mastery_lab: graded assignments can only gain objectives before any student has practiced'
      using errcode = '55000';
  end if;

  insert into public.assignment_objectives (assignment_id, objective_id, teacher_id, position, added_at, added_by)
  select p_assignment_id, x.id, v_uid,
         coalesce((select max(ao.position) from public.assignment_objectives ao where ao.assignment_id = p_assignment_id), 0)
           + x.ord::int,
         clock_timestamp(), v_uid
  from unnest(p_objective_ids) with ordinality as x(id, ord);

  -- New denominator: recalculate every student with progress (L5, sorted).
  for r in
    select p.student_id from public.assignment_progress p
    where p.assignment_id = p_assignment_id
    order by private.student_lock_key(p_assignment_id, p.student_id)
  loop
    perform private.lock_student(p_assignment_id, r.student_id);
    perform private.recompute_progress(p_assignment_id, r.student_id);
  end loop;
end;
$$;

create function public.remove_assignment_objective(p_assignment_id uuid, p_objective_id uuid)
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

  if not exists (select 1 from public.assignment_objectives ao
                 where ao.assignment_id = p_assignment_id and ao.objective_id = p_objective_id) then
    raise exception 'mastery_lab: that objective is not in this assignment' using errcode = '22023';
  end if;
  if private.assignment_has_history(p_assignment_id) then
    raise exception 'mastery_lab: objectives can only be removed before any student has practiced'
      using errcode = '55000';
  end if;
  if (select count(*) from public.assignment_objectives ao where ao.assignment_id = p_assignment_id) = 1 then
    raise exception 'mastery_lab: an assignment needs at least one objective' using errcode = '23514';
  end if;
  delete from public.assignment_objectives ao
   where ao.assignment_id = p_assignment_id and ao.objective_id = p_objective_id;
end;
$$;

revoke all on function
  public.add_assignment_objectives(uuid, uuid[]),
  public.remove_assignment_objective(uuid, uuid),
  private.assignment_has_history(uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.add_assignment_objectives(uuid, uuid[]),
  public.remove_assignment_objective(uuid, uuid)
to authenticated;
