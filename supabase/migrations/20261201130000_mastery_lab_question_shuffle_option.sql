-- =============================================================================
-- Mastery Lab — 14: per-question "shuffle choices" option
--
-- Requirement change (approved 2026-12-01): teachers can turn off choice
-- shuffling for a question whose choices must stay in order (for example
-- "All of the above"). Shuffling stays the default.
--
--   * questions.shuffle_choices boolean NOT NULL DEFAULT true. Existing
--     questions keep today's behaviour (shuffled).
--   * Issued questions are frozen (I6): shuffle_choices joins prompt,
--     objective_id and revised_from_id in the freeze check.
--   * private.issue_questions: when shuffle_choices is false, an item's
--     choice_order is the authored order (position); otherwise random, as before.
--   * create_question gains p_shuffle_choices (default true);
--     update_question gains p_shuffle_choices (default null = keep the current
--     value); duplicate_question copies the value.
--
-- No other behaviour changes. Grading never depends on choice order.
-- The RPC count stays at 47: create_question and update_question are
-- re-created with one extra, defaulted parameter and re-granted.
-- =============================================================================

alter table public.questions
  add column shuffle_choices boolean not null default true;

-- -----------------------------------------------------------------------------
-- I6 freeze: same as before, plus shuffle_choices.
-- -----------------------------------------------------------------------------
create or replace function private.tg_questions_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_issued_at is not null then
    if new.first_issued_at is distinct from old.first_issued_at then
      raise exception 'mastery_lab: first_issued_at cannot change once set' using errcode = '55000';
    end if;
    if new.prompt is distinct from old.prompt
       or new.objective_id is distinct from old.objective_id
       or new.revised_from_id is distinct from old.revised_from_id
       or new.shuffle_choices is distinct from old.shuffle_choices then
      raise exception 'mastery_lab: question % has been issued and is frozen', old.id using errcode = '55000';
    end if;
  elsif new.first_issued_at is not null and new.status <> 'active' then
    raise exception 'mastery_lab: only active questions can be issued' using errcode = '23514';
  end if;

  if new.status is distinct from old.status or new.objective_id is distinct from old.objective_id then
    perform 1 from public.learning_objectives lo
    where lo.id in (old.objective_id, new.objective_id)
    order by lo.id
    for no key update;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Issuing: identical to migration 03 except the choice_order expression.
-- -----------------------------------------------------------------------------
create or replace function private.issue_questions(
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
         (select array_agg(ch.id order by case when q.shuffle_choices then random() end, ch.position)
            from public.question_choices ch
            join public.questions q on q.id = ch.question_id
           where ch.question_id = c.id)
  from unnest(v_ids, v_objs) with ordinality as c(id, objective_id, ord);

  return cardinality(v_ids);
end;
$$;

-- -----------------------------------------------------------------------------
-- create_question / update_question: one extra, defaulted parameter.
-- Bodies are otherwise identical to migration 06.
-- -----------------------------------------------------------------------------
drop function public.create_question(uuid, text, text[], integer, text);

create function public.create_question(
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text,
  p_shuffle_choices boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  if not exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for share;            -- L4 sh
  if exists (select 1 from public.learning_objectives lo
             where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices)
  values (v_uid, p_objective_id, btrim(p_prompt), 'draft', coalesce(p_shuffle_choices, true))
  returning id into v_id;
  perform private.write_question_children(v_id, p_choices, p_correct_index, p_explanation);
  return v_id;
end;
$$;

drop function public.update_question(uuid, uuid, text, text[], integer, text);

-- Never-issued questions only. Replaces choices and answer key wholesale
-- (explicit child-first deletes; no cascades). A null p_shuffle_choices keeps
-- the current setting.
create function public.update_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text,
  p_shuffle_choices boolean default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_old_objective uuid;
  v_status public.question_status;
begin
  select q.objective_id into v_old_objective
  from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_old_objective is null
     or not exists (select 1 from public.learning_objectives lo
                    where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;

  perform 1 from public.learning_objectives lo                                                     -- L4 x, sorted
   where lo.id in (v_old_objective, p_objective_id) order by lo.id for no key update;
  if p_objective_id <> v_old_objective then
    perform 1 from public.questions q where q.id = p_question_id for update;                       -- L7 (key update)
  else
    perform 1 from public.questions q where q.id = p_question_id for no key update;                -- L7 x
  end if;

  select q.status into v_status from public.questions q
  where q.id = p_question_id and q.first_issued_at is null;
  if not found then
    raise exception 'mastery_lab: issued questions cannot be edited; duplicate it instead' using errcode = '55000';
  end if;
  if exists (select 1 from public.learning_objectives lo
             where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  update public.questions q
     set objective_id = p_objective_id,
         prompt = btrim(p_prompt),
         shuffle_choices = coalesce(p_shuffle_choices, q.shuffle_choices),
         updated_at = now()
   where q.id = p_question_id;
  perform private.write_question_children(p_question_id, p_choices, p_correct_index, p_explanation);

  if v_status = 'active' and p_objective_id <> v_old_objective then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- duplicate_question: copies shuffle_choices. Otherwise identical to 06.
-- -----------------------------------------------------------------------------
create or replace function public.duplicate_question(p_question_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_src record;
  v_id  uuid;
  v_choices text[];
  v_correct int;
  v_explanation text;
begin
  select q.* into v_src from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_src.objective_id for share;        -- L4 sh
  if exists (select 1 from public.learning_objectives lo
             where lo.id = v_src.objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  select array_agg(ch.body order by ch.position) into v_choices
  from public.question_choices ch where ch.question_id = p_question_id;
  select ch.position, k.explanation into v_correct, v_explanation
  from public.question_answer_keys k
  join public.question_choices ch on ch.id = k.correct_choice_id
  where k.question_id = p_question_id;

  insert into public.questions (teacher_id, objective_id, prompt, status, revised_from_id, shuffle_choices)
  values (v_uid, v_src.objective_id, v_src.prompt, 'draft', p_question_id, v_src.shuffle_choices)
  returning id into v_id;
  if v_choices is not null then
    insert into public.question_choices (question_id, body, position)
    select v_id, c.body, c.ord::int from unnest(v_choices) with ordinality as c(body, ord);
    if v_correct is not null then
      insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
      select v_id, ch.id, v_explanation from public.question_choices ch
      where ch.question_id = v_id and ch.position = v_correct;
    end if;
  end if;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges (design §8): the re-created RPCs start with no access, then
-- authenticated gets EXECUTE, exactly like the originals.
-- -----------------------------------------------------------------------------
revoke all on function
  public.create_question(uuid, text, text[], integer, text, boolean),
  public.update_question(uuid, uuid, text, text[], integer, text, boolean)
from public, anon, authenticated, service_role;

grant execute on function
  public.create_question(uuid, text, text[], integer, text, boolean),
  public.update_question(uuid, uuid, text, text[], integer, text, boolean)
to authenticated;

-- create or replace keeps existing grants; re-assert them anyway.
revoke all on function public.duplicate_question(uuid) from public, anon, service_role;
grant execute on function public.duplicate_question(uuid) to authenticated;
revoke all on function private.issue_questions(uuid, uuid, uuid, integer), private.tg_questions_before_update()
from public, anon, authenticated, service_role;
