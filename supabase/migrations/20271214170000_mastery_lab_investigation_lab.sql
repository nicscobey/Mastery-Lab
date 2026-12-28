-- =============================================================================
-- STEMwise: the unlabeled jar, the first investigation lab
--   (docs/labs/investigation-lab.md; docs/review/investigation-lab.md)
--
--   1. The lab can be added to a unit and started.
--   2. private.jar_secrets: which white powder is in an attempt's jar and what
--      the bench weighs. Drawn here by start_lab_attempt. The first jar is
--      always one that only a mass can tell apart; a redo is a new one.
--   3. public.lab_readings: a teacher's reading of the written proof, with its
--      points and a note. The score is stored with it, never before, so a lab
--      handed in and not read is "score pending" in Grades, as any lab without
--      a score already is.
--   4. save_lab_reading: the one way to write either. The score is worked out
--      and signed by the app's server, as for every lab; a teacher may change
--      their reading later, and two teachers can't write over each other.
--   5. proofs_to_read, and work_to_grade: the labs waiting to be read.
--   6. lab_gradebook_cells and my_lab_assignments: a score that's been read
--      keeps counting while a redo waits to be read.
--
-- Nothing the live app reads changes shape: until a class has this lab, every
-- function here answers as it did.
-- Deploy order: this migration first, then the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Which labs can be used, and which a teacher reads
-- -----------------------------------------------------------------------------

create or replace function private.lab_is_available(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in ('titration', 'unlabeled-jar', 'lesson-mole-ratios', 'lesson-balancing-equations');
$$;

-- Labs whose score waits for a teacher's reading (lib/labs/registry.ts `read`).
create function private.lab_is_read(p_lab_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_lab_id in ('unlabeled-jar');
$$;
revoke all on function private.lab_is_read(text) from public, anon, authenticated, service_role;
-- The Grades views below run as the person looking.
grant execute on function private.lab_is_read(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 2. What's in the jar
-- -----------------------------------------------------------------------------

create table private.jar_secrets (
  attempt_id  uuid primary key,
  student_id  uuid not null,
  -- lib/labs/investigation/constants.ts SUBSTANCES, POWDER_G and BASE_G.
  jar         text not null check (jar in ('NaCl', 'Na2CO3', 'NaHCO3', 'CaCO3', 'MgSO4', 'sugar')),
  powder_g    numeric(4,2) not null check (powder_g > 0),
  base_g      numeric(6,2) not null check (base_g > 0),
  created_at  timestamptz not null default clock_timestamp(),
  constraint jar_secrets_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index jar_secrets_attempt_student_idx on private.jar_secrets (attempt_id, student_id);
create index jar_secrets_student_idx on private.jar_secrets (student_id);

create trigger jar_secrets_append_only before update or delete on private.jar_secrets
  for each row execute function private.tg_append_only();

-- No policies: nobody reads it through the API (the RPCs are security definer).
alter table private.jar_secrets enable row level security;
revoke all on private.jar_secrets from public, anon, authenticated, service_role;

-- The draw, as lib/labs/investigation/saved.ts drawJar. First: sodium
-- carbonate or sodium hydrogen carbonate, which need the mass of the gas. Then
-- a jar this student hasn't had, while there is one (an attempt they left
-- counts: they may have worked it out).
create function private.jar_draw(p_student_id uuid)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_all  text[] := array['NaCl', 'Na2CO3', 'NaHCO3', 'CaCO3', 'MgSO4', 'sugar'];
  v_seen text[] := array(select j.jar from private.jar_secrets j where j.student_id = p_student_id);
  v_from text[];
begin
  if cardinality(v_seen) = 0 then
    v_from := array['Na2CO3', 'NaHCO3'];
  else
    v_from := array(select x from unnest(v_all) x where x <> all (v_seen));
    if cardinality(v_from) = 0 then
      v_from := v_all;
    end if;
  end if;
  return jsonb_build_object(
    'jar', v_from[1 + floor(random() * cardinality(v_from))::integer],
    'powder_g', (array[2, 2.4, 2.5, 3])[1 + floor(random() * 4)::integer],
    'base_g', (array[148.37, 151.62, 146.85, 153.14])[1 + floor(random() * 4)::integer]);
end;
$$;
revoke all on function private.jar_draw(uuid) from public, anon, authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 3. The teacher's reading
-- -----------------------------------------------------------------------------

create table public.lab_readings (
  attempt_id  uuid primary key,
  student_id  uuid not null,
  -- Out of 2, in halves (lib/labs/investigation/scoring.ts PROOF_CHOICES).
  points      numeric(3,2) not null check (points between 0 and 2 and points * 2 = trunc(points * 2)),
  note        text not null default '' check (length(note) <= 1000),
  read_by     uuid not null references public.profiles (id) on delete restrict,
  read_at     timestamptz not null default clock_timestamp(),
  -- 1, 2, ...: what a teacher's page last knew, so a colleague's reading isn't written over.
  version     integer not null default 1 check (version >= 1),
  constraint lab_readings_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index lab_readings_attempt_student_idx on public.lab_readings (attempt_id, student_id);
create index lab_readings_read_by_idx on public.lab_readings (read_by);

-- A reading, and the score stored with it, can change, by save_lab_reading
-- only; whose they are can't. Anything else is written once, as it was.
create function private.tg_lab_reading_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('mastery_lab.lab_reading', true), '') = old.attempt_id::text
     and new.attempt_id = old.attempt_id and new.student_id = old.student_id then
    return new;
  end if;
  raise exception 'mastery_lab: %.% is append-only (% rejected)', tg_table_schema, tg_table_name, tg_op
    using errcode = '55000';
end;
$$;
revoke all on function private.tg_lab_reading_change() from public, anon, authenticated, service_role;

create trigger lab_readings_change before update or delete on public.lab_readings
  for each row execute function private.tg_lab_reading_change();
drop trigger lab_attempt_scores_append_only on public.lab_attempt_scores;
create trigger lab_attempt_scores_append_only before update or delete on public.lab_attempt_scores
  for each row execute function private.tg_lab_reading_change();

alter table public.lab_readings enable row level security;

create policy lab_readings_select on public.lab_readings
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id) or private.is_lab_attempt_teacher(attempt_id));
create policy leave_out_test_student on public.lab_readings
  as restrictive for select to authenticated
  using (student_id is null or student_id <> all ((select private.left_out_students())::uuid[]));

revoke all on public.lab_readings from public, anon, authenticated, service_role;
grant select on public.lab_readings to authenticated;

-- p_score_text is the whole score as the app's server worked it out, signed
-- as in record_lab_score, with the reading in it: the points and the note
-- stored are the ones that were signed. p_version: the reading the teacher's
-- page last knew (0: none).
create function public.save_lab_reading(p_attempt_id uuid, p_version integer, p_scoring_version text, p_score_text text, p_key_id integer, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.act_teacher('grade', jsonb_build_array(p_attempt_id));
  v_attempt public.lab_attempts;
  v_now     public.lab_readings;
  v_secret  bytea;
  v_score   jsonb;
  v_points  numeric;
  v_note    text;
begin
  select lt.* into v_attempt from public.lab_attempts lt
    join public.lab_assignments la on la.id = lt.assignment_id and la.teacher_id = v_uid
   where lt.id = p_attempt_id
   for update of lt;
  if not found then
    perform private.deny();
  end if;
  if not private.lab_is_read(v_attempt.lab_id) or v_attempt.status <> 'handed_in' then
    raise exception 'mastery_lab: only a handed-in lab with a written proof is read' using errcode = '55000';
  end if;
  if private.class_closed(v_attempt.class_id) then
    raise exception 'mastery_lab: this class is closed' using errcode = '55000';
  end if;

  select k.secret into v_secret from private.lab_signing_keys k where k.id = p_key_id and k.retired_at is null;
  if v_secret is null
     or p_version is null or p_scoring_version is null or p_score_text is null or p_signature is null
     or p_signature is distinct from encode(extensions.hmac(
          convert_to(p_attempt_id::text || ':' || p_scoring_version || ':' || p_score_text, 'UTF8'),
          v_secret, 'sha256'), 'hex') then
    raise exception 'mastery_lab: invalid score signature' using errcode = '42501';
  end if;
  v_score := p_score_text::jsonb;
  v_points := (v_score -> 'reading' ->> 'points')::numeric;
  v_note := coalesce(v_score -> 'reading' ->> 'note', '');
  if v_points is null then
    raise exception 'mastery_lab: the reading needs its points' using errcode = '22023';
  end if;

  select r.* into v_now from public.lab_readings r where r.attempt_id = p_attempt_id;
  -- The same reading again: its reply was lost, or a colleague gave the same.
  if v_now.points = v_points and v_now.note = v_note then
    return private.lab_attempt_payload(p_attempt_id, false, true);
  end if;
  if coalesce(v_now.version, 0) <> p_version then
    raise exception 'mastery_lab: someone else read this since your page opened; reload the page' using errcode = '40001';
  end if;

  perform set_config('mastery_lab.lab_reading', p_attempt_id::text, true);
  insert into public.lab_readings as r (attempt_id, student_id, points, note, read_by)
  values (p_attempt_id, v_attempt.student_id, v_points, v_note, (select auth.uid()))
  on conflict (attempt_id) do update
     set points = excluded.points, note = excluded.note, read_by = excluded.read_by, read_at = clock_timestamp(), version = r.version + 1;
  insert into public.lab_attempt_scores (attempt_id, student_id, scoring_version, total, areas, key_id)
  values (p_attempt_id, v_attempt.student_id, p_scoring_version, (v_score ->> 'total')::numeric, v_score -> 'areas', p_key_id)
  -- scored_at stays: a change isn't a new score in the grade's history.
  on conflict (attempt_id) do update
     set scoring_version = excluded.scoring_version, total = excluded.total, areas = excluded.areas, key_id = excluded.key_id;
  perform set_config('mastery_lab.lab_reading', '', true);
  return private.lab_attempt_payload(p_attempt_id, false, true);
end;
$$;
revoke all on function public.save_lab_reading(uuid, integer, text, text, integer, text) from public, anon, authenticated, service_role;
grant execute on function public.save_lab_reading(uuid, integer, text, text, integer, text) to authenticated;


-- -----------------------------------------------------------------------------
-- 4. An attempt with its jar and its reading; starting one; no score unread
-- -----------------------------------------------------------------------------

-- As before, with this lab's two branches. Its bench needs to know what's in
-- the jar, as titration's needs the unknown for its color.
CREATE OR REPLACE FUNCTION private.lab_attempt_payload(p_attempt_id uuid, p_sim boolean, p_unknown boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      case when a.lab_id = 'unlabeled-jar' then (
        select jsonb_build_object('jar', j.jar, 'powder_g', j.powder_g, 'base_g', j.base_g)
        from private.jar_secrets j where j.attempt_id = a.id)
      when a.lab_id = 'density' then (
        select jsonb_build_object('start_water_ml', d.start_water_ml, 'samples', d.samples)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('c', s.concentration_m) from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'unknown', case when p_unknown then
      case when a.lab_id = 'unlabeled-jar' then (
        select jsonb_build_object('jar', j.jar, 'powder_g', j.powder_g, 'base_g', j.base_g)
        from private.jar_secrets j where j.attempt_id = a.id)
      when a.lab_id = 'density' then (
        select jsonb_build_object('metal', d.metal)
        from private.density_secrets d where d.attempt_id = a.id)
      else (
        select jsonb_build_object('concentration_m', s.concentration_m, 'seed', s.seed)
        from public.lab_attempt_secrets s where s.attempt_id = a.id)
      end end,
    'score', (
      select jsonb_build_object('scoring_version', sc.scoring_version, 'total', sc.total, 'areas', sc.areas, 'scored_at', sc.scored_at)
      from public.lab_attempt_scores sc where sc.attempt_id = a.id)
  ) || case when a.lab_id like 'lesson-%' then jsonb_build_object('lesson', jsonb_build_object(
    'draw', (
      select count(*) from public.lab_attempts b
       where b.student_id = a.student_id and b.lab_id = a.lab_id and (b.started_at, b.id) < (a.started_at, a.id)),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('number', l.number, 'question', l.question, 'answer', l.answer, 'at', l.answered_at) order by l.number)
        from public.lesson_answers l where l.attempt_id = a.id), '[]'::jsonb)
  )) else '{}'::jsonb end
  || case when private.lab_is_read(a.lab_id) then jsonb_build_object('reading', (
    select jsonb_build_object('points', r.points, 'note', r.note, 'read_at', r.read_at, 'version', r.version)
      from public.lab_readings r where r.attempt_id = a.id)) else '{}'::jsonb end
  from public.lab_attempts a where a.id = p_attempt_id;
$function$;

-- As before, with the jar drawn.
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
  elsif p_lab_id not like 'lesson-%' then
    insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
    values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  end if;
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$function$;

-- As before, but not for a lab a teacher reads: save_lab_reading stores its score.
CREATE OR REPLACE FUNCTION public.record_lab_score(p_attempt_id uuid, p_scoring_version text, p_score_text text, p_key_id integer, p_signature text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
  v_secret bytea;
  v_score jsonb;
begin
  select * into v_attempt from public.lab_attempts a
   where a.id = p_attempt_id
   for update;
  if not found or (v_attempt.student_id <> v_uid and not private.teaches_student(v_attempt.student_id)) then
    perform private.deny();
  end if;
  if v_attempt.mode <> 'guided' or v_attempt.status <> 'handed_in' then
    raise exception 'mastery_lab: only a handed-in guided lab attempt is scored' using errcode = '55000';
  end if;
  if private.lab_is_read(v_attempt.lab_id) then
    raise exception 'mastery_lab: a teacher reads this lab before it has a score' using errcode = '55000';
  end if;
  if exists (select 1 from public.lab_attempt_scores sc where sc.attempt_id = p_attempt_id) then
    return private.lab_attempt_payload(p_attempt_id, false, true) -> 'score';
  end if;

  select k.secret into v_secret from private.lab_signing_keys k where k.id = p_key_id and k.retired_at is null;
  if v_secret is null
     or p_scoring_version is null or p_score_text is null or p_signature is null
     or p_signature is distinct from encode(extensions.hmac(
          convert_to(p_attempt_id::text || ':' || p_scoring_version || ':' || p_score_text, 'UTF8'),
          v_secret, 'sha256'), 'hex') then
    raise exception 'mastery_lab: invalid score signature' using errcode = '42501';
  end if;

  v_score := p_score_text::jsonb;
  insert into public.lab_attempt_scores (attempt_id, student_id, scoring_version, total, areas, key_id)
  values (p_attempt_id, v_attempt.student_id, p_scoring_version, (v_score ->> 'total')::numeric, v_score -> 'areas', p_key_id);
  return private.lab_attempt_payload(p_attempt_id, false, true) -> 'score';
end;
$function$;


-- -----------------------------------------------------------------------------
-- 5. Needs grading
-- -----------------------------------------------------------------------------

-- The proofs waiting for this teacher, in every class they teach or share:
-- one row for each attempt. Kept in one place, so the count and the pages
-- where they're read always agree.
create function private.proofs_waiting(p_uid uuid)
returns table (attempt_id uuid, student_id uuid, class_id uuid, activity_id uuid, lab_id text, late boolean, again boolean, handed_in_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select lt.id, lt.student_id, la.class_id, la.activity_id, la.lab_id,
         la.graded and lt.ended_at > d.due_at,
         exists (select 1 from public.lab_attempts o join public.lab_readings r on r.attempt_id = o.id
                  where o.assignment_id = lt.assignment_id and o.student_id = lt.student_id and o.started_at < lt.started_at),
         lt.ended_at
    from public.lab_assignments la
    join public.classes c on c.id = la.class_id and c.archived_at is null
    join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                          and co.school_year = private.current_school_year()
    join public.activities act on act.id = la.activity_id and act.archived_at is null
    join public.lab_attempts lt on lt.assignment_id = la.id and lt.status = 'handed_in'
    join public.class_enrollments e on e.class_id = la.class_id and e.student_id = lt.student_id and e.status = 'active'
    left join public.lab_student_deadlines sd on sd.lab_assignment_id = la.id and sd.student_id = lt.student_id
    cross join lateral (select greatest(la.due_at, coalesce(sd.due_at, la.due_at)) as due_at) d
   where private.lab_is_read(la.lab_id)
     and (la.teacher_id = p_uid and not coalesce(la.class_id = any (private.given_away_class_ids()), false) or la.class_id = any (private.shared_class_ids()))
     and la.archived_at is null
     -- Graded on completion: handing it in is the grade, so nothing waits.
     and not la.completion
     and not exists (select 1 from public.lab_readings r where r.attempt_id = lt.id)
     and private.is_given(la.id, lt.student_id)
     and not exists (select 1 from public.excused_work ew where la.graded and ew.activity_id = act.id and ew.student_id = lt.student_id)
     and not exists (select 1 from public.test_students ts where ts.student_id = lt.student_id)
     -- In the period while the work was open, as in lab_gradebook_cells.
     and exists (
       select 1 from public.class_enrollment_events ev
        where ev.class_id = la.class_id and ev.student_id = lt.student_id
          and ev.event in ('joined', 'restored')
          and ev.occurred_at <= coalesce(case when la.graded then d.due_at end, 'infinity'::timestamptz)
          and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                         where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                           and rm.event = 'removed' and rm.id > ev.id
                         order by rm.id limit 1), 'infinity'::timestamptz) >= la.opens_at);
$$;
revoke all on function private.proofs_waiting(uuid) from public, anon, authenticated, service_role;

-- One lab's, the one waiting longest first: "Read the proofs" and "Save and
-- next" (app/(app)/classes/[id]/labs/[activityId]/proofs).
create function public.proofs_to_read(p_activity_id uuid)
returns table (attempt_id uuid, class_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select w.attempt_id, w.class_id from private.proofs_waiting(v_uid) w
     where w.activity_id = p_activity_id order by w.handed_in_at, w.attempt_id;
end;
$$;
revoke all on function public.proofs_to_read(uuid) from public, anon, authenticated, service_role;
grant execute on function public.proofs_to_read(uuid) to authenticated;

-- As before, with labs waiting to be read.
CREATE OR REPLACE FUNCTION public.work_to_grade()
 RETURNS TABLE(course_id uuid, class_id uuid, period text, course_name text, hand_in_id uuid, assessment_id uuid, activity_id uuid, title text, waiting integer, late integer, again integer, oldest_at timestamp with time zone, handed_in_at timestamp with time zone[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
begin
  return query
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, h.id, null::uuid, act.id, h.title,
           count(distinct coalesce(v.source_version_id, v.id))::int,
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where v.late))::int,
           -- Graded before, then handed in again.
           (count(distinct coalesce(v.source_version_id, v.id)) filter (where exists (
              select 1 from public.hand_in_versions o
                join public.hand_in_grades g on g.version_id = o.id and (g.total is not null or g.graded_at is not null)
               where o.assignment_id = v.assignment_id and o.student_id = v.student_id and o.version < v.version)))::int,
           min(v.handed_in_at),
           array_agg(distinct v.handed_in_at order by v.handed_in_at desc)
      from public.hand_in_assignments ha
      join public.classes c on c.id = ha.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                            and co.school_year = private.current_school_year()
      join public.hand_ins h on h.id = ha.hand_in_id and h.archived_at is null
      join public.activities act on act.hand_in_id = h.id
      join public.hand_in_versions v on v.assignment_id = ha.id
      join public.class_enrollments e on e.class_id = ha.class_id and e.student_id = v.student_id and e.status = 'active'
     where (ha.teacher_id = v_uid and not coalesce(ha.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or ha.class_id = any (private.shared_class_ids()))
       and ha.archived_at is null
       -- The newest version, not graded yet, or to grade again with a new rubric.
       and not exists (select 1 from public.hand_in_versions n
                        where n.assignment_id = v.assignment_id and n.student_id = v.student_id and n.version > v.version)
       and not exists (select 1 from public.hand_in_grades g where g.version_id = v.id and (g.total is not null or g.graded_at is not null) and g.regrade is null)
       and private.is_given(ha.id, v.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = v.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = v.student_id)
       -- In the period while the work was open, as in hand_in_gradebook_cells (the grader lists the same students).
       and exists (
         select 1 from public.class_enrollment_events ev
          where ev.class_id = ha.class_id and ev.student_id = v.student_id
            and ev.event in ('joined', 'restored')
            and ev.occurred_at <= coalesce(private.hand_in_due_at(ha.id, v.student_id), 'infinity'::timestamptz)
            and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                           where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                             and rm.event = 'removed' and rm.id > ev.id
                           order by rm.id limit 1), 'infinity'::timestamptz) >= ha.opens_at)
     group by co.id, c.id, h.id, act.id
    union all
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, t.id, act.id, t.title,
           count(distinct at.student_id)::int, 0, 0, min(at.submitted_at),
           array_agg(at.submitted_at order by at.submitted_at desc)
      from public.assessment_attempt_scores sc
      join public.assessment_attempts at on at.id = sc.attempt_id and (at.teacher_id = v_uid and not coalesce(at.class_id = any ((select private.given_away_class_ids())::uuid[]), false) or at.class_id = any (private.shared_class_ids()))
      join public.assessment_assignments aa on aa.id = at.assignment_id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null
      join public.activities act on act.assessment_id = t.id
      join public.classes c on c.id = aa.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id and co.archived_at is null and co.closed_at is null
                            and co.school_year = private.current_school_year()
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active'
     where sc.to_grade > 0
       and private.attempt_to_grade(at.id)
       and private.is_given(aa.id, at.student_id)
       and not exists (select 1 from public.excused_work ew where ew.activity_id = act.id and ew.student_id = at.student_id)
       and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
     group by co.id, c.id, t.id, act.id
    union all
    -- A lab whose proof a teacher reads: neither a hand-in nor an assessment.
    select co.id, c.id, coalesce(nullif(btrim(c.section), ''), c.name), co.name, null::uuid, null::uuid, w.activity_id,
           -- Its id: the app knows its name (lib/labs/registry.ts).
           w.lab_id,
           count(distinct w.student_id)::int,
           (count(distinct w.student_id) filter (where w.late))::int,
           -- Read before, then handed in again.
           (count(distinct w.student_id) filter (where w.again))::int,
           min(w.handed_in_at),
           array_agg(w.handed_in_at order by w.handed_in_at desc)
      from private.proofs_waiting(v_uid) w
      join public.classes c on c.id = w.class_id
      join public.courses co on co.id = c.course_id
     group by co.id, c.id, w.lab_id, w.activity_id
     order by 12, 2, 5, 6;
end;
$function$;


-- -----------------------------------------------------------------------------
-- 6. A redo waiting to be read doesn't take a read score out of the grade
-- -----------------------------------------------------------------------------

-- As before, but for a lab a teacher reads, a handed-in attempt with no score
-- is pending only while there's no score to count: a redo can wait for days
-- (any other lab's score is stored within seconds). It still waits in Needs
-- grading, and the better score counts once it's read.
create or replace view public.lab_gradebook_cells with (security_invoker=true) as
 WITH cells AS (
         SELECT la.id AS lab_assignment_id,
            la.teacher_id,
            c.course_id,
            la.class_id,
            la.activity_id,
            la.lab_id,
            act.unit_id,
            act."position" AS activity_position,
            la.graded,
            la.completion,
            la.opens_at,
            la.due_at AS class_due_at,
            ((la.archived_at IS NULL) AND (act.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
                CASE
                    WHEN la.graded THEN GREATEST(la.due_at, COALESCE(sd.due_at, la.due_at))
                    ELSE NULL::timestamp with time zone
                END AS effective_due_at,
                CASE
                    WHEN la.graded THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            (la.graded AND (ew.student_id IS NOT NULL)) AS is_excused
           FROM ((((((public.lab_assignments la
             JOIN public.classes c ON ((c.id = la.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.activities act ON ((act.id = la.activity_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = la.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = la.activity_id) AND (ew.student_id = ce.student_id))))
             LEFT JOIN public.lab_student_deadlines sd ON (((sd.lab_assignment_id = la.id) AND (sd.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND private.is_given(la.id, ce.student_id) AND (la.teacher_id = ( SELECT auth.uid() AS uid)))
        ), scored AS (
         SELECT cells.lab_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.lab_id,
            cells.unit_id,
            cells.activity_position,
            cells.graded,
            cells.completion,
            cells.opens_at,
            cells.class_due_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_due_at,
            cells.policy,
            cells.is_excused,
            st.attempts,
            st.handed_in,
            st.in_progress,
            st.best_pct,
            st.best_pct_before_due,
            st.last_activity_at,
            st.pending_by_due,
            st.pending_after_due,
            st.handed_in_by_due,
            st.last_handed_in_at,
            st.first_late_at,
            rp.report_attempt_id,
            w.waived,
            lb.late_adj,
            lb.late_raw
           FROM ((((cells
             CROSS JOIN LATERAL ( SELECT
                        CASE
                            WHEN (cells.policy IS NOT NULL) THEN private.late_waived('lab'::text, cells.lab_assignment_id, cells.student_id)
                            ELSE false
                        END AS waived) w)
             LEFT JOIN LATERAL ( SELECT (count(*))::integer AS attempts,
                    (count(*) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)))::integer AS handed_in,
                    COALESCE(bool_or((lt.status = 'in_progress'::public.lab_attempt_status)), false) AS in_progress,
                    max(s.total) AS best_pct,
                    max(s.total) FILTER (WHERE ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) AS best_pct_before_due,
                    max(lt.last_saved_at) AS last_activity_at,
                    CASE
                        WHEN (private.lab_is_read(cells.lab_id) AND (max(s.total) FILTER (WHERE ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) IS NOT NULL)) THEN 0
                        ELSE (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at)))))::integer
                    END AS pending_by_due,
                    CASE
                        WHEN (private.lab_is_read(cells.lab_id) AND (max(s.total) IS NOT NULL)) THEN 0
                        ELSE (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND (lt.ended_at > cells.effective_due_at))))::integer
                    END AS pending_after_due,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at)))))::integer AS handed_in_by_due,
                    max(lt.ended_at) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)) AS last_handed_in_at,
                    min(lt.ended_at) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > cells.effective_due_at))) AS first_late_at
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id))) st ON (true))
             LEFT JOIN LATERAL ( SELECT private.late_score(cells.policy, s.total,
                        CASE
                            WHEN w.waived THEN (0)::numeric
                            ELSE private.late_points(cells.policy, cells.effective_due_at, lt.ended_at)
                        END) AS late_adj,
                    s.total AS late_raw
                   FROM (public.lab_attempts lt
                     JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((cells.policy IS NOT NULL) AND (lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id) AND (lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > cells.effective_due_at))
                  ORDER BY (private.late_score(cells.policy, s.total,
                        CASE
                            WHEN w.waived THEN (0)::numeric
                            ELSE private.late_points(cells.policy, cells.effective_due_at, lt.ended_at)
                        END)) DESC, s.total DESC
                 LIMIT 1) lb ON (true))
             LEFT JOIN LATERAL ( SELECT lt.id AS report_attempt_id
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = cells.lab_assignment_id) AND (lt.student_id = cells.student_id))
                  ORDER BY ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) DESC, ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND (st.best_pct_before_due IS NULL)) DESC, ((s.total IS NOT NULL) AND ((cells.effective_due_at IS NULL) OR (lt.ended_at <= cells.effective_due_at))) DESC, s.total DESC NULLS LAST, lt.started_at DESC
                 LIMIT 1) rp ON (true))
        ), timed AS (
         SELECT scored.lab_assignment_id,
            scored.teacher_id,
            scored.course_id,
            scored.class_id,
            scored.activity_id,
            scored.lab_id,
            scored.unit_id,
            scored.activity_position,
            scored.graded,
            scored.completion,
            scored.opens_at,
            scored.class_due_at,
            scored.live,
            scored.student_id,
            scored.enrollment_status,
            scored.effective_due_at,
            scored.policy,
            scored.is_excused,
            scored.attempts,
            scored.handed_in,
            scored.in_progress,
            scored.best_pct,
            scored.best_pct_before_due,
            scored.last_activity_at,
            scored.pending_by_due,
            scored.pending_after_due,
            scored.handed_in_by_due,
            scored.last_handed_in_at,
            scored.first_late_at,
            scored.report_attempt_id,
            scored.waived,
            scored.late_adj,
            scored.late_raw,
            (scored.graded AND (now() > scored.effective_due_at)) AS past_due,
            ((NOT scored.completion) AND ((scored.pending_by_due > 0) OR (scored.graded AND (now() > scored.effective_due_at) AND (scored.best_pct_before_due IS NULL) AND (scored.pending_after_due > 0)))) AS waiting
           FROM scored
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = scored.class_id) AND (ev.student_id = scored.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= COALESCE(scored.effective_due_at, 'infinity'::timestamp with time zone)) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= scored.opens_at))))
        ), graded_cells AS (
         SELECT timed.lab_assignment_id,
            timed.teacher_id,
            timed.course_id,
            timed.class_id,
            timed.activity_id,
            timed.lab_id,
            timed.unit_id,
            timed.activity_position,
            timed.graded,
            timed.completion,
            timed.opens_at,
            timed.class_due_at,
            timed.live,
            timed.student_id,
            timed.enrollment_status,
            timed.effective_due_at,
            timed.policy,
            timed.is_excused,
            timed.attempts,
            timed.handed_in,
            timed.in_progress,
            timed.best_pct,
            timed.best_pct_before_due,
            timed.last_activity_at,
            timed.pending_by_due,
            timed.pending_after_due,
            timed.handed_in_by_due,
            timed.last_handed_in_at,
            timed.first_late_at,
            timed.report_attempt_id,
            timed.waived,
            timed.late_adj,
            timed.late_raw,
            timed.past_due,
            timed.waiting,
                CASE
                    WHEN ((timed.policy IS NULL) OR (NOT timed.past_due) OR timed.waiting) THEN NULL::numeric
                    WHEN timed.completion THEN
                    CASE
                        WHEN (timed.handed_in_by_due > 0) THEN (100)::numeric
                        WHEN (timed.handed_in > 0) THEN private.late_score(timed.policy, (100)::numeric,
                        CASE
                            WHEN timed.waived THEN (0)::numeric
                            ELSE private.late_points(timed.policy, timed.effective_due_at, timed.first_late_at)
                        END)
                        ELSE private.missing_grade(timed.policy)
                    END
                    WHEN ((timed.best_pct_before_due IS NULL) AND (timed.late_adj IS NULL)) THEN private.missing_grade(timed.policy)
                    ELSE GREATEST(timed.best_pct_before_due, timed.late_adj)
                END AS policy_grade
           FROM timed
        )
 SELECT lab_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    lab_id,
    unit_id,
    activity_position,
    graded,
    opens_at,
    class_due_at,
    effective_due_at,
    live,
    student_id,
    enrollment_status,
    attempts,
    handed_in,
    in_progress,
    best_pct,
    best_pct_before_due,
    last_activity_at,
    report_attempt_id,
    past_due,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'complete'::text
                WHEN (past_due AND (handed_in > 0)) THEN 'late'::text
                WHEN past_due THEN 'missing'::text
                WHEN in_progress THEN 'in_progress'::text
                ELSE 'not_started'::text
            END
            WHEN (pending_by_due > 0) THEN 'score_pending'::text
            WHEN waiting THEN 'late_score_pending'::text
            WHEN (past_due AND (best_pct_before_due IS NULL) AND (best_pct IS NOT NULL)) THEN 'late'::text
            WHEN (past_due AND (best_pct_before_due IS NULL)) THEN 'missing'::text
            WHEN past_due THEN 'graded'::text
            WHEN (best_pct IS NOT NULL) THEN 'handed_in'::text
            WHEN in_progress THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN is_excused THEN NULL::numeric
            WHEN (policy_grade IS NOT NULL) THEN policy_grade
            WHEN completion THEN (
            CASE
                WHEN past_due THEN
                CASE
                    WHEN (handed_in_by_due > 0) THEN 100
                    ELSE 0
                END
                ELSE NULL::integer
            END)::numeric
            WHEN (past_due AND (NOT waiting)) THEN COALESCE(best_pct_before_due, (0)::numeric)
            ELSE NULL::numeric
        END AS grade_pct,
        CASE
            WHEN is_excused THEN false
            WHEN completion THEN COALESCE((past_due AND (handed_in_by_due = 0) AND (handed_in > 0)), false)
            ELSE COALESCE((past_due AND (NOT waiting) AND (best_pct IS NOT NULL) AND ((best_pct_before_due IS NULL) OR (best_pct > best_pct_before_due))), false)
        END AS late,
        CASE
            WHEN ((NOT is_excused) AND (NOT completion) AND past_due AND (NOT waiting) AND (best_pct IS NOT NULL) AND ((best_pct_before_due IS NULL) OR (best_pct > best_pct_before_due))) THEN best_pct
            ELSE NULL::numeric
        END AS late_pct,
    completion,
    last_handed_in_at,
        CASE
            WHEN (is_excused OR (policy_grade IS NULL)) THEN (0)::numeric
            WHEN (completion AND (handed_in_by_due = 0) AND (handed_in > 0)) THEN ((100)::numeric - policy_grade)
            WHEN ((NOT completion) AND (late_adj IS NOT NULL) AND (late_adj > COALESCE(best_pct_before_due, ('-1'::integer)::numeric))) THEN (late_raw - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    waived AS late_waived,
        CASE
            WHEN (is_excused OR (NOT COALESCE(past_due, false))) THEN 'none'::text
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'none'::text
                WHEN (handed_in > 0) THEN 'late'::text
                ELSE 'missing'::text
            END
            WHEN (best_pct_before_due IS NOT NULL) THEN
            CASE
                WHEN (best_pct > best_pct_before_due) THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN (handed_in > 0) THEN 'late'::text
            ELSE 'missing'::text
        END AS late_policy_status,
    is_excused AS excused,
    false AS locked,
    (policy IS NOT NULL) AS policy_on
   FROM graded_cells;

create or replace view public.my_lab_assignments with (security_invoker=true) as
 WITH mine AS (
         SELECT la.id AS lab_assignment_id,
            la.class_id,
            c.course_id,
            la.activity_id,
            act.unit_id,
            act."position" AS activity_position,
            la.lab_id,
            la.graded,
            la.completion,
            private.opens_for(la.id, ce.student_id, la.opens_at) AS opens_at,
            la.due_at AS class_due_at,
                CASE
                    WHEN la.graded THEN GREATEST(la.due_at, COALESCE(sd.due_at, la.due_at))
                    ELSE la.due_at
                END AS effective_due_at,
                CASE
                    WHEN la.graded THEN private.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            private.late_waived('lab'::text, la.id, ce.student_id) AS waived,
            (la.graded AND (EXISTS ( SELECT 1
                   FROM public.excused_work ew
                  WHERE ((ew.activity_id = la.activity_id) AND (ew.student_id = ce.student_id))))) AS excused
           FROM ((((public.lab_assignments la
             JOIN public.classes c ON ((c.id = la.class_id)))
             JOIN public.activities act ON ((act.id = la.activity_id)))
             JOIN public.class_enrollments ce ON (((ce.class_id = la.class_id) AND (ce.student_id = ( SELECT auth.uid() AS uid)) AND (ce.status = 'active'::public.enrollment_status))))
             LEFT JOIN public.lab_student_deadlines sd ON (((sd.lab_assignment_id = la.id) AND (sd.student_id = ce.student_id))))
          WHERE ((la.archived_at IS NULL) AND (act.archived_at IS NULL) AND (c.archived_at IS NULL) AND private.open_to(la.id, ce.student_id, la.opens_at))
        ), with_work AS (
         SELECT mine.lab_assignment_id,
            mine.class_id,
            mine.course_id,
            mine.activity_id,
            mine.unit_id,
            mine.activity_position,
            mine.lab_id,
            mine.graded,
            mine.completion,
            mine.opens_at,
            mine.class_due_at,
            mine.effective_due_at,
            mine.policy,
            mine.waived,
            mine.excused,
            ip.in_progress_attempt_id,
            ip.trials_done,
            st.best_pct,
            st.best_pct_before_due,
            st.last_activity_at,
            st.pending_by_due,
            st.pending_after_due,
            st.handed_in,
            st.handed_in_by_due,
            st.first_late_at,
            lb.late_adj,
            lb.late_raw
           FROM (((mine
             LEFT JOIN LATERAL ( SELECT lt.id AS in_progress_attempt_id,
                    jsonb_array_length(lt.trials) AS trials_done
                   FROM public.lab_attempts lt
                  WHERE ((lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)) AND (lt.status = 'in_progress'::public.lab_attempt_status))) ip ON (true))
             LEFT JOIN LATERAL ( SELECT max(s.total) AS best_pct,
                    max(s.total) FILTER (WHERE ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at))) AS best_pct_before_due,
                    max(lt.last_saved_at) AS last_activity_at,
                    CASE
                        WHEN (private.lab_is_read(mine.lab_id) AND (max(s.total) FILTER (WHERE ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at))) IS NOT NULL)) THEN 0
                        ELSE (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at)))))::integer
                    END AS pending_by_due,
                    CASE
                        WHEN (private.lab_is_read(mine.lab_id) AND (max(s.total) IS NOT NULL)) THEN 0
                        ELSE (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND (s.attempt_id IS NULL) AND mine.graded AND (lt.ended_at > mine.effective_due_at))))::integer
                    END AS pending_after_due,
                    (count(*) FILTER (WHERE (lt.status = 'handed_in'::public.lab_attempt_status)))::integer AS handed_in,
                    (count(*) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND ((NOT mine.graded) OR (lt.ended_at <= mine.effective_due_at)))))::integer AS handed_in_by_due,
                    min(lt.ended_at) FILTER (WHERE ((lt.status = 'handed_in'::public.lab_attempt_status) AND mine.graded AND (lt.ended_at > mine.effective_due_at))) AS first_late_at
                   FROM (public.lab_attempts lt
                     LEFT JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)))) st ON (true))
             LEFT JOIN LATERAL ( SELECT private.late_score(mine.policy, s.total,
                        CASE
                            WHEN mine.waived THEN (0)::numeric
                            ELSE private.late_points(mine.policy, mine.effective_due_at, lt.ended_at)
                        END) AS late_adj,
                    s.total AS late_raw
                   FROM (public.lab_attempts lt
                     JOIN public.lab_attempt_scores s ON ((s.attempt_id = lt.id)))
                  WHERE ((mine.policy IS NOT NULL) AND (lt.assignment_id = mine.lab_assignment_id) AND (lt.student_id = ( SELECT auth.uid() AS uid)) AND (lt.status = 'handed_in'::public.lab_attempt_status) AND (lt.ended_at > mine.effective_due_at))
                  ORDER BY (private.late_score(mine.policy, s.total,
                        CASE
                            WHEN mine.waived THEN (0)::numeric
                            ELSE private.late_points(mine.policy, mine.effective_due_at, lt.ended_at)
                        END)) DESC, s.total DESC
                 LIMIT 1) lb ON (true))
        ), graded_mine AS (
         SELECT with_work.lab_assignment_id,
            with_work.class_id,
            with_work.course_id,
            with_work.activity_id,
            with_work.unit_id,
            with_work.activity_position,
            with_work.lab_id,
            with_work.graded,
            with_work.completion,
            with_work.opens_at,
            with_work.class_due_at,
            with_work.effective_due_at,
            with_work.policy,
            with_work.waived,
            with_work.excused,
            with_work.in_progress_attempt_id,
            with_work.trials_done,
            with_work.best_pct,
            with_work.best_pct_before_due,
            with_work.last_activity_at,
            with_work.pending_by_due,
            with_work.pending_after_due,
            with_work.handed_in,
            with_work.handed_in_by_due,
            with_work.first_late_at,
            with_work.late_adj,
            with_work.late_raw,
                CASE
                    WHEN ((with_work.policy IS NULL) OR (NOT (now() > with_work.effective_due_at))) THEN NULL::numeric
                    WHEN with_work.completion THEN
                    CASE
                        WHEN (with_work.handed_in_by_due > 0) THEN (100)::numeric
                        WHEN (with_work.handed_in > 0) THEN private.late_score(with_work.policy, (100)::numeric,
                        CASE
                            WHEN with_work.waived THEN (0)::numeric
                            ELSE private.late_points(with_work.policy, with_work.effective_due_at, with_work.first_late_at)
                        END)
                        ELSE private.missing_grade(with_work.policy)
                    END
                    WHEN ((with_work.pending_by_due > 0) OR ((with_work.best_pct_before_due IS NULL) AND (with_work.pending_after_due > 0))) THEN NULL::numeric
                    WHEN ((with_work.best_pct_before_due IS NULL) AND (with_work.late_adj IS NULL)) THEN private.missing_grade(with_work.policy)
                    ELSE GREATEST(with_work.best_pct_before_due, with_work.late_adj)
                END AS policy_grade
           FROM with_work
        )
 SELECT lab_assignment_id,
    class_id,
    course_id,
    activity_id,
    unit_id,
    activity_position,
    lab_id,
    graded,
    opens_at,
    class_due_at,
    effective_due_at,
    in_progress_attempt_id,
    trials_done,
    best_pct,
    best_pct_before_due,
    last_activity_at,
        CASE
            WHEN completion THEN
            CASE
                WHEN (handed_in_by_due > 0) THEN 'done'::text
                WHEN (handed_in > 0) THEN 'late'::text
                WHEN (now() > effective_due_at) THEN 'missing'::text
                WHEN (in_progress_attempt_id IS NOT NULL) THEN 'in_progress'::text
                ELSE 'not_started'::text
            END
            WHEN (pending_by_due > 0) THEN 'score_pending'::text
            WHEN (best_pct_before_due IS NOT NULL) THEN 'done'::text
            WHEN (pending_after_due > 0) THEN 'late_score_pending'::text
            WHEN (best_pct IS NOT NULL) THEN 'late'::text
            WHEN (graded AND (now() > effective_due_at)) THEN 'missing'::text
            WHEN (in_progress_attempt_id IS NOT NULL) THEN 'in_progress'::text
            ELSE 'not_started'::text
        END AS status,
    completion,
    policy_grade AS policy_grade_pct,
        CASE
            WHEN (policy_grade IS NULL) THEN NULL::numeric
            WHEN (completion AND (handed_in_by_due = 0) AND (handed_in > 0)) THEN ((100)::numeric - policy_grade)
            WHEN ((NOT completion) AND (late_adj IS NOT NULL) AND (late_adj > COALESCE(best_pct_before_due, ('-1'::integer)::numeric))) THEN (late_raw - late_adj)
            ELSE (0)::numeric
        END AS late_deduction,
    excused
   FROM graded_mine;
