-- =============================================================================
-- STEMwise: new category weights wait for a click (docs/ux-principles.md §5).
--
-- Names, order, adding and removing categories save as before. A changed
-- weight, or turning "Weight the categories" on or off, waits until the
-- teacher uses it, so no class grade moves while they type. Nothing waits to
-- start with, so no grade changes by going live. The database can (and must)
-- go live before the code; the code before this keeps working.
--
--   gradebook_categories.weight_draft   a weight waiting to be used; null = none
--   course_weight_drafts                the switch, waiting; no row = none.
--                                       Not on courses, which students can read.
--   public.save_categories              saves the list; weights that differ wait
--   public.apply_weights, undo_weights  uses them, or forgets them
-- =============================================================================

alter table public.gradebook_categories
  add column weight_draft numeric(5, 2) check (weight_draft between 0 and 100);

create table public.course_weight_drafts (
  course_id   uuid primary key,
  teacher_id  uuid not null,
  weighted    boolean not null,
  constraint course_weight_drafts_course_fk foreign key (course_id, teacher_id)
    references public.courses (id, teacher_id) on delete cascade
);
alter table public.course_weight_drafts enable row level security;
create policy course_weight_drafts_select on public.course_weight_drafts
  for select to authenticated using (teacher_id = (select auth.uid()));
revoke all on public.course_weight_drafts from public, anon, authenticated, service_role;
grant select on public.course_weight_drafts to authenticated;

-- The whole list, in order, as typed: [{"id", "name", "weight"}]. Weights that
-- differ from the ones in use wait. A new category starts at 0, or at
-- "start" (the starting set, or Undo after removing one: it has no items yet,
-- so no grade can change). Everything else is checked by, and saved with,
-- save_gradebook_categories. Returns the list with "weight" (in use) and "draft".
create function public.save_categories(
  p_course_id uuid, p_weighted boolean, p_categories jsonb, p_moves jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.require_role('teacher');
  v_weighted boolean;
  v_list     jsonb;
  v_saved    jsonb;
  v_item     jsonb;
  v_pos      integer;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_weighted is null or p_categories is null or jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) > 20 then
    raise exception 'mastery_lab: invalid categories' using errcode = '22023';
  end if;
  for v_item in select e from jsonb_array_elements(p_categories) as x(e) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'weight') is distinct from 'number'
       or coalesce(jsonb_typeof(v_item -> 'start'), 'number') <> 'number' then
      raise exception 'mastery_lab: invalid categories' using errcode = '22023';
    end if;
    if (v_item ->> 'weight')::numeric not between 0 and 100
       or (v_item ->> 'weight')::numeric <> round((v_item ->> 'weight')::numeric, 2) then
      raise exception 'mastery_lab: a weight is 0 to 100' using errcode = '22023';
    end if;
  end loop;

  -- The list with the weights in use.
  select coalesce(jsonb_agg((x.e - 'start') || jsonb_build_object('weight', coalesce(to_jsonb(g.weight), x.e -> 'start', '0'::jsonb)) order by x.o), '[]'::jsonb)
    into v_list
    from jsonb_array_elements(p_categories) with ordinality as x(e, o)
    left join public.gradebook_categories g on g.course_id = p_course_id and g.id::text = x.e ->> 'id';
  select co.weighted_categories into v_weighted from public.courses co where co.id = p_course_id;
  -- With no categories the switch changes nothing yet, so it doesn't wait.
  if jsonb_array_length(v_list) = 0 then
    v_weighted := p_weighted;
  end if;
  v_saved := public.save_gradebook_categories(p_course_id, v_weighted, v_list, p_moves);

  -- What was typed, where it differs.
  for v_item, v_pos in select e, o from jsonb_array_elements(p_categories) with ordinality as x(e, o) loop
    update public.gradebook_categories g set weight_draft = nullif((v_item ->> 'weight')::numeric, g.weight)
     where g.id = (v_saved -> (v_pos - 1) ->> 'id')::uuid
       and g.weight_draft is distinct from nullif((v_item ->> 'weight')::numeric, g.weight);
  end loop;
  if p_weighted = v_weighted then
    delete from public.course_weight_drafts d where d.course_id = p_course_id;
  else
    insert into public.course_weight_drafts (course_id, teacher_id, weighted) values (p_course_id, v_uid, p_weighted)
    on conflict (course_id) do update set weighted = excluded.weighted;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'weight', g.weight, 'draft', g.weight_draft, 'position', g.position) order by g.position)
      from public.gradebook_categories g where g.course_id = p_course_id), '[]'::jsonb);
end;
$$;

create function public.apply_weights(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  update public.gradebook_categories g set weight = g.weight_draft, weight_draft = null
   where g.course_id = p_course_id and g.weight_draft is not null;
  update public.courses co set weighted_categories = d.weighted
    from public.course_weight_drafts d
   where co.id = p_course_id and d.course_id = co.id;
  delete from public.course_weight_drafts d where d.course_id = p_course_id;
end;
$$;

create function public.undo_weights(p_course_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  perform private.lock_own_course(p_course_id, v_uid);
  update public.gradebook_categories g set weight_draft = null
   where g.course_id = p_course_id and g.weight_draft is not null;
  delete from public.course_weight_drafts d where d.course_id = p_course_id;
end;
$$;

revoke all on function
  public.save_categories(uuid, boolean, jsonb, jsonb), public.apply_weights(uuid), public.undo_weights(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.save_categories(uuid, boolean, jsonb, jsonb), public.apply_weights(uuid), public.undo_weights(uuid)
  to authenticated;
