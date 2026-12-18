-- Practice progress follows a student to a new period
-- (docs/carry-progress-design.md).
--
-- When a teacher moves a student, each practice both periods have continues in
-- the new one: the same answers, with the dates they were really given. Nothing
-- is copied or rewritten. carried_progress says "start from these answers of
-- the old period"; the old period's record, levels and grade stay as they were.
--
-- Adds: 2 empty tables, 1 view, 2 functions, 1 column on assignment_progress
-- and 2 on assignment_results (defaults say "nothing carried"). Replaces the
-- functions that work out levels, grades and the next card; a student with
-- nothing carried gets exactly what they got before. Students moved before this
-- migration stay as they are. Undo: put the functions back and drop the rest.

-- ---------------------------------------------------------------------------
-- 1. What was carried
-- ---------------------------------------------------------------------------

create table public.carried_progress (
  id                   bigint generated always as identity primary key,
  -- The practice in the new period, and the one the answers were given in.
  assignment_id        uuid not null references public.assignments (id) on delete restrict,
  student_id           uuid not null references public.profiles (id) on delete restrict,
  from_assignment_id   uuid not null references public.assignments (id) on delete restrict,
  -- Their answers there after the first id (0: from the start), up to and
  -- including the second. Moving again adds a row for the newer answers.
  after_response_id    bigint not null default 0 check (after_response_id >= 0),
  through_response_id  bigint not null,
  moved_at             timestamptz not null,
  moved_by             uuid not null references public.profiles (id) on delete restrict,
  constraint carried_progress_other_period check (from_assignment_id <> assignment_id),
  constraint carried_progress_range check (through_response_id > after_response_id),
  constraint carried_progress_once unique (assignment_id, student_id, from_assignment_id, through_response_id),
  constraint carried_progress_progress_fk foreign key (assignment_id, student_id)
    references public.assignment_progress (assignment_id, student_id) on delete restrict,
  constraint carried_progress_through_fk foreign key (through_response_id, from_assignment_id, student_id)
    references public.question_responses (id, assignment_id, student_id) on delete restrict
);
create index carried_progress_student_idx on public.carried_progress (student_id);
create index carried_progress_from_idx on public.carried_progress (from_assignment_id, student_id);
create index carried_progress_through_idx on public.carried_progress (through_response_id);
create index carried_progress_moved_by_idx on public.carried_progress (moved_by);

-- The practice's % over time as it stood at the move, one row per change, for
-- late work and Grade locks. Later answers have mastery_snapshots, as always.
create table public.carried_progress_steps (
  assignment_id  uuid not null,
  student_id     uuid not null,
  moved_at       timestamptz not null,
  ord            integer not null check (ord >= 1),
  answered_at    timestamptz not null,
  overall_pct    numeric(5,2) not null check (overall_pct between 0 and 100),
  primary key (assignment_id, student_id, moved_at, ord),
  constraint carried_progress_steps_progress_fk foreign key (assignment_id, student_id)
    references public.assignment_progress (assignment_id, student_id) on delete restrict
);
create index carried_progress_steps_student_idx on public.carried_progress_steps (student_id);

alter table public.carried_progress enable row level security;
alter table public.carried_progress_steps enable row level security;
revoke all on public.carried_progress, public.carried_progress_steps from public, anon, authenticated, service_role;
grant select on public.carried_progress, public.carried_progress_steps to authenticated;

create policy carried_progress_select on public.carried_progress for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                     where a.id = carried_progress.assignment_id and a.teacher_id = (select auth.uid())));
create policy carried_progress_steps_select on public.carried_progress_steps for select to authenticated
  using (student_id = (select auth.uid())
         or exists (select 1 from public.assignments a
                     where a.id = carried_progress_steps.assignment_id and a.teacher_id = (select auth.uid())));

create trigger carried_progress_append_only before update or delete on public.carried_progress
  for each row execute function private.tg_append_only();
create trigger carried_progress_steps_append_only before update or delete on public.carried_progress_steps
  for each row execute function private.tg_append_only();

-- The best score can now come from a carried answer. That answer belongs to the
-- old period's record, so only its date is kept here.
alter table public.assignment_progress
  add column best_carried boolean not null default false,
  drop constraint assignment_progress_best_together,
  add constraint assignment_progress_best_together check (
    case when best_carried
         then best_pct_before_due is not null and best_achieved_at is not null
              and best_response_id is null and best_response_seq is null
         else num_nulls(best_pct_before_due, best_response_id, best_response_seq, best_achieved_at) in (0, 4)
    end);

alter table public.assignment_results
  add column best_carried boolean not null default false,
  add column carried_response_count integer not null default 0 check (carried_response_count >= 0),
  drop constraint assignment_results_best_together,
  add constraint assignment_results_best_together check (
    case when best_carried
         then carried_response_count > 0 and best_achieved_at is not null
              and best_response_id is null and best_response_seq is null
         else num_nulls(best_response_id, best_response_seq, best_achieved_at) in (0, 3)
    end),
  drop constraint assignment_results_best_iff_eligible,
  add constraint assignment_results_best_iff_eligible check (
    best_carried or (best_response_id is null) = (eligible_response_count = 0)),
  drop constraint assignment_results_no_responses_zero,
  add constraint assignment_results_no_responses_zero check (
    eligible_response_count + carried_response_count > 0 or (final_pct = 0 and objectives_mastered = 0));

-- ---------------------------------------------------------------------------
-- 2. The answers a practice counts: its own, and the carried ones
-- ---------------------------------------------------------------------------

create view public.practice_answers with (security_invoker = true) as
  select qr.assignment_id, qr.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, false as carried
    from public.question_responses qr
  union all
  select cp.assignment_id, cp.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, true
    from public.carried_progress cp
    join public.question_responses qr
      on qr.assignment_id = cp.from_assignment_id and qr.student_id = cp.student_id
     and qr.id > cp.after_response_id and qr.id <= cp.through_response_id
    -- Only the skills the practice has in this period.
    join public.assignment_objectives ao
      on ao.assignment_id = cp.assignment_id and ao.objective_id = qr.objective_id;
revoke all on public.practice_answers from public, anon, authenticated, service_role;
grant select on public.practice_answers to authenticated;

create or replace view public.my_recent_answers with (security_invoker = true) as
  select x.assignment_id, x.objective_id, x.recency, x.is_correct, x.answered_at
    from (
      select l.assignment_id, l.objective_id, l.is_correct, l.answered_at,
             row_number() over (partition by l.assignment_id, l.objective_id order by l.answered_at desc, l.id desc)::int as recency
        from (
          select distinct on (qr.assignment_id, qr.objective_id, qr.question_id)
                 qr.assignment_id, qr.objective_id, qr.is_correct, qr.answered_at, qr.id
            from public.practice_answers qr
           where qr.student_id = (select auth.uid())
           order by qr.assignment_id, qr.objective_id, qr.question_id, qr.answered_at desc, qr.id desc
        ) l
    ) x
   where x.recency <= 10;

create or replace view public.student_objective_fluency with (security_invoker = true) as
  with correct as (
    select qr.assignment_id, qr.student_id, qr.objective_id, qr.response_ms,
           lag(qr.response_ms) over (partition by qr.assignment_id, qr.student_id, qr.question_id
                                     order by qr.answered_at, qr.id) as previous_ms
      from public.practice_answers qr
     where qr.is_correct
  ), repeats as (
    select c.assignment_id, c.student_id, c.objective_id,
           count(*) filter (where c.response_ms is not null and c.previous_ms is not null
                              and c.response_ms::numeric <= 1.10 * c.previous_ms::numeric) as qualifying_repeats
      from correct c
     group by c.assignment_id, c.student_id, c.objective_id
  )
  select om.assignment_id, om.student_id, om.objective_id, om.is_mastered,
         coalesce(r.qualifying_repeats, 0)::int as qualifying_repeats,
         om.is_mastered and coalesce(r.qualifying_repeats, 0) >= 3 as is_fluent
    from public.objective_mastery om
    left join repeats r
      on r.assignment_id = om.assignment_id and r.student_id = om.student_id and r.objective_id = om.objective_id;

-- The practice's % over time: what stood at the last move, then each answer since.
create function private.practice_steps(p_assignment_id uuid, p_student_id uuid)
returns table (part int, ord int, answered_at timestamptz, overall_pct numeric)
language sql stable
set search_path = ''
as $$
  with moved as (
    select max(cs.moved_at) as at from public.carried_progress_steps cs
     where cs.assignment_id = p_assignment_id and cs.student_id = p_student_id
  )
  select 0, cs.ord, cs.answered_at, cs.overall_pct
    from public.carried_progress_steps cs
   where cs.assignment_id = p_assignment_id and cs.student_id = p_student_id
     and cs.moved_at = (select m.at from moved m)
  union all
  select 1, ms.response_seq, ms.answered_at, ms.overall_pct
    from public.mastery_snapshots ms
   where ms.assignment_id = p_assignment_id and ms.student_id = p_student_id
     and ((select m.at from moved m) is null or ms.answered_at > (select m.at from moved m));
$$;
revoke all on function private.practice_steps(uuid, uuid) from public, anon;
grant execute on function private.practice_steps(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Levels, grades and the next card
-- ---------------------------------------------------------------------------

-- The return type gains a column, so it is dropped and made again.
drop function private.replay_mastery(uuid, uuid, timestamptz, boolean);
CREATE OR REPLACE FUNCTION private.replay_mastery(p_assignment_id uuid, p_student_id uuid, p_until timestamp with time zone, p_regrade boolean)
 RETURNS TABLE(response_id bigint, response_seq integer, answered_at timestamp with time zone, objective_id uuid, question_id uuid, is_correct boolean, stored_is_correct boolean, objective_distinct integer, objective_window_correct integer, objective_recent5_correct integer, objective_mastered boolean, objectives_mastered integer, objectives_total integer, overall_pct numeric, mastered_objective_ids uuid[], carried boolean)
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_n          int := 0;
  v_linked     boolean;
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

  v_linked := exists (select 1 from public.carried_progress cp
                       where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id);

  -- Answers carried from another period first or in between, by the date they
  -- were really given; with none, exactly the order of the answer record.
  for r in
    select qr.id as rid, qr.response_seq as rseq, qr.answered_at as rat,
           qr.objective_id as robj, qr.question_id as rq, qr.is_correct as rstored, qr.carried as rcarried,
           coalesce(qr.selected_choice_id = k.correct_choice_id, false) as rregraded
    from public.practice_answers qr
    left join public.question_answer_keys k on k.question_id = qr.question_id
    where qr.assignment_id = p_assignment_id
      and qr.student_id = p_student_id
      and (p_until is null or qr.answered_at <= p_until)
    order by case when v_linked then qr.answered_at end, case when v_linked then qr.id end, qr.response_seq
  loop
    response_id := r.rid;
    response_seq := case when r.rcarried then null else r.rseq end;
    carried := r.rcarried;
    answered_at := r.rat;
    objective_id := r.robj;
    question_id := r.rq;
    stored_is_correct := r.rstored;
    is_correct := case when p_regrade then r.rregraded else r.rstored end;

    v_n := v_n + 1;
    v_seq := v_seq || v_n;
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
$function$;
revoke all on function private.replay_mastery(uuid, uuid, timestamptz, boolean) from public, anon, authenticated;

CREATE OR REPLACE FUNCTION private.recompute_progress(p_assignment_id uuid, p_student_id uuid, p_snapshot_response_id bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_best_c      boolean := false;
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
      -- A carried answer belongs to the old period's record: only its date is kept.
      v_best_c := r.carried;
      v_best_id := case when r.carried then null else r.response_id end;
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
         best_carried = v_best_c,
         last_activity_at = greatest(p.last_activity_at, v_last)
   where p.assignment_id = p_assignment_id and p.student_id = p_student_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.finalize_student_core(p_assignment_id uuid, p_student_id uuid, p_actor uuid, p_method finalization_method)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_best_c       boolean := false;
  v_has_best     boolean := false;
  v_carried      int := 0;
  v_moved        timestamptz;
  v_own          boolean;
  v_chk_pct      numeric(5,2);
  v_chk_id       bigint;
  v_chk_seq      int;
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

  -- Snapshots taken before earlier work was carried in didn't know about it, so
  -- only the ones taken since are compared.
  select max(cp.moved_at) into v_moved
  from public.carried_progress cp
  where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id;

  -- Recalculate from scratch: eligible responses only, regraded.
  for r in select * from private.replay_mastery(p_assignment_id, p_student_id, v_eff, true) loop
    if r.carried then
      v_carried := v_carried + 1;
    else
      v_count := v_count + 1;
      v_last_id := r.response_id;
      v_last_seq := r.response_seq;
    end if;

    -- Highest overall %; earliest response_seq wins ties; set even at 0%.
    if not v_has_best or r.overall_pct > v_best_pct then
      v_has_best := true;
      v_best_c := r.carried;
      v_best_pct := r.overall_pct;
      v_best_m := r.objectives_mastered;
      v_best_id := case when r.carried then null else r.response_id end;
      v_best_seq := r.response_seq;
      v_best_at := r.answered_at;
    end if;

    -- The old period's record checks its own answers.
    continue when r.carried;
    v_own := v_moved is null or r.answered_at > v_moved;
    if v_own and (v_chk_id is null or r.overall_pct > v_chk_pct) then
      v_chk_pct := r.overall_pct;
      v_chk_id := r.response_id;
      v_chk_seq := r.response_seq;
    end if;

    if r.is_correct is distinct from r.stored_is_correct then
      v_disc := v_disc || jsonb_build_array(jsonb_build_object(
        'kind', 'regrade', 'response_id', r.response_id,
        'stored', jsonb_build_object('is_correct', r.stored_is_correct),
        'recalculated', jsonb_build_object('is_correct', r.is_correct)));
    end if;

    continue when not v_own;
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
    and (v_moved is null or ms.answered_at > v_moved)
  order by ms.overall_pct desc, ms.response_seq asc
  limit 1;

  if (v_snap_pct, v_snap_seq, v_snap_id) is distinct from (v_chk_pct, v_chk_seq, v_chk_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'best_score',
      'stored', jsonb_build_object('pct', v_snap_pct, 'response_seq', v_snap_seq, 'response_id', v_snap_id),
      'recalculated', jsonb_build_object('pct', v_chk_pct, 'response_seq', v_chk_seq, 'response_id', v_chk_id)));
  end if;

  select p.best_pct_before_due, p.best_response_seq, p.best_response_id
    into v_prog
  from public.assignment_progress p
  where p.assignment_id = p_assignment_id and p.student_id = p_student_id;

  if (v_prog.best_pct_before_due, v_prog.best_response_seq, v_prog.best_response_id) is distinct from
     (case when v_has_best then v_best_pct end, v_best_seq, v_best_id) then
    v_disc := v_disc || jsonb_build_array(jsonb_build_object(
      'kind', 'progress_best',
      'stored', jsonb_build_object('pct', v_prog.best_pct_before_due,
                                   'response_seq', v_prog.best_response_seq,
                                   'response_id', v_prog.best_response_id),
      'recalculated', jsonb_build_object('pct', case when v_has_best then v_best_pct end,
                                         'response_seq', v_best_seq, 'response_id', v_best_id)));
  end if;

  insert into public.assignment_results (
    assignment_id, student_id, class_id, assignment_mode, final_pct, objectives_mastered,
    objectives_total, best_response_id, best_response_seq, best_achieved_at,
    effective_due_at_used, eligible_response_count, last_eligible_response_id,
    last_eligible_response_seq, enrollment_status_at_finalization, snapshot_best_pct,
    snapshot_best_response_id, verification_mismatch, discrepancy_count,
    mastery_method_version, finalized_at, finalized_by, finalization_method,
    best_carried, carried_response_count)
  values (
    p_assignment_id, p_student_id, v_a.class_id, 'graded',
    case when v_has_best then v_best_pct else 0 end,
    case when v_has_best then v_best_m else 0 end,
    v_total, v_best_id, v_best_seq, v_best_at,
    v_eff, v_count, v_last_id, v_last_seq, v_status, v_snap_pct, v_snap_id,
    jsonb_array_length(v_disc) > 0, jsonb_array_length(v_disc),
    v_a.mastery_method_version, clock_timestamp(),
    case when p_method = 'teacher' then p_actor end, p_method,
    v_best_c, v_carried)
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
$function$;

CREATE OR REPLACE FUNCTION private.practice_pct_at_lock(p_assignment_id uuid, p_student_id uuid, p_lock timestamp with time zone)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce((
    select st.overall_pct from private.practice_steps(p_assignment_id, p_student_id) st
     where st.answered_at <= p_lock
     order by st.part desc, st.ord desc limit 1), 0)
   where p_student_id = (select auth.uid())
      or exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = (select auth.uid()))
      or (select auth.uid()) is null;
$function$;

CREATE OR REPLACE FUNCTION private.practice_policy_grade(p jsonb, p_assignment_id uuid, p_student_id uuid, p_due timestamp with time zone, p_final numeric, p_before_due numeric, p_current numeric, p_waived boolean)
 RETURNS TABLE(grade numeric, late_deduction numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_base    numeric;
  v_reached numeric;
  v_total   numeric;
  v_snap    record;
  v_points  numeric;
  v_lowest  numeric;
  v_lock    timestamptz := private.practice_lock_at(p_assignment_id, p_student_id);
begin
  if p is null or p_due is null then
    return;
  end if;
  if p_student_id is distinct from (select auth.uid()) and (select auth.uid()) is not null
     and not exists (select 1 from public.assignments a where a.id = p_assignment_id and a.teacher_id = (select auth.uid())) then
    return;
  end if;
  -- Past the lock, only work up to it counts (§8.3).
  if v_lock is not null and now() >= v_lock then
    p_current := private.practice_pct_at_lock(p_assignment_id, p_student_id, v_lock);
  else
    v_lock := null;
  end if;
  if p_before_due is null and coalesce(p_current, 0) <= 0 then
    grade := private.missing_grade(p);
    late_deduction := 0;
    return next;
    return;
  end if;
  v_base := coalesce(p_final, p_before_due, 0);
  v_reached := v_base;
  v_total := v_base;
  for v_snap in
    select st.overall_pct, st.answered_at
      from private.practice_steps(p_assignment_id, p_student_id) st
     where st.answered_at > p_due
       and (v_lock is null or st.answered_at <= v_lock)
     order by st.part, st.ord
  loop
    if v_snap.overall_pct > v_reached then
      v_points := case when coalesce(p_waived, false) then 0 else private.late_points(p, p_due, v_snap.answered_at) end;
      v_total := v_total + (v_snap.overall_pct - v_reached) * (1 - v_points / 100);
      v_reached := v_snap.overall_pct;
    end if;
  end loop;
  if v_reached > v_base and not coalesce(p_waived, false) then
    v_lowest := coalesce((p ->> 'lowest_percent')::numeric, 0);
    v_total := greatest(v_total, least(v_reached, v_lowest));
  end if;
  grade := round(v_total, 2);
  late_deduction := round(v_reached - v_total, 2);
  return next;
end;
$function$;

-- Cards answered in the old period are already seen.
CREATE OR REPLACE FUNCTION private.deal_card(p_attempt_id uuid, p_assignment_id uuid, p_student_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_dealt     int;
  v_objective uuid;
  v_question  uuid;
  v_shuffle   boolean;
  v_item      uuid;
  v_try       int := 0;
begin
  select count(*) into v_dealt from public.attempt_items ai where ai.attempt_id = p_attempt_id;

  loop
    v_try := v_try + 1;

    with obj as (
      select ao.objective_id, ao.position,
             coalesce(om.is_mastered, false) as mastered,
             (select max(ai.position) from public.attempt_items ai
               where ai.attempt_id = p_attempt_id and ai.objective_id = ao.objective_id) as last_pos
      from public.assignment_objectives ao
      left join public.objective_mastery om
        on om.assignment_id = ao.assignment_id and om.student_id = p_student_id
       and om.objective_id = ao.objective_id
      where ao.assignment_id = p_assignment_id
    ), g as (
      select bool_or(o.mastered) as any_m, bool_or(not o.mastered) as any_u from obj o
    )
    select o.objective_id into v_objective
    from obj o cross join g
    where o.mastered = case when g.any_m and g.any_u then (v_dealt + 1) % 4 = 0 else g.any_m end
    order by o.last_pos nulls first, o.position
    limit 1;
    if v_objective is null then
      return null;
    end if;

    with recent as (
      select ai.question_id
      from public.attempt_items ai
      where ai.student_id = p_student_id
        and (ai.assignment_id = p_assignment_id
             or ai.assignment_id in (select cp.from_assignment_id from public.carried_progress cp
                                      where cp.assignment_id = p_assignment_id and cp.student_id = p_student_id))
      order by ai.issued_at desc, ai.position desc
      limit 5
    ), cand as (
      select q.id,
             (lr.question_id is null) as never_answered,
             coalesce(li.pending, false) as pending,
             lr.answered_at as last_at,
             lr.id as last_id,
             lr.is_correct as last_correct,
             exists (select 1 from recent r where r.question_id = q.id) as is_recent
      from public.questions q
      left join lateral (
        select qr.question_id, qr.id, qr.answered_at, qr.is_correct
        from public.practice_answers qr
        where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id and qr.question_id = q.id
        order by qr.answered_at desc, qr.id desc
        limit 1
      ) lr on true
      left join lateral (
        select not exists (select 1 from public.question_responses r2 where r2.attempt_item_id = ai.id) as pending
        from public.attempt_items ai
        where ai.assignment_id = p_assignment_id and ai.student_id = p_student_id
          and ai.question_id = q.id and ai.attempt_id <> p_attempt_id
        order by ai.issued_at desc, ai.id desc
        limit 1
      ) li on true
      where q.objective_id = v_objective and q.status = 'active'
        and not private.question_held(q.id)
    ), f as (
      select bool_or(c.never_answered) as has_unanswered from cand c
    )
    select c.id into v_question
    from cand c cross join f
    order by c.is_recent,
             (f.has_unanswered and not (c.never_answered or c.pending)),
             case when c.pending then 0 when c.never_answered then 1 when not c.last_correct then 2 else 3 end,
             case when c.never_answered and not c.pending then random() end,
             c.last_at nulls first,
             c.last_id nulls first,
             c.id
    limit 1;
    if v_question is null then
      return null;
    end if;

    select q.shuffle_choices into v_shuffle
    from public.questions q
    where q.id = v_question and q.status = 'active'
    for no key update;
    exit when found;
    if v_try >= 5 then
      raise exception 'mastery_lab: could not deal a card (pool changed concurrently); try again' using errcode = '40001';
    end if;
  end loop;

  update public.questions q
     set first_issued_at = clock_timestamp()
   where q.id = v_question and q.first_issued_at is null;

  insert into public.attempt_items (
    attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order)
  values (
    p_attempt_id, p_student_id, p_assignment_id, v_objective, v_question,
    coalesce((select max(ai.position) from public.attempt_items ai where ai.attempt_id = p_attempt_id), 0) + 1,
    (select array_agg(ch.id order by case when v_shuffle then random() end, ch.position)
       from public.question_choices ch where ch.question_id = v_question))
  returning id into v_item;
  return v_item;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Moving
-- ---------------------------------------------------------------------------

-- Links every practice both periods have. Called by move_student_period with
-- its locks held and the student already in the new period.
create function private.carry_progress(p_student_id uuid, p_from_class_id uuid, p_to_class_id uuid, p_actor uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at   timestamptz := clock_timestamp();
  v_rows int;
  r      record;
begin
  for r in
    select t.id as to_id, f.id as from_id, t.mode
      from public.assignments t
      join public.assignments f on f.review_id = t.review_id and f.class_id = p_from_class_id
     where t.class_id = p_to_class_id and t.archived_at is null
     order by t.id
  loop
    -- Nothing answered there, on a skill the new one has: nothing to carry.
    continue when not exists (
      select 1 from public.practice_answers pa
        join public.assignment_objectives ao on ao.assignment_id = r.to_id and ao.objective_id = pa.objective_id
       where pa.assignment_id = r.from_id and pa.student_id = p_student_id);

    insert into public.assignment_progress (assignment_id, student_id, class_id, assignment_mode, effective_due_at)
    values (r.to_id, p_student_id, p_to_class_id, r.mode, private.effective_due_at(r.to_id, p_student_id))
    on conflict (assignment_id, student_id) do nothing;

    -- Answers given in the old period, and any that were carried into it
    -- (but not this period's own), past what was carried before.
    insert into public.carried_progress (
      assignment_id, student_id, from_assignment_id, after_response_id, through_response_id, moved_at, moved_by)
    select r.to_id, p_student_id, x.source_id, coalesce(h.through_id, 0), x.through_id, v_at, p_actor
      from (
        select r.from_id as source_id, max(qr.id) as through_id
          from public.question_responses qr
         where qr.assignment_id = r.from_id and qr.student_id = p_student_id
        union all
        select cp.from_assignment_id, max(cp.through_response_id)
          from public.carried_progress cp
         where cp.assignment_id = r.from_id and cp.student_id = p_student_id
           and cp.from_assignment_id <> r.to_id
         group by cp.from_assignment_id
      ) x
      left join lateral (
        select max(cp.through_response_id) as through_id
          from public.carried_progress cp
         where cp.assignment_id = r.to_id and cp.student_id = p_student_id and cp.from_assignment_id = x.source_id
      ) h on true
     where x.through_id is not null and x.through_id > coalesce(h.through_id, 0);
    get diagnostics v_rows = row_count;
    continue when v_rows = 0;

    insert into public.carried_progress_steps (assignment_id, student_id, moved_at, ord, answered_at, overall_pct)
    select r.to_id, p_student_id, v_at, row_number() over (order by s.n)::int, s.answered_at, s.overall_pct
      from (
        select z.n, z.answered_at, z.overall_pct, lag(z.overall_pct) over (order by z.n) as before_pct
          from private.replay_mastery(r.to_id, p_student_id, null, false) with ordinality
               as z(response_id, response_seq, answered_at, objective_id, question_id, is_correct, stored_is_correct,
                    objective_distinct, objective_window_correct, objective_recent5_correct, objective_mastered,
                    objectives_mastered, objectives_total, overall_pct, mastered_objective_ids, carried, n)
      ) s
     where s.before_pct is null or s.overall_pct <> s.before_pct;

    perform private.recompute_progress(r.to_id, p_student_id);
  end loop;
end;
$$;
revoke all on function private.carry_progress(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- The same move as before, then the progress. It also locks the new period's
-- practices, because their progress is written.

CREATE OR REPLACE FUNCTION public.move_student_period(p_student_id uuid, p_from_class_id uuid, p_to_class_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid        uuid := private.require_role('teacher');
  v_class      uuid;
  v_assignment uuid;
  v_status     public.enrollment_status;
begin
  if p_from_class_id = p_to_class_id
     or not exists (select 1 from public.classes f
                      join public.classes t on t.course_id = f.course_id
                     where f.id = p_from_class_id and t.id = p_to_class_id
                       and f.teacher_id = v_uid and t.teacher_id = v_uid)
     or not exists (select 1 from public.class_enrollments e
                     where e.class_id = p_from_class_id and e.student_id = p_student_id) then
    perform private.deny();
  end if;

  perform private.lock_user(p_student_id);                                        -- L0
  for v_class in
    select c.id from public.classes c where c.id in (p_from_class_id, p_to_class_id) order by c.id
  loop
    if v_class = p_from_class_id then
      perform 1 from public.classes c where c.id = v_class for no key update;     -- L1 x
    else
      perform 1 from public.classes c where c.id = v_class for share;             -- L1 sh
    end if;
  end loop;

  if exists (select 1 from public.classes c
               join public.courses co on co.id = c.course_id
              where c.id = p_to_class_id and (c.archived_at is not null or co.archived_at is not null)) then
    raise exception 'mastery_lab: the new period is archived' using errcode = '22023';
  end if;

  -- Skills and Due dates hold still while progress is worked out.
  perform 1 from public.assignments a where a.class_id = p_to_class_id order by a.id for share;  -- L3 sh

  for v_assignment in                                                             -- L5, sorted by key
    select a.id from public.assignments a
     where a.class_id in (p_from_class_id, p_to_class_id)
     order by private.student_lock_key(a.id, p_student_id)
  loop
    perform private.lock_student(v_assignment, p_student_id);
  end loop;

  perform 1 from public.class_enrollments e                                       -- L6 x, by period id
   where e.class_id in (p_from_class_id, p_to_class_id) and e.student_id = p_student_id
   order by e.class_id
   for no key update;

  if not exists (select 1 from public.class_enrollments e
                  where e.class_id = p_from_class_id and e.student_id = p_student_id and e.status = 'active') then
    raise exception 'mastery_lab: student is not actively enrolled' using errcode = '22023';
  end if;
  select e.status into v_status
    from public.class_enrollments e
   where e.class_id = p_to_class_id and e.student_id = p_student_id;
  if v_status = 'active' then
    raise exception 'mastery_lab: student is already in that period' using errcode = '22023';
  end if;

  -- Out of the old period, exactly as remove_student does.
  update public.class_enrollments e
     set status = 'removed', removed_at = clock_timestamp()
   where e.class_id = p_from_class_id and e.student_id = p_student_id;
  insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
  values (p_from_class_id, p_student_id, 'removed', v_uid);
  for v_assignment in select a.id from public.assignments a where a.class_id = p_from_class_id loop
    perform private.abandon_attempts(v_assignment, p_student_id, 'student_removed');
  end loop;

  -- Into the new one: a first enrollment, or back into one they left.
  if v_status is null then
    insert into public.class_enrollments (class_id, student_id) values (p_to_class_id, p_student_id);
    -- The marker that lets the trigger accept a teacher-recorded "joined",
    -- for this period and student only, cleared straight after.
    perform set_config('mastery_lab.moving_in', p_to_class_id::text || ':' || p_student_id::text, true);
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (p_to_class_id, p_student_id, 'joined', v_uid);
    perform set_config('mastery_lab.moving_in', '', true);
  else
    update public.class_enrollments e
       set status = 'active', removed_at = null
     where e.class_id = p_to_class_id and e.student_id = p_student_id;
    insert into public.class_enrollment_events (class_id, student_id, event, actor_id)
    values (p_to_class_id, p_student_id, 'restored', v_uid);
  end if;

  perform private.carry_progress(p_student_id, p_from_class_id, p_to_class_id, v_uid);
end;
$function$;
