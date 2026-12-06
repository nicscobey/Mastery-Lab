-- =============================================================================
-- Mastery Lab — 19: lab attempts (saving, resuming, server-owned unknown and score)
--
-- Approved 2026-12-05. Full design: docs/lab-attempts-design.md.
--
--   * lab_attempts: one row per attempt at a virtual lab (student, lab, mode,
--     status in_progress / handed_in / abandoned), with the results table,
--     the results-sheet answers and the bench to resume from. At most one
--     attempt in progress per (student, lab, mode).
--   * lab_attempt_events: the attempt's event log, append-only, seq 1..n
--     with no gaps.
--   * lab_attempt_secrets: the unknown, chosen here, never by the browser.
--     The student can read it only once the attempt is handed in.
--   * lab_attempt_scores: a guided attempt's score, computed by the app's
--     server with lib/labs/titration/scoring.ts and accepted only with a
--     valid HMAC signature (private.lab_signing_keys). The app still never
--     uses the service-role key.
--   * RPCs: start_lab_attempt, save_lab_progress, hand_in_lab_attempt,
--     record_lab_score, get_lab_attempt. RLS helper: teaches_student.
--   * assignment_id / class_id: reserved for lab assignments (phase 3);
--     always null until then.
--
-- Unchanged: everything else. Tables 33 -> 37 (public), RPCs 54 -> 59,
-- RLS helpers 9 -> 10.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Types
-- -----------------------------------------------------------------------------

create type public.lab_mode as enum ('guided', 'free_play');
create type public.lab_attempt_status as enum ('in_progress', 'handed_in', 'abandoned');

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

-- The key that proves a score came from the app's server. Set through the SQL
-- editor (a privileged exception, like bootstrapping an admin); the same key
-- is the server's LAB_SCORE_SIGNING_KEY. No API role can read this table.
create table private.lab_signing_keys (
  id          integer primary key check (id > 0),
  secret      bytea not null check (octet_length(secret) >= 32),
  created_at  timestamptz not null default clock_timestamp(),
  retired_at  timestamptz
);

create table public.lab_attempts (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid not null,
  student_role    public.app_role not null default 'student' check (student_role = 'student'),
  -- The lab registry's id (labs are defined in code, so there's no labs table).
  lab_id          text not null check (lab_id ~ '^[a-z][a-z0-9-]{1,40}$'),
  lab_version     text not null check (lab_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
  mode            public.lab_mode not null,
  status          public.lab_attempt_status not null default 'in_progress',
  started_at      timestamptz not null default clock_timestamp(),
  last_saved_at   timestamptz not null default clock_timestamp(),
  ended_at        timestamptz,
  -- Bumped by every save. A save must name the current revision, unless it
  -- comes from the tab that made the last save (its own lost reply).
  revision        integer not null default 0 check (revision >= 0),
  saved_by_tab    uuid,
  last_event_seq  integer not null default 0 check (last_event_seq between 0 and 3000),
  trials          jsonb not null default '[]'::jsonb
                    check (jsonb_typeof(trials) = 'array' and octet_length(trials::text) <= 8192),
  answers         jsonb not null default '{}'::jsonb
                    check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) <= 4096),
  resume_state    jsonb not null default '{}'::jsonb
                    check (jsonb_typeof(resume_state) = 'object' and octet_length(resume_state::text) <= 16384),
  -- Phase 3 (lab assignments) drops this check and adds the foreign key.
  assignment_id   uuid,
  class_id        uuid,
  constraint lab_attempts_student_role_fk foreign key (student_id, student_role)
    references public.user_roles (user_id, role) on delete restrict,
  constraint lab_attempts_id_student_key unique (id, student_id),
  constraint lab_attempts_ended_pair check ((status = 'in_progress') = (ended_at is null)),
  constraint lab_attempts_no_assignment_yet check (assignment_id is null and class_id is null)
);
create index lab_attempts_student_idx on public.lab_attempts (student_id, student_role);
create unique index lab_attempts_one_in_progress
  on public.lab_attempts (student_id, lab_id, mode) where status = 'in_progress';

create table public.lab_attempt_events (
  attempt_id   uuid not null,
  student_id   uuid not null,
  seq          integer not null check (seq between 1 and 3000),
  type         text not null check (type ~ '^[a-z_]{1,40}$'),
  detail       jsonb not null default '{}'::jsonb
                 check (jsonb_typeof(detail) = 'object' and octet_length(detail::text) <= 2048),
  -- The browser's clock: kept for the timeline, never trusted.
  client_at    timestamptz,
  received_at  timestamptz not null default clock_timestamp(),
  primary key (attempt_id, seq),
  constraint lab_attempt_events_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index lab_attempt_events_attempt_student_idx on public.lab_attempt_events (attempt_id, student_id);

create table public.lab_attempt_secrets (
  attempt_id       uuid primary key,
  student_id       uuid not null,
  concentration_m  numeric(4,3) not null check (concentration_m > 0 and concentration_m < 1),
  seed             bigint not null,
  created_at       timestamptz not null default clock_timestamp(),
  constraint lab_attempt_secrets_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index lab_attempt_secrets_attempt_student_idx on public.lab_attempt_secrets (attempt_id, student_id);

create table public.lab_attempt_scores (
  attempt_id       uuid primary key,
  student_id       uuid not null,
  scoring_version  text not null check (scoring_version ~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'),
  total            numeric(4,1) not null check (total between 0 and 100),
  areas            jsonb not null check (jsonb_typeof(areas) = 'array' and octet_length(areas::text) <= 16384),
  key_id           integer not null references private.lab_signing_keys (id) on delete restrict,
  scored_at        timestamptz not null default clock_timestamp(),
  constraint lab_attempt_scores_attempt_fk foreign key (attempt_id, student_id)
    references public.lab_attempts (id, student_id) on delete restrict
);
create index lab_attempt_scores_attempt_student_idx on public.lab_attempt_scores (attempt_id, student_id);
create index lab_attempt_scores_key_idx on public.lab_attempt_scores (key_id);

-- -----------------------------------------------------------------------------
-- Backstops (design §3.3)
-- -----------------------------------------------------------------------------

-- An attempt changes only while in progress, and never its identity.
create function private.tg_lab_attempts_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status <> 'in_progress' then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  if (new.id, new.student_id, new.student_role, new.lab_id, new.lab_version, new.mode, new.started_at)
     is distinct from
     (old.id, old.student_id, old.student_role, old.lab_id, old.lab_version, old.mode, old.started_at) then
    raise exception 'mastery_lab: a lab attempt''s identity can''t change' using errcode = '55000';
  end if;
  if new.last_event_seq < old.last_event_seq or new.revision < old.revision then
    raise exception 'mastery_lab: a lab attempt only moves forward' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger lab_attempts_guard before update on public.lab_attempts
  for each row execute function private.tg_lab_attempts_guard();
create trigger lab_attempts_no_delete before delete on public.lab_attempts
  for each row execute function private.tg_no_delete();

-- Events: only into an attempt in progress, and seq continues with no gap.
create function private.tg_lab_event_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.lab_attempts a where a.id = new.attempt_id and a.status = 'in_progress'
  ) then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  if new.seq > 1 and not exists (
    select 1 from public.lab_attempt_events e where e.attempt_id = new.attempt_id and e.seq = new.seq - 1
  ) then
    raise exception 'mastery_lab: lab events must have no gaps (seq %)', new.seq using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger lab_attempt_events_insert before insert on public.lab_attempt_events
  for each row execute function private.tg_lab_event_insert();
create trigger lab_attempt_events_append_only before update or delete on public.lab_attempt_events
  for each row execute function private.tg_append_only();

-- Secrets: written once, with the attempt.
create trigger lab_attempt_secrets_append_only before update or delete on public.lab_attempt_secrets
  for each row execute function private.tg_append_only();

-- Scores: guided, handed-in attempts only; written once.
create function private.tg_lab_score_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.lab_attempts a
    where a.id = new.attempt_id and a.mode = 'guided' and a.status = 'handed_in'
  ) then
    raise exception 'mastery_lab: only a handed-in guided lab attempt is scored' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger lab_attempt_scores_insert before insert on public.lab_attempt_scores
  for each row execute function private.tg_lab_score_insert();
create trigger lab_attempt_scores_append_only before update or delete on public.lab_attempt_scores
  for each row execute function private.tg_append_only();

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------

-- RLS helper: the caller teaches a class the student is actively enrolled in
-- (design decision 3: active enrollment only).
create function private.teaches_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.class_enrollments e
    join public.classes c on c.id = e.class_id
    where e.student_id = p_student_id and e.status = 'active' and c.teacher_id = (select auth.uid())
  );
$$;

-- The titration lab's unknown: 0.080 to 0.120 M, 3 decimal places, as
-- lib/labs/titration/unknown.ts.
create function private.titration_unknown()
returns numeric
language sql
volatile
set search_path = ''
as $$
  select ((80 + floor(random() * 41)::int)::numeric / 1000)::numeric(4,3);
$$;

-- An attempt as JSON. `p_sim`: include the simulation's parameter (the lab
-- needs the unknown to draw the color change). `p_unknown`: include the
-- unknown itself (handed in, or a teacher reading it).
create function private.lab_attempt_payload(p_attempt_id uuid, p_sim boolean, p_unknown boolean)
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
    'sim', case when p_sim then (
      select jsonb_build_object('c', s.concentration_m) from public.lab_attempt_secrets s where s.attempt_id = a.id) end,
    'unknown', case when p_unknown then (
      select jsonb_build_object('concentration_m', s.concentration_m, 'seed', s.seed)
      from public.lab_attempt_secrets s where s.attempt_id = a.id) end,
    'score', (
      select jsonb_build_object('scoring_version', sc.scoring_version, 'total', sc.total, 'areas', sc.areas, 'scored_at', sc.scored_at)
      from public.lab_attempt_scores sc where sc.attempt_id = a.id)
  )
  from public.lab_attempts a where a.id = p_attempt_id;
$$;

-- Appends a save's events and replaces the attempt's documents. The caller
-- holds the attempt's row lock and has checked ownership and status.
-- Returns the new revision.
create function private.save_lab_attempt(
  p_attempt public.lab_attempts,
  p_revision integer,
  p_tab_id uuid,
  p_events jsonb,
  p_trials jsonb,
  p_answers jsonb,
  p_resume_state jsonb
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_last integer := p_attempt.last_event_seq;
  v_event jsonb;
  v_seq integer;
  v_type text;
  v_detail jsonb;
begin
  if p_tab_id is null then
    raise exception 'mastery_lab: a save needs its tab id' using errcode = '22023';
  end if;
  -- Another tab saved since this one last did (a reply this tab lost is fine).
  if p_revision is distinct from p_attempt.revision and p_tab_id is distinct from p_attempt.saved_by_tab then
    raise exception 'mastery_lab: this lab is open somewhere else' using errcode = '55000';
  end if;
  if p_events is not null and jsonb_typeof(p_events) <> 'array' then
    raise exception 'mastery_lab: events must be a list' using errcode = '22023';
  end if;

  for v_event in select value from jsonb_array_elements(coalesce(p_events, '[]'::jsonb)) loop
    if jsonb_typeof(v_event) <> 'object' or jsonb_typeof(v_event -> 'seq') <> 'number' then
      raise exception 'mastery_lab: invalid lab event' using errcode = '22023';
    end if;
    v_seq := (v_event ->> 'seq')::integer;
    v_type := v_event ->> 'type';
    v_detail := coalesce(v_event -> 'detail', '{}'::jsonb);
    if v_seq <= v_last then
      -- Already saved (a retried save): skipped if it's the same event.
      if not exists (
        select 1 from public.lab_attempt_events e
        where e.attempt_id = p_attempt.id and e.seq = v_seq and e.type = v_type and e.detail = v_detail
      ) then
        raise exception 'mastery_lab: lab event % differs from the one already saved', v_seq using errcode = '22023';
      end if;
      continue;
    end if;
    if v_seq <> v_last + 1 then
      raise exception 'mastery_lab: lab events must continue from %', v_last using errcode = '22023';
    end if;
    -- The test panel isn't available in saved attempts (design decision 2).
    if v_type = 'test_jump' then
      raise exception 'mastery_lab: test-panel events are not saved' using errcode = '22023';
    end if;
    insert into public.lab_attempt_events (attempt_id, student_id, seq, type, detail, client_at)
    values (p_attempt.id, p_attempt.student_id, v_seq, v_type, v_detail, (v_event ->> 'at')::timestamptz);
    v_last := v_seq;
  end loop;

  update public.lab_attempts a
     set trials = coalesce(p_trials, a.trials),
         answers = coalesce(p_answers, a.answers),
         resume_state = coalesce(p_resume_state, a.resume_state),
         revision = a.revision + 1,
         saved_by_tab = p_tab_id,
         last_event_seq = v_last,
         last_saved_at = clock_timestamp()
   where a.id = p_attempt.id;
  return p_attempt.revision + 1;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPCs (design §3.4)
-- -----------------------------------------------------------------------------

-- Resumes the student's attempt in progress at this lab in this mode, or
-- starts one (abandoning the old one first when p_start_new). The unknown is
-- drawn here.
create function public.start_lab_attempt(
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
begin
  if p_assignment_id is not null then
    raise exception 'mastery_lab: lab assignments are not available yet' using errcode = '0A000';
  end if;
  if p_lab_id is distinct from 'titration' then
    raise exception 'mastery_lab: unknown lab' using errcode = '22023';
  end if;
  if p_mode is null or p_lab_version is null or p_lab_version !~ '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' then
    raise exception 'mastery_lab: invalid lab attempt' using errcode = '22023';
  end if;

  -- One start at a time per student, lab and mode (two tabs pressing Enter together).
  perform pg_advisory_xact_lock(hashtextextended(
    'mastery_lab:lab:' || v_uid::text || ':' || p_lab_id || ':' || p_mode::text, 0));

  select * into v_attempt from public.lab_attempts a
   where a.student_id = v_uid and a.lab_id = p_lab_id and a.mode = p_mode and a.status = 'in_progress'
   for update;
  if found and not coalesce(p_start_new, false) then
    return private.lab_attempt_payload(v_attempt.id, true, false);
  end if;
  if found then
    update public.lab_attempts a set status = 'abandoned', ended_at = clock_timestamp() where a.id = v_attempt.id;
  end if;

  insert into public.lab_attempts (student_id, lab_id, lab_version, mode)
  values (v_uid, p_lab_id, p_lab_version, p_mode)
  returning * into v_attempt;
  insert into public.lab_attempt_secrets (attempt_id, student_id, concentration_m, seed)
  values (v_attempt.id, v_uid, private.titration_unknown(), floor(random() * 4294967296)::bigint);
  return private.lab_attempt_payload(v_attempt.id, true, false);
end;
$$;

-- Saves progress: new events, the results table, the answers so far and the
-- bench to resume from.
create function public.save_lab_progress(
  p_attempt_id uuid,
  p_revision integer,
  p_tab_id uuid,
  p_events jsonb,
  p_trials jsonb,
  p_answers jsonb,
  p_resume_state jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
  v_revision integer;
begin
  select * into v_attempt from public.lab_attempts a
   where a.id = p_attempt_id and a.student_id = v_uid
   for update;
  if not found then
    perform private.deny();
  end if;
  if v_attempt.status <> 'in_progress' then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  v_revision := private.save_lab_attempt(v_attempt, p_revision, p_tab_id, p_events, p_trials, p_answers, p_resume_state);
  return jsonb_build_object(
    'revision', v_revision,
    'last_event_seq', (select a.last_event_seq from public.lab_attempts a where a.id = p_attempt_id));
end;
$$;

-- A final save, then the attempt is handed in (guided: the results sheet;
-- free play: Finish). Returns the whole attempt, the unknown included.
create function public.hand_in_lab_attempt(
  p_attempt_id uuid,
  p_revision integer,
  p_tab_id uuid,
  p_events jsonb,
  p_trials jsonb,
  p_answers jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
begin
  select * into v_attempt from public.lab_attempts a
   where a.id = p_attempt_id and a.student_id = v_uid
   for update;
  if not found then
    perform private.deny();
  end if;
  if v_attempt.status <> 'in_progress' then
    raise exception 'mastery_lab: this lab attempt has ended' using errcode = '55000';
  end if;
  perform private.save_lab_attempt(v_attempt, p_revision, p_tab_id, p_events, p_trials, p_answers, null);
  update public.lab_attempts a set status = 'handed_in', ended_at = clock_timestamp() where a.id = p_attempt_id;
  return private.lab_attempt_payload(p_attempt_id, false, true);
end;
$$;

-- Stores a guided attempt's score, computed by the app's server and signed
-- with a key only the server and this database hold (design §5.2):
-- signature = hex(hmac_sha256(attempt_id || ':' || scoring_version || ':' || score_text, key)).
-- The caller is the student or one of their teachers: a handed-in guided
-- attempt with no score (no key yet, a lost reply) is scored again whenever
-- either loads it. The signature, not the caller, vouches for the score.
create function public.record_lab_score(
  p_attempt_id uuid,
  p_scoring_version text,
  p_score_text text,
  p_key_id integer,
  p_signature text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- An attempt as the caller may see it: their own (the unknown once handed
-- in), or one of their students' (design decision 3).
create function public.get_lab_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_attempt public.lab_attempts;
  v_teacher boolean;
begin
  select * into v_attempt from public.lab_attempts a where a.id = p_attempt_id;
  if not found then
    perform private.deny();
  end if;
  v_teacher := v_attempt.student_id <> v_uid and private.teaches_student(v_attempt.student_id);
  if v_attempt.student_id <> v_uid and not v_teacher then
    perform private.deny();
  end if;
  return private.lab_attempt_payload(p_attempt_id, false, v_teacher or v_attempt.status = 'handed_in');
end;
$$;

-- -----------------------------------------------------------------------------
-- Row-level security (design §3.5): SELECT policies only
-- -----------------------------------------------------------------------------

alter table public.lab_attempts enable row level security;
alter table public.lab_attempt_events enable row level security;
alter table public.lab_attempt_secrets enable row level security;
alter table public.lab_attempt_scores enable row level security;

create policy lab_attempts_select on public.lab_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id));

create policy lab_attempt_events_select on public.lab_attempt_events
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id));

create policy lab_attempt_scores_select on public.lab_attempt_scores
  for select to authenticated
  using (student_id = (select auth.uid()) or private.teaches_student(student_id));

-- The student sees the unknown only once the attempt is handed in.
create policy lab_attempt_secrets_select on public.lab_attempt_secrets
  for select to authenticated
  using (
    (student_id = (select auth.uid()) and exists (
       select 1 from public.lab_attempts a where a.id = attempt_id and a.status = 'handed_in'))
    or private.teaches_student(student_id)
  );

-- -----------------------------------------------------------------------------
-- Privileges (design §8)
-- -----------------------------------------------------------------------------

revoke all on private.lab_signing_keys from public, anon, authenticated, service_role;
revoke all on public.lab_attempts, public.lab_attempt_events, public.lab_attempt_secrets, public.lab_attempt_scores
  from anon, authenticated, service_role;
grant select on public.lab_attempts, public.lab_attempt_events, public.lab_attempt_secrets, public.lab_attempt_scores
  to authenticated;

revoke all on function
  private.tg_lab_attempts_guard(),
  private.tg_lab_event_insert(),
  private.tg_lab_score_insert(),
  private.teaches_student(uuid),
  private.titration_unknown(),
  private.lab_attempt_payload(uuid, boolean, boolean),
  private.save_lab_attempt(public.lab_attempts, integer, uuid, jsonb, jsonb, jsonb, jsonb),
  public.start_lab_attempt(text, text, public.lab_mode, boolean, uuid),
  public.save_lab_progress(uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb),
  public.hand_in_lab_attempt(uuid, integer, uuid, jsonb, jsonb, jsonb),
  public.record_lab_score(uuid, text, text, integer, text),
  public.get_lab_attempt(uuid)
from public, anon, authenticated, service_role;

grant execute on function private.teaches_student(uuid) to authenticated;
grant execute on function
  public.start_lab_attempt(text, text, public.lab_mode, boolean, uuid),
  public.save_lab_progress(uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb),
  public.hand_in_lab_attempt(uuid, integer, uuid, jsonb, jsonb, jsonb),
  public.record_lab_score(uuid, text, text, integer, text),
  public.get_lab_attempt(uuid)
to authenticated;
