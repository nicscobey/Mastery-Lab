-- =============================================================================
-- Mastery Lab — 03: private helpers, RLS helpers and internal functions
--
-- * RLS helpers (9) are SECURITY DEFINER, STABLE, answer questions about the
--   CALLER only (no user-id argument) and are the only private functions that
--   "authenticated" may execute (granted in migration 11).
-- * Internal functions are SECURITY INVOKER and have no grants. They are only
--   reached from SECURITY DEFINER RPCs or triggers (running as the owner).
-- * Functions used under locks are VOLATILE so that every statement reads the
--   latest committed data (READ COMMITTED), see design §6.2 rule 4.
-- * Every function sets search_path = '' and fully qualifies object names.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Errors and caller checks
-- -----------------------------------------------------------------------------

create function private.deny()
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Generic on purpose: never reveal whether the target exists.
  raise exception 'mastery_lab: not found or not permitted' using errcode = '42501';
end;
$$;

create function private.require_user()
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'mastery_lab: authentication required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create function private.user_has_role(p_user_id uuid, p_role public.app_role)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = p_user_id and ur.role = p_role
  );
$$;

create function private.require_role(p_role public.app_role)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not private.user_has_role(v_uid, p_role) then
    raise exception 'mastery_lab: % role required', p_role using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- -----------------------------------------------------------------------------
-- Locking (design §6). Advisory locks are transaction-scoped.
-- -----------------------------------------------------------------------------

-- L0: per-user rate-limit lock.
create function private.lock_user(p_user_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('mastery_lab:user:' || p_user_id::text, 0));
$$;

-- L5 key for one (assignment, student) pair. Multi-pair acquisitions must be
-- sorted by this key (collisions are harmless: the lock is re-entrant).
create function private.student_lock_key(p_assignment_id uuid, p_student_id uuid)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select hashtextextended('mastery_lab:student:' || p_assignment_id::text || ':' || p_student_id::text, 0);
$$;

create function private.lock_student(p_assignment_id uuid, p_student_id uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(private.student_lock_key(p_assignment_id, p_student_id));
$$;

-- -----------------------------------------------------------------------------
-- Codes
-- -----------------------------------------------------------------------------

-- 8 characters from the 32-character alphabet A-H J-N P-Z 2-9. 256 is a
-- multiple of 32, so byte % 32 is unbiased.
create function private.generate_join_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea;
  v_code text;
  i int;
begin
  loop
    v_bytes := extensions.gen_random_bytes(8);
    v_code := '';
    for i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, i) % 32) + 1, 1);
    end loop;
    exit when not exists (select 1 from public.class_join_codes c where c.code = v_code);
  end loop;
  return v_code;
end;
$$;

create function private.hash_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_code, 'UTF8'), 'sha256'), 'hex');
$$;

-- Shared rate limit: more than 5 failures in 15 minutes or 20 in 24 hours.
-- Caller must hold the L0 lock for p_user_id.
create function private.is_rate_limited(p_user_id uuid, p_kind public.code_attempt_kind)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select
    (select count(*) from public.enrollment_code_attempts a
      where a.user_id = p_user_id and a.kind = p_kind and not a.succeeded
        and a.attempted_at > clock_timestamp() - interval '15 minutes') >= 5
    or
    (select count(*) from public.enrollment_code_attempts a
      where a.user_id = p_user_id and a.kind = p_kind and not a.succeeded
        and a.attempted_at > clock_timestamp() - interval '24 hours') >= 20;
$$;

-- -----------------------------------------------------------------------------
-- Deadlines, enrollment and availability
-- -----------------------------------------------------------------------------

-- Graded: greatest(class deadline, individual deadline). Formative: null.
create function private.effective_due_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
volatile
set search_path = ''
as $$
  select case when a.mode = 'graded'
              then greatest(a.due_at, coalesce(d.due_at, a.due_at))
         end
  from public.assignments a
  left join public.assignment_student_deadlines d
    on d.assignment_id = a.id and d.student_id = p_student_id
  where a.id = p_assignment_id;
$$;

-- True when the student was enrolled at any moment in [p_from, p_to],
-- replaying class_enrollment_events in id order.
create function private.was_enrolled_during(p_class_id uuid, p_student_id uuid, p_from timestamptz, p_to timestamptz)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_active_since timestamptz;
  e record;
begin
  for e in
    select ev.event, ev.occurred_at
    from public.class_enrollment_events ev
    where ev.class_id = p_class_id and ev.student_id = p_student_id
    order by ev.id
  loop
    if e.event in ('joined', 'restored') then
      v_active_since := e.occurred_at;
    elsif e.event = 'removed' and v_active_since is not null then
      if v_active_since <= p_to and e.occurred_at >= p_from then
        return true;
      end if;
      v_active_since := null;
    end if;
  end loop;
  return v_active_since is not null and v_active_since <= p_to;
end;
$$;

-- Practice availability (design §3.2): assignment live, enrollment active,
-- opens_at passed. Due dates never matter.
create function private.practice_available(p_assignment_id uuid, p_student_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (
    select 1
    from public.assignments a
    join public.classes c on c.id = a.class_id
    join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
    where a.id = p_assignment_id
      and a.archived_at is null
      and c.archived_at is null
      and e.status = 'active'
      and a.opens_at <= clock_timestamp()
  );
$$;

-- Graded archive precondition (I14): every effective deadline has passed.
create function private.graded_deadlines_passed(p_assignment_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select clock_timestamp() > a.due_at
     and not exists (
       select 1 from public.assignment_student_deadlines d
       where d.assignment_id = a.id and d.due_at >= clock_timestamp()
     )
  from public.assignments a
  where a.id = p_assignment_id;
$$;

-- -----------------------------------------------------------------------------
-- Pool (P), review integrity (R) and question validity (I7)
-- -----------------------------------------------------------------------------

-- Objective usable by a live assignment: not archived, >= 10 active questions.
create function private.objective_pool_ok(p_objective_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (
    select 1 from public.learning_objectives lo
    where lo.id = p_objective_id and lo.archived_at is null
  )
  and (
    select count(*) from public.questions q
    where q.objective_id = p_objective_id and q.status = 'active'
  ) >= 10;
$$;

-- Objectives of an assignment that would violate P if it were live.
create function private.assignment_pool_failures(p_assignment_id uuid)
returns uuid[]
language sql
volatile
set search_path = ''
as $$
  select array_agg(ao.objective_id order by ao.position)
  from public.assignment_objectives ao
  where ao.assignment_id = p_assignment_id
    and not private.objective_pool_ok(ao.objective_id);
$$;

-- P: every objective of every LIVE assignment satisfies objective_pool_ok.
-- Checks only the given objectives.
create function private.assert_pool_invariant(p_objective_ids uuid[])
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_bad uuid[];
begin
  select array_agg(distinct ao.objective_id)
    into v_bad
  from public.assignment_objectives ao
  join public.assignments a on a.id = ao.assignment_id
  join public.classes c on c.id = a.class_id
  where ao.objective_id = any (p_objective_ids)
    and a.archived_at is null
    and c.archived_at is null
    and not private.objective_pool_ok(ao.objective_id);
  if v_bad is not null then
    raise exception 'mastery_lab: pool invariant P violated for objective(s) %', v_bad
      using errcode = '23514',
            hint = 'Live assignments need every objective unarchived with at least 10 active questions.';
  end if;
end;
$$;

-- P for one assignment, if it is live.
create function private.assert_assignment_pool(p_assignment_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_bad uuid[];
begin
  if exists (
    select 1 from public.assignments a
    join public.classes c on c.id = a.class_id
    where a.id = p_assignment_id and a.archived_at is null and c.archived_at is null
  ) then
    v_bad := private.assignment_pool_failures(p_assignment_id);
    if v_bad is not null then
      raise exception 'mastery_lab: pool invariant P violated for assignment % objective(s) %', p_assignment_id, v_bad
        using errcode = '23514';
    end if;
  end if;
end;
$$;

-- R: a published, non-archived review has >= 1 objective and none archived.
create function private.assert_review_integrity(p_review_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.reviews r
    where r.id = p_review_id and r.status = 'published' and r.archived_at is null
  ) then
    if not exists (select 1 from public.review_objectives ro where ro.review_id = p_review_id) then
      raise exception 'mastery_lab: published review % has no objectives (invariant R)', p_review_id
        using errcode = '23514';
    end if;
    if exists (
      select 1 from public.review_objectives ro
      join public.learning_objectives lo on lo.id = ro.objective_id
      where ro.review_id = p_review_id and lo.archived_at is not null
    ) then
      raise exception 'mastery_lab: published review % contains an archived objective (invariant R)', p_review_id
        using errcode = '23514';
    end if;
  end if;
end;
$$;

-- Publication eligibility E (design §3.7), ignoring the archived flag of the
-- review itself (callers check that separately).
create function private.review_publication_failures(p_review_id uuid)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_bad uuid[];
begin
  if not exists (select 1 from public.review_objectives ro where ro.review_id = p_review_id) then
    return 'the review has no objectives';
  end if;
  select array_agg(ro.objective_id order by ro.position)
    into v_bad
  from public.review_objectives ro
  where ro.review_id = p_review_id and not private.objective_pool_ok(ro.objective_id);
  if v_bad is not null then
    return format('objective(s) %s are archived or have fewer than 10 active questions', v_bad);
  end if;
  return null;
end;
$$;

-- I7: an active question has 2-6 choices and exactly one answer key.
create function private.assert_question_valid(p_question_id uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_choices int;
begin
  if exists (select 1 from public.questions q where q.id = p_question_id and q.status = 'active') then
    select count(*) into v_choices from public.question_choices ch where ch.question_id = p_question_id;
    if v_choices not between 2 and 6 then
      raise exception 'mastery_lab: active question % must have 2-6 choices (has %)', p_question_id, v_choices
        using errcode = '23514';
    end if;
    if not exists (select 1 from public.question_answer_keys k where k.question_id = p_question_id) then
      raise exception 'mastery_lab: active question % has no answer key', p_question_id
        using errcode = '23514';
    end if;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Mastery replay (design §3.1 and Revision 11 §1)
--
-- The ONE replay function used by submit_response, the extension functions,
-- recompute_progress and finalization. Responses are replayed in ascending
-- response_seq. After each response the state of that response's objective is
-- recomputed from the evidence set (latest response per distinct question),
-- the window (10 most recent) and the last 5.
--   p_until   : only responses with answered_at <= p_until (null = all).
--   p_regrade : grade from the frozen answer keys instead of the stored value.
-- -----------------------------------------------------------------------------
create function private.replay_mastery(
  p_assignment_id uuid,
  p_student_id uuid,
  p_until timestamptz,
  p_regrade boolean
)
returns table (
  response_id               bigint,
  response_seq              integer,
  answered_at               timestamptz,
  objective_id              uuid,
  question_id               uuid,
  is_correct                boolean,
  stored_is_correct         boolean,
  objective_distinct        integer,
  objective_window_correct  integer,
  objective_recent5_correct integer,
  objective_mastered        boolean,
  objectives_mastered       integer,
  objectives_total          integer,
  overall_pct               numeric(5,2),
  mastered_objective_ids    uuid[]
)
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_window     int;
  v_required   int;
  v_cwindow    int;
  v_crequired  int;
  v_min        int;
  v_objectives uuid[];
  v_mastered   boolean[];
  v_seq        int[] := '{}';
  v_obj        uuid[] := '{}';
  v_q          uuid[] := '{}';
  v_ok         boolean[] := '{}';
  v_pos        int;
  r            record;
begin
  select a.mastery_window, a.mastery_window_required, a.consistency_window,
         a.consistency_required, a.min_distinct_questions
    into v_window, v_required, v_cwindow, v_crequired, v_min
  from public.assignments a
  where a.id = p_assignment_id;
  if not found then
    raise exception 'mastery_lab: assignment % not found', p_assignment_id;
  end if;

  select coalesce(array_agg(ao.objective_id order by ao.position), '{}')
    into v_objectives
  from public.assignment_objectives ao
  where ao.assignment_id = p_assignment_id;

  objectives_total := cardinality(v_objectives);
  v_mastered := array_fill(false, array[objectives_total]);

  for r in
    select qr.id as rid, qr.response_seq as rseq, qr.answered_at as rat,
           qr.objective_id as robj, qr.question_id as rq, qr.is_correct as rstored,
           coalesce(qr.selected_choice_id = k.correct_choice_id, false) as rregraded
    from public.question_responses qr
    left join public.question_answer_keys k on k.question_id = qr.question_id
    where qr.assignment_id = p_assignment_id
      and qr.student_id = p_student_id
      and (p_until is null or qr.answered_at <= p_until)
    order by qr.response_seq
  loop
    response_id := r.rid;
    response_seq := r.rseq;
    answered_at := r.rat;
    objective_id := r.robj;
    question_id := r.rq;
    stored_is_correct := r.rstored;
    is_correct := case when p_regrade then r.rregraded else r.rstored end;

    v_seq := v_seq || r.rseq;
    v_obj := v_obj || r.robj;
    v_q := v_q || r.rq;
    v_ok := v_ok || is_correct;

    -- Evidence set for this objective: latest response per distinct question,
    -- ranked most recent first.
    select count(*)::int,
           (count(*) filter (where z.rn <= v_window and z.ok))::int,
           (count(*) filter (where z.rn <= v_cwindow and z.ok))::int
      into objective_distinct, objective_window_correct, objective_recent5_correct
    from (
      select l.ok, row_number() over (order by l.seq desc) as rn
      from (
        select distinct on (u.q) u.q, u.seq, u.ok
        from unnest(v_seq, v_obj, v_q, v_ok) as u(seq, obj, q, ok)
        where u.obj = r.robj
        order by u.q, u.seq desc
      ) l
    ) z;

    -- Mastery rule v1: all three checks, evaluated explicitly.
    objective_mastered := objective_distinct >= v_min
                      and objective_window_correct >= v_required
                      and objective_recent5_correct >= v_crequired;

    v_pos := array_position(v_objectives, r.robj);
    if v_pos is not null then
      v_mastered[v_pos] := objective_mastered;
    end if;

    select count(*)::int into objectives_mastered from unnest(v_mastered) as m(flag) where m.flag;
    mastered_objective_ids := coalesce(
      array(select v_objectives[i] from generate_subscripts(v_mastered, 1) as i where v_mastered[i] order by i),
      '{}');
    overall_pct := case when objectives_total = 0 then 0
                        else round(100.0 * objectives_mastered / objectives_total, 2) end;
    return next;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Progress recomputation (live state). Caller holds the L5 lock.
-- Rebuilds objective_mastery, current_pct, effective_due_at and (graded) the
-- best score before the effective deadline (highest overall %, lowest
-- response_seq on ties; set even when that best is 0%). Optionally inserts
-- the snapshot for one response.
-- -----------------------------------------------------------------------------
create function private.recompute_progress(
  p_assignment_id uuid,
  p_student_id uuid,
  p_snapshot_response_id bigint default null
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_mode        public.assignment_mode;
  v_eff         timestamptz;
  v_objectives  uuid[];
  v_d           int[];
  v_w           int[];
  v_r5          int[];
  v_m           boolean[];
  v_pos         int;
  v_current     numeric(5,2) := 0;
  v_best_pct    numeric(5,2);
  v_best_id     bigint;
  v_best_seq    int;
  v_best_at     timestamptz;
  v_last        timestamptz;
  v_n           int;
  i             int;
  r             record;
begin
  if not exists (
    select 1 from public.assignment_progress p
    where p.assignment_id = p_assignment_id and p.student_id = p_student_id
  ) then
    return;
  end if;

  select a.mode into v_mode from public.assignments a where a.id = p_assignment_id;
  v_eff := private.effective_due_at(p_assignment_id, p_student_id);

  select coalesce(array_agg(ao.objective_id order by ao.position), '{}')
    into v_objectives
  from public.assignment_objectives ao
  where ao.assignment_id = p_assignment_id;
  v_n := cardinality(v_objectives);
  v_d := array_fill(0, array[v_n]);
  v_w := array_fill(0, array[v_n]);
  v_r5 := array_fill(0, array[v_n]);
  v_m := array_fill(false, array[v_n]);

  for r in select * from private.replay_mastery(p_assignment_id, p_student_id, null, false) loop
    v_pos := array_position(v_objectives, r.objective_id);
    v_d[v_pos] := r.objective_distinct;
    v_w[v_pos] := r.objective_window_correct;
    v_r5[v_pos] := r.objective_recent5_correct;
    v_m[v_pos] := r.objective_mastered;
    v_current := r.overall_pct;
    v_last := r.answered_at;

    if v_mode = 'graded' and r.answered_at <= v_eff
       and (v_best_pct is null or r.overall_pct > v_best_pct) then
      v_best_pct := r.overall_pct;
      v_best_id := r.response_id;
      v_best_seq := r.response_seq;
      v_best_at := r.answered_at;
    end if;

    if r.response_id = p_snapshot_response_id then
      insert into public.mastery_snapshots (
        response_id, assignment_id, student_id, response_seq, objectives_mastered,
        objectives_total, overall_pct, mastered_objective_ids, answered_at)
      values (
        r.response_id, p_assignment_id, p_student_id, r.response_seq, r.objectives_mastered,
        r.objectives_total, r.overall_pct, r.mastered_objective_ids, r.answered_at);
    end if;
  end loop;

  for i in 1..v_n loop
    insert into public.objective_mastery as om (
      assignment_id, student_id, objective_id, distinct_answered,
      window_correct, recent5_correct, is_mastered, updated_at)
    values (
      p_assignment_id, p_student_id, v_objectives[i], v_d[i], v_w[i], v_r5[i], v_m[i], clock_timestamp())
    on conflict (assignment_id, student_id, objective_id) do update
      set distinct_answered = excluded.distinct_answered,
          window_correct = excluded.window_correct,
          recent5_correct = excluded.recent5_correct,
          is_mastered = excluded.is_mastered,
          updated_at = excluded.updated_at;
  end loop;

  update public.assignment_progress p
     set current_pct = v_current,
         effective_due_at = v_eff,
         best_pct_before_due = v_best_pct,
         best_response_id = v_best_id,
         best_response_seq = v_best_seq,
         best_achieved_at = v_best_at,
         last_activity_at = greatest(p.last_activity_at, v_last)
   where p.assignment_id = p_assignment_id and p.student_id = p_student_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Question issuance (design §3.1 rotation + implementation-round decision:
-- round-robin, unmastered objectives first).
--
-- Per objective, candidates are ranked:
--   tier 0  pending: its latest issued item (in an earlier attempt) is unanswered
--   tier 1  never answered (random order)
--   tier 2  latest response wrong   (oldest first)  } only once every active
--   tier 3  latest response correct (oldest first)  } question has been answered
-- Selection order: unmastered objectives before mastered ones; within that,
-- round-robin by candidate rank and then objective position.
-- Caller holds L1, L3 (shared) and L5; this function takes L7 in id order.
-- -----------------------------------------------------------------------------
create function private.issue_questions(
  p_attempt_id uuid,
  p_assignment_id uuid,
  p_student_id uuid,
  p_count integer
)
returns integer
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_ids     uuid[];
  v_objs    uuid[];
  v_locked  int;
  v_try     int := 0;
begin
  loop
    v_try := v_try + 1;

    select array_agg(s.id order by s.ord), array_agg(s.objective_id order by s.ord)
      into v_ids, v_objs
    from (
      select rk.id, rk.objective_id,
             row_number() over (order by ob.mastered, rk.rk, ob.position) as ord
      from (
        select e.id, e.objective_id,
               row_number() over (
                 partition by e.objective_id
                 order by e.tier,
                          case when e.tier = 1 then random() end,
                          e.last_seq nulls first,
                          e.id
               ) as rk
        from (
          select c.*,
                 case when c.pending then 0
                      when c.never_answered then 1
                      when not c.last_correct then 2
                      else 3 end as tier
          from (
            select q.id, q.objective_id,
                   (lr.question_id is null) as never_answered,
                   coalesce(li.pending, false) as pending,
                   lr.response_seq as last_seq,
                   lr.is_correct as last_correct,
                   bool_or(lr.question_id is null) over (partition by q.objective_id) as objective_has_unanswered
            from public.assignment_objectives ao
            join public.questions q on q.objective_id = ao.objective_id and q.status = 'active'
            left join lateral (
              select qr.question_id, qr.response_seq, qr.is_correct
              from public.question_responses qr
              where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id
                and qr.question_id = q.id
              order by qr.response_seq desc
              limit 1
            ) lr on true
            left join lateral (
              select not exists (
                       select 1 from public.question_responses r2 where r2.attempt_item_id = ai.id
                     ) as pending
              from public.attempt_items ai
              where ai.assignment_id = p_assignment_id and ai.student_id = p_student_id
                and ai.question_id = q.id and ai.attempt_id <> p_attempt_id
              order by ai.issued_at desc, ai.id desc
              limit 1
            ) li on true
            where ao.assignment_id = p_assignment_id
          ) c
          -- Rotation: no re-issue while any active question is unanswered.
          where (not c.objective_has_unanswered) or c.never_answered or c.pending
        ) e
      ) rk
      join (
        select ao.objective_id, ao.position, coalesce(om.is_mastered, false) as mastered
        from public.assignment_objectives ao
        left join public.objective_mastery om
          on om.assignment_id = ao.assignment_id and om.student_id = p_student_id
         and om.objective_id = ao.objective_id
        where ao.assignment_id = p_assignment_id
      ) ob on ob.objective_id = rk.objective_id
    ) s
    where s.ord <= p_count;

    if v_ids is null then
      return 0;
    end if;

    -- L7: lock chosen questions in id order and re-check they are still active.
    select count(*) into v_locked
    from (
      select q.id from public.questions q
      where q.id = any (v_ids) and q.status = 'active'
      order by q.id
      for no key update
    ) l;

    exit when v_locked = cardinality(v_ids);
    if v_try >= 5 then
      raise exception 'mastery_lab: could not issue questions (pool changed concurrently); try again'
        using errcode = '40001';
    end if;
    -- Some were archived while we waited: re-pick with the committed state.
  end loop;

  update public.questions q
     set first_issued_at = clock_timestamp()
   where q.id = any (v_ids) and q.first_issued_at is null;

  insert into public.attempt_items (
    attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order)
  select p_attempt_id, p_student_id, p_assignment_id, c.objective_id, c.id, c.ord::int,
         (select array_agg(ch.id order by random())
            from public.question_choices ch where ch.question_id = c.id)
  from unnest(v_ids, v_objs) with ordinality as c(id, objective_id, ord);

  return cardinality(v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- Attempt payload. p_full = true: all items (unanswered without answers).
-- p_full = false: answered items only (read-only history) + unanswered count.
-- -----------------------------------------------------------------------------
create function private.attempt_payload(p_attempt_id uuid, p_full boolean)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'attempt_id', pa.id,
    'assignment_id', pa.assignment_id,
    'status', pa.status,
    'ended_reason', pa.ended_reason,
    'started_at', pa.started_at,
    'ended_at', pa.ended_at,
    'read_only', not p_full,
    'unanswered_count', (
      select count(*) from public.attempt_items ai
      where ai.attempt_id = pa.id
        and not exists (select 1 from public.question_responses qr where qr.attempt_item_id = ai.id)
    ),
    'items', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'item_id', ai.id,
                 'position', ai.position,
                 'objective_id', ai.objective_id,
                 'prompt', q.prompt,
                 'choices', (
                   select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body)
                                    order by array_position(ai.choice_order, ch.id))
                   from public.question_choices ch where ch.question_id = ai.question_id
                 ),
                 'answered', qr.id is not null
               )
               -- Feedback (correct answer, explanation) only for answered items.
               || case when qr.id is not null then jsonb_build_object(
                    'selected_choice_id', qr.selected_choice_id,
                    'is_correct', qr.is_correct,
                    'correct_choice_id', k.correct_choice_id,
                    'explanation', k.explanation,
                    'answered_at', qr.answered_at)
                  else '{}'::jsonb end
               order by ai.position)
      from public.attempt_items ai
      join public.questions q on q.id = ai.question_id
      left join public.question_responses qr on qr.attempt_item_id = ai.id
      left join public.question_answer_keys k on k.question_id = ai.question_id and qr.id is not null
      where ai.attempt_id = pa.id
        and (p_full or qr.id is not null)
    ), '[]'::jsonb)
  )
  from public.practice_attempts pa
  where pa.id = p_attempt_id;
$$;

-- Abandon one student's in-progress attempt on one assignment. Caller holds L5.
create function private.abandon_attempts(
  p_assignment_id uuid,
  p_student_id uuid,
  p_reason public.attempt_end_reason
)
returns void
language sql
volatile
set search_path = ''
as $$
  update public.practice_attempts pa
     set status = 'abandoned', ended_reason = p_reason, ended_at = clock_timestamp()
   where pa.assignment_id = p_assignment_id
     and pa.student_id = p_student_id
     and pa.status = 'in_progress';
$$;

-- -----------------------------------------------------------------------------
-- Finalization core (design §10). Caller holds L3 (exclusive) and the L5 lock
-- for this student. Idempotent. Returns 'finalized', 'already_finalized',
-- 'pending' or 'ineligible'.
-- Recalculates from raw responses and frozen answer keys, records every
-- difference from stored values as a discrepancy, and writes the
-- RECALCULATED result.
-- -----------------------------------------------------------------------------
create function private.finalize_student_core(
  p_assignment_id uuid,
  p_student_id uuid,
  p_actor uuid,
  p_method public.finalization_method
)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_a            record;
  v_eff          timestamptz;
  v_status       public.enrollment_status;
  v_total        int;
  v_count        int := 0;
  v_best_pct     numeric(5,2);
  v_best_m       int := 0;
  v_best_id      bigint;
  v_best_seq     int;
  v_best_at      timestamptz;
  v_last_id      bigint;
  v_last_seq     int;
  v_snap_pct     numeric(5,2);
  v_snap_id      bigint;
  v_snap_seq     int;
  v_prog         record;
  v_disc         jsonb := '[]'::jsonb;
  v_expected     int := 0;
  v_prev_at      timestamptz;
  v_rows         int;
  v_obj          uuid;
  r              record;
  s              record;
begin
  if exists (
    select 1 from public.assignment_results ar
    where ar.assignment_id = p_assignment_id and ar.student_id = p_student_id
  ) then
    return 'already_finalized';
  end if;

  select a.* into v_a from public.assignments a where a.id = p_assignment_id;
  if v_a.mode <> 'graded' then
    raise exception 'mastery_lab: formative assignments are never finalized';
  end if;

  v_eff := private.effective_due_at(p_assignment_id, p_student_id);
  if clock_timestamp() <= v_eff then
    return 'pending';
  end if;

  if not private.was_enrolled_during(v_a.class_id, p_student_id, v_a.opens_at, v_eff) then
    return 'ineligible';
  end if;

  select e.status into v_status
  from public.class_enrollments e
  where e.class_id = v_a.class_id and e.student_id = p_student_id;

  select count(*) into v_total from public.assignment_objectives ao where ao.assignment_id = p_assignment_id;

  -- Verify response ordering over ALL of the student's responses:
  -- response_seq must run 1..n and answered_at must never decrease.
  for r in
    select qr.id, qr.response_seq, qr.answered_at
    from public.question_responses qr
    where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id
    order by qr.response_seq, qr.id
  loop
    v_expected := v_expected + 1;
    if r.response_seq <> v_expected or (v_prev_at is not null and r.answered_at < v_prev_at) then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'response_order', 'response_id', r.id,
        'stored', jsonb_build_object('response_seq', r.response_seq, 'answered_at', r.answered_at),
        'recalculated', jsonb_build_object('response_seq', v_expected, 'min_answered_at', v_prev_at)));
    end if;
    v_prev_at := greatest(coalesce(v_prev_at, r.answered_at), r.answered_at);
  end loop;

  -- Recalculate from scratch: eligible responses only, regraded.
  for r in select * from private.replay_mastery(p_assignment_id, p_student_id, v_eff, true) loop
    v_count := v_count + 1;
    v_last_id := r.response_id;
    v_last_seq := r.response_seq;

    -- Highest overall %; earliest response_seq wins ties; set even at 0%.
    if v_best_id is null or r.overall_pct > v_best_pct then
      v_best_pct := r.overall_pct;
      v_best_m := r.objectives_mastered;
      v_best_id := r.response_id;
      v_best_seq := r.response_seq;
      v_best_at := r.answered_at;
    end if;

    if r.is_correct is distinct from r.stored_is_correct then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'regrade', 'response_id', r.response_id,
        'stored', jsonb_build_object('is_correct', r.stored_is_correct),
        'recalculated', jsonb_build_object('is_correct', r.is_correct)));
    end if;

    select ms.* into s from public.mastery_snapshots ms where ms.response_id = r.response_id;
    if not found then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'missing_snapshot', 'response_id', r.response_id,
        'stored', null,
        'recalculated', jsonb_build_object('overall_pct', r.overall_pct,
                                           'mastered_objective_ids', to_jsonb(r.mastered_objective_ids))));
    else
      if s.overall_pct <> r.overall_pct then
        v_disc := v_disc || jsonb_build_array(jsonb_build_object(
          'kind', 'snapshot_overall', 'response_id', r.response_id,
          'stored', jsonb_build_object('overall_pct', s.overall_pct),
          'recalculated', jsonb_build_object('overall_pct', r.overall_pct)));
      end if;
      -- One row per objective whose mastered state differs.
      for v_obj in
        select x from unnest(s.mastered_objective_ids) as x
        where x <> all (r.mastered_objective_ids)
        union
        select y from unnest(r.mastered_objective_ids) as y
        where y <> all (s.mastered_objective_ids)
      loop
        v_disc := v_disc || jsonb_build_array(jsonb_build_object(
          'kind', 'snapshot_objectives', 'response_id', r.response_id, 'objective_id', v_obj,
          'stored', jsonb_build_object('mastered', v_obj = any (s.mastered_objective_ids)),
          'recalculated', jsonb_build_object('mastered', v_obj = any (r.mastered_objective_ids))));
      end loop;
    end if;
  end loop;

  -- Best according to the stored snapshots (at or before the deadline).
  select ms.overall_pct, ms.response_id, ms.response_seq
    into v_snap_pct, v_snap_id, v_snap_seq
  from public.mastery_snapshots ms
  where ms.assignment_id = p_assignment_id and ms.student_id = p_student_id
    and ms.answered_at <= v_eff
  order by ms.overall_pct desc, ms.response_seq asc
  limit 1;

  if (v_snap_pct, v_snap_seq, v_snap_id) is distinct from
     (case when v_count > 0 then v_best_pct end, v_best_seq, v_best_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'best_score',
      'stored', jsonb_build_object('pct', v_snap_pct, 'response_seq', v_snap_seq, 'response_id', v_snap_id),
      'recalculated', jsonb_build_object('pct', case when v_count > 0 then v_best_pct end,
                                         'response_seq', v_best_seq, 'response_id', v_best_id)));
  end if;

  select p.best_pct_before_due, p.best_response_seq, p.best_response_id
    into v_prog
  from public.assignment_progress p
  where p.assignment_id = p_assignment_id and p.student_id = p_student_id;

  if (v_prog.best_pct_before_due, v_prog.best_response_seq, v_prog.best_response_id) is distinct from
     (case when v_count > 0 then v_best_pct end, v_best_seq, v_best_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'progress_best',
      'stored', jsonb_build_object('pct', v_prog.best_pct_before_due,
                                   'response_seq', v_prog.best_response_seq,
                                   'response_id', v_prog.best_response_id),
      'recalculated', jsonb_build_object('pct', case when v_count > 0 then v_best_pct end,
                                         'response_seq', v_best_seq, 'response_id', v_best_id)));
  end if;

  insert into public.assignment_results (
    assignment_id, student_id, class_id, assignment_mode, final_pct, objectives_mastered,
    objectives_total, best_response_id, best_response_seq, best_achieved_at,
    effective_due_at_used, eligible_response_count, last_eligible_response_id,
    last_eligible_response_seq, enrollment_status_at_finalization, snapshot_best_pct,
    snapshot_best_response_id, verification_mismatch, discrepancy_count,
    mastery_method_version, finalized_at, finalized_by, finalization_method)
  values (
    p_assignment_id, p_student_id, v_a.class_id, 'graded',
    case when v_count > 0 then v_best_pct else 0 end,
    case when v_count > 0 then v_best_m else 0 end,
    v_total, v_best_id, v_best_seq, v_best_at,
    v_eff, v_count, v_last_id, v_last_seq, v_status, v_snap_pct, v_snap_id,
    jsonb_array_length(v_disc) > 0, jsonb_array_length(v_disc),
    v_a.mastery_method_version, clock_timestamp(),
    case when p_method = 'teacher' then p_actor end, p_method)
  on conflict (assignment_id, student_id) do nothing;

  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    return 'already_finalized';
  end if;

  insert into public.assignment_result_discrepancies (
    assignment_id, student_id, kind, response_id, objective_id, stored_value, recalculated_value)
  select p_assignment_id, p_student_id, (d ->> 'kind')::public.discrepancy_kind,
         (d ->> 'response_id')::bigint, (d ->> 'objective_id')::uuid,
         d -> 'stored', d -> 'recalculated'
  from jsonb_array_elements(v_disc) as d;

  return 'finalized';
end;
$$;

-- =============================================================================
-- RLS helper functions (9). SECURITY DEFINER so policies never recurse through
-- other tables' RLS; each answers only about auth.uid().
-- =============================================================================

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role = 'admin'
  );
$$;

create function private.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
    where ur.user_id = (select auth.uid()) and ur.role = 'teacher'
  );
$$;

create function private.is_class_teacher(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.teacher_id = (select auth.uid())
  );
$$;

create function private.is_active_student(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.class_enrollments e
    where e.class_id = p_class_id and e.student_id = (select auth.uid()) and e.status = 'active'
  );
$$;

create function private.has_enrollment(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.class_enrollments e
    where e.class_id = p_class_id and e.student_id = (select auth.uid())
  );
$$;

-- History = any attempt, progress row or result for the assignment
-- (an attempt with zero responses counts).
create function private.has_history(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.practice_attempts pa
                 where pa.assignment_id = p_assignment_id and pa.student_id = (select auth.uid()))
      or exists (select 1 from public.assignment_progress p
                 where p.assignment_id = p_assignment_id and p.student_id = (select auth.uid()))
      or exists (select 1 from public.assignment_results ar
                 where ar.assignment_id = p_assignment_id and ar.student_id = (select auth.uid()));
$$;

create function private.can_read_assignment(p_assignment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.assignments a
    join public.classes c on c.id = a.class_id
    where a.id = p_assignment_id
      and (
        c.teacher_id = (select auth.uid())
        or (
          a.archived_at is null and c.archived_at is null and a.opens_at <= now()
          and exists (select 1 from public.class_enrollments e
                      where e.class_id = a.class_id and e.student_id = (select auth.uid())
                        and e.status = 'active')
        )
      )
  )
  or private.has_history(p_assignment_id);
$$;

create function private.can_read_review(p_review_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.reviews r
                 where r.id = p_review_id and r.teacher_id = (select auth.uid()))
      or exists (select 1 from public.assignments a
                 where a.review_id = p_review_id and private.can_read_assignment(a.id));
$$;

create function private.can_read_objective(p_objective_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = (select auth.uid()))
      or exists (select 1 from public.assignment_objectives ao
                 where ao.objective_id = p_objective_id and private.can_read_assignment(ao.assignment_id));
$$;
