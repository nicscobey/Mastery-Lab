-- =============================================================================
-- STEMwise: hide scores from students (docs/grade-changes-design.md).
--
-- An assessment's or hand-in's scores in one period can be hidden after
-- students have seen them. Every score, comment and answer a student reads
-- already goes through private.results_released or private.hand_in_released;
-- both now also say no while hidden. Sharing the scores ends it. Nothing
-- stored is changed or deleted, and nothing starts hidden.
--
-- Can (and must) go live before the code.
-- =============================================================================

alter table public.assessment_assignments add column results_hidden_at timestamptz;
alter table public.hand_in_assignments add column results_hidden_at timestamptz;
comment on column public.assessment_assignments.results_hidden_at is 'The teacher hid this period''s scores: no student sees one until they are shared again.';
comment on column public.hand_in_assignments.results_hidden_at is 'The teacher hid this period''s scores: no student sees one until they are shared again.';

-- As in 20261225120000, plus hidden.
create or replace function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select coalesce((
    select at.status <> 'in_progress'
           and aa.results_hidden_at is null
           and (at.practice
                or aa.results_released_at is not null
                or (aa.results_release = 'on_submit')
                or (aa.results_release = 'after_close'
                    and now() >= private.test_results_close(aa.id)
                    and now() >= private.test_student_results_close(aa.id, at.student_id)))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$$;

-- As in 20270116120000, plus hidden.
create or replace function private.hand_in_released(p_version_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select g.total is not null
           and ha.results_hidden_at is null
           and (ha.results_released_at is not null
                or case private.hand_in_release_of(ha.hand_in_id)
                     when 'on_grade' then true
                     when 'after_close' then now() >= coalesce(private.hand_in_close_at(ha.id, v.student_id),
                                                                 private.hand_in_due_at(ha.id, v.student_id),
                                                                 '-infinity'::timestamptz)
                     else false end)
      from public.hand_in_versions v
      join public.hand_in_assignments ha on ha.id = v.assignment_id
      join public.hand_in_grades g on g.version_id = v.id
     where v.id = p_version_id), false);
$$;

-- Sharing them ends hiding. As in 20261216120000 and 20270116120000 otherwise.
create or replace function public.release_test_results(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid
   for no key update;
  if v_aa.id is null then
    perform private.deny();
  end if;
  if v_aa.results_released_at is not null and v_aa.results_hidden_at is null then
    return;
  end if;
  update public.assessment_assignments aa set results_released_at = now(), results_hidden_at = null where aa.id = v_aa.id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, after, changed_by)
  values (v_aa.id, v_uid, 'released', to_jsonb(now()), v_uid);
end;
$$;

create or replace function public.release_hand_in_results(p_assignment_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_at  timestamptz;
begin
  update public.hand_in_assignments ha
     set results_released_at = coalesce(ha.results_released_at, now()), results_hidden_at = null
   where ha.id = p_assignment_id and ha.teacher_id = v_uid
  returning ha.results_released_at into v_at;
  if v_at is null then
    perform private.deny();
  end if;
  return v_at;
end;
$$;

-- Hide one period's scores, or put them back as they were (Undo).
create function public.set_scores_hidden(p_activity_id uuid, p_class_id uuid, p_hidden boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_n   integer;
begin
  if p_hidden is null then
    raise exception 'mastery_lab: invalid request' using errcode = '22023';
  end if;
  select * into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid and a.kind in ('test', 'handin');
  if v_act.id is null then
    perform private.deny();
  end if;
  if v_act.kind = 'test' then
    update public.assessment_assignments aa
       set results_hidden_at = case when p_hidden then coalesce(aa.results_hidden_at, now()) end
     where aa.assessment_id = v_act.assessment_id and aa.class_id = p_class_id and aa.teacher_id = v_uid;
  else
    update public.hand_in_assignments ha
       set results_hidden_at = case when p_hidden then coalesce(ha.results_hidden_at, now()) end
     where ha.hand_in_id = v_act.hand_in_id and ha.class_id = p_class_id and ha.teacher_id = v_uid;
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    perform private.deny();
  end if;
end;
$$;
revoke all on function public.set_scores_hidden(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_scores_hidden(uuid, uuid, boolean) to authenticated;
