-- The second rule for Proficient: 2 Hard questions right among the last 10
-- (docs/game-mode-path-rule-design.md). NOT approved to go live.
--
-- Built but switched off: private.practice_rule_for() says which rule a newly
-- assigned practice gets, and it answers 1, today's rule, for every class.
-- Every practice already assigned stays on rule 1 for good, because the
-- database refuses to change a practice's rule.
--
-- Adds columns whose defaults mean "nothing Hard, nothing required". Changes
-- no stored answer, level, score or grade. Undo: leave the switch off, or put
-- the functions back and drop the columns.

-- ---------------------------------------------------------------------------
-- 1. Which questions are Hard
-- ---------------------------------------------------------------------------

alter table public.questions
  add column difficulty text check (difficulty in ('easy', 'hard')),
  -- Who said so. STEMwise's suggestions come with a later step.
  add column difficulty_source text check (difficulty_source in ('teacher', 'suggested')),
  add constraint questions_difficulty_together check ((difficulty is null) = (difficulty_source is null));
comment on column public.questions.difficulty is 'Easy, Hard, or not set (counts as Easy).';

-- A copy or a new version of a question keeps its label.
create function private.tg_questions_copy_difficulty()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.difficulty is null and (new.copied_from_id is not null or new.revised_from_id is not null) then
    select q.difficulty, q.difficulty_source into new.difficulty, new.difficulty_source
      from public.questions q where q.id = coalesce(new.copied_from_id, new.revised_from_id);
  end if;
  return new;
end;
$$;
revoke all on function private.tg_questions_copy_difficulty() from public, anon, authenticated;
create trigger questions_copy_difficulty before insert on public.questions
  for each row execute function private.tg_questions_copy_difficulty();

create function public.set_question_difficulty(p_question_id uuid, p_difficulty text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_objective uuid;
begin
  select q.objective_id into v_objective
    from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_objective is null then
    perform private.deny();
  end if;
  if p_difficulty is not null and p_difficulty not in ('easy', 'hard') then
    raise exception 'mastery_lab: choose Easy or Hard' using errcode = '22023';
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_objective for no key update;       -- L4 x
  update public.questions q
     set difficulty = p_difficulty,
         difficulty_source = case when p_difficulty is not null then 'teacher' end,
         updated_at = now()
   where q.id = p_question_id;
end;
$$;
revoke all on function public.set_question_difficulty(uuid, text) from public, anon;
grant execute on function public.set_question_difficulty(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Which rule a practice uses, fixed when it is assigned
-- ---------------------------------------------------------------------------

alter table public.assignments
  drop constraint assignments_mastery_method_version_check,
  add constraint assignments_mastery_method_version_check check (mastery_method_version in (1, 2));

-- THE SWITCH. 1: today's rule. 2: also 2 Hard right among the last 10.
create function private.practice_rule_for(p_class_id uuid)
returns smallint
language sql stable
set search_path = ''
as $$
  select 1::smallint;
$$;
revoke all on function private.practice_rule_for(uuid) from public, anon, authenticated;

create function private.tg_assignments_set_rule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.mastery_method_version := private.practice_rule_for(new.class_id);
  return new;
end;
$$;
revoke all on function private.tg_assignments_set_rule() from public, anon, authenticated;
create trigger assignments_set_rule before insert on public.assignments
  for each row execute function private.tg_assignments_set_rule();

alter table public.assignment_objectives
  add column hard_required smallint not null default 0 check (hard_required in (0, 2)),
  -- When the skill ran out of Hard questions: from then on none are required.
  add column hard_waived_at timestamptz,
  add constraint assignment_objectives_waived_required check (hard_waived_at is null or hard_required > 0);

-- With 4 or more Hard questions the skill needs 2 of them right; with fewer it
-- keeps today's rule. Runs after the trigger that locks the skill.
create function private.tg_assignment_objectives_set_hard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.hard_required := 0;
  new.hard_waived_at := null;
  if (select a.mastery_method_version from public.assignments a where a.id = new.assignment_id) = 2
     and (select count(*) from public.questions q
           where q.objective_id = new.objective_id and q.status = 'active' and q.difficulty = 'hard') >= 4 then
    new.hard_required := 2;
  end if;
  return new;
end;
$$;
revoke all on function private.tg_assignment_objectives_set_hard() from public, anon, authenticated;
create trigger assignment_objectives_set_hard before insert on public.assignment_objectives
  for each row execute function private.tg_assignment_objectives_set_hard();

-- A practice's skills still can't change, except for dropping the requirement.
create or replace function private.tg_assignment_objectives_before_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_a uuid;
begin
  if TG_OP = 'UPDATE' then
    if old.hard_waived_at is null and new.hard_waived_at is not null
       and to_jsonb(new) - 'hard_waived_at' = to_jsonb(old) - 'hard_waived_at' then
      return new;
    end if;
    raise exception 'mastery_lab: an assignment''s objective list is immutable' using errcode = '55000';
  end if;
  v_a := old.assignment_id;
  if exists (select 1 from public.assignments a where a.id = v_a and a.first_finalized_at is not null)
     or exists (select 1 from public.practice_attempts x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_progress x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_results x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_student_deadlines x where x.assignment_id = v_a)
     or exists (select 1 from public.assignment_deadline_changes x where x.assignment_id = v_a) then
    raise exception 'mastery_lab: assignment_has_history' using errcode = '23503';
  end if;
  return old;
end;
$$;

-- Archiving, relabeling or moving questions can leave a skill with fewer than
-- 2 Hard ones. The requirement is then dropped, for good, from the student's
-- next answer on: levels already worked out are not touched.
create function private.tg_questions_waive_hard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.difficulty = 'hard' and old.status = 'active'
     and (select count(*) from public.questions q
           where q.objective_id = old.objective_id and q.status = 'active' and q.difficulty = 'hard') < 2 then
    update public.assignment_objectives ao
       set hard_waived_at = clock_timestamp()
     where ao.objective_id = old.objective_id and ao.hard_required > 0 and ao.hard_waived_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.tg_questions_waive_hard() from public, anon, authenticated;
create trigger questions_waive_hard after update of status, difficulty, objective_id on public.questions
  for each row execute function private.tg_questions_waive_hard();

-- ---------------------------------------------------------------------------
-- 3. What each card counted as, and each level's Hard count
-- ---------------------------------------------------------------------------

-- Fixed when the card is dealt (attempt_items is append-only), so relabeling a
-- question never changes a past answer.
alter table public.attempt_items add column counts_as_hard boolean not null default false;

alter table public.objective_mastery
  add column hard_correct integer not null default 0,
  add column hard_required integer not null default 0 check (hard_required in (0, 2)),
  -- Proficient kept by a right answer although a Hard one left the last 10
  -- (a right answer never costs Proficient; only a wrong one can).
  add column hard_kept boolean not null default false,
  add constraint objective_mastery_hard_bounds check (hard_correct >= 0 and hard_correct <= window_correct),
  add constraint objective_mastery_hard_kept check (not hard_kept or (hard_required > 0 and hard_correct < hard_required)),
  drop constraint objective_mastery_rule,
  add constraint objective_mastery_rule check (
    is_mastered = (distinct_answered >= 10 and window_correct >= 9 and recent5_correct >= 4
                   and (hard_correct >= hard_required or hard_kept)));

-- The answers a practice counts, now with the card each one came from.
create or replace view public.practice_answers with (security_invoker = true) as
  select qr.assignment_id, qr.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, false as carried, qr.attempt_item_id
    from public.question_responses qr
  union all
  select cp.assignment_id, cp.student_id, qr.id, qr.objective_id, qr.question_id, qr.selected_choice_id,
         qr.is_correct, qr.answered_at, qr.response_seq, qr.response_ms, true, qr.attempt_item_id
    from public.carried_progress cp
    join public.question_responses qr
      on qr.assignment_id = cp.from_assignment_id and qr.student_id = cp.student_id
     and qr.id > cp.after_response_id and qr.id <= cp.through_response_id
    join public.assignment_objectives ao
      on ao.assignment_id = cp.assignment_id and ao.objective_id = qr.objective_id;

-- Fluent: on the new rule, only Hard cards count toward the 3. On today's
-- rule the card isn't looked up at all.
create or replace view public.student_objective_fluency with (security_invoker = true) as
  with correct as (
    select qr.assignment_id, qr.student_id, qr.objective_id, qr.response_ms,
           lag(qr.response_ms) over (partition by qr.assignment_id, qr.student_id, qr.question_id
                                     order by qr.answered_at, qr.id) as previous_ms
      from public.practice_answers qr
      left join public.assignments a on a.id = qr.assignment_id
     where qr.is_correct
       and (a.mastery_method_version is distinct from 2
            or (select ai.counts_as_hard from public.attempt_items ai where ai.id = qr.attempt_item_id))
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

-- ---------------------------------------------------------------------------
-- 4. The rule itself, and dealing the card they picked
-- ---------------------------------------------------------------------------
-- The return type gains two columns, so it is dropped and made again.
drop function private.replay_mastery(uuid, uuid, timestamptz, boolean);
CREATE OR REPLACE FUNCTION private.replay_mastery(p_assignment_id uuid, p_student_id uuid, p_until timestamp with time zone, p_regrade boolean)
 RETURNS TABLE(response_id bigint, response_seq integer, answered_at timestamp with time zone, objective_id uuid, question_id uuid, is_correct boolean, stored_is_correct boolean, objective_distinct integer, objective_window_correct integer, objective_recent5_correct integer, objective_mastered boolean, objectives_mastered integer, objectives_total integer, overall_pct numeric, mastered_objective_ids uuid[], carried boolean, objective_hard_correct integer, objective_hard_required integer, objective_hard_kept boolean)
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
  v_hard       boolean[] := '{}';
  v_pos        int;
  v_n          int := 0;
  v_linked     boolean;
  v_base       boolean;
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
           coalesce(ai.counts_as_hard, false) as rhard,
           -- Dropped for good once the skill ran short of Hard questions.
           case when ao.hard_waived_at is null or qr.answered_at < ao.hard_waived_at
                then coalesce(ao.hard_required, 0) else 0 end as rneed,
           coalesce(qr.selected_choice_id = k.correct_choice_id, false) as rregraded
    from public.practice_answers qr
    left join public.question_answer_keys k on k.question_id = qr.question_id
    left join public.attempt_items ai on ai.id = qr.attempt_item_id
    left join public.assignment_objectives ao
      on ao.assignment_id = p_assignment_id and ao.objective_id = qr.objective_id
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
    v_hard := v_hard || r.rhard;
    objective_hard_required := r.rneed;

    -- Evidence set for this objective: latest response per distinct question,
    -- ranked most recent first.
    select count(*)::int,
           (count(*) filter (where z.rn <= v_window and z.ok))::int,
           (count(*) filter (where z.rn <= v_cwindow and z.ok))::int,
           (count(*) filter (where z.rn <= v_window and z.ok and z.hard))::int
      into objective_distinct, objective_window_correct, objective_recent5_correct, objective_hard_correct
    from (
      select l.ok, l.hard, row_number() over (order by l.seq desc) as rn
      from (
        select distinct on (u.q) u.q, u.seq, u.ok, u.hard
        from unnest(v_seq, v_obj, v_q, v_ok, v_hard) as u(seq, obj, q, ok, hard)
        where u.obj = r.robj
        order by u.q, u.seq desc
      ) l
    ) z;

    -- The rule, evaluated explicitly. Version 2 adds the Hard check; on
    -- version 1 hard_required is 0, so it is always true and nothing is kept.
    v_base := objective_distinct >= v_min
          and objective_window_correct >= v_required
          and objective_recent5_correct >= v_crequired;
    v_pos := array_position(v_objectives, r.robj);
    -- A right answer never costs Proficient: if the skill was Proficient just
    -- before it, a Hard answer leaving the last 10 doesn't take it away. Only
    -- a wrong answer does, and then the 2 Hard right are needed again.
    objective_hard_kept := v_base
                       and objective_hard_correct < objective_hard_required
                       and is_correct
                       and v_pos is not null and v_mastered[v_pos];
    objective_mastered := v_base
                      and (objective_hard_correct >= objective_hard_required or objective_hard_kept);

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
  v_h           int[];
  v_k           boolean[];
  v_need        int[];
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

  select coalesce(array_agg(ao.objective_id order by ao.position), '{}'),
         coalesce(array_agg(case when ao.hard_waived_at is null then ao.hard_required::int else 0 end order by ao.position), '{}')
    into v_objectives, v_need
  from public.assignment_objectives ao
  where ao.assignment_id = p_assignment_id;
  v_n := cardinality(v_objectives);
  v_d := array_fill(0, array[v_n]);
  v_w := array_fill(0, array[v_n]);
  v_r5 := array_fill(0, array[v_n]);
  v_m := array_fill(false, array[v_n]);
  v_h := array_fill(0, array[v_n]);
  v_k := array_fill(false, array[v_n]);

  for r in select * from private.replay_mastery(p_assignment_id, p_student_id, null, false) loop
    v_pos := array_position(v_objectives, r.objective_id);
    v_d[v_pos] := r.objective_distinct;
    v_w[v_pos] := r.objective_window_correct;
    v_r5[v_pos] := r.objective_recent5_correct;
    v_m[v_pos] := r.objective_mastered;
    v_h[v_pos] := r.objective_hard_correct;
    v_need[v_pos] := r.objective_hard_required;
    v_k[v_pos] := r.objective_hard_kept;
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
      window_correct, recent5_correct, is_mastered, hard_correct, hard_required, hard_kept, updated_at)
    values (
      p_assignment_id, p_student_id, v_objectives[i], v_d[i], v_w[i], v_r5[i], v_m[i], v_h[i], v_need[i], v_k[i], clock_timestamp())
    on conflict (assignment_id, student_id, objective_id) do update
      set distinct_answered = excluded.distinct_answered,
          window_correct = excluded.window_correct,
          recent5_correct = excluded.recent5_correct,
          is_mastered = excluded.is_mastered,
          hard_correct = excluded.hard_correct,
          hard_required = excluded.hard_required,
          hard_kept = excluded.hard_kept,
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

-- Only its list of columns changes, to match.
CREATE OR REPLACE FUNCTION private.carry_progress(p_student_id uuid, p_from_class_id uuid, p_to_class_id uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
                    objectives_mastered, objectives_total, overall_pct, mastered_objective_ids, carried, objective_hard_correct,
                    objective_hard_required, objective_hard_kept, n)
      ) s
     where s.before_pct is null or s.overall_pct <> s.before_pct;

    perform private.recompute_progress(r.to_id, p_student_id);
  end loop;
end;
$function$;

drop function private.deal_card(uuid, uuid, uuid);
CREATE OR REPLACE FUNCTION private.deal_card(p_attempt_id uuid, p_assignment_id uuid, p_student_id uuid, p_path text DEFAULT NULL::text)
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
  v_paths     boolean;
  v_hard      boolean;
begin
  -- Easy and Hard mean something only where the practice uses the new rule.
  select a.mastery_method_version = 2 into v_paths from public.assignments a where a.id = p_assignment_id;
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
             coalesce(q.difficulty = 'hard', false) as hard,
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
    -- The path they picked first; with none of that kind left, the other kind.
    order by case when v_paths and p_path is not null then c.hard <> (p_path = 'hard') else false end,
             c.is_recent,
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

    select q.shuffle_choices, v_paths and coalesce(q.difficulty = 'hard', false) into v_shuffle, v_hard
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
    attempt_id, student_id, assignment_id, objective_id, question_id, position, choice_order, counts_as_hard)
  values (
    p_attempt_id, p_student_id, p_assignment_id, v_objective, v_question,
    coalesce((select max(ai.position) from public.attempt_items ai where ai.attempt_id = p_attempt_id), 0) + 1,
    (select array_agg(ch.id order by case when v_shuffle then random() end, ch.position)
       from public.question_choices ch where ch.question_id = v_question),
    v_hard)
  returning id into v_item;
  return v_item;
end;
$function$;
revoke all on function private.deal_card(uuid, uuid, uuid, text) from public, anon, authenticated;

-- The live app calls it with only the attempt, which still works.
drop function public.next_card(uuid);
CREATE OR REPLACE FUNCTION public.next_card(p_attempt_id uuid, p_path text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
  v_last timestamptz;
  v_item uuid;
begin
  if p_path is not null and p_path not in ('easy', 'hard') then
    raise exception 'mastery_lab: choose Easy or Hard' using errcode = '22023';
  end if;
  select pa.id, pa.assignment_id, pa.class_id, pa.status into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  if not private.practice_available(v_attempt.assignment_id, v_uid) then
    raise exception 'mastery_lab: practice is not available for this assignment' using errcode = '22023';
  end if;
  select pa.status into v_attempt.status from public.practice_attempts pa where pa.id = p_attempt_id;
  if v_attempt.status <> 'in_progress' then
    raise exception 'mastery_lab: this attempt has ended' using errcode = '22023';
  end if;

  v_last := private.last_activity(p_attempt_id);
  if v_last < clock_timestamp() - interval '30 minutes' then
    update public.practice_attempts pa
       set status = 'completed', ended_reason = 'completed_by_student', ended_at = v_last
     where pa.id = p_attempt_id;
    perform private.log_practice_event(p_attempt_id, null, 'session_ended',
                                       jsonb_build_object('reason', 'inactive'), v_last);
    return jsonb_build_object('session_ended', true);
  end if;

  v_item := private.current_card(p_attempt_id);
  if v_item is null then
    v_item := private.deal_card(p_attempt_id, v_attempt.assignment_id, v_uid, p_path);
    if v_item is null then
      raise exception 'mastery_lab: there are no questions to practice' using errcode = '22023';
    end if;
    perform private.log_practice_event(p_attempt_id, v_item, 'card_dealt');
  end if;
  return private.card_payload(v_item);
end;
$function$;
revoke all on function public.next_card(uuid, text) from public, anon;
grant execute on function public.next_card(uuid, text) to authenticated;
