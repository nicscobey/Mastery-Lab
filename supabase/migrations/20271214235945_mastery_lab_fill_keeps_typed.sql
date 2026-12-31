-- =============================================================================
-- "Fill in empty scores" leaves the scores a teacher typed in Grades alone.
--
-- public.set_score_changes keeps a typed score (score_changes.by_hand) as it is:
-- a fill doesn't replace it, and Undo doesn't take it away or bring it back as
-- filled in. Its answer, for Undo, leaves those students out.
--
-- No stored score changes. Database first: the old app keeps working. Undo: put
-- the function back (its text is this one without the three changes below).
-- =============================================================================

do $do$
declare
  v    text := pg_get_functiondef('public.set_score_changes(uuid, text, jsonb)'::regprocedure);
  pair text[];
begin
  foreach pair slice 1 in array array[
    ['select jsonb_agg(jsonb_build_object(''student_id'', r ->> ''student_id'', ''percent'', s.percent, ''allow_over'', coalesce(s.allow_over, false)))',
     'select coalesce(jsonb_agg(jsonb_build_object(''student_id'', r ->> ''student_id'', ''percent'', s.percent, ''allow_over'', coalesce(s.allow_over, false))), ''[]''::jsonb)'],
    ['s.student_id = (r ->> ''student_id'')::uuid and s.kind = p_kind;',
     's.student_id = (r ->> ''student_id'')::uuid and s.kind = p_kind
   -- A score typed in Grades stays as it is.
   where s.by_hand is not true;'],
    ['where s.activity_id = p_activity_id and s.kind = p_kind and s.student_id = (r ->> ''student_id'')::uuid;',
     'where s.activity_id = p_activity_id and s.kind = p_kind and s.student_id = (r ->> ''student_id'')::uuid and not s.by_hand;'],
    ['where r ->> ''percent'' is not null;',
     'where r ->> ''percent'' is not null
  on conflict (activity_id, student_id, kind) do nothing;']
  ] loop
    if (length(v) - length(replace(v, pair[1], ''))) <> length(pair[1]) then
      raise exception 'mastery_lab: text to change not found once: %', pair[1];
    end if;
    v := replace(v, pair[1], pair[2]);
  end loop;
  execute v;
end;
$do$;
