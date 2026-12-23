-- Canvas groups worth 0% now come over as 0% categories
-- (docs/canvas-grade-setup-design.md). This keeps them out of a class whose own
-- categories aren't weighted, where their points would count.

-- What the review starts with. A class with no categories gets Canvas's. In one
-- that has some, a group joins the category of the same name, and a new one
-- starts at 0%, so the class's own weights still add up. The class's own late
-- policy stays unless the teacher asks for Canvas's. A group worth 0% in Canvas
-- makes no category in a class that doesn't weight its own: it would count there.
create or replace function private.fit_import_grades(p_course_id uuid, p_setup jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_has  boolean := exists (select 1 from public.gradebook_categories g where g.course_id = p_course_id);
  v_flat boolean := v_has and not (select c.weighted_categories from public.courses c where c.id = p_course_id);
  v_cats jsonb;
begin
  if p_setup is null or jsonb_typeof(p_setup) <> 'object' then
    return null;
  end if;
  if jsonb_typeof(p_setup -> 'categories') is distinct from 'array' or jsonb_array_length(p_setup -> 'categories') > 200 then
    raise exception 'mastery_lab: invalid grade setup' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(c.v || jsonb_build_object(
           'existing_id', g.id,
           'weight', case when v_has then to_jsonb(0) else c.v -> 'weight' end,
           'include', (c.v ->> 'include')::boolean
                      and not (v_flat and g.id is null and (p_setup ->> 'weighted')::boolean and (c.v ->> 'weight')::numeric = 0)) order by c.n), '[]'::jsonb)
    into v_cats
    from jsonb_array_elements(p_setup -> 'categories') with ordinality as c(v, n)
    left join lateral (select x.id from public.gradebook_categories x
                        where x.course_id = p_course_id and lower(btrim(x.name)) = lower(btrim(c.v ->> 'canvas')) order by x.position limit 1) g on true;
  return p_setup || jsonb_build_object(
    'categories', v_cats,
    'use_late', coalesce(jsonb_typeof(p_setup -> 'late') = 'object', false)
                and not exists (select 1 from public.course_late_policy lp
                                 where lp.course_id = p_course_id and (lp.applied_at is not null or lp.pending is not null)));
end;
$$;
