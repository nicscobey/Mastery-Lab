-- =============================================================================
-- Navigation redesign, phase 8a: tests
-- (docs/redesign-phase-8-plan.md; docs/assessments-design.md §4, §6.1–6.4,
-- §7, §8; docs/navigation-redesign-tech.md §4.2, decisions 7 and 8).
--
-- On screen a `courses` row is a "class", a `classes` row is a "period",
-- `assessments` are "tests" (type quiz or test) and an
-- `assessment_assignments` row is "the test in Period 3".
--
-- What this migration does:
--   1. Hidden skills (plan check B): learning_objectives.kind ('skill' or
--      'test_only'). Each test has one hidden skill for its "Only on this
--      test" questions. The SELECT policy leaves hidden skills out for
--      everyone; triggers refuse them in practice, sharing, copying and
--      editing as a skill, and refuse new questions in them except from a
--      test. The skill count and numbering skip them.
--   2. Tests as activities: activities.kind 'test' with assessment_id;
--      public.assessments (type, instructions, time limit, shuffles, draft or
--      published, archived). RPCs create_test, update_test, publish_test,
--      unpublish_test, set_test_archived, remove_test.
--   3. A test's questions: public.assessment_items, a picked question or a
--      random block ("N random from a skill"). RPCs set_test_items,
--      create_test_question.
--   4. Questions held out of practice (plan check C):
--      public.assessment_question_holds, private.question_held, used by
--      dealing and the "10 active questions" count; the held_questions view;
--      RPC release_held_question.
--   5. The test in a period: public.assessment_assignments (opens, closes,
--      Graded, reference sheets, when students see results, show answers),
--      public.assessment_assignment_changes (audit). RPCs assign_test,
--      update_test_period, set_test_period_archived, release_test_results.
--   6. The sitting: assessment_attempts, assessment_attempt_items (the fixed
--      paper), assessment_answers, assessment_events,
--      assessment_attempt_scores. RPCs start_assessment_attempt,
--      save_assessment_answer, record_assessment_event,
--      submit_assessment_attempt, get_assessment_result. Grading in SQL.
--      Standing extra time (student_accommodations) applies (decision 1).
--   7. Closing expired attempts: private.close_expired_assessment_attempts,
--      run lazily by the RPCs and every minute by pg_cron where available
--      (decision 2).
--   8. Read rules.
--   9. Views: test_gradebook_cells, my_tests, assessment_item_stats,
--      assessment_skill_stats, held_questions; student_missing_work gains
--      missing tests; attention_dismissals and dismiss_attention accept a
--      test.
--
-- Nothing the live app reads changes shape: views only gain rows or columns
-- at the end; dismiss_attention gains a parameter with a default.
--
-- Deploy order: this migration first, then the app.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Hidden skills
-- -----------------------------------------------------------------------------

alter table public.learning_objectives
  add column kind text not null default 'skill' check (kind in ('skill', 'test_only'));

create trigger learning_objectives_kind_immutable
  before update on public.learning_objectives
  for each row execute function private.tg_immutable_columns('kind');

-- True while a test RPC is writing a hidden skill or its questions (set for
-- the transaction only).
create function private.test_writes_allowed()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('mastery_lab.test_write', true), '') = 'on';
$$;

create function private.allow_test_writes()
returns void
language sql
set search_path = ''
as $$
  select set_config('mastery_lab.test_write', 'on', true);
$$;

create function private.is_test_only_skill(p_objective_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.learning_objectives lo
                  where lo.id = p_objective_id and lo.kind = 'test_only');
$$;

create function private.refuse_test_only_skill()
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'mastery_lab: that skill isn''t available' using errcode = '22023';
end;
$$;

-- A hidden skill is created only by create_test, never copied, and keeps its
-- name, unit and archive state (merge_courses may still move it to another
-- class and renumber it).
create function private.tg_learning_objectives_test_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'INSERT' then
    if (new.kind = 'test_only' and not private.test_writes_allowed())
       or (new.copied_from_id is not null and private.is_test_only_skill(new.copied_from_id)) then
      perform private.refuse_test_only_skill();
    end if;
  elsif old.kind = 'test_only' and not private.test_writes_allowed()
        and (new.title, new.description, new.code, new.unit_id, new.archived_at, new.copied_from_id)
            is distinct from (old.title, old.description, old.code, old.unit_id, old.archived_at, old.copied_from_id) then
    perform private.refuse_test_only_skill();
  end if;
  return new;
end;
$$;

create trigger learning_objectives_test_only
  before insert or update on public.learning_objectives
  for each row execute function private.tg_learning_objectives_test_only();

-- Questions go into a hidden skill only from create_test_question, and never
-- move into one.
create function private.tg_questions_test_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (TG_OP = 'INSERT' or new.objective_id is distinct from old.objective_id)
     and private.is_test_only_skill(new.objective_id) and not private.test_writes_allowed() then
    perform private.refuse_test_only_skill();
  end if;
  return new;
end;
$$;

create trigger questions_test_only
  before insert or update of objective_id on public.questions
  for each row execute function private.tg_questions_test_only();

-- Never in practice, never shared with another class.
create function private.tg_refuse_test_only_objective()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if private.is_test_only_skill(new.objective_id) then
    perform private.refuse_test_only_skill();
  end if;
  return new;
end;
$$;

create trigger review_objectives_test_only
  before insert or update of objective_id on public.review_objectives
  for each row execute function private.tg_refuse_test_only_objective();
create trigger assignment_objectives_test_only
  before insert or update of objective_id on public.assignment_objectives
  for each row execute function private.tg_refuse_test_only_objective();
create trigger course_shared_skills_test_only
  before insert or update of objective_id on public.course_shared_skills
  for each row execute function private.tg_refuse_test_only_objective();

-- The skill count and numbering in a unit (or No unit) skip hidden skills.
create or replace function private.skill_count(p_course_id uuid, p_unit_id uuid, p_except uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  select ((select count(*) from public.learning_objectives lo
            where lo.course_id = p_course_id and lo.unit_id is not distinct from p_unit_id
              and lo.kind = 'skill'
              and lo.id is distinct from p_except)
        + (select count(*) from public.course_shared_skills s
            where s.course_id = p_course_id and s.unit_id is not distinct from p_unit_id
              and s.objective_id is distinct from p_except))::int;
$$;

create or replace function private.renumber_skills(p_course_id uuid, p_unit_id uuid)
returns void
language sql
set search_path = ''
as $$
  with placed as (
    select true as home, lo.id, lo.position, lo.title
      from public.learning_objectives lo
     where lo.course_id = p_course_id and lo.unit_id is not distinct from p_unit_id
       and lo.kind = 'skill'
    union all
    select false, s.objective_id, s.position, lo.title
      from public.course_shared_skills s
      join public.learning_objectives lo on lo.id = s.objective_id
     where s.course_id = p_course_id and s.unit_id is not distinct from p_unit_id
  ), numbered as (
    select p.home, p.id, row_number() over (order by p.position, lower(p.title), p.id)::int as n
      from placed p
  ), home_updated as (
    update public.learning_objectives lo
       set position = n.n
      from numbered n
     where n.home and lo.id = n.id and lo.position <> n.n
    returning 1
  )
  update public.course_shared_skills s
     set position = n.n
    from numbered n
   where not n.home and s.objective_id = n.id and s.course_id = p_course_id and s.position <> n.n;
$$;

-- Nobody reads a hidden skill as a skill (the test builder finds its
-- questions through assessments.test_only_objective_id).
drop policy learning_objectives_select on public.learning_objectives;
create policy learning_objectives_select on public.learning_objectives
  for select to authenticated
  using (kind = 'skill' and (teacher_id = (select auth.uid()) or private.can_read_objective(id)));


-- -----------------------------------------------------------------------------
-- 2. Tests as activities
-- -----------------------------------------------------------------------------

create table public.assessments (
  id                      uuid primary key default gen_random_uuid(),
  teacher_id              uuid not null,
  title                   text not null check (char_length(btrim(title)) between 1 and 200),
  kind                    text not null default 'quiz' check (kind in ('quiz', 'test')),
  instructions            text check (instructions is null or char_length(instructions) <= 5000),
  status                  text not null default 'draft' check (status in ('draft', 'published')),
  time_limit_minutes      integer not null default 30 check (time_limit_minutes between 1 and 300),
  shuffle_questions       boolean not null default true,
  shuffle_choices         boolean not null default true,
  -- The hidden skill holding "Only on this test" questions.
  test_only_objective_id  uuid not null unique,
  archived_at             timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint assessments_id_teacher_key unique (id, teacher_id),
  constraint assessments_test_only_fk foreign key (test_only_objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict
);
create index assessments_teacher_idx on public.assessments (teacher_id);

create trigger assessments_immutable
  before update on public.assessments
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'test_only_objective_id', 'created_at');

alter table public.activities drop constraint activities_kind_check;
alter table public.activities add constraint activities_kind_check check (kind in ('practice', 'lab', 'test'));
alter table public.activities
  add column assessment_id uuid unique references public.assessments (id) on delete restrict;
alter table public.activities drop constraint activities_kind_columns;
alter table public.activities add constraint activities_kind_columns check (
  ((kind = 'practice') = (review_id is not null))
  and ((kind = 'lab') = (lab_id is not null))
  and ((kind = 'test') = (assessment_id is not null))
  and (kind = 'lab' or archived_at is null)
);

drop trigger activities_immutable on public.activities;
create trigger activities_immutable
  before update on public.activities
  for each row execute function private.tg_immutable_columns(
    'id', 'teacher_id', 'kind', 'review_id', 'lab_id', 'assessment_id', 'created_at');

-- The test's activity (its class and unit).
create function private.test_activity(p_assessment_id uuid)
returns public.activities
language sql
stable
set search_path = ''
as $$
  select a.* from public.activities a where a.assessment_id = p_assessment_id;
$$;

-- The caller's test, locked for a change (or deny).
create function private.lock_own_test(p_assessment_id uuid, p_teacher_id uuid)
returns public.assessments
language plpgsql
set search_path = ''
as $$
declare
  v_test public.assessments;
begin
  select * into v_test from public.assessments t
   where t.id = p_assessment_id and t.teacher_id = p_teacher_id
   for no key update;
  if v_test.id is null then
    perform private.deny();
  end if;
  return v_test;
end;
$$;

-- plpgsql (checked when run, not when created): the attempts table comes later.
create function private.test_has_attempts(p_assessment_id uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  return exists (select 1 from public.assessment_attempts at
                   join public.assessment_assignments aa on aa.id = at.assignment_id
                  where aa.assessment_id = p_assessment_id);
end;
$$;

-- A new test (a draft) at the end of a unit (null = No unit), with its
-- hidden skill.
create function public.create_test(p_course_id uuid, p_unit_id uuid, p_title text, p_kind text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_skill  uuid;
  v_id     uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  if p_kind is null or p_kind not in ('quiz', 'test') then
    raise exception 'mastery_lab: a test is a quiz or a test' using errcode = '22023';
  end if;

  perform private.allow_test_writes();
  insert into public.learning_objectives (teacher_id, title, course_id, unit_id, position, kind)
  values (v_uid, 'Only on this test', p_course_id, null, 1, 'test_only')
  returning id into v_skill;

  insert into public.assessments (teacher_id, title, kind, test_only_objective_id)
  values (v_uid, btrim(p_title), p_kind, v_skill)
  returning id into v_id;

  insert into public.activities (teacher_id, course_id, unit_id, position, kind, assessment_id)
  values (v_uid, p_course_id, p_unit_id,
          coalesce((select max(a.position) from public.activities a
                     where a.course_id = p_course_id and a.unit_id is not distinct from p_unit_id), 0) + 1,
          'test', v_id);
  return v_id;
end;
$$;

-- Name, type and instructions any time; the time limit and shuffles until a
-- student has started (each paper is fixed at start).
create function public.update_test(
  p_assessment_id uuid,
  p_title text,
  p_kind text,
  p_instructions text,
  p_time_limit_minutes integer,
  p_shuffle_questions boolean,
  p_shuffle_choices boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if p_kind is null or p_kind not in ('quiz', 'test')
     or p_time_limit_minutes is null or p_shuffle_questions is null or p_shuffle_choices is null then
    raise exception 'mastery_lab: type, time limit and shuffles are required' using errcode = '22023';
  end if;
  if (p_time_limit_minutes, p_shuffle_questions, p_shuffle_choices)
       is distinct from (v_test.time_limit_minutes, v_test.shuffle_questions, v_test.shuffle_choices)
     and private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this test, so its time limit and shuffles can''t change'
      using errcode = '23514';
  end if;
  update public.assessments t
     set title = btrim(p_title), kind = p_kind,
         instructions = nullif(btrim(coalesce(p_instructions, '')), ''),
         time_limit_minutes = p_time_limit_minutes,
         shuffle_questions = p_shuffle_questions, shuffle_choices = p_shuffle_choices,
         updated_at = now()
   where t.id = v_test.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. A test's questions: picked questions and random blocks
-- -----------------------------------------------------------------------------

create table public.assessment_items (
  id             uuid primary key default gen_random_uuid(),
  assessment_id  uuid not null,
  teacher_id     uuid not null,
  position       integer not null check (position >= 1),
  kind           text not null check (kind in ('question', 'random')),
  question_id    uuid,
  objective_id   uuid,
  draw_count     integer check (draw_count between 1 and 50),
  points         numeric(5,2) not null default 1 check (points > 0 and points <= 100),
  constraint assessment_items_kind_columns check (
    (kind = 'question' and question_id is not null and objective_id is null and draw_count is null)
    or (kind = 'random' and question_id is null and objective_id is not null and draw_count is not null)
  ),
  constraint assessment_items_position_key unique (assessment_id, position),
  constraint assessment_items_question_key unique (assessment_id, question_id),
  constraint assessment_items_random_key unique (assessment_id, objective_id),
  constraint assessment_items_test_fk foreign key (assessment_id, teacher_id)
    references public.assessments (id, teacher_id) on delete restrict,
  constraint assessment_items_question_fk foreign key (question_id, teacher_id)
    references public.questions (id, teacher_id) on delete restrict,
  constraint assessment_items_objective_fk foreign key (objective_id, teacher_id)
    references public.learning_objectives (id, teacher_id) on delete restrict
);
create index assessment_items_question_idx on public.assessment_items (question_id) where question_id is not null;
create index assessment_items_objective_idx on public.assessment_items (objective_id) where objective_id is not null;

-- Questions a random block can draw from: the skill's active questions that
-- aren't held, minus those picked on the same test.
create function private.random_pool(p_assessment_id uuid, p_objective_id uuid)
returns setof uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  -- plpgsql: private.question_held comes later in this file.
  return query
  select q.id from public.questions q
   where q.objective_id = p_objective_id and q.status = 'active'
     and not private.question_held(q.id)
     and not exists (select 1 from public.assessment_items i
                      where i.assessment_id = p_assessment_id and i.question_id = q.id);
end;
$$;

-- Problems that stop a test being published or assigned (null = none).
create function private.test_items_problem(p_assessment_id uuid)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_block record;
begin
  if not exists (select 1 from public.assessment_items i where i.assessment_id = p_assessment_id) then
    return 'a test needs at least one question';
  end if;
  if exists (select 1 from public.assessment_items i join public.questions q on q.id = i.question_id
              where i.assessment_id = p_assessment_id and q.status = 'draft') then
    return 'a draft question is on this test';
  end if;
  for v_block in select i.objective_id, i.draw_count from public.assessment_items i
                  where i.assessment_id = p_assessment_id and i.kind = 'random' loop
    if (select count(*) from private.random_pool(p_assessment_id, v_block.objective_id)) < v_block.draw_count then
      return 'a random block asks for more questions than its skill has';
    end if;
  end loop;
  return null;
end;
$$;

-- Replaces the test's questions. p_items: a JSON array in order, each
-- {"kind":"question","question_id":…,"points":…} or
-- {"kind":"random","objective_id":…,"count":…,"points":…}. Refused once a
-- student has started. A picked question must be from a skill in the test's
-- class (its own or shared with it) or the test's hidden skill; a random
-- block draws from a skill in the class, never a hidden one.
create function public.set_test_items(p_assessment_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_test   public.assessments;
  v_act    public.activities;
  v_item   jsonb;
  v_pos    integer := 0;
  v_points numeric;
  v_obj    uuid;
  v_q      uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  perform private.lock_own_course(v_act.course_id, v_uid);
  if private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this test, so its questions can''t change'
      using errcode = '23514';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'mastery_lab: items must be an array of at most 200' using errcode = '22023';
  end if;

  delete from public.assessment_items i where i.assessment_id = v_test.id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_pos := v_pos + 1;
    v_points := coalesce((v_item->>'points')::numeric, 1);
    if v_item->>'kind' = 'question' then
      v_q := (v_item->>'question_id')::uuid;
      select q.objective_id into v_obj from public.questions q
       where q.id = v_q and q.teacher_id = v_uid and q.status <> 'archived';
      if v_obj is null
         or not (v_obj = v_test.test_only_objective_id
                 or (not private.is_test_only_skill(v_obj) and private.skill_in_course(v_obj, v_act.course_id))) then
        perform private.deny();
      end if;
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
      values (v_test.id, v_uid, v_pos, 'question', v_q, v_points);
    elsif v_item->>'kind' = 'random' then
      v_obj := (v_item->>'objective_id')::uuid;
      if v_obj is null or private.is_test_only_skill(v_obj)
         or not exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.teacher_id = v_uid)
         or not private.skill_in_course(v_obj, v_act.course_id) then
        perform private.deny();
      end if;
      insert into public.assessment_items (assessment_id, teacher_id, position, kind, objective_id, draw_count, points)
      values (v_test.id, v_uid, v_pos, 'random', v_obj, (v_item->>'count')::integer, v_points);
    else
      raise exception 'mastery_lab: an item is a question or a random block' using errcode = '22023';
    end if;
  end loop;

  -- A published test must stay publishable.
  if v_test.status = 'published' and private.test_items_problem(v_test.id) is not null then
    raise exception 'mastery_lab: %', private.test_items_problem(v_test.id) using errcode = '23514';
  end if;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
end;
$$;

-- Writes a new question from the test builder and adds it at the end of the
-- test. p_objective_id null: "Only on this test" (the hidden skill);
-- otherwise a skill in the test's class ("Add to an existing skill"; a new
-- skill is made first with create_objective), and the question is held out
-- of practice for this test (check C). The question is active at once.
create function public.create_test_question(
  p_assessment_id uuid,
  p_objective_id uuid,
  p_prompt text,
  p_choices text[],
  p_correct_index integer,
  p_explanation text,
  p_points numeric,
  p_shuffle_choices boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_act  public.activities;
  v_obj  uuid;
  v_id   uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  if private.test_has_attempts(v_test.id) then
    raise exception 'mastery_lab: students have started this test, so its questions can''t change'
      using errcode = '23514';
  end if;
  v_obj := coalesce(p_objective_id, v_test.test_only_objective_id);
  if v_obj <> v_test.test_only_objective_id
     and (private.is_test_only_skill(v_obj)
          or not exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.teacher_id = v_uid)
          or not private.skill_in_course(v_obj, v_act.course_id)) then
    perform private.deny();
  end if;
  perform 1 from public.learning_objectives lo where lo.id = v_obj for share;
  if exists (select 1 from public.learning_objectives lo where lo.id = v_obj and lo.archived_at is not null) then
    raise exception 'mastery_lab: objective is archived' using errcode = '22023';
  end if;

  perform private.allow_test_writes();
  insert into public.questions (teacher_id, objective_id, prompt, status, shuffle_choices)
  values (v_uid, v_obj, btrim(p_prompt), 'draft', coalesce(p_shuffle_choices, true))
  returning id into v_id;
  perform private.write_question_children(v_id, p_choices, p_correct_index, p_explanation);
  update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
  perform private.assert_question_valid(v_id);

  insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
  values (v_test.id, v_uid,
          coalesce((select max(i.position) from public.assessment_items i where i.assessment_id = v_test.id), 0) + 1,
          'question', v_id, coalesce(p_points, 1));
  if v_obj <> v_test.test_only_objective_id then
    insert into public.assessment_question_holds (question_id, assessment_id, teacher_id)
    values (v_id, v_test.id, v_uid);
  end if;
  update public.assessments t set updated_at = now() where t.id = v_test.id;
  return v_id;
end;
$$;

create function public.publish_test(p_assessment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_problem text;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if v_test.archived_at is not null then
    raise exception 'mastery_lab: this test is archived' using errcode = '22023';
  end if;
  v_problem := private.test_items_problem(v_test.id);
  if v_problem is not null then
    raise exception 'mastery_lab: %', v_problem using errcode = '23514';
  end if;
  update public.assessments t set status = 'published', updated_at = now() where t.id = v_test.id;
end;
$$;

-- Back to a draft, while it isn't assigned to any period.
create function public.unpublish_test(p_assessment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if exists (select 1 from public.assessment_assignments aa where aa.assessment_id = v_test.id) then
    raise exception 'mastery_lab: this test is assigned to a period' using errcode = '23514';
  end if;
  update public.assessments t set status = 'draft', updated_at = now() where t.id = v_test.id;
end;
$$;

-- Archived: hidden from students, its periods stop being live, its held
-- questions go back to practice; Grades keeps its history.
create function public.set_test_archived(p_assessment_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
begin
  if p_archived is null then
    raise exception 'mastery_lab: archived must be true or false' using errcode = '22023';
  end if;
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  update public.assessments t
     set archived_at = case when p_archived then coalesce(t.archived_at, now()) end, updated_at = now()
   where t.id = v_test.id;
end;
$$;

-- Removes a test that was never assigned. Its hidden skill and "Only on this
-- test" questions stay (skills are never deleted), archived and unseen.
create function public.remove_test(p_assessment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_test public.assessments;
  v_act  public.activities;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  v_act := private.test_activity(v_test.id);
  perform private.lock_own_course(v_act.course_id, v_uid);
  if exists (select 1 from public.assessment_assignments aa where aa.assessment_id = v_test.id) then
    raise exception 'mastery_lab: this test has been assigned; archive it instead' using errcode = '23514';
  end if;
  delete from public.assessment_question_holds h where h.assessment_id = v_test.id;
  delete from public.assessment_items i where i.assessment_id = v_test.id;
  delete from public.activities a where a.id = v_act.id;
  delete from public.assessments t where t.id = v_test.id;
  perform private.allow_test_writes();
  update public.learning_objectives lo set archived_at = now()
   where lo.id = v_test.test_only_objective_id and lo.archived_at is null;
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Questions held out of practice (plan check C)
-- -----------------------------------------------------------------------------

create table public.assessment_question_holds (
  question_id    uuid primary key,
  assessment_id  uuid not null,
  teacher_id     uuid not null,
  created_at     timestamptz not null default now(),
  released_at    timestamptz,
  released_by    uuid references public.profiles (id) on delete restrict,
  constraint assessment_question_holds_question_fk foreign key (question_id, teacher_id)
    references public.questions (id, teacher_id) on delete restrict,
  constraint assessment_question_holds_test_fk foreign key (assessment_id, teacher_id)
    references public.assessments (id, teacher_id) on delete restrict
);
create index assessment_question_holds_test_idx on public.assessment_question_holds (assessment_id);

create trigger assessment_question_holds_immutable
  before update on public.assessment_question_holds
  for each row execute function private.tg_immutable_columns('question_id', 'assessment_id', 'teacher_id', 'created_at');

-- Extra minutes a student gets on a test: ceil(limit × multiplier) − limit.
create function private.test_extra_minutes(p_time_limit_minutes integer, p_multiplier numeric)
returns integer
language sql
immutable
set search_path = ''
as $$
  select (ceil(p_time_limit_minutes * coalesce(p_multiplier, 1.00)) - p_time_limit_minutes)::int;
$$;

-- When the test in a period has closed for everyone: its close time plus the
-- most extra time any student in the period has (and never before an
-- attempt still in progress ends).
create function private.test_period_closes_for_all(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  -- plpgsql: the period and attempts tables come later in this file.
  return (select greatest(
           aa.closes_at + make_interval(mins => coalesce((
             select max(private.test_extra_minutes(t.time_limit_minutes, sa.time_multiplier))
               from public.class_enrollments e
               join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = e.student_id
              where e.class_id = aa.class_id and e.status = 'active'), 0)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress'))
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id
   where aa.id = p_assignment_id);
end;
$$;

-- The hold rule (plan check C). Held: a question written in a test and saved
-- to a real skill, not released, still on its home test, the test not
-- archived, and either the test isn't assigned to any live period yet or one
-- of its live periods hasn't closed for everyone.
create function private.question_held(p_question_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- plpgsql: the period table comes later in this file.
  return exists (
    select 1
      from public.assessment_question_holds h
      join public.assessments t on t.id = h.assessment_id
     where h.question_id = p_question_id
       and h.released_at is null
       and t.archived_at is null
       and exists (select 1 from public.assessment_items i
                    where i.assessment_id = t.id and i.question_id = p_question_id)
       and (not exists (select 1 from public.assessment_assignments aa
                         where aa.assessment_id = t.id and aa.archived_at is null)
            or exists (select 1 from public.assessment_assignments aa
                        where aa.assessment_id = t.id and aa.archived_at is null
                          and private.test_period_closes_for_all(aa.id) > now()))
  );
end;
$$;

-- "Release to practice": per question, permanent.
create function public.release_held_question(p_question_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  update public.assessment_question_holds h
     set released_at = coalesce(h.released_at, now()), released_by = coalesce(h.released_by, v_uid)
   where h.question_id = p_question_id and h.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- The "10 active questions" count leaves held questions out.
create or replace function private.objective_pool_ok(p_objective_id uuid)
returns boolean
language sql
volatile
set search_path = ''
as $$
  select exists (
    select 1 from public.learning_objectives lo
    where lo.id = p_objective_id and lo.archived_at is null and lo.kind = 'skill'
  )
  and (
    select count(*) from public.questions q
    where q.objective_id = p_objective_id and q.status = 'active'
      and not private.question_held(q.id)
  ) >= 10;
$$;

-- Dealing skips held questions; otherwise unchanged (migration
-- 20261202120000).
create or replace function private.deal_card(p_attempt_id uuid, p_assignment_id uuid, p_student_id uuid)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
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
      where ai.assignment_id = p_assignment_id and ai.student_id = p_student_id
      order by ai.issued_at desc, ai.position desc
      limit 5
    ), cand as (
      select q.id,
             (lr.question_id is null) as never_answered,
             coalesce(li.pending, false) as pending,
             lr.response_seq as last_seq,
             lr.is_correct as last_correct,
             exists (select 1 from recent r where r.question_id = q.id) as is_recent
      from public.questions q
      left join lateral (
        select qr.question_id, qr.response_seq, qr.is_correct
        from public.question_responses qr
        where qr.assignment_id = p_assignment_id and qr.student_id = p_student_id and qr.question_id = q.id
        order by qr.response_seq desc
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
             c.last_seq nulls first,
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
$$;


-- -----------------------------------------------------------------------------
-- 5. The test in a period
-- -----------------------------------------------------------------------------

create table public.assessment_assignments (
  id                   uuid primary key default gen_random_uuid(),
  teacher_id           uuid not null,
  assessment_id        uuid not null,
  -- The period.
  class_id             uuid not null,
  opens_at             timestamptz not null,
  closes_at            timestamptz not null,
  graded               boolean not null default true,
  reference_sheet_ids  text[] not null default '{}'
    check (array_position(reference_sheet_ids, null) is null and cardinality(reference_sheet_ids) <= 20),
  results_release      text not null default 'after_close' check (results_release in ('on_submit', 'after_close', 'manual')),
  show_answers         boolean not null default false,
  results_released_at  timestamptz,
  archived_at          timestamptz,
  created_at           timestamptz not null default now(),
  constraint assessment_assignments_dates check (closes_at > opens_at),
  constraint assessment_assignments_one_per_period unique (assessment_id, class_id),
  constraint assessment_assignments_id_class_key unique (id, class_id),
  constraint assessment_assignments_id_class_teacher_key unique (id, class_id, teacher_id),
  constraint assessment_assignments_class_fk foreign key (class_id, teacher_id)
    references public.classes (id, teacher_id) on delete restrict,
  constraint assessment_assignments_test_fk foreign key (assessment_id, teacher_id)
    references public.assessments (id, teacher_id) on delete restrict
);
create index assessment_assignments_teacher_idx on public.assessment_assignments (teacher_id);
create index assessment_assignments_class_idx on public.assessment_assignments (class_id);

create trigger assessment_assignments_immutable
  before update on public.assessment_assignments
  for each row execute function private.tg_immutable_columns('id', 'teacher_id', 'assessment_id', 'class_id', 'created_at');

create function private.tg_assessment_assignments_same_class()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select c.course_id from public.classes c where c.id = new.class_id)
     is distinct from (select a.course_id from public.activities a where a.assessment_id = new.assessment_id) then
    raise exception 'mastery_lab: a test can only be assigned to periods of its own class'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assessment_assignments_same_class
  before insert on public.assessment_assignments
  for each row execute function private.tg_assessment_assignments_same_class();

-- Who changed what, after a period's test opened (and every release).
create table public.assessment_assignment_changes (
  id             uuid primary key default gen_random_uuid(),
  assignment_id  uuid not null references public.assessment_assignments (id) on delete restrict,
  teacher_id     uuid not null,
  student_id     uuid references public.profiles (id) on delete restrict,
  kind           text not null check (kind in ('settings', 'closes_at', 'released')),
  before         jsonb,
  after          jsonb,
  changed_by     uuid not null references public.profiles (id) on delete restrict,
  changed_at     timestamptz not null default now()
);
create index assessment_assignment_changes_assignment_idx on public.assessment_assignment_changes (assignment_id);

create trigger assessment_assignment_changes_append_only
  before update or delete on public.assessment_assignment_changes
  for each row execute function private.tg_append_only();

create function private.check_test_period_settings(
  p_opens_at timestamptz, p_closes_at timestamptz, p_graded boolean,
  p_sheets text[], p_release text, p_show_answers boolean)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_opens_at is null or p_closes_at is null or p_graded is null or p_release is null or p_show_answers is null then
    raise exception 'mastery_lab: opens, closes, graded and when students see results are required' using errcode = '22023';
  end if;
  if p_closes_at <= p_opens_at then
    raise exception 'mastery_lab: a test must close after it opens' using errcode = '22023';
  end if;
  if p_release not in ('on_submit', 'after_close', 'manual') then
    raise exception 'mastery_lab: unknown results setting' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(coalesce(p_sheets, '{}')) s where s is null or s !~ '^[a-z0-9-]{1,40}$')
     or cardinality(coalesce(p_sheets, '{}')) > 20 then
    raise exception 'mastery_lab: unknown reference sheet' using errcode = '22023';
  end if;
end;
$$;

-- Assign a published test to one of the class's periods.
create function public.assign_test(
  p_assessment_id uuid,
  p_class_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_test    public.assessments;
  v_id      uuid;
  v_problem text;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if not exists (select 1 from public.classes c where c.id = p_class_id and c.teacher_id = v_uid) then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = p_class_id for share;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if p_closes_at <= now() then
    raise exception 'mastery_lab: the close time has passed' using errcode = '22023';
  end if;
  if exists (select 1 from public.classes c where c.id = p_class_id and c.archived_at is not null) then
    raise exception 'mastery_lab: that period is archived' using errcode = '22023';
  end if;
  if v_test.archived_at is not null then
    raise exception 'mastery_lab: this test is archived' using errcode = '22023';
  end if;
  if v_test.status <> 'published' then
    raise exception 'mastery_lab: publish the test before assigning it' using errcode = '22023';
  end if;
  v_problem := private.test_items_problem(v_test.id);
  if v_problem is not null then
    raise exception 'mastery_lab: %', v_problem using errcode = '23514';
  end if;
  if exists (select 1 from public.assessment_assignments aa
              where aa.assessment_id = v_test.id and aa.class_id = p_class_id) then
    raise exception 'mastery_lab: this test is already assigned to that period' using errcode = '23505';
  end if;

  insert into public.assessment_assignments (
    teacher_id, assessment_id, class_id, opens_at, closes_at, graded, reference_sheet_ids, results_release, show_answers)
  values (v_uid, v_test.id, p_class_id, p_opens_at, p_closes_at, p_graded, coalesce(p_reference_sheet_ids, '{}'),
          p_results_release, p_show_answers)
  returning id into v_id;
  return v_id;
end;
$$;

-- Before it opens: everything. After: the close time (later only), and when
-- students see results / show answers; Graded until the first attempt.
-- Changes after opening are audited.
create function public.update_test_period(
  p_assignment_id uuid,
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_graded boolean,
  p_reference_sheet_ids text[],
  p_results_release text,
  p_show_answers boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.require_role('teacher');
  v_aa   public.assessment_assignments;
  v_open boolean;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform 1 from public.classes c where c.id = v_aa.class_id for share;
  select * into v_aa from public.assessment_assignments aa where aa.id = p_assignment_id for no key update;
  perform private.check_test_period_settings(p_opens_at, p_closes_at, p_graded, p_reference_sheet_ids,
                                             p_results_release, p_show_answers);
  if v_aa.archived_at is not null then
    raise exception 'mastery_lab: this test is archived in that period' using errcode = '22023';
  end if;
  v_open := v_aa.opens_at <= now();
  if v_open and (p_opens_at is distinct from v_aa.opens_at
                 or coalesce(p_reference_sheet_ids, '{}') is distinct from v_aa.reference_sheet_ids) then
    raise exception 'mastery_lab: the test has opened, so only its close time and results settings can change'
      using errcode = '23514';
  end if;
  if v_open and p_closes_at < v_aa.closes_at then
    raise exception 'mastery_lab: the test has opened, so its close time can only move later' using errcode = '23514';
  end if;
  if p_graded is distinct from v_aa.graded
     and exists (select 1 from public.assessment_attempts at where at.assignment_id = v_aa.id) then
    raise exception 'mastery_lab: students have started this test, so graded or not can''t change'
      using errcode = '23514';
  end if;

  if v_open and p_closes_at is distinct from v_aa.closes_at then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'closes_at', to_jsonb(v_aa.closes_at), to_jsonb(p_closes_at), v_uid);
  end if;
  if v_open and (p_graded, p_results_release, p_show_answers)
                is distinct from (v_aa.graded, v_aa.results_release, v_aa.show_answers) then
    insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, before, after, changed_by)
    values (v_aa.id, v_uid, 'settings',
            jsonb_build_object('graded', v_aa.graded, 'results_release', v_aa.results_release, 'show_answers', v_aa.show_answers),
            jsonb_build_object('graded', p_graded, 'results_release', p_results_release, 'show_answers', p_show_answers),
            v_uid);
  end if;

  update public.assessment_assignments aa
     set opens_at = p_opens_at, closes_at = p_closes_at, graded = p_graded,
         reference_sheet_ids = coalesce(p_reference_sheet_ids, '{}'),
         results_release = p_results_release, show_answers = p_show_answers
   where aa.id = v_aa.id;
end;
$$;

create function public.set_test_period_archived(p_assignment_id uuid, p_archived boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_archived is null then
    raise exception 'mastery_lab: archived must be true or false' using errcode = '22023';
  end if;
  update public.assessment_assignments aa
     set archived_at = case when p_archived then coalesce(aa.archived_at, now()) end
   where aa.id = p_assignment_id and aa.teacher_id = v_uid;
  if not found then
    perform private.deny();
  end if;
end;
$$;

-- "Release results" (for "when you release them"; any setting may release
-- early). Audited.
create function public.release_test_results(p_assignment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
  v_aa  public.assessment_assignments;
begin
  select * into v_aa from public.assessment_assignments aa
   where aa.id = p_assignment_id and aa.teacher_id = v_uid
   for no key update;
  if v_aa.id is null then
    perform private.deny();
  end if;
  if v_aa.results_released_at is not null then
    return;
  end if;
  update public.assessment_assignments aa set results_released_at = now() where aa.id = v_aa.id;
  insert into public.assessment_assignment_changes (assignment_id, teacher_id, kind, after, changed_by)
  values (v_aa.id, v_uid, 'released', to_jsonb(now()), v_uid);
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. The sitting
-- -----------------------------------------------------------------------------

create table public.assessment_attempts (
  id               uuid primary key default gen_random_uuid(),
  assignment_id    uuid not null,
  class_id         uuid not null,
  teacher_id       uuid not null,
  student_id       uuid not null,
  attempt_number   integer not null default 1 check (attempt_number >= 1),
  status           text not null default 'in_progress'
    check (status in ('in_progress', 'submitted', 'submitted_by_timer')),
  started_at       timestamptz not null default now(),
  deadline_at      timestamptz not null,
  -- The extra-time multiplier used at start (1.00 = none).
  time_multiplier  numeric(3,2) not null default 1.00 check (time_multiplier between 1.00 and 3.00),
  submitted_at     timestamptz,
  constraint assessment_attempts_number_key unique (assignment_id, student_id, attempt_number),
  constraint assessment_attempts_id_student_key unique (id, student_id),
  constraint assessment_attempts_submitted check ((status = 'in_progress') = (submitted_at is null)),
  constraint assessment_attempts_assignment_fk foreign key (assignment_id, class_id, teacher_id)
    references public.assessment_assignments (id, class_id, teacher_id) on delete restrict,
  constraint assessment_attempts_enrollment_fk foreign key (class_id, student_id)
    references public.class_enrollments (class_id, student_id) on delete restrict
);
create unique index assessment_attempts_one_in_progress
  on public.assessment_attempts (assignment_id, student_id) where status = 'in_progress';
create index assessment_attempts_student_idx on public.assessment_attempts (student_id);
create index assessment_attempts_open_idx on public.assessment_attempts (deadline_at) where status = 'in_progress';

create function private.tg_assessment_attempts_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.id, new.assignment_id, new.class_id, new.teacher_id, new.student_id, new.attempt_number,
      new.started_at, new.time_multiplier)
     is distinct from
     (old.id, old.assignment_id, old.class_id, old.teacher_id, old.student_id, old.attempt_number,
      old.started_at, old.time_multiplier) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  if new.deadline_at < old.deadline_at then
    raise exception 'mastery_lab: a deadline only moves later' using errcode = '23514';
  end if;
  if old.status <> 'in_progress' and (new.status, new.submitted_at) is distinct from (old.status, old.submitted_at) then
    raise exception 'mastery_lab: a submitted attempt is final' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger assessment_attempts_update
  before update on public.assessment_attempts
  for each row execute function private.tg_assessment_attempts_update();
create trigger assessment_attempts_no_delete
  before delete on public.assessment_attempts
  for each row execute function private.tg_no_delete();

-- The fixed paper, in order.
create table public.assessment_attempt_items (
  attempt_id    uuid not null,
  student_id    uuid not null,
  position      integer not null check (position >= 1),
  item_id       uuid not null references public.assessment_items (id) on delete restrict,
  question_id   uuid not null references public.questions (id) on delete restrict,
  choice_order  uuid[] not null,
  points        numeric(5,2) not null check (points > 0),
  primary key (attempt_id, position),
  constraint assessment_attempt_items_question_key unique (attempt_id, question_id),
  constraint assessment_attempt_items_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict
);
create index assessment_attempt_items_question_idx on public.assessment_attempt_items (question_id);

create trigger assessment_attempt_items_append_only
  before update or delete on public.assessment_attempt_items
  for each row execute function private.tg_append_only();

-- One current answer (and flag) per question on the paper.
create table public.assessment_answers (
  attempt_id   uuid not null,
  student_id   uuid not null,
  question_id  uuid not null,
  choice_id    uuid,
  flagged      boolean not null default false,
  saved_at     timestamptz not null default now(),
  primary key (attempt_id, question_id),
  constraint assessment_answers_item_fk foreign key (attempt_id, question_id)
    references public.assessment_attempt_items (attempt_id, question_id) on delete restrict,
  constraint assessment_answers_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict,
  constraint assessment_answers_choice_fk foreign key (question_id, choice_id)
    references public.question_choices (question_id, id) on delete restrict
);

-- Answers freeze at submit.
create function private.tg_assessment_answers_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' then
    raise exception 'mastery_lab: answers are never deleted' using errcode = '42501';
  end if;
  if not exists (select 1 from public.assessment_attempts at
                  where at.id = new.attempt_id and at.status = 'in_progress') then
    raise exception 'mastery_lab: this attempt has been submitted' using errcode = '23514';
  end if;
  if TG_OP = 'UPDATE' and (new.attempt_id, new.student_id, new.question_id)
                          is distinct from (old.attempt_id, old.student_id, old.question_id) then
    raise exception 'mastery_lab: that column can''t change' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger assessment_answers_frozen
  before insert or update or delete on public.assessment_answers
  for each row execute function private.tg_assessment_answers_frozen();

create table public.assessment_events (
  id             bigint generated always as identity primary key,
  attempt_id     uuid not null,
  assignment_id  uuid not null,
  student_id     uuid not null,
  kind           text not null check (kind in (
    'started', 'resumed', 'answered', 'left', 'returned', 'reference_opened', 'copy_blocked',
    'page_modified', 'fullscreen_unavailable', 'submitted')),
  occurred_at    timestamptz not null default now(),
  client_at      timestamptz,
  detail         jsonb not null default '{}'::jsonb check (octet_length(detail::text) <= 2048),
  constraint assessment_events_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict
);
create index assessment_events_attempt_idx on public.assessment_events (attempt_id, id);
create index assessment_events_assignment_idx on public.assessment_events (assignment_id, id);

create trigger assessment_events_append_only
  before update or delete on public.assessment_events
  for each row execute function private.tg_append_only();

create table public.assessment_attempt_scores (
  attempt_id       uuid primary key,
  student_id       uuid not null,
  points_earned    numeric(7,2) not null check (points_earned >= 0),
  points_possible  numeric(7,2) not null check (points_possible > 0),
  score_percent    numeric(5,2) not null check (score_percent between 0 and 100),
  -- [{question_id, choice_id, correct, points}] in paper order.
  item_results     jsonb not null,
  graded_at        timestamptz not null default now(),
  constraint assessment_attempt_scores_attempt_fk foreign key (attempt_id, student_id)
    references public.assessment_attempts (id, student_id) on delete restrict
);

create trigger assessment_attempt_scores_append_only
  before update or delete on public.assessment_attempt_scores
  for each row execute function private.tg_append_only();

-- The student's own close time for the test in a period: the period's close
-- time plus their extra minutes.
create function private.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select aa.closes_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, sa.time_multiplier))
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id
    left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = p_student_id
   where aa.id = p_assignment_id;
$$;

-- Grades one attempt and ends it ('submitted' now, or 'submitted_by_timer'
-- at its deadline). The caller holds the attempt's row lock.
create function private.grade_assessment_attempt(p_attempt_id uuid, p_status text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_at       public.assessment_attempts;
  v_results  jsonb;
  v_earned   numeric;
  v_possible numeric;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  if v_at.status <> 'in_progress' then
    return;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'question_id', i.question_id,
           'choice_id', an.choice_id,
           'correct', coalesce(an.choice_id = k.correct_choice_id, false),
           'points', case when an.choice_id = k.correct_choice_id then i.points else 0 end)
           order by i.position), '[]'::jsonb),
         coalesce(sum(case when an.choice_id = k.correct_choice_id then i.points else 0 end), 0),
         coalesce(sum(i.points), 0)
    into v_results, v_earned, v_possible
    from public.assessment_attempt_items i
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
    left join public.question_answer_keys k on k.question_id = i.question_id
   where i.attempt_id = p_attempt_id;

  update public.assessment_attempts at
     set status = p_status,
         submitted_at = case when p_status = 'submitted_by_timer' then least(at.deadline_at, now()) else now() end
   where at.id = p_attempt_id;

  insert into public.assessment_attempt_scores (attempt_id, student_id, points_earned, points_possible, score_percent, item_results)
  values (p_attempt_id, v_at.student_id, v_earned, v_possible,
          round(100 * v_earned / v_possible, 2), v_results);

  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, detail)
  values (p_attempt_id, v_at.assignment_id, v_at.student_id, 'submitted',
          jsonb_build_object('by', case when p_status = 'submitted_by_timer' then 'timer' else 'student' end));
end;
$$;

-- Closes and grades every attempt in progress past its deadline plus the
-- 10-second grace (one period's, or all). Safe to run from several places
-- at once: each attempt is locked and skipped if another run has it.
create function private.close_expired_assessment_attempts(p_assignment_id uuid default null)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_n  integer := 0;
begin
  for v_id in
    select at.id from public.assessment_attempts at
     where at.status = 'in_progress'
       and at.deadline_at + interval '10 seconds' < now()
       and (p_assignment_id is null or at.assignment_id = p_assignment_id)
     order by at.deadline_at
     for update skip locked
  loop
    perform private.grade_assessment_attempt(v_id, 'submitted_by_timer');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- The paper the student sees: questions in order with their choices in the
-- student's order, points, and saved answers and flags. Never the keys.
create function private.assessment_paper(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'position', i.position,
           'question_id', i.question_id,
           'prompt', q.prompt,
           'points', i.points,
           'choices', (select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body) order by o.n)
                         from unnest(i.choice_order) with ordinality o(choice_id, n)
                         join public.question_choices ch on ch.id = o.choice_id),
           'choice_id', an.choice_id,
           'flagged', coalesce(an.flagged, false))
           order by i.position), '[]'::jsonb)
    from public.assessment_attempt_items i
    join public.questions q on q.id = i.question_id
    left join public.assessment_answers an on an.attempt_id = i.attempt_id and an.question_id = i.question_id
   where i.attempt_id = p_attempt_id;
$$;

create function private.attempt_state(p_attempt_id uuid, p_with_paper boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
           'attempt_id', at.id,
           'status', at.status,
           'started_at', at.started_at,
           'deadline_at', at.deadline_at,
           'submitted_at', at.submitted_at,
           'time_multiplier', at.time_multiplier,
           'server_now', now(),
           'title', t.title,
           'kind', t.kind,
           'instructions', t.instructions,
           'reference_sheet_ids', to_jsonb(aa.reference_sheet_ids),
           'paper', case when p_with_paper and at.status = 'in_progress' then private.assessment_paper(at.id) end)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
   where at.id = p_attempt_id;
$$;

-- Builds the paper for a new attempt: picked questions and random draws, in
-- item order (shuffled if the test says so; a random block's questions are
-- always in random order), each question's choices shuffled when both the
-- test and the question allow it. Random blocks never overlap: each draws
-- from its own skill (one block per skill), and never a question picked on
-- the same test.
create function private.build_assessment_paper(p_attempt_id uuid, p_student_id uuid, p_test public.assessments)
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
  )
  insert into public.assessment_attempt_items (attempt_id, student_id, position, item_id, question_id, choice_order, points)
  select p_attempt_id, p_student_id,
         row_number() over (order by case when p_test.shuffle_questions then random() end, d.item_position, d.sub)::int,
         d.item_id, d.question_id,
         (select array_agg(ch.id order by case when p_test.shuffle_choices and q.shuffle_choices then random() end, ch.position)
            from public.question_choices ch where ch.question_id = d.question_id),
         d.points
    from draw d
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

-- Starts (or resumes) the signed-in student's attempt. The clock starts
-- here. Returns the attempt with its paper, or its state once submitted.
create function public.start_assessment_attempt(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.require_role('student');
  v_aa    public.assessment_assignments;
  v_test  public.assessments;
  v_at    public.assessment_attempts;
  v_mult  numeric;
  v_limit integer;
  v_close timestamptz;
begin
  select aa.* into v_aa
    from public.assessment_assignments aa
    join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
   where aa.id = p_assignment_id;
  if v_aa.id is null then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_aa.id);
  perform pg_advisory_xact_lock(hashtextextended('assessment_attempt:' || v_aa.id || ':' || v_uid, 0));

  select * into v_at from public.assessment_attempts at
   where at.assignment_id = v_aa.id and at.student_id = v_uid
   order by at.attempt_number desc limit 1;
  if v_at.id is not null then
    if v_at.status = 'in_progress' then
      insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
      values (v_at.id, v_aa.id, v_uid, 'resumed');
      return private.attempt_state(v_at.id, true);
    end if;
    return private.attempt_state(v_at.id, false);
  end if;

  select * into v_test from public.assessments t where t.id = v_aa.assessment_id;
  if v_aa.archived_at is not null or v_test.archived_at is not null or v_test.status <> 'published'
     or exists (select 1 from public.classes c where c.id = v_aa.class_id and c.archived_at is not null) then
    perform private.deny();
  end if;
  if now() < v_aa.opens_at then
    raise exception 'mastery_lab: this test hasn''t opened yet' using errcode = '22023';
  end if;
  v_close := private.test_student_close_at(v_aa.id, v_uid);
  if now() >= v_close then
    raise exception 'mastery_lab: this test has closed' using errcode = '22023';
  end if;

  v_mult := coalesce((select sa.time_multiplier
                        from public.student_accommodations sa
                        join public.classes c on c.course_id = sa.course_id
                       where c.id = v_aa.class_id and sa.student_id = v_uid), 1.00);
  v_limit := v_test.time_limit_minutes + private.test_extra_minutes(v_test.time_limit_minutes, v_mult);

  insert into public.assessment_attempts (
    assignment_id, class_id, teacher_id, student_id, attempt_number, deadline_at, time_multiplier)
  values (v_aa.id, v_aa.class_id, v_aa.teacher_id, v_uid, 1,
          least(now() + make_interval(mins => v_limit), v_close), v_mult)
  returning * into v_at;

  perform private.build_assessment_paper(v_at.id, v_uid, v_test);
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind)
  values (v_at.id, v_aa.id, v_uid, 'started');
  return private.attempt_state(v_at.id, true);
end;
$$;

-- Saves one question's answer and flag (the full state of that question:
-- p_choice_id null clears it). Accepted until the deadline plus a 10-second
-- grace for a click still in flight. After that the attempt is closed by the
-- timer and the answer isn't saved ("saved": false, no error, so the closing
-- is kept).
create function public.save_assessment_answer(
  p_attempt_id uuid,
  p_question_id uuid,
  p_choice_id uuid,
  p_flagged boolean,
  p_client_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_old uuid;
  v_had boolean;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null
     or not exists (select 1 from public.assessment_attempt_items i
                     where i.attempt_id = v_at.id and i.question_id = p_question_id) then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' and now() > v_at.deadline_at + interval '10 seconds' then
    perform private.grade_assessment_attempt(v_at.id, 'submitted_by_timer');
    select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  end if;
  if v_at.status <> 'in_progress' then
    return jsonb_build_object('saved', false, 'server_now', now(), 'deadline_at', v_at.deadline_at, 'status', v_at.status);
  end if;

  select an.choice_id, true into v_old, v_had from public.assessment_answers an
   where an.attempt_id = v_at.id and an.question_id = p_question_id;
  insert into public.assessment_answers (attempt_id, student_id, question_id, choice_id, flagged, saved_at)
  values (v_at.id, v_uid, p_question_id, p_choice_id, coalesce(p_flagged, false), now())
  on conflict (attempt_id, question_id)
  do update set choice_id = excluded.choice_id, flagged = excluded.flagged, saved_at = excluded.saved_at;

  if p_choice_id is distinct from v_old and (v_had or p_choice_id is not null) then
    insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
    values (v_at.id, v_at.assignment_id, v_uid, 'answered', p_client_at,
            jsonb_build_object('question_id', p_question_id, 'cleared', p_choice_id is null));
  end if;
  return jsonb_build_object('saved', true, 'saved_at', now(), 'server_now', now(), 'deadline_at', v_at.deadline_at,
                            'status', v_at.status);
end;
$$;

-- What the student's page reports: leaving and returning, reference sheets,
-- copy attempts, page changes, no full screen. At most 500 per attempt; a
-- detail over 2 KB (its text form) is refused.
create function public.record_assessment_event(
  p_attempt_id uuid,
  p_kind text,
  p_client_at timestamptz,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  if p_kind is null or p_kind not in ('left', 'returned', 'reference_opened', 'copy_blocked',
                                      'page_modified', 'fullscreen_unavailable') then
    raise exception 'mastery_lab: unknown event' using errcode = '22023';
  end if;
  if octet_length(coalesce(p_detail, '{}'::jsonb)::text) > 2048 then
    raise exception 'mastery_lab: event detail is too large (at most 2 KB)' using errcode = '22023';
  end if;
  if v_at.status <> 'in_progress' or now() > v_at.deadline_at + interval '10 seconds' then
    return;
  end if;
  if (select count(*) from public.assessment_events ev
       where ev.attempt_id = v_at.id and ev.kind not in ('started', 'resumed', 'answered', 'submitted')) >= 500 then
    return;
  end if;
  insert into public.assessment_events (attempt_id, assignment_id, student_id, kind, client_at, detail)
  values (v_at.id, v_at.assignment_id, v_uid, p_kind, p_client_at, coalesce(p_detail, '{}'::jsonb));
end;
$$;

-- Submit: grades in the same transaction. Submitting again returns the same
-- state.
create function public.submit_assessment_attempt(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
begin
  select * into v_at from public.assessment_attempts at
   where at.id = p_attempt_id and at.student_id = v_uid
   for no key update;
  if v_at.id is null then
    perform private.deny();
  end if;
  if v_at.status = 'in_progress' then
    perform private.grade_assessment_attempt(
      v_at.id, case when now() > v_at.deadline_at + interval '10 seconds' then 'submitted_by_timer' else 'submitted' end);
  end if;
  return private.attempt_state(v_at.id, false);
end;
$$;

-- Whether the student may see an attempt's score (decision 5, §7.3).
create function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select at.status <> 'in_progress'
           and (aa.results_released_at is not null
                or (aa.results_release = 'on_submit')
                or (aa.results_release = 'after_close' and now() >= private.test_period_closes_for_all(aa.id)))
      from public.assessment_attempts at
      join public.assessment_assignments aa on aa.id = at.assignment_id
     where at.id = p_attempt_id), false);
$$;

-- The student's result: the score once released, and with "show answers",
-- each question with their choice and the correct one.
create function public.get_assessment_result(p_attempt_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
  v_at  public.assessment_attempts;
  v_aa  public.assessment_assignments;
  v_sc  public.assessment_attempt_scores;
begin
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id and at.student_id = v_uid;
  if v_at.id is null then
    perform private.deny();
  end if;
  perform private.close_expired_assessment_attempts(v_at.assignment_id);
  select * into v_at from public.assessment_attempts at where at.id = p_attempt_id;
  select * into v_aa from public.assessment_assignments aa where aa.id = v_at.assignment_id;
  if not private.results_released(v_at.id) then
    return jsonb_build_object('status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', false,
                              'results_release', v_aa.results_release, 'closes_at', v_aa.closes_at);
  end if;
  select * into v_sc from public.assessment_attempt_scores s where s.attempt_id = v_at.id;
  return jsonb_build_object(
    'status', v_at.status, 'submitted_at', v_at.submitted_at, 'released', true,
    'points_earned', v_sc.points_earned, 'points_possible', v_sc.points_possible, 'score_percent', v_sc.score_percent,
    'answers', case when v_aa.show_answers then (
      select jsonb_agg(jsonb_build_object(
               'position', i.position,
               'prompt', q.prompt,
               'points', i.points,
               'choices', (select jsonb_agg(jsonb_build_object('id', ch.id, 'body', ch.body) order by o.n)
                             from unnest(i.choice_order) with ordinality o(choice_id, n)
                             join public.question_choices ch on ch.id = o.choice_id),
               'choice_id', r.value->>'choice_id',
               'correct_choice_id', k.correct_choice_id,
               'correct', (r.value->>'correct')::boolean)
               order by i.position)
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join public.question_answer_keys k on k.question_id = i.question_id
        join lateral jsonb_array_elements(v_sc.item_results) r(value)
          on (r.value->>'question_id')::uuid = i.question_id
       where i.attempt_id = v_at.id) end);
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Closing expired attempts every minute (decision 2)
-- -----------------------------------------------------------------------------

-- pg_cron where the database has it (Supabase does; the test database
-- doesn't): the job runs as the database owner and only closes and grades.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('close-expired-tests', '* * * * *',
                          'select private.close_expired_assessment_attempts()');
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Read rules
-- -----------------------------------------------------------------------------

-- A student may read a test (its name, type, time limit) when it's assigned
-- to one of their active periods.
create function private.can_read_test(p_assessment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.assessment_assignments aa
                   join public.class_enrollments e on e.class_id = aa.class_id
                  where aa.assessment_id = p_assessment_id and aa.archived_at is null
                    and e.student_id = (select auth.uid()) and e.status = 'active');
$$;

-- The signed-in student's own extra-time multiplier in a class (null =
-- none). student_accommodations is the teacher's to read; this gives a
-- student their own value only, for my_tests.
create function private.my_time_multiplier(p_course_id uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select sa.time_multiplier from public.student_accommodations sa
   where sa.course_id = p_course_id and sa.student_id = (select auth.uid());
$$;

create function private.can_read_test_attempt(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.assessment_attempts at
                  where at.id = p_attempt_id
                    and (at.student_id = (select auth.uid()) or at.teacher_id = (select auth.uid())));
$$;

alter table public.assessments enable row level security;
alter table public.assessment_items enable row level security;
alter table public.assessment_question_holds enable row level security;
alter table public.assessment_assignments enable row level security;
alter table public.assessment_assignment_changes enable row level security;
alter table public.assessment_attempts enable row level security;
alter table public.assessment_attempt_items enable row level security;
alter table public.assessment_answers enable row level security;
alter table public.assessment_events enable row level security;
alter table public.assessment_attempt_scores enable row level security;

create policy assessments_select on public.assessments
  for select to authenticated
  using (teacher_id = (select auth.uid()) or (archived_at is null and private.can_read_test(id)));
-- Which questions are on a test: its teacher only.
create policy assessment_items_select on public.assessment_items
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy assessment_question_holds_select on public.assessment_question_holds
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy assessment_assignments_select on public.assessment_assignments
  for select to authenticated
  using (
    teacher_id = (select auth.uid())
    or (archived_at is null and private.is_active_student(class_id)
        and exists (select 1 from public.classes c
                     where c.id = assessment_assignments.class_id and c.archived_at is null))
  );
create policy assessment_assignment_changes_select on public.assessment_assignment_changes
  for select to authenticated
  using (teacher_id = (select auth.uid()));
create policy assessment_attempts_select on public.assessment_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or teacher_id = (select auth.uid()));
create policy assessment_attempt_items_select on public.assessment_attempt_items
  for select to authenticated
  using (private.can_read_test_attempt(attempt_id));
create policy assessment_answers_select on public.assessment_answers
  for select to authenticated
  using (private.can_read_test_attempt(attempt_id));
create policy assessment_events_select on public.assessment_events
  for select to authenticated
  using (private.can_read_test_attempt(attempt_id));
-- Students see their score only once released.
create policy assessment_attempt_scores_select on public.assessment_attempt_scores
  for select to authenticated
  using ((student_id = (select auth.uid()) and private.results_released(attempt_id))
         or exists (select 1 from public.assessment_attempts at
                     where at.id = assessment_attempt_scores.attempt_id and at.teacher_id = (select auth.uid())));


-- -----------------------------------------------------------------------------
-- 9. Views
-- -----------------------------------------------------------------------------

-- One row per (the test in a period, student) where the student was in the
-- period while it was open: the same overlap, school-year and removed-student
-- rules as lab_gradebook_cells. Teachers only.
--
-- status:
--   submitted    an attempt was submitted (by the student or the timer)
--   missing      graded, the student's own close time has passed, nothing submitted
--   in_progress  an attempt in progress
--   not_started  otherwise
-- grade_pct: once the student's close time has passed (graded): the score,
-- or 0 when missing. departures: times the student left the page.
create view public.test_gradebook_cells
with (security_invoker = true) as
with cells as (
  select
    aa.id as assessment_assignment_id,
    aa.teacher_id,
    c.course_id,
    aa.class_id,
    act.id as activity_id,
    aa.assessment_id,
    act.unit_id,
    act.position as activity_position,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    (aa.archived_at is null and t.archived_at is null and c.archived_at is null) as live,
    ce.student_id,
    ce.status as enrollment_status,
    aa.closes_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, sa.time_multiplier))
      as effective_close_at
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.courses co on co.id = c.course_id
  join public.class_enrollments ce on ce.class_id = aa.class_id
  left join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = ce.student_id
  where co.school_year = private.current_school_year()
    and aa.teacher_id = (select auth.uid())
), worked as (
  select cells.*,
         att.attempt_id, att.attempt_status, att.started_at, att.submitted_at, att.deadline_at,
         sc.points_earned, sc.points_possible, sc.score_percent,
         (select count(*)::int from public.assessment_events ev
           where ev.attempt_id = att.attempt_id and ev.kind = 'left') as departures
  from cells
  left join lateral (
    select at.id as attempt_id, at.status as attempt_status, at.started_at, at.submitted_at, at.deadline_at
      from public.assessment_attempts at
     where at.assignment_id = cells.assessment_assignment_id and at.student_id = cells.student_id
     order by at.attempt_number desc
     limit 1
  ) att on true
  left join public.assessment_attempt_scores sc on sc.attempt_id = att.attempt_id
  where exists (
    select 1 from public.class_enrollment_events ev
    where ev.class_id = cells.class_id and ev.student_id = cells.student_id
      and ev.event in ('joined', 'restored')
      and ev.occurred_at <= cells.effective_close_at
      and coalesce((select rm.occurred_at from public.class_enrollment_events rm
                    where rm.class_id = ev.class_id and rm.student_id = ev.student_id
                      and rm.event = 'removed' and rm.id > ev.id
                    order by rm.id limit 1), 'infinity'::timestamptz) >= cells.opens_at)
)
select
  assessment_assignment_id, teacher_id, course_id, class_id, activity_id, assessment_id, unit_id, activity_position,
  graded, opens_at, closes_at, effective_close_at, live, student_id, enrollment_status,
  attempt_id, attempt_status, started_at, submitted_at, deadline_at,
  points_earned, points_possible, score_percent, coalesce(departures, 0) as departures,
  (now() >= effective_close_at) as past_close,
  case
    when attempt_status in ('submitted', 'submitted_by_timer') then 'submitted'
    when graded and now() >= effective_close_at and attempt_status is null then 'missing'
    when attempt_status = 'in_progress' then 'in_progress'
    else 'not_started'
  end as status,
  case when graded and now() >= effective_close_at and coalesce(attempt_status, '') <> 'in_progress'
       then coalesce(score_percent, 0) end as grade_pct
from worked;

-- The signed-in student's tests in their active periods (from a week before
-- they open). status: upcoming, open, in_progress, submitted, closed
-- (nothing submitted). The score only once released.
create view public.my_tests
with (security_invoker = true) as
with mine as (
  select
    aa.id as assessment_assignment_id,
    aa.class_id,
    c.course_id,
    act.id as activity_id,
    act.unit_id,
    act.position as activity_position,
    aa.assessment_id,
    t.title,
    t.kind,
    t.time_limit_minutes,
    t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.my_time_multiplier(c.course_id))
      as my_time_limit_minutes,
    aa.graded,
    aa.opens_at,
    aa.closes_at,
    aa.closes_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes, private.my_time_multiplier(c.course_id)))
      as my_close_at,
    aa.reference_sheet_ids,
    aa.results_release
  from public.assessment_assignments aa
  join public.assessments t on t.id = aa.assessment_id
  join public.activities act on act.assessment_id = aa.assessment_id
  join public.classes c on c.id = aa.class_id
  join public.class_enrollments ce
    on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
  where aa.archived_at is null and t.archived_at is null and c.archived_at is null
)
select mine.*,
       att.attempt_id, att.submitted_at,
       case
         when att.status = 'in_progress' then 'in_progress'
         when att.status is not null then 'submitted'
         when now() < mine.opens_at then 'upcoming'
         when now() < mine.my_close_at then 'open'
         else 'closed'
       end as status,
       coalesce(private.results_released(att.attempt_id), false) as released,
       case when private.results_released(att.attempt_id) then sc.points_earned end as points_earned,
       case when private.results_released(att.attempt_id) then sc.points_possible end as points_possible,
       case when private.results_released(att.attempt_id) then sc.score_percent end as score_percent
from mine
left join lateral (
  select at.id as attempt_id, at.status, at.submitted_at
    from public.assessment_attempts at
   where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
   order by at.attempt_number desc
   limit 1
) att on true
left join public.assessment_attempt_scores sc on sc.attempt_id = att.attempt_id;

-- Item analysis (decision 13), per question in the test in a period, from
-- submitted attempts: how many had it, answered it, got it right, and the
-- most-picked wrong answer. Teachers only.
create view public.assessment_item_stats
with (security_invoker = true) as
with results as (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral jsonb_array_elements(sc.item_results) r(value)
    join public.assessment_attempt_items i
      on i.attempt_id = at.id and i.question_id = (r.value->>'question_id')::uuid
    join public.questions q on q.id = i.question_id
   where at.teacher_id = (select auth.uid())
)
select r.assignment_id as assessment_assignment_id, r.teacher_id, r.question_id, r.objective_id,
       count(*)::int as on_paper,
       count(r.choice_id)::int as answered,
       count(*) filter (where r.correct)::int as right_count,
       round(100.0 * count(*) filter (where r.correct) / count(*), 1) as share_right,
       w.choice_id as top_wrong_choice_id,
       coalesce(w.n, 0)::int as top_wrong_count
  from results r
  left join lateral (
    select r2.choice_id, count(*) as n
      from results r2
     where r2.assignment_id = r.assignment_id and r2.question_id = r.question_id
       and r2.choice_id is not null and not r2.correct
     group by r2.choice_id
     order by count(*) desc, r2.choice_id
     limit 1
  ) w on true
 group by r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n;

-- Share right by skill (the hidden skill's id stands for "Only on this test").
create view public.assessment_skill_stats
with (security_invoker = true) as
select s.assessment_assignment_id, s.teacher_id, s.objective_id,
       sum(s.on_paper)::int as on_paper,
       sum(s.right_count)::int as right_count,
       round(100.0 * sum(s.right_count) / nullif(sum(s.on_paper), 0), 1) as share_right
  from public.assessment_item_stats s
 group by s.assessment_assignment_id, s.teacher_id, s.objective_id;

-- The teacher's questions held out of practice right now, with their test
-- (the skill page: "Held for Unit 3 quiz until it closes").
create view public.held_questions
with (security_invoker = true) as
select h.question_id, q.objective_id, h.assessment_id, t.title as assessment_title,
       exists (select 1 from public.assessment_assignments aa
                where aa.assessment_id = t.id and aa.archived_at is null) as assigned
  from public.assessment_question_holds h
  join public.assessments t on t.id = h.assessment_id
  join public.questions q on q.id = h.question_id
 where h.teacher_id = (select auth.uid())
   and private.question_held(h.question_id);


-- Needs attention: missing tests -------------------------------------------

alter table public.attention_dismissals
  add column assessment_assignment_id uuid references public.assessment_assignments (id) on delete restrict;
alter table public.attention_dismissals drop constraint attention_dismissals_target;
alter table public.attention_dismissals add constraint attention_dismissals_target check (
  (kind = 'missing' and class_id is null
     and num_nonnulls(assignment_id, lab_assignment_id, assessment_assignment_id) = 1)
  or (kind = 'inactive' and class_id is not null and assignment_id is null and lab_assignment_id is null
      and assessment_assignment_id is null)
);
create index attention_dismissals_missing_test_idx
  on public.attention_dismissals (teacher_id, student_id, assessment_assignment_id, dismissed_at)
  where kind = 'missing' and assessment_assignment_id is not null;

drop function public.dismiss_attention(uuid, text, uuid, uuid, uuid);
create function public.dismiss_attention(
  p_student_id uuid,
  p_kind text,
  p_assignment_id uuid,
  p_class_id uuid,
  p_lab_assignment_id uuid default null,
  p_assessment_assignment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('teacher');
begin
  if p_kind = 'missing' and p_class_id is null
     and num_nonnulls(p_assignment_id, p_lab_assignment_id, p_assessment_assignment_id) = 1 then
    if p_assignment_id is not null and not exists (
      select 1 from public.assignments a
      join public.class_enrollments e on e.class_id = a.class_id and e.student_id = p_student_id
      where a.id = p_assignment_id and a.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
    if p_lab_assignment_id is not null and not exists (
      select 1 from public.lab_assignments la
      join public.class_enrollments e on e.class_id = la.class_id and e.student_id = p_student_id
      where la.id = p_lab_assignment_id and la.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
    if p_assessment_assignment_id is not null and not exists (
      select 1 from public.assessment_assignments aa
      join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = p_student_id
      where aa.id = p_assessment_assignment_id and aa.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  elsif p_kind = 'inactive' and p_class_id is not null
        and num_nonnulls(p_assignment_id, p_lab_assignment_id, p_assessment_assignment_id) = 0 then
    if not exists (
      select 1 from public.classes c
      join public.class_enrollments e on e.class_id = c.id and e.student_id = p_student_id
      where c.id = p_class_id and c.teacher_id = v_uid
    ) then
      perform private.deny();
    end if;
  else
    raise exception 'mastery_lab: dismiss missing with a practice, a lab or a test, or inactive with a period'
      using errcode = '22023';
  end if;

  insert into public.attention_dismissals (
    teacher_id, student_id, kind, assignment_id, class_id, lab_assignment_id, assessment_assignment_id)
  values (v_uid, p_student_id, p_kind, p_assignment_id, p_class_id, p_lab_assignment_id, p_assessment_assignment_id);
end;
$$;

-- As in migration 20261215120000, plus missing tests (kind 'test', with
-- assessment_assignment_id as a new last column). Tests are never late.
create or replace view public.student_missing_work
with (security_invoker = true) as
select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
       'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id,
       (g.status = 'late') as late, null::uuid as assessment_assignment_id
from public.gradebook_cells g
where g.status in ('missing', 'late')
  and g.live
  and g.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = g.teacher_id and d.student_id = g.student_id
      and d.assignment_id = g.assignment_id
      and d.dismissed_at > case when g.status = 'late'
                                then greatest(g.effective_due_at, coalesce(g.last_activity_at, g.effective_due_at))
                                else g.effective_due_at end)
union all
select null::uuid, l.class_id, l.course_id, l.teacher_id, l.student_id, null::uuid, l.effective_due_at,
       'lab'::text, l.lab_assignment_id, l.activity_id,
       (l.status = 'late'), null::uuid
from public.lab_gradebook_cells l
where l.status in ('missing', 'late')
  and l.live
  and l.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = l.teacher_id and d.student_id = l.student_id
      and d.lab_assignment_id = l.lab_assignment_id
      and d.dismissed_at > case when l.status = 'late'
                                then greatest(l.effective_due_at, coalesce(l.last_handed_in_at, l.effective_due_at))
                                else l.effective_due_at end)
union all
select null::uuid, x.class_id, x.course_id, x.teacher_id, x.student_id, null::uuid, x.effective_close_at,
       'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id
from public.test_gradebook_cells x
where x.status = 'missing'
  and x.live
  and x.enrollment_status = 'active'
  and not exists (
    select 1 from public.attention_dismissals d
    where d.kind = 'missing' and d.teacher_id = x.teacher_id and d.student_id = x.student_id
      and d.assessment_assignment_id = x.assessment_assignment_id
      and d.dismissed_at > x.effective_close_at);


-- -----------------------------------------------------------------------------
-- Grants
-- -----------------------------------------------------------------------------

revoke all on
  public.assessments, public.assessment_items, public.assessment_question_holds, public.assessment_assignments,
  public.assessment_assignment_changes, public.assessment_attempts, public.assessment_attempt_items,
  public.assessment_answers, public.assessment_events, public.assessment_attempt_scores
from anon, authenticated, service_role;
grant select on
  public.assessments, public.assessment_items, public.assessment_question_holds, public.assessment_assignments,
  public.assessment_assignment_changes, public.assessment_attempts, public.assessment_attempt_items,
  public.assessment_answers, public.assessment_events, public.assessment_attempt_scores
to authenticated;

revoke all on
  public.test_gradebook_cells, public.my_tests, public.assessment_item_stats, public.assessment_skill_stats,
  public.held_questions, public.student_missing_work
from anon, authenticated, service_role;
grant select on
  public.test_gradebook_cells, public.my_tests, public.assessment_item_stats, public.assessment_skill_stats,
  public.held_questions, public.student_missing_work
to authenticated;

revoke all on function
  private.test_writes_allowed(),
  private.allow_test_writes(),
  private.is_test_only_skill(uuid),
  private.refuse_test_only_skill(),
  private.tg_learning_objectives_test_only(),
  private.tg_questions_test_only(),
  private.tg_refuse_test_only_objective(),
  private.skill_count(uuid, uuid, uuid),
  private.renumber_skills(uuid, uuid),
  private.test_activity(uuid),
  private.lock_own_test(uuid, uuid),
  private.test_has_attempts(uuid),
  private.random_pool(uuid, uuid),
  private.test_items_problem(uuid),
  private.test_extra_minutes(integer, numeric),
  private.test_period_closes_for_all(uuid),
  private.question_held(uuid),
  private.objective_pool_ok(uuid),
  private.deal_card(uuid, uuid, uuid),
  private.tg_assessment_assignments_same_class(),
  private.check_test_period_settings(timestamptz, timestamptz, boolean, text[], text, boolean),
  private.tg_assessment_attempts_update(),
  private.tg_assessment_answers_frozen(),
  private.test_student_close_at(uuid, uuid),
  private.grade_assessment_attempt(uuid, text),
  private.close_expired_assessment_attempts(uuid),
  private.assessment_paper(uuid),
  private.attempt_state(uuid, boolean),
  private.build_assessment_paper(uuid, uuid, public.assessments),
  private.results_released(uuid),
  private.can_read_test(uuid),
  private.can_read_test_attempt(uuid),
  private.my_time_multiplier(uuid),
  public.create_test(uuid, uuid, text, text),
  public.update_test(uuid, text, text, text, integer, boolean, boolean),
  public.set_test_items(uuid, jsonb),
  public.create_test_question(uuid, uuid, text, text[], integer, text, numeric, boolean),
  public.publish_test(uuid),
  public.unpublish_test(uuid),
  public.set_test_archived(uuid, boolean),
  public.remove_test(uuid),
  public.release_held_question(uuid),
  public.assign_test(uuid, uuid, timestamptz, timestamptz, boolean, text[], text, boolean),
  public.update_test_period(uuid, timestamptz, timestamptz, boolean, text[], text, boolean),
  public.set_test_period_archived(uuid, boolean),
  public.release_test_results(uuid),
  public.start_assessment_attempt(uuid),
  public.save_assessment_answer(uuid, uuid, uuid, boolean, timestamptz),
  public.record_assessment_event(uuid, text, timestamptz, jsonb),
  public.submit_assessment_attempt(uuid),
  public.get_assessment_result(uuid),
  public.dismiss_attention(uuid, text, uuid, uuid, uuid, uuid)
from public, anon, authenticated, service_role;

-- RLS helpers (called by the policies, as the signed-in user), and view
-- helpers (called by the views).
grant execute on function
  private.can_read_test(uuid),
  private.can_read_test_attempt(uuid),
  private.results_released(uuid),
  private.test_extra_minutes(integer, numeric),
  private.question_held(uuid),
  private.my_time_multiplier(uuid)
to authenticated;

grant execute on function
  public.create_test(uuid, uuid, text, text),
  public.update_test(uuid, text, text, text, integer, boolean, boolean),
  public.set_test_items(uuid, jsonb),
  public.create_test_question(uuid, uuid, text, text[], integer, text, numeric, boolean),
  public.publish_test(uuid),
  public.unpublish_test(uuid),
  public.set_test_archived(uuid, boolean),
  public.remove_test(uuid),
  public.release_held_question(uuid),
  public.assign_test(uuid, uuid, timestamptz, timestamptz, boolean, text[], text, boolean),
  public.update_test_period(uuid, timestamptz, timestamptz, boolean, text[], text, boolean),
  public.set_test_period_archived(uuid, boolean),
  public.release_test_results(uuid),
  public.start_assessment_attempt(uuid),
  public.save_assessment_answer(uuid, uuid, uuid, boolean, timestamptz),
  public.record_assessment_event(uuid, text, timestamptz, jsonb),
  public.submit_assessment_attempt(uuid),
  public.get_assessment_result(uuid),
  public.dismiss_attention(uuid, text, uuid, uuid, uuid, uuid)
to authenticated;
