-- Practice earns part credit on the way to Proficient (Nic, 2026-12-23;
-- docs/part-credit-design.md).
--
-- Until a skill is Proficient it earns 10% for each right answer in its last
-- 10 different questions, up to 90%. Proficient is the only way to 100%. A
-- practice's score is the average of its skills, and its grade is still the
-- best score by Due. Before this, the score was the share of skills at
-- Proficient. What makes a skill Proficient doesn't change.
--
-- 1. private.skill_credit, and private.replay_mastery using it.
-- 2. Two checks that said "score = share of skills" now allow part credit.
-- 3. Scores already stored are worked out again from the same answers. No
--    answer, skill level, override or closed semester's saved grade changes.
--
-- Undo: put private.replay_mastery back, run step 3 again, restore the checks.

-- ---------------------------------------------------------------------------
-- 1. The rule
-- ---------------------------------------------------------------------------

create function private.skill_credit(p_proficient boolean, p_right integer, p_window integer)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case when p_proficient then 100::numeric
              else least(90, 100.0 * coalesce(p_right, 0) / p_window) end;
$$;
revoke all on function private.skill_credit(boolean, integer, integer) from public, anon, authenticated;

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
  v_credit     numeric[];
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
  v_credit := array_fill(0::numeric, array[objectives_total]);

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
           case when qr.typed_answer is not null
                then coalesce((private.check_number_answer(qr.question_id, qr.typed_answer, qr.typed_unit)).is_correct, false)
                else coalesce(qr.selected_choice_id = k.correct_choice_id, false) end as rregraded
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
      v_credit[v_pos] := private.skill_credit(objective_mastered, objective_window_correct, v_window);
    end if;

    select count(*)::int into objectives_mastered from unnest(v_mastered) as m(flag) where m.flag;
    mastered_objective_ids := coalesce(
      array(select v_objectives[i] from generate_subscripts(v_mastered, 1) as i where v_mastered[i] order by i),
      '{}');
    -- The practice's score: the average of its skills, each with its part credit.
    overall_pct := case when objectives_total = 0 then 0
                        else round((select sum(c.pct) from unnest(v_credit) as c(pct)) / objectives_total, 2) end;
    return next;
  end loop;
end;
$function$;
revoke all on function private.replay_mastery(uuid, uuid, timestamptz, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. The checks: 100 exactly when every skill is Proficient, and never less
--    than the share of skills that are
-- ---------------------------------------------------------------------------

alter table public.mastery_snapshots
  drop constraint mastery_snapshots_pct,
  add constraint mastery_snapshots_pct check (
    overall_pct between round(100.0 * objectives_mastered / objectives_total, 2) and 100
    and (overall_pct = 100) = (objectives_mastered = objectives_total));

alter table public.assignment_results
  drop constraint assignment_results_pct,
  add constraint assignment_results_pct check (
    final_pct >= round(100.0 * objectives_mastered / objectives_total, 2)
    and (final_pct = 100) = (objectives_mastered = objectives_total));

-- ---------------------------------------------------------------------------
-- 3. Stored scores, worked out again
-- ---------------------------------------------------------------------------

alter table public.mastery_snapshots disable trigger mastery_snapshots_append_only;
alter table public.carried_progress_steps disable trigger carried_progress_steps_append_only;
alter table public.assignment_results disable trigger assignment_results_immutable;

do $$
declare
  p record;
  b record;
  s record;
begin
  for p in select ap.assignment_id, ap.student_id from public.assignment_progress ap order by 1, 2 loop
    -- Each answer's score. One stored while the practice had another number
    -- of skills keeps what it said then.
    update public.mastery_snapshots ms
       set overall_pct = r.overall_pct
      from private.replay_mastery(p.assignment_id, p.student_id, null, false) r
     where ms.response_id = r.response_id and ms.assignment_id = p.assignment_id
       and ms.objectives_total = r.objectives_total and ms.objectives_mastered = r.objectives_mastered
       and ms.overall_pct <> r.overall_pct;

    -- What a student brought from another period (only the last move is read).
    select max(cs.moved_at) as at into s from public.carried_progress_steps cs
     where cs.assignment_id = p.assignment_id and cs.student_id = p.student_id;
    if s.at is not null then
      delete from public.carried_progress_steps cs
       where cs.assignment_id = p.assignment_id and cs.student_id = p.student_id and cs.moved_at = s.at;
      insert into public.carried_progress_steps (assignment_id, student_id, moved_at, ord, answered_at, overall_pct)
      select p.assignment_id, p.student_id, s.at, row_number() over (order by x.n)::int, x.answered_at, x.overall_pct
        from (select z.*, lag(z.overall_pct) over (order by z.n) as before_pct
                from (select r.answered_at, r.overall_pct, row_number() over () as n
                        from private.replay_mastery(p.assignment_id, p.student_id, s.at, false) r) z) x
       where x.before_pct is null or x.overall_pct <> x.before_pct;
    end if;

    perform private.recompute_progress(p.assignment_id, p.student_id);

    -- A final grade: the best score by the due time it used.
    select r.overall_pct, r.objectives_mastered, r.objectives_total, r.response_id, r.response_seq, r.answered_at, r.carried
      into b
      from public.assignment_results ar
      cross join lateral private.replay_mastery(ar.assignment_id, ar.student_id, ar.effective_due_at_used, true) with ordinality
           as r(response_id, response_seq, answered_at, objective_id, question_id, is_correct, stored_is_correct,
                objective_distinct, objective_window_correct, objective_recent5_correct, objective_mastered,
                objectives_mastered, objectives_total, overall_pct, mastered_objective_ids, carried, objective_hard_correct,
                objective_hard_required, objective_hard_kept, n)
     where ar.assignment_id = p.assignment_id and ar.student_id = p.student_id
     order by r.overall_pct desc, r.n
     limit 1;
    if found then
      update public.assignment_results ar
         set final_pct = b.overall_pct,
             objectives_mastered = b.objectives_mastered,
             best_response_id = case when b.carried then null else b.response_id end,
             best_response_seq = case when b.carried then null else b.response_seq end,
             best_achieved_at = b.answered_at,
             best_carried = b.carried
       where ar.assignment_id = p.assignment_id and ar.student_id = p.student_id
         and ar.objectives_total = b.objectives_total;
    end if;
    update public.assignment_results ar
       set snapshot_best_pct = ms.overall_pct
      from public.mastery_snapshots ms
     where ar.assignment_id = p.assignment_id and ar.student_id = p.student_id
       and ms.response_id = ar.snapshot_best_response_id;
  end loop;
end;
$$;

alter table public.mastery_snapshots enable trigger mastery_snapshots_append_only;
alter table public.carried_progress_steps enable trigger carried_progress_steps_append_only;
alter table public.assignment_results enable trigger assignment_results_immutable;
