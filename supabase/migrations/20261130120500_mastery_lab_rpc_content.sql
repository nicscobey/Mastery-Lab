-- =============================================================================
-- Mastery Lab — 06: public RPC functions — objectives, questions, reviews
-- Pool changes lock the objective row (L4): reducers take FOR NO KEY UPDATE,
-- functions that rely on a pool take FOR SHARE (design §6.2 rule 2).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Internal: validate and write a question's choices and answer key.
-- Choices are 1-based; p_correct_index selects the correct one.
-- -----------------------------------------------------------------------------
create function private.write_question_children(
  p_question_id uuid,
  p_choices text[],
  p_correct_index integer,
  p_explanation text
)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_n int := coalesce(cardinality(p_choices), 0);
  v_correct uuid;
begin
  if v_n not between 2 and 6 then
    raise exception 'mastery_lab: a question needs 2-6 choices' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_choices) as c where c is null or btrim(c) = '') then
    raise exception 'mastery_lab: choices cannot be blank' using errcode = '22023';
  end if;
  if p_correct_index is null or p_correct_index not between 1 and v_n then
    raise exception 'mastery_lab: correct_index must be between 1 and %', v_n using errcode = '22023';
  end if;

  insert into public.question_choices (question_id, body, position)
  select p_question_id, btrim(c.body), c.ord::int
  from unnest(p_choices) with ordinality as c(body, ord);

  select ch.id into v_correct
  from public.question_choices ch
  where ch.question_id = p_question_id and ch.position = p_correct_index;

  insert into public.question_answer_keys (question_id, correct_choice_id, explanation)
  values (p_question_id, v_correct, nullif(btrim(p_explanation), ''));
end;
$$;

-- -----------------------------------------------------------------------------
-- Objectives
-- -----------------------------------------------------------------------------

create function public.create_objective(p_code text, p_title text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  insert into public.learning_objectives (teacher_id, code, title, description)
  values (v_uid, nullif(btrim(p_code), ''), btrim(p_title), nullif(btrim(p_description), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Labels only; does not affect grading.
create function public.update_objective(p_objective_id uuid, p_code text, p_title text, p_description text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for no key update;   -- L4 x
  update public.learning_objectives lo
     set code = nullif(btrim(p_code), ''), title = btrim(p_title), description = nullif(btrim(p_description), '')
   where lo.id = p_objective_id and lo.teacher_id = v_uid;
end;
$$;

-- Objective guard: rejected while used by a live assignment (P) or by a
-- published, non-archived review (R).
create function public.archive_objective(p_objective_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for no key update;   -- L4 x
  if exists (select 1 from public.learning_objectives lo
             where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is already archived' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.assignment_objectives ao
    join public.assignments a on a.id = ao.assignment_id
    join public.classes c on c.id = a.class_id
    where ao.objective_id = p_objective_id and a.archived_at is null and c.archived_at is null
  ) then
    raise exception 'mastery_lab: objective is used by a live assignment' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.review_objectives ro
    join public.reviews r on r.id = ro.review_id
    where ro.objective_id = p_objective_id and r.status = 'published' and r.archived_at is null
  ) then
    raise exception 'mastery_lab: objective is used by a published review' using errcode = '23514';
  end if;
  update public.learning_objectives lo set archived_at = clock_timestamp() where lo.id = p_objective_id;
end;
$$;

create function public.unarchive_objective(p_objective_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.learning_objectives lo
                 where lo.id = p_objective_id and lo.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = p_objective_id for no key update;   -- L4 x
  update public.learning_objectives lo set archived_at = null where lo.id = p_objective_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Questions
-- -----------------------------------------------------------------------------

create function public.create_question(
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text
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

  insert into public.questions (teacher_id, objective_id, prompt, status)
  values (v_uid, p_objective_id, btrim(p_prompt), 'draft')
  returning id into v_id;
  perform private.write_question_children(v_id, p_choices, p_correct_index, p_explanation);
  return v_id;
end;
$$;

-- Never-issued questions only. Replaces choices and answer key wholesale
-- (explicit child-first deletes; no cascades).
create function public.update_question(
  p_question_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text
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
     set objective_id = p_objective_id, prompt = btrim(p_prompt), updated_at = now()
   where q.id = p_question_id;
  perform private.write_question_children(p_question_id, p_choices, p_correct_index, p_explanation);

  if v_status = 'active' and p_objective_id <> v_old_objective then
    perform private.assert_pool_invariant(array[v_old_objective]);
  end if;
end;
$$;

create function public.activate_question(p_question_id uuid)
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
  perform 1 from public.learning_objectives lo where lo.id = v_objective for share;               -- L4 sh
  perform 1 from public.questions q where q.id = p_question_id for no key update;                  -- L7 x
  if not exists (select 1 from public.questions q where q.id = p_question_id and q.status = 'draft') then
    raise exception 'mastery_lab: only draft questions can be activated' using errcode = '22023';
  end if;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_objective and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
  update public.questions q set status = 'active', updated_at = now() where q.id = p_question_id;
  perform private.assert_question_valid(p_question_id);
end;
$$;

create function public.archive_question(p_question_id uuid)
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
  perform 1 from public.learning_objectives lo where lo.id = v_objective for no key update;       -- L4 x
  perform 1 from public.questions q where q.id = p_question_id for no key update;                  -- L7 x
  if not exists (select 1 from public.questions q
                 where q.id = p_question_id and q.status in ('draft', 'active')) then
    raise exception 'mastery_lab: question is already archived' using errcode = '22023';
  end if;
  update public.questions q set status = 'archived', updated_at = now() where q.id = p_question_id;
  perform private.assert_pool_invariant(array[v_objective]);
end;
$$;

create function public.reactivate_question(p_question_id uuid)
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
  perform 1 from public.learning_objectives lo where lo.id = v_objective for share;               -- L4 sh
  perform 1 from public.questions q where q.id = p_question_id for no key update;                  -- L7 x
  if not exists (select 1 from public.questions q where q.id = p_question_id and q.status = 'archived') then
    raise exception 'mastery_lab: only archived questions can be reactivated' using errcode = '22023';
  end if;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_objective and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
  update public.questions q set status = 'active', updated_at = now() where q.id = p_question_id;
  perform private.assert_question_valid(p_question_id);
end;
$$;

-- Creates an editable draft copy linked through revised_from_id.
create function public.duplicate_question(p_question_id uuid)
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

  insert into public.questions (teacher_id, objective_id, prompt, status, revised_from_id)
  values (v_uid, v_src.objective_id, v_src.prompt, 'draft', p_question_id)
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

-- Never-issued questions only; rejected if a revision points at it.
create function public.delete_question(p_question_id uuid)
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
  perform 1 from public.learning_objectives lo where lo.id = v_objective for no key update;       -- L4 x
  perform 1 from public.questions q where q.id = p_question_id for update;                         -- L7 (delete)
  if exists (select 1 from public.questions q where q.id = p_question_id and q.first_issued_at is not null) then
    raise exception 'mastery_lab: issued questions cannot be deleted; archive it instead' using errcode = '55000';
  end if;
  if exists (select 1 from public.questions q where q.revised_from_id = p_question_id) then
    raise exception 'mastery_lab: another question is a revision of this one' using errcode = '23503';
  end if;

  delete from public.question_answer_keys k where k.question_id = p_question_id;
  delete from public.question_choices ch where ch.question_id = p_question_id;
  delete from public.questions q where q.id = p_question_id;
  perform private.assert_pool_invariant(array[v_objective]);
end;
$$;

-- -----------------------------------------------------------------------------
-- Reviews
-- -----------------------------------------------------------------------------

create function public.create_review(p_title text, p_description text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  insert into public.reviews (teacher_id, title, description)
  values (v_uid, btrim(p_title), nullif(btrim(p_description), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.update_review(p_review_id uuid, p_title text, p_description text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  if exists (select 1 from public.reviews r where r.id = p_review_id and r.archived_at is not null) then
    raise exception 'mastery_lab: review is archived' using errcode = '22023';
  end if;
  update public.reviews r
     set title = btrim(p_title), description = nullif(btrim(p_description), '')
   where r.id = p_review_id;
end;
$$;

-- Array order is display order. If the review is published, publication
-- eligibility E is re-checked for the new set.
create function public.set_review_objectives(p_review_id uuid, p_objective_ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_failure text;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if p_objective_ids is null
     or exists (select 1 from unnest(p_objective_ids) as x where x is null)
     or cardinality(p_objective_ids) <> (select count(distinct x) from unnest(p_objective_ids) as x) then
    raise exception 'mastery_lab: objective ids must be non-null and distinct' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_objective_ids) as x
    where not exists (select 1 from public.learning_objectives lo where lo.id = x and lo.teacher_id = v_uid)
  ) then
    perform private.deny();
  end if;

  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  perform 1 from public.learning_objectives lo                                                     -- L4 sh, sorted
   where lo.id = any (p_objective_ids) order by lo.id for share;

  if exists (select 1 from public.reviews r where r.id = p_review_id and r.archived_at is not null) then
    raise exception 'mastery_lab: review is archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.learning_objectives lo
             where lo.id = any (p_objective_ids) and lo.archived_at is not null) then
    raise exception 'mastery_lab: archived objectives cannot be added to a review' using errcode = '22023';
  end if;

  delete from public.review_objectives ro where ro.review_id = p_review_id;
  insert into public.review_objectives (review_id, objective_id, teacher_id, position)
  select p_review_id, x.id, v_uid, x.ord::int
  from unnest(p_objective_ids) with ordinality as x(id, ord);

  if exists (select 1 from public.reviews r where r.id = p_review_id and r.status = 'published') then
    v_failure := private.review_publication_failures(p_review_id);
    if v_failure is not null then
      raise exception 'mastery_lab: a published review must stay publishable: %', v_failure using errcode = '23514';
    end if;
  end if;
end;
$$;

create function public.publish_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_failure text;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  perform 1 from public.learning_objectives lo                                                     -- L4 sh, sorted
   where lo.id in (select ro.objective_id from public.review_objectives ro where ro.review_id = p_review_id)
   order by lo.id for share;

  if not exists (select 1 from public.reviews r
                 where r.id = p_review_id and r.status = 'draft' and r.archived_at is null) then
    raise exception 'mastery_lab: only draft, non-archived reviews can be published' using errcode = '22023';
  end if;
  v_failure := private.review_publication_failures(p_review_id);
  if v_failure is not null then
    raise exception 'mastery_lab: review cannot be published: %', v_failure using errcode = '23514';
  end if;
  update public.reviews r set status = 'published', published_at = clock_timestamp() where r.id = p_review_id;
end;
$$;

-- Allowed whether or not the review is archived (escape hatch for unarchive).
create function public.unpublish_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  update public.reviews r set status = 'draft', published_at = null
   where r.id = p_review_id and r.status = 'published';
  if not found then
    raise exception 'mastery_lab: review is not published' using errcode = '22023';
  end if;
end;
$$;

-- Status is unchanged; existing assignments are unaffected.
create function public.archive_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  update public.reviews r set archived_at = clock_timestamp()
   where r.id = p_review_id and r.archived_at is null;
  if not found then
    raise exception 'mastery_lab: review is already archived' using errcode = '22023';
  end if;
end;
$$;

-- A published review must satisfy E to be unarchived (unpublish first otherwise).
create function public.unarchive_review(p_review_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_failure text;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for no key update;                      -- L2 x
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.archived_at is not null) then
    raise exception 'mastery_lab: review is not archived' using errcode = '22023';
  end if;
  if exists (select 1 from public.reviews r where r.id = p_review_id and r.status = 'published') then
    perform 1 from public.learning_objectives lo                                                   -- L4 sh, sorted
     where lo.id in (select ro.objective_id from public.review_objectives ro where ro.review_id = p_review_id)
     order by lo.id for share;
    v_failure := private.review_publication_failures(p_review_id);
    if v_failure is not null then
      raise exception 'mastery_lab: published review cannot be unarchived: % (unpublish it first)', v_failure
        using errcode = '23514';
    end if;
  end if;
  update public.reviews r set archived_at = null where r.id = p_review_id;
end;
$$;

-- Copies a review (any state) as a new draft, not archived. Used for retakes.
create function public.duplicate_review(p_review_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id  uuid;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.reviews r where r.id = p_review_id for share;                              -- L2 sh
  insert into public.reviews (teacher_id, title, description)
  select v_uid, r.title, r.description from public.reviews r where r.id = p_review_id
  returning id into v_id;
  insert into public.review_objectives (review_id, objective_id, teacher_id, position)
  select v_id, ro.objective_id, v_uid, ro.position
  from public.review_objectives ro where ro.review_id = p_review_id;
  return v_id;
end;
$$;
