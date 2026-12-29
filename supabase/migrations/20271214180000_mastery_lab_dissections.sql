-- =============================================================================
-- The dissection table's labs (docs/labs/dissection-lab.md)
-- =============================================================================
--   1. Five labs can be added and started: the abs, the upper arm, the forearm,
--      the thigh and the lower leg. A later region adds its id to this list.
--   2. A dissection has no hidden value to draw, as for lessons.
--
-- No table changes, and nothing about other labs' attempts or scores.
-- Both functions here build on 20271214170000 (the investigation lab), so that
-- migration comes first.
-- Deploy order: this migration first, then the app.
-- =============================================================================

create or replace function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in (
    'titration', 'unlabeled-jar', 'lesson-mole-ratios', 'lesson-balancing-equations',
    'dissection-abs', 'dissection-arm', 'dissection-forearm', 'dissection-thigh', 'dissection-leg'
  );
$$;

-- As 20271214170000 (the unlabeled jar), except that a dissection has no unknown to draw either.
CREATE OR REPLACE FUNCTION public.start_lab_attempt(p_lab_id text, p_lab_version text, p_mode lab_mode, p_start_new boolean DEFAULT false, p_assignment_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_attempt public.lab_attempts;
  v_class uuid;
  v_draw jsonb;
begin
  if not coalesce(private.lab_is_available(p_lab_id), false) then
    raise exception 'mastery_lab: unknown lab' using errcode = '22023';
  end if;
  if p_mode is null or p_lab_version is null or p_lab_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'mastery_lab: invalid lab attempt' using errcode = '22023';
  end if;

  if p_assignment_id is not null then
    select la.class_id into v_class
      from public.lab_assignments la
      join public.classes c on c.id = la.class_id
      join public.activities act on act.id = la.activity_id
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = v_uid and e.status = 'active'
     where la.id = p_assignment_id
       and la.archived_at is null and c.archived_at is null and act.archived_at is null
       and private.open_to(la.id, v_uid, la.opens_at);
    if v_class is null then
      perform private.deny();
    end if;
    if p_lab_id is distinct from (select la.lab_id from public.lab_assignments la where la.id = p_assignment_id) then
      raise exception 'mastery_lab: that assignment is a different lab' using errcode = '22023';
    end if;
    if private.is_excused('lab', p_assignment_id, v_uid) then
      raise exception 'mastery_lab: your teacher excused you from this, so there''s nothing to hand in' using errcode = '55000';
    end if;
    if p_mode <> 'guided' then
      raise exception 'mastery_lab: an assigned lab is done in guided mode' using errcode = '22023';
    end if;
  end if;

  -- One start at a time per student, lab, mode and assignment (two tabs
  -- pressing Enter together).
  perform pg_advisory_xact_lock(hashtextextended(
    'mastery_lab:lab:' || v_uid::text || ':' || p_lab_id || ':' || p_mode::text
      || ':' || coalesce(p_assignment_id::text, 'free'), 0));

  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.lab_id = p_lab_id and a.mode = p_mode and a.status = 'in_progress'
     and a.assignment_id is not distinct from p_assignment_id
   for update;
  if found and not coalesce(p_start_new, false) then
    return private.lab_attempt_payload(v_attempt.id, true, false);
  end if;
  if found then
    update public.lab_attempts a set status = 'abandoned', ended_at = clock_timestamp() where a.id = v_attempt.id;
  end if;

  insert into public.lab_attempts (student_id, lab_id, lab_version, mode, assignment_id, class_id)
  values (v_uid, p_lab_id, p_lab_version, p_mode, p_assignment_id, v_class)
  returning * into v_attempt;
  if p_lab_id = 'density' then
    v_draw := private.density_draw();
    insert into private.density_secrets (attempt_id, student_id, metal, samples, start_water_ml)
    values (v_attempt.id, v_uid, v_draw ->> 'metal', v_draw -> 'samples', (v_draw ->> 'start_water_ml')::numeric);
  elsif p_lab_id = 'unlabeled-jar' then
    -- One draw at a time: two assignments opened together don't get the same jar.
    perform pg_advisory_xact_lock(hashtextextended('mastery_lab:jar:' || v_uid::text, 0));
    v_draw := private.jar_draw(v_uid);
    insert into private.jar_secrets (attempt_id, student_id, jar, powder_g, base_g)
    values (v_attempt.id, v_uid, v_draw ->> 'jar', (v_draw ->> 'powder_g')::numeric, (v_draw ->> 'base_g')::numeric);
  elsif p_lab_id not like 'lesson-%' and p_lab_id not like 'dissection-%' then
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$function$;
