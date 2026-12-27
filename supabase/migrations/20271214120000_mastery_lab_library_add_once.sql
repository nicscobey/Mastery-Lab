-- Adding from the library puts a lab or lesson in a class once, even when two
-- pages add it in the same moment (docs/library-design.md §4).
--
--   add_library_activity   takes the class's lock, looks for the same lab or
--                          lesson already in the class, and only then adds it,
--                          with add_lab_activity. Null: it's there already, in
--                          any unit or in none, and nothing was added.
--
-- The look comes after the lock, in a statement of its own, so it sees what
-- whoever held the lock before has added. add_lab_activity isn't changed: a
-- teacher who adds the same lab again from Units still can.
--
-- Undo: drop function public.add_library_activity(uuid, uuid, text);

create function public.add_library_activity(p_course_id uuid, p_unit_id uuid, p_lab_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id));
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if exists (select 1 from public.activities a
              where a.course_id = p_course_id and a.kind = 'lab' and a.lab_id = p_lab_id and a.archived_at is null) then
    return null;
  end if;
  return public.add_lab_activity(p_course_id, p_unit_id, p_lab_id);
end;
$$;
revoke all on function public.add_library_activity(uuid, uuid, text) from public, anon;
grant execute on function public.add_library_activity(uuid, uuid, text) to authenticated;
