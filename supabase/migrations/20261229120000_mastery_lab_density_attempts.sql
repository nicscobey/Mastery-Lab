-- =============================================================================
-- Mastery Lab — density lab attempts (docs/review/density-lab.md, "Saving")
--
-- The density lab saves attempts the way titration does (lab_attempts,
-- lab_attempt_events, lab_attempt_scores and the same RPCs). What differs is
-- its secret: the metal.
--
--   * private.density_secrets: the attempt's metal, its three samples (mass
--     and the water each pushes up) and the starting water. Chosen here by
--     start_lab_attempt, never by the browser. In the private schema: no API
--     role can read it at all; only the RPCs below do.
--   * lab_attempt_payload: for a density attempt, `sim` is what a student
--     could see on the bench (the samples' masses and volumes, the starting
--     water) and never the metal; `unknown` (the metal) only once the attempt
--     is handed in, or for a teacher (as titration's unknown).
--   * start_lab_attempt: draws the density secret for a density attempt.
--   * lab_is_available: the density lab can be added to units and started.
--
-- Unchanged: titration's attempts and payload (the same JSON, key for key),
-- every table's read rules, save_lab_progress, hand_in_lab_attempt,
-- record_lab_score and get_lab_attempt.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The secret
-- -----------------------------------------------------------------------------

create table private.density_secrets (
  attempt_id      uuid primary key,
  student_id      uuid not null,
  -- lib/labs/density/constants.ts METALS.
  metal           text not null check (metal in ('aluminum', 'zinc', 'iron', 'copper', 'lead')),
  -- [{mass_g, volume_ml}] × 3: what the balance and the cylinder show.
  samples         jsonb not null check (jsonb_typeof(samples) = 'array' and jsonb_array_length(samples) = 3),
  start_water_ml  numeric(4,1) not null check (start_water_ml between 40 and 50),
  created_at      timestamptz not null default clock_timestamp(),
  constraint density_secrets_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index density_secrets_attempt_student_idx on private.density_secrets (attempt_id, student_id);

-- Written once, with the attempt.
create trigger density_secrets_append_only before update or delete on private.density_secrets
  for each row execute function private.tg_append_only();

-- No policies: nobody reads it through the API (the RPCs are security definer).
alter table private.density_secrets enable row level security;
revoke all on private.density_secrets from public, anon, authenticated, service_role;

-- The draw, as lib/labs/density/randomize.ts: one of five metals; three
-- samples with nominal volumes 15–25 cm³, each pushing up its nominal volume
-- ±0.5 %, massing nominal × density to 0.01 g; starting water 40–50 mL to 0.1.
create function private.density_draw()
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_metals text[] := array['aluminum', 'zinc', 'iron', 'copper', 'lead'];
  v_densities numeric[] := array[2.7, 7.14, 7.87, 8.96, 11.34];
  v_i integer := 1 + floor(random() * 5)::integer;
  v_samples jsonb := '[]'::jsonb;
  v_nominal numeric;
  v_noise numeric;
begin
  for n in 1..3 loop
    v_nominal := 15 + random()::numeric * 10;
    v_noise := (random()::numeric * 2 - 1) * 0.005;
    v_samples := v_samples || jsonb_build_array(jsonb_build_object(
      'mass_g', round(v_nominal * v_densities[v_i], 2),
      'volume_ml', round(v_nominal * (1 + v_noise), 3)));
  end loop;
  return jsonb_build_object(
    'metal', v_metals[v_i],
    'samples', v_samples,
    'start_water_ml', least(50, round(40 + random()::numeric * 10, 1)));
end;
$$;

revoke all on function private.density_draw() from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Which labs can be used: the density lab joins titration
-- -----------------------------------------------------------------------------

create or replace function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in ('titration', 'density');
$$;

-- -----------------------------------------------------------------------------
-- An attempt as JSON: the density lab's sim and unknown
-- -----------------------------------------------------------------------------

-- `p_sim`: what the lab needs to draw the bench. Titration: the unknown's
-- concentration (for the color change). Density: the samples' masses and
-- volumes and the starting water, never the metal. `p_unknown`: the unknown
-- itself (handed in, or a teacher reading it).
create or replace function private.lab_attempt_payload(p_attempt_id uuid, p_sim boolean, p_unknown boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'attempt_id', a.id,
    'student_id', a.student_id,
    'lab_id', a.lab_id,
    'lab_version', a.lab_version,
    'mode', a.mode,
    'status', a.status,
    'started_at', a.started_at,
    'last_saved_at', a.last_saved_at,
    'ended_at', a.ended_at,
    'revision', a.revision,
    'last_event_seq', a.last_event_seq,
    'trials', a.trials,
    'answers', a.answers,
    'resume_state', a.resume_state,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
               'seq', e.seq, 'at', e.client_at, 'received_at', e.received_at, 'type', e.type, 'detail', e.detail)
             order by e.seq)
      from public.lab_attempt_events e where e.attempt_id = a.id), '[]'::jsonb),
    'sim', case when p_sim then
      case when a.lab_id = 'density' then (
        select jsonb_build_object('start_water_ml', d.start_water_ml, 'samples', d.samples)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('c', s.concentration_m) from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'unknown', case when p_unknown then
      case when a.lab_id = 'density' then (
        select jsonb_build_object('metal', d.metal)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('concentration_m', s.concentration_m, 'seed', s.seed)
        from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'score', (
      select jsonb_build_object('scoring_version', sc.scoring_version, 'total', sc.total, 'areas', sc.areas, 'scored_at', sc.scored_at)
      from public.lab_attempt_scores sc where sc.attempt_id = a.id)
  )
  from public.lab_attempts a where a.id = p_attempt_id;
$$;

-- -----------------------------------------------------------------------------
-- Starting an attempt: the secret for its lab
-- -----------------------------------------------------------------------------

-- As 20261213120000 (labs in units), except that a density attempt gets its
-- metal and samples (private.density_secrets) instead of a titration unknown.
create or replace function public.start_lab_attempt(
  p_lab_id text,
  p_lab_version text,
  p_mode public.lab_mode,
  p_start_new boolean default false,
  p_assignment_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
       and la.opens_at <= now();
    if v_class is null then
      perform private.deny();
    end if;
    if p_lab_id is distinct from (select la.lab_id from public.lab_assignments la where la.id = p_assignment_id) then
      raise exception 'mastery_lab: that assignment is a different lab' using errcode = '22023';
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
  else
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$$;
