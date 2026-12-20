-- Shared passages (K5; docs/canvas-import-phase-2-design.md, "Step 3. Shared
-- passages").
--
-- A passage is a reading, data table or scenario several questions use,
-- written once. It belongs to a skill (learning objective) like questions do;
-- each question can point to one passage (questions.passage_id).
--
-- Who can read a passage:
--   * its teacher;
--   * a student one of its questions was dealt to (practice or a test),
--     exactly like the question's prompt pictures (P1). Never by id alone,
--     never from another class.
-- Students get passages through passages_for_questions (and the read policy,
-- which uses the same check).
--
-- The freeze rule (I6) covers passages: once one of its questions has been
-- issued, the passage's text doesn't change. Editing it then makes a revised
-- copy (revise_passage): the questions nobody has been given yet move to the
-- copy, and the issued ones keep the passage as students saw it. An issued
-- question's passage_id doesn't change either.
--
-- Copies: a revised question (duplicate_question) keeps its passage; a
-- question copied into another skill (copy skill, next school year) gets a
-- copy of its passage in that skill, made once and shared by the copied
-- questions.
--
-- Nothing existing changes: no question has a passage until a teacher adds
-- one, and no answer, attempt, score or grade is read differently.

-- ---------------------------------------------------------------------------
-- 1. The table, and questions.passage_id
-- ---------------------------------------------------------------------------

create table public.question_passages (
  id               uuid primary key default gen_random_uuid(),
  teacher_id       uuid not null,
  objective_id     uuid not null,
  title            text not null check (char_length(btrim(title)) between 1 and 200),
  body_html        text not null default '' check (char_length(body_html) <= 200000),
  body_text        text not null default '' check (char_length(body_text) <= 100000),
  revised_from_id  uuid,
  copied_from_id   uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint question_passages_id_teacher_key unique (id, teacher_id),
  constraint question_passages_id_objective_key unique (id, objective_id),
  constraint question_passages_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict,
  constraint question_passages_revised_from_fk foreign key (revised_from_id, teacher_id)
    references public.question_passages (id, teacher_id) on delete restrict,
  constraint question_passages_copied_from_fk foreign key (copied_from_id)
    references public.question_passages (id) on delete set null,
  constraint question_passages_not_self check (revised_from_id is distinct from id and copied_from_id is distinct from id)
);
create index question_passages_objective_idx on public.question_passages (objective_id, teacher_id);
create index question_passages_copied_from_idx on public.question_passages (copied_from_id, objective_id) where copied_from_id is not null;

alter table public.question_passages enable row level security;

alter table public.questions add column passage_id uuid;
-- The passage is in the question's own skill.
alter table public.questions
  add constraint questions_passage_fk foreign key (passage_id, objective_id)
    references public.question_passages (id, objective_id) on delete restrict;
create index questions_passage_idx on public.questions (passage_id) where passage_id is not null;

-- ---------------------------------------------------------------------------
-- 2. Who can read a passage
-- ---------------------------------------------------------------------------

-- A question's passage, for its teacher or a student it was dealt to.
create function private.can_read_question_passage(p_question_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.id = p_question_id and q.teacher_id = (select auth.uid()))
      or exists (select 1 from public.attempt_items ai
                  where ai.question_id = p_question_id and ai.student_id = (select auth.uid()))
      or exists (select 1 from public.assessment_attempt_items i
                  where i.question_id = p_question_id and i.student_id = (select auth.uid()));
$$;

create function private.can_read_passage(p_passage_id uuid)
returns boolean
language sql
stable security definer
cost 1000
set search_path = ''
as $$
  select exists (select 1 from public.question_passages p where p.id = p_passage_id and p.teacher_id = (select auth.uid()))
      or exists (select 1 from public.questions q
                  where q.passage_id = p_passage_id and private.can_read_question_passage(q.id));
$$;

create policy question_passages_select on public.question_passages
  for select to authenticated
  using (private.can_read_passage(id));

revoke all on table public.question_passages from public, anon, authenticated, service_role;
grant select on table public.question_passages to authenticated;

-- The passages of these questions that the caller may read: one row per
-- question that has one. Questions the caller can't read are left out.
create function public.passages_for_questions(p_question_ids uuid[])
returns table (question_id uuid, passage_id uuid, body_html text, body_text text)
language sql
stable security definer
set search_path = ''
as $$
  select q.id, p.id, p.body_html, p.body_text
    from public.questions q
    join public.question_passages p on p.id = q.passage_id
   where q.id = any (coalesce(p_question_ids, '{}'::uuid[]))
     and cardinality(p_question_ids) <= 500
     and private.can_read_question_passage(q.id);
$$;

-- ---------------------------------------------------------------------------
-- 3. Freeze rules
-- ---------------------------------------------------------------------------

-- A passage one of whose questions has been issued.
create function private.passage_frozen(p_passage_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.questions q where q.passage_id = p_passage_id and q.first_issued_at is not null);
$$;

create function private.tg_question_passages_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.objective_id is distinct from old.objective_id
     or new.teacher_id is distinct from old.teacher_id
     or (new.revised_from_id is distinct from old.revised_from_id and new.revised_from_id is not null) then
    raise exception 'mastery_lab: a passage stays in its skill' using errcode = '55000';
  end if;
  if new.body_html is distinct from old.body_html and private.passage_frozen(old.id) then
    raise exception 'mastery_lab: passage % has been given to students and is frozen', old.id using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger question_passages_before_update
  before update on public.question_passages
  for each row execute function private.tg_question_passages_before_update();

-- An issued question keeps its passage.
create function private.tg_questions_passage_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.first_issued_at is not null and new.passage_id is distinct from old.passage_id then
    raise exception 'mastery_lab: question % has been issued and keeps its passage', old.id using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger questions_passage_frozen
  before update of passage_id on public.questions
  for each row execute function private.tg_questions_passage_frozen();

-- ---------------------------------------------------------------------------
-- 4. Copies
-- ---------------------------------------------------------------------------

-- A revised copy (same skill) keeps its passage. A copy into another skill
-- gets that skill's copy of the passage, made the first time it's needed.
-- Runs as whoever makes the question (only owner-run functions do).
create function private.tg_questions_copy_passage()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_src public.question_passages;
  v_id uuid;
begin
  if new.passage_id is not null then
    return new;
  end if;
  select p.* into v_src
    from public.questions q join public.question_passages p on p.id = q.passage_id
   where q.id = coalesce(new.revised_from_id, new.copied_from_id);
  if v_src.id is null then
    return new;
  end if;
  if v_src.objective_id = new.objective_id then
    new.passage_id := v_src.id;
    return new;
  end if;
  select p.id into v_id from public.question_passages p
   where p.copied_from_id = v_src.id and p.objective_id = new.objective_id and p.teacher_id = new.teacher_id
   order by p.created_at limit 1;
  if v_id is null then
    insert into public.question_passages (teacher_id, objective_id, title, body_html, body_text, copied_from_id)
    values (new.teacher_id, new.objective_id, v_src.title, v_src.body_html, v_src.body_text, v_src.id)
    returning id into v_id;
  end if;
  new.passage_id := v_id;
  return new;
end;
$$;

create trigger questions_copy_passage before insert on public.questions
  for each row when (new.revised_from_id is not null or new.copied_from_id is not null)
  execute function private.tg_questions_copy_passage();

-- ---------------------------------------------------------------------------
-- 5. The teacher's functions
-- ---------------------------------------------------------------------------

create function private.own_open_objective(p_objective_id uuid)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not exists (select 1 from public.learning_objectives lo
                  where lo.id = p_objective_id and lo.teacher_id = (select auth.uid())) then
    perform private.deny();
  end if;
  if exists (select 1 from public.learning_objectives lo where lo.id = p_objective_id and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;
end;
$$;

create function public.create_passage(p_objective_id uuid, p_title text, p_body_html text, p_body_text text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_id uuid;
begin
  perform private.own_open_objective(p_objective_id);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: a passage needs a title of up to 200 characters' using errcode = '22023';
  end if;
  if btrim(coalesce(p_body_text, '')) = '' and coalesce(p_body_html, '') !~ '<(img|table|math|span[^>]*data-math)' then
    raise exception 'mastery_lab: a passage needs some text' using errcode = '22023';
  end if;
  insert into public.question_passages (teacher_id, objective_id, title, body_html, body_text)
  values (v_uid, p_objective_id, btrim(p_title), coalesce(p_body_html, ''), coalesce(p_body_text, ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- Changes the title and text. A passage already given to students can only
-- change its title: revise_passage first.
create function public.update_passage(p_passage_id uuid, p_title text, p_body_html text, p_body_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_objective uuid;
begin
  select p.objective_id into v_objective from public.question_passages p where p.id = p_passage_id and p.teacher_id = v_uid;
  if v_objective is null then
    perform private.deny();
  end if;
  perform private.own_open_objective(v_objective);
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 200 then
    raise exception 'mastery_lab: a passage needs a title of up to 200 characters' using errcode = '22023';
  end if;
  if btrim(coalesce(p_body_text, '')) = '' and coalesce(p_body_html, '') !~ '<(img|table|math|span[^>]*data-math)' then
    raise exception 'mastery_lab: a passage needs some text' using errcode = '22023';
  end if;
  update public.question_passages p
     set title = btrim(p_title), body_html = coalesce(p_body_html, ''), body_text = coalesce(p_body_text, '')
   where p.id = p_passage_id;
end;
$$;

-- A revised copy of a passage given to students: the questions nobody has
-- been given yet move to it; the issued ones keep the passage they were
-- given. Returns the copy's id.
create function public.revise_passage(p_passage_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_src public.question_passages;
  v_id uuid;
begin
  select p.* into v_src from public.question_passages p where p.id = p_passage_id and p.teacher_id = v_uid;
  if v_src.id is null then
    perform private.deny();
  end if;
  perform private.own_open_objective(v_src.objective_id);
  perform 1 from public.questions q where q.passage_id = p_passage_id for no key update;
  insert into public.question_passages (teacher_id, objective_id, title, body_html, body_text, revised_from_id)
  values (v_uid, v_src.objective_id, v_src.title, v_src.body_html, v_src.body_text, v_src.id)
  returning id into v_id;
  update public.questions q set passage_id = v_id, updated_at = now()
   where q.passage_id = p_passage_id and q.first_issued_at is null;
  return v_id;
end;
$$;

-- Removes a passage nobody has been given; its questions stay, without it.
create function public.delete_passage(p_passage_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if not exists (select 1 from public.question_passages p where p.id = p_passage_id and p.teacher_id = v_uid) then
    perform private.deny();
  end if;
  if private.passage_frozen(p_passage_id) then
    raise exception 'mastery_lab: students have answered questions about this passage, so it stays' using errcode = '55000';
  end if;
  update public.questions q set passage_id = null, updated_at = now() where q.passage_id = p_passage_id;
  update public.question_passages p set revised_from_id = null where p.revised_from_id = p_passage_id and p.teacher_id = v_uid;
  delete from public.question_passages p where p.id = p_passage_id;
end;
$$;

-- Puts a question under a passage of its own skill, or (null) takes it out.
create function public.set_question_passage(p_question_id uuid, p_passage_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_objective uuid;
  v_current uuid;
begin
  select q.objective_id, q.passage_id into v_objective, v_current
    from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_objective is null then
    perform private.deny();
  end if;
  if v_current is not distinct from p_passage_id then
    return;
  end if;
  if p_passage_id is not null and not exists (
       select 1 from public.question_passages p
        where p.id = p_passage_id and p.teacher_id = v_uid and p.objective_id = v_objective) then
    raise exception 'mastery_lab: that passage is in another skill' using errcode = '22023';
  end if;
  update public.questions q set passage_id = p_passage_id, updated_at = now() where q.id = p_question_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. Grants
-- ---------------------------------------------------------------------------

revoke all on function private.can_read_question_passage(uuid) from public, anon, authenticated, service_role;
revoke all on function private.can_read_passage(uuid) from public, anon, authenticated, service_role;
revoke all on function private.passage_frozen(uuid) from public, anon, authenticated, service_role;
revoke all on function private.tg_question_passages_before_update() from public, anon, authenticated, service_role;
revoke all on function private.tg_questions_passage_frozen() from public, anon, authenticated, service_role;
revoke all on function private.tg_questions_copy_passage() from public, anon, authenticated, service_role;
revoke all on function private.own_open_objective(uuid) from public, anon, authenticated, service_role;
grant execute on function private.can_read_question_passage(uuid) to authenticated;
grant execute on function private.can_read_passage(uuid) to authenticated;

revoke all on function public.passages_for_questions(uuid[]) from public, anon, authenticated, service_role;
revoke all on function public.create_passage(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.update_passage(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.revise_passage(uuid) from public, anon, authenticated, service_role;
revoke all on function public.delete_passage(uuid) from public, anon, authenticated, service_role;
revoke all on function public.set_question_passage(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.passages_for_questions(uuid[]) to authenticated;
grant execute on function public.create_passage(uuid, text, text, text) to authenticated;
grant execute on function public.update_passage(uuid, text, text, text) to authenticated;
grant execute on function public.revise_passage(uuid) to authenticated;
grant execute on function public.delete_passage(uuid) to authenticated;
grant execute on function public.set_question_passage(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 7. Shuffled papers keep a passage's questions together
-- ---------------------------------------------------------------------------
-- Same as before (20261216120000), except the shuffle: questions that share
-- a passage are shuffled as one group and keep their own order inside it,
-- since they often build on each other. A question without a passage is a
-- group of one, so a test with no passages shuffles exactly as before. Only
-- papers dealt from now on; papers already dealt are not touched.
create or replace function private.build_assessment_paper(p_attempt_id uuid, p_student_id uuid, p_test public.assessments)
returns void
language plpgsql
set search_path = ''
as $$
begin
  with draw as (
    select i.id as item_id, i.position as item_position, 0::double precision as sub, i.question_id, i.points
      from public.assessment_items i
     where i.assessment_id = p_test.id and i.kind = 'question'
    union all
    select i.id, i.position, random(), p.q, i.points
      from public.assessment_items i
      cross join lateral (
        select q from private.random_pool(p_test.id, i.objective_id) q
         order by random() limit i.draw_count) p
     where i.assessment_id = p_test.id and i.kind = 'random'
  ),
  grouped as (
    select d.*, coalesce(q.passage_id::text, d.item_id::text || ':' || d.question_id::text) as grp
      from draw d
      join public.questions q on q.id = d.question_id
  ),
  shuffled as (
    select g.grp, random() as r from (select distinct grouped.grp from grouped) g
  )
  insert into public.assessment_attempt_items (attempt_id, student_id, position, item_id, question_id, choice_order, points)
  select p_attempt_id, p_student_id,
         row_number() over (order by case when p_test.shuffle_questions then s.r end, d.item_position, d.sub)::int,
         d.item_id, d.question_id,
         (select array_agg(ch.id order by case when p_test.shuffle_choices and q.shuffle_choices then random() end, ch.position)
            from public.question_choices ch where ch.question_id = d.question_id),
         d.points
    from grouped d
    join shuffled s on s.grp = d.grp
    join public.questions q on q.id = d.question_id;

  if exists (select 1 from public.assessment_items i
              where i.assessment_id = p_test.id and i.kind = 'random'
                and (select count(*) from public.assessment_attempt_items ai
                      where ai.attempt_id = p_attempt_id and ai.item_id = i.id) < i.draw_count) then
    raise exception 'mastery_lab: a random block asks for more questions than its skill has' using errcode = '23514';
  end if;

  -- Issued: these questions can't be edited any more (the bank's revision rule).
  update public.questions q
     set first_issued_at = now()
    from public.assessment_attempt_items ai
   where ai.attempt_id = p_attempt_id and q.id = ai.question_id and q.first_issued_at is null;
end;
$$;
