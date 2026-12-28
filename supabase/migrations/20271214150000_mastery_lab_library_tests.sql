-- Test drafts in the library (docs/library-design.md §8): questions picked for a
-- class from each skill's held-back ones, for the teacher to read, swap and say
-- yes to before the test can be assigned.
--
--   private.library_tests          each one's skills, how many are picked from each, a
--                                  practice question like them, and the questions. Filled
--                                  apart from the migrations, as private.library_checks is.
--   questions.library_key          which of those a question is a copy of: '<test>/<skill
--                                  number>/<its own key>'. A copy of the question keeps it.
--   assessments.library_unread     the library's tests whose questions wait for the teacher
--                                  here. A copy of the class or of the test keeps it.
--   assessment_assignments_library_unread
--                                  nothing can be assigned while any wait.
--   questions_library_unread       a copy of a test whose questions wait: the copy's wait too.
--   library_test_content           what a test asks, without its questions.
--   add_library_test               a new test, or into one the teacher has started that
--                                  isn't assigned; null when it's in the class already.
--   draw_library_question          one more on a skill.
--   swap_library_question          another in one's place.
--   confirm_library_questions      "The questions look good".
--   undo_library_test              takes back what was added, while nothing has changed.
--
-- Which question comes: one that isn't on the test; before the rest, those not taken off
-- it, then those on the fewest of the teacher's other assessments, so two classes get
-- different ones while they last. A question taken off stays in the test's own hidden
-- skill (Undo puts it back) and practice never shows it.
--
-- library_question_parts and library_check_state leave the new columns out, so what was
-- saved when a practice or a check was added stays right.
--
-- Undo: drop the six functions, the assigning trigger and its function, private.library_place_question
-- and private.library_pick_question, questions_library_unread and questions_library_key and
-- their functions, the two columns and the two tables; then put back
-- library_question_parts and library_check_state from 20271214140000.

create table private.library_tests (
  id       text primary key check (id ~ '^test-[a-z0-9-]{1,60}$'),
  content  jsonb not null check (jsonb_typeof(content -> 'skills') = 'array')
);
revoke all on table private.library_tests from public, anon, authenticated, service_role;

alter table public.assessments add column library_unread text[] not null default '{}';
alter table public.questions add column library_key text check (library_key ~ '^test-[a-z0-9-]{1,60}/[0-9]{1,2}/[a-z0-9-]{1,40}$');
create index questions_library_key_idx on public.questions (teacher_id, library_key) where library_key is not null;

create table private.library_tests_added (
  assessment_id  uuid not null references public.assessments (id) on delete cascade,
  test_id        text not null,
  -- Made for it: Undo takes it out whole.
  made           boolean not null,
  state          text not null,
  primary key (assessment_id, test_id)
);
revoke all on table private.library_tests_added from public, anon, authenticated, service_role;

create function private.tg_questions_library_key()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select q.library_key into new.library_key from public.questions q where q.id = new.copied_from_id;
  return new;
end;
$$;
revoke all on function private.tg_questions_library_key() from public, anon, authenticated, service_role;
create trigger questions_library_key before insert on public.questions
  for each row when (new.copied_from_id is not null) execute function private.tg_questions_library_key();

-- A test copied while its picked questions wait: the copy's wait too. Only as the
-- question is copied, so reading the copy's settles it whatever the first one does.
create function private.tg_questions_library_unread()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_library_id text := split_part(new.library_key, '/', 1);
  v_test       uuid;
begin
  select t.id into v_test from public.assessments t
   where t.test_only_objective_id = new.objective_id and v_library_id <> all (t.library_unread)
     and exists (select 1 from public.assessment_items i join public.assessments src on src.id = i.assessment_id
                  where i.question_id = new.copied_from_id and v_library_id = any (src.library_unread));
  if v_test is not null then
    perform private.allow_test_writes();
    update public.assessments t set library_unread = array_append(t.library_unread, v_library_id) where t.id = v_test;
  end if;
  return null;
end;
$$;
revoke all on function private.tg_questions_library_unread() from public, anon, authenticated, service_role;
create trigger questions_library_unread after insert on public.questions
  for each row when (new.copied_from_id is not null and new.library_key is not null) execute function private.tg_questions_library_unread();

create or replace function private.library_question_parts(p_skills uuid[])
returns table (part text, row_ jsonb)
language sql
stable
set search_path = ''
as $$
  with q as (select x.* from public.questions x where x.objective_id = any (p_skills))
  select 'question', to_jsonb(q) - '{updated_at,library_key}'::text[] from q
  union all select 'choice', to_jsonb(x) from public.question_choices x where x.question_id in (select q.id from q)
  union all select 'answer', to_jsonb(x) from public.question_answer_keys x where x.question_id in (select q.id from q)
  union all select 'accepted', to_jsonb(x) from public.question_accepted_answers x where x.question_id in (select q.id from q)
  union all select 'choices', to_jsonb(x) from public.question_choice_keys x where x.question_id in (select q.id from q)
  union all select 'number', to_jsonb(x) from public.question_number_keys x where x.question_id in (select q.id from q)
  union all select 'rule', to_jsonb(x) from public.question_number_rules x where x.question_id in (select q.id from q)
  union all select 'blank', to_jsonb(x) from public.question_blank_keys x where x.question_id in (select q.id from q)
  union all select 'spec', to_jsonb(x) from public.question_specs x where x.question_id in (select q.id from q)
  union all select 'picture', to_jsonb(x) from public.question_pictures x where x.question_id in (select q.id from q)
  union all select 'note', to_jsonb(x) from public.question_notes x where x.question_id in (select q.id from q)
  union all select 'video', to_jsonb(x.id) from public.video_questions x where x.bank_question_id in (select q.id from q)
  union all select 'passage', to_jsonb(x) from public.question_passages x where x.objective_id = any (p_skills)
  union all select 'unsaved', to_jsonb(x) from public.unsaved_edits x where x.item_id = any (p_skills) or x.item_id in (select q.id from q);
$$;

create or replace function private.library_check_state(p_assessment_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (select x.* from public.activities x where x.assessment_id = p_assessment_id),
       parts (part, row_) as (
         select 'check', to_jsonb(t) - '{updated_at,library_unread}'::text[] from public.assessments t where t.id = p_assessment_id
         union all select 'place', to_jsonb(a) - '{unit_id,position,changed_at}'::text[] from a
         union all select 'item', to_jsonb(i) from public.assessment_items i where i.assessment_id = p_assessment_id
         union all select 'code', to_jsonb(x) from public.assessment_access_codes x where x.assessment_id = p_assessment_id
         union all select 'printed', to_jsonb(x) from public.print_sets x where x.assessment_id = p_assessment_id
         union all select p.part, p.row_ from private.library_question_parts(array(select t.test_only_objective_id from public.assessments t where t.id = p_assessment_id)) p
         union all select 'resource', to_jsonb(x) from public.resource_links x where x.activity_id in (select a.id from a)
         union all select 'unsaved', to_jsonb(x) from public.unsaved_edits x where x.item_id = p_assessment_id or x.item_id in (select a.id from a)
       )
  select md5(string_agg(part || row_::text, E'\n' order by part collate "C", row_::text collate "C")) from parts;
$$;

-- The picked questions on an assessment, and whether they wait for the teacher.
create function private.library_picks(p_assessment_id uuid)
returns table (question_id uuid, library_key text, item_position int, waits boolean)
language sql
stable
set search_path = ''
as $$
  select q.id, q.library_key, i.position, split_part(q.library_key, '/', 1) = any (t.library_unread)
    from public.assessment_items i join public.questions q on q.id = i.question_id join public.assessments t on t.id = i.assessment_id
   where i.assessment_id = p_assessment_id and q.library_key is not null;
$$;
revoke all on function private.library_picks(uuid) from public, anon, authenticated, service_role;

-- Every way of assigning ends in this row. With none left waiting, there's nothing to ask.
create function private.tg_library_unread()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessments t where t.id = new.assessment_id and t.library_unread <> '{}') then
    if exists (select 1 from private.library_picks(new.assessment_id) p where p.waits) then
      raise exception 'mastery_lab: read the questions picked from the library before assigning this' using errcode = '55000';
    end if;
    update public.assessments t set library_unread = '{}' where t.id = new.assessment_id;
  end if;
  return new;
end;
$$;
revoke all on function private.tg_library_unread() from public, anon, authenticated, service_role;
create trigger assessment_assignments_library_unread before insert on public.assessment_assignments
  for each row execute function private.tg_library_unread();

-- A question of this skill for the test, written into its hidden skill. Null: they're all on it.
create function private.library_pick_question(p_test public.assessments, p_library_id text, p_skill int, p_n int, p_not text default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_pick record;
  v_id   uuid;
begin
  select k.key, c.x as question into v_pick
    from private.library_tests l
    cross join lateral jsonb_array_elements(l.content -> 'skills' -> (p_skill - 1) -> 'questions') c (x)
    cross join lateral (select p_library_id || '/' || p_skill || '/' || (c.x ->> 'key') as key) k
   where l.id = p_library_id and k.key is distinct from p_not
     and not exists (select 1 from private.library_picks(p_test.id) p where p.library_key = k.key)
   order by exists (select 1 from public.questions q where q.objective_id = p_test.test_only_objective_id and q.library_key = k.key),
            (select count(*) from public.questions q join public.assessment_items i on i.question_id = q.id
              where q.teacher_id = p_test.teacher_id and q.library_key = k.key),
            random()
   limit 1;
  if v_pick.key is null then
    return null;
  end if;
  -- One taken off before comes back as the teacher left it.
  select q.id into v_id from public.questions q
   where q.objective_id = p_test.test_only_objective_id and q.library_key = v_pick.key and q.status = 'active'
   order by q.created_at desc, q.id limit 1;
  if v_id is null then
    perform private.allow_test_writes();
    v_id := private.add_library_question(p_test.teacher_id, p_test.test_only_objective_id, v_pick.question, p_n);
    update public.questions q set library_key = v_pick.key where q.id = v_id;
  end if;
  return v_id;
end;
$$;
revoke all on function private.library_pick_question(public.assessments, text, int, int, text) from public, anon, authenticated, service_role;

-- After the last of its skill, or of the skills before it; else at the end.
create function private.library_place_question(p_test public.assessments, p_question_id uuid, p_library_id text, p_skill int)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_count int := (select count(*) from public.assessment_items i where i.assessment_id = p_test.id);
  v_at    int;
begin
  if v_count >= 200 then
    raise exception 'mastery_lab: items must be an array of at most 200' using errcode = '22023';
  end if;
  select coalesce(max(p.item_position) filter (where split_part(p.library_key, '/', 2)::int <= p_skill) + 1, min(p.item_position)) into v_at
    from private.library_picks(p_test.id) p where split_part(p.library_key, '/', 1) = p_library_id;
  v_at := coalesce(v_at, (select max(i.position) + 1 from public.assessment_items i where i.assessment_id = p_test.id), 1);
  -- Out of the way and back: no two share a place on the way.
  update public.assessment_items i set position = i.position + 1000 where i.assessment_id = p_test.id and i.position >= v_at;
  update public.assessment_items i set position = i.position - 999 where i.assessment_id = p_test.id and i.position > 1000;
  insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
  values (p_test.id, p_test.teacher_id, v_at, 'question', p_question_id, 1);
end;
$$;
revoke all on function private.library_place_question(public.assessments, uuid, text, int) from public, anon, authenticated, service_role;

create function public.library_test_content(p_test_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return (select jsonb_build_object('minutes', l.content -> 'minutes', 'skills', (
            select jsonb_agg(jsonb_build_object('title', x -> 'title', 'draw', x -> 'draw', 'example', x -> 'example', 'of', jsonb_array_length(x -> 'questions')) order by n)
              from jsonb_array_elements(l.content -> 'skills') with ordinality s (x, n)))
            from private.library_tests l where l.id = p_test_id);
end;
$$;

create function public.add_library_test(p_course_id uuid, p_unit_id uuid, p_test_id text, p_into uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id, p_into));
  v_content jsonb;
  v_test    public.assessments;
  v_act     public.activities;
  v_new     uuid;
  v_n       int := 0;
  v_q       uuid;
  s         record;
begin
  -- The test and then the class, as saving its questions locks them.
  if p_into is not null then
    v_test := private.lock_own_test(p_into, v_uid);
  end if;
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  select l.content into v_content from private.library_tests l where l.id = p_test_id;
  if v_content is null then
    raise exception 'mastery_lab: that test isn''t available yet' using errcode = '22023';
  end if;
  -- After the lock, in a statement of its own: it sees what whoever held the lock before added.
  if exists (select 1 from public.activities a join public.assessments t on t.id = a.assessment_id
              cross join lateral private.library_picks(t.id) p
              where a.course_id = p_course_id and a.kind = 'test' and a.archived_at is null and t.archived_at is null
                and split_part(p.library_key, '/', 1) = p_test_id) then
    return null;
  end if;

  if p_into is null then
    v_new := public.create_test(p_course_id, p_unit_id, v_content ->> 'title', 'test');
    update public.assessments t set time_limit_minutes = (v_content ->> 'minutes')::int where t.id = v_new returning t.* into v_test;
  else
    v_act := private.test_activity(v_test.id);
    if v_act.course_id <> p_course_id then
      perform private.deny();
    end if;
    if v_act.archived_at is not null or v_test.archived_at is not null or private.test_has_attempts(v_test.id)
       or exists (select 1 from public.assessment_assignments aa where aa.assessment_id = v_test.id) then
      raise exception 'mastery_lab: that test isn''t a draft anymore' using errcode = '55000';
    end if;
  end if;

  for s in select x, n::int as n from jsonb_array_elements(v_content -> 'skills') with ordinality t (x, n) order by n loop
    for i in 1 .. (s.x ->> 'draw')::int loop
      v_n := v_n + 1;
      v_q := private.library_pick_question(v_test, p_test_id, s.n, v_n);
      exit when v_q is null;
      perform private.library_place_question(v_test, v_q, p_test_id, s.n);
    end loop;
  end loop;
  update public.assessments t set library_unread = array_append(array_remove(t.library_unread, p_test_id), p_test_id), updated_at = now() where t.id = v_test.id;
  insert into private.library_tests_added (assessment_id, test_id, made, state)
  values (v_test.id, p_test_id, p_into is null, private.library_check_state(v_test.id))
  on conflict (assessment_id, test_id) do update set made = excluded.made, state = excluded.state;
  return (select a.id from public.activities a where a.assessment_id = v_test.id);
end;
$$;

-- `p_have`: how many of the skill the page shows. Another number: it was pressed twice, or another
-- page did something since, and nothing is added. Null then too, and when all of them are on it.
create function public.draw_library_question(p_assessment_id uuid, p_test_id text, p_skill int, p_have int)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('edit', jsonb_build_array(p_assessment_id));
  v_test public.assessments;
  v_q    uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if p_test_id is null or p_test_id <> all (v_test.library_unread)
     or (select count(*) from private.library_picks(v_test.id) p where p.library_key like p_test_id || '/' || p_skill || '/%') is distinct from p_have then
    return null;
  end if;
  v_q := private.library_pick_question(v_test, p_test_id, p_skill, 1);
  if v_q is not null then
    perform private.library_place_question(v_test, v_q, p_test_id, p_skill);
    update public.assessments t set updated_at = now() where t.id = v_test.id;
  end if;
  return v_q;
end;
$$;

-- Null: it isn't on the test anymore, or there's no other.
create function public.swap_library_question(p_assessment_id uuid, p_question_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('edit', jsonb_build_array(p_assessment_id, p_question_id));
  v_test public.assessments;
  v_key  text;
  v_q    uuid;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  select p.library_key into v_key from private.library_picks(v_test.id) p where p.question_id = p_question_id and p.waits;
  if v_key is null then
    return null;
  end if;
  v_q := private.library_pick_question(v_test, split_part(v_key, '/', 1), split_part(v_key, '/', 2)::int, 1, v_key);
  if v_q is not null then
    update public.assessment_items i set question_id = v_q where i.assessment_id = v_test.id and i.question_id = p_question_id;
    update public.assessments t set updated_at = now() where t.id = v_test.id;
  end if;
  return v_q;
end;
$$;

-- `p_question_ids`: the ones the teacher was shown. False: they aren't what's on it now.
create function public.confirm_library_questions(p_assessment_id uuid, p_question_ids uuid[])
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('edit', jsonb_build_array(p_assessment_id, p_question_ids));
  v_test public.assessments;
begin
  v_test := private.lock_own_test(p_assessment_id, v_uid);
  if v_test.library_unread <> '{}' then
    if exists (select 1 from private.library_picks(v_test.id) p where p.waits and p.question_id <> all (coalesce(p_question_ids, '{}'))) then
      return false;
    end if;
    update public.assessments t set library_unread = '{}', updated_at = now() where t.id = v_test.id;
  end if;
  return true;
end;
$$;

create function public.undo_library_test(p_activity_id uuid, p_test_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := private.act_teacher('edit', jsonb_build_array(p_activity_id));
  v_act   public.activities;
  v_test  public.assessments;
  v_added private.library_tests_added;
  v_gone  uuid[];
begin
  select a.* into v_act from public.activities a where a.id = p_activity_id and a.teacher_id = v_uid and a.assessment_id is not null;
  if v_act.id is null then
    perform private.deny();
  end if;
  -- As undo_library_check locks them.
  v_test := private.lock_own_test(v_act.assessment_id, v_uid);
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.learning_objectives lo where lo.id = v_test.test_only_objective_id for update;
  perform 1 from public.questions q where q.objective_id = v_test.test_only_objective_id order by q.id for update;
  perform 1 from public.activities a where a.id = v_act.id for update;
  select l.* into v_added from private.library_tests_added l where l.assessment_id = v_test.id and l.test_id = p_test_id;
  if v_added.assessment_id is null or p_test_id <> all (v_test.library_unread)
     or exists (select 1 from public.assessment_assignments x where x.assessment_id = v_test.id)
     or v_added.state <> private.library_check_state(v_test.id) then
    if v_added.made is false then
      raise exception 'mastery_lab: this test has been changed or assigned since, so it can''t be undone; take the questions off on its page instead' using errcode = '55000';
    end if;
    raise exception 'mastery_lab: this test has been changed or assigned since, so it can''t be undone; archive it instead' using errcode = '55000';
  end if;
  if v_added.made then
    perform public.remove_test(v_test.id);
    return;
  end if;
  delete from public.assessment_items i using private.library_picks(v_test.id) p
   where i.assessment_id = v_test.id and i.question_id = p.question_id and split_part(p.library_key, '/', 1) = p_test_id;
  -- And the questions, which nothing else has.
  v_gone := array(select q.id from public.questions q where q.objective_id = v_test.test_only_objective_id and split_part(q.library_key, '/', 1) = p_test_id);
  delete from public.question_answer_keys k where k.question_id = any (v_gone);
  delete from public.question_choices c where c.question_id = any (v_gone);
  delete from public.questions q where q.id = any (v_gone);
  update public.assessments t set library_unread = array_remove(t.library_unread, p_test_id), updated_at = now() where t.id = v_test.id;
  delete from private.library_tests_added l where l.assessment_id = v_test.id and l.test_id = p_test_id;
end;
$$;

revoke all on function public.library_test_content(text), public.add_library_test(uuid, uuid, text, uuid), public.draw_library_question(uuid, text, int, int),
  public.swap_library_question(uuid, uuid), public.confirm_library_questions(uuid, uuid[]), public.undo_library_test(uuid, text) from public, anon;
grant execute on function public.library_test_content(text), public.add_library_test(uuid, uuid, text, uuid), public.draw_library_question(uuid, text, int, int),
  public.swap_library_question(uuid, uuid), public.confirm_library_questions(uuid, uuid[]), public.undo_library_test(uuid, text) to authenticated;
