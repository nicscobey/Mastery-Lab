-- =============================================================================
-- Mastery Lab — 20: reference sheets allowed in reviews
--
-- Approved 2026-12-05 (docs/assessments-design.md, phase 1).
--
--   * assignments.reference_sheet_ids: the sheets students may open while
--     practicing this assignment (periodic table, activity series, …). Ids
--     only; the sheets themselves are drawn by the app from a code registry
--     (lib/reference-sheets/registry.ts), which also decides which ids exist.
--     Default: none.
--   * set_assignment_reference_sheets: the owning teacher sets the list on a
--     live assignment, at any time (it isn't locked after the first attempt:
--     a sheet changes what the page offers, not how anything is scored).
--     Stored sorted and without duplicates.
--
-- Students already read their assignments' rows (RLS assignments_select), so
-- no policy or view changes. Opening a sheet is not logged (not yet).
--
-- Unchanged: everything else. Tables 37, RPCs 59 -> 60, RLS helpers 10.
-- =============================================================================

alter table public.assignments
  add column reference_sheet_ids text[] not null default '{}'
    constraint assignments_reference_sheet_ids_check check (
      cardinality(reference_sheet_ids) <= 20
      and array_position(reference_sheet_ids, null) is null
      and (cardinality(reference_sheet_ids) = 0
           or array_to_string(reference_sheet_ids, ',') ~ '^[a-z0-9-]{1,40}(,[a-z0-9-]{1,40})*$')
    );

create function public.set_assignment_reference_sheets(p_assignment_id uuid, p_sheet_ids text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_class uuid;
  v_ids text[];
begin
  select a.class_id into v_class from public.assignments a where a.id = p_assignment_id and a.teacher_id = v_uid;
  if v_class is null then
    perform private.deny();
  end if;
  if p_sheet_ids is null or array_position(p_sheet_ids, null) is not null then
    raise exception 'mastery_lab: reference sheet ids are required (an empty list allows none)' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_sheet_ids) s(id) where s.id !~ '^[a-z0-9-]{1,40}$') then
    raise exception 'mastery_lab: invalid reference sheet id' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct s.id order by s.id), '{}') into v_ids from unnest(p_sheet_ids) s(id);
  if cardinality(v_ids) > 20 then
    raise exception 'mastery_lab: at most 20 reference sheets' using errcode = '22023';
  end if;

  perform 1 from public.classes c where c.id = v_class for share;                                  -- L1 sh
  perform 1 from public.assignments a where a.id = p_assignment_id for no key update;              -- L3 x
  if exists (select 1 from public.assignments a join public.classes c on c.id = a.class_id
             where a.id = p_assignment_id and (a.archived_at is not null or c.archived_at is not null)) then
    raise exception 'mastery_lab: assignment is not live' using errcode = '22023';
  end if;

  update public.assignments a set reference_sheet_ids = v_ids where a.id = p_assignment_id;
  return v_ids;
end;
$$;

revoke all on function public.set_assignment_reference_sheets(uuid, text[]) from public, anon, authenticated, service_role;
grant execute on function public.set_assignment_reference_sheets(uuid, text[]) to authenticated;
