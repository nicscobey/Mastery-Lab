-- Short checks in the library (docs/library-design.md §7): five questions, put in
-- a class as the teacher's own quiz.
--
--   private.library_checks        what each one holds, with its answers. Filled apart
--                                 from the migrations, as private.library_practice is.
--   assessments.library_id        which one a quiz came from. Copying a class copies it.
--   library_check_content         its questions with their answers, for a teacher to
--                                 look over before adding.
--   add_library_check             takes the class's lock; null when it's in the class
--                                 already. Otherwise makes the quiz, ready to assign,
--                                 last in the unit. Its questions are only on it, so
--                                 practice never shows them.
--   library_check_state           everything in it a teacher can change, as one value.
--   library_checks_added          that value as it was when it was added.
--   undo_library_check            takes it back while the value is the same and it
--                                 isn't assigned, as remove_test does.
--
-- Shared with practice, which works as before:
--   private.add_library_question      writes one question.
--   private.library_question_parts    a skill's questions and all that's kept with them.
-- add_library_practice and library_practice_state now use them. The values already
-- saved in library_practice_added stay right.
--
-- Undo: drop the three check functions, library_check_state, the column and the two
-- tables; put back add_library_practice and library_practice_state from 20271214130000;
-- then drop the two shared functions.

create table private.library_checks (
  id       text primary key check (id ~ '^check-[a-z0-9-]{1,60}$'),
  content  jsonb not null check (jsonb_typeof(content -> 'questions') = 'array')
);
revoke all on table private.library_checks from public, anon, authenticated, service_role;

alter table public.assessments add column library_id text check (library_id ~ '^check-[a-z0-9-]{1,60}$');

create table private.library_checks_added (
  assessment_id  uuid primary key references public.assessments (id) on delete cascade,
  state          text not null
);
revoke all on table private.library_checks_added from public, anon, authenticated, service_role;

create function private.add_library_question(p_teacher_id uuid, p_skill_id uuid, p_question jsonb, p_n int)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_type   text := p_question ->> 'type';
  v_blanks jsonb;
  v_id     uuid;
begin
  -- A skill's page lists its questions by when they were written: a microsecond apart keeps their order.
  insert into public.questions (teacher_id, objective_id, prompt, prompt_html, status, answer_type, shuffle_choices, created_at)
  values (p_teacher_id, p_skill_id, p_question ->> 'prompt', p_question ->> 'prompt_html', 'active', v_type, coalesce((p_question ->> 'shuffle')::boolean, true), now() + p_n * interval '1 microsecond')
  returning id into v_id;
  case v_type
    when 'choice' then
      perform private.write_question_children(v_id, array(select jsonb_array_elements_text(p_question -> 'choices')), (p_question ->> 'correct')::int, p_question ->> 'note');
    when 'number' then
      perform private.write_number_children(v_id, private.valid_number_spec(p_question -> 'number'), p_question ->> 'note');
    when 'blanks' then
      v_blanks := private.valid_blanks(p_question -> 'blanks');
      perform private.check_blank_markers(p_question ->> 'prompt', jsonb_array_length(v_blanks));
      perform private.write_blanks_children(v_id, v_blanks, p_question ->> 'note');
    else
      raise exception 'mastery_lab: unknown question type %', v_type using errcode = '22023';
  end case;
  return v_id;
end;
$$;
revoke all on function private.add_library_question(uuid, uuid, jsonb, int) from public, anon, authenticated, service_role;

create function private.library_question_parts(p_skills uuid[])
returns table (part text, row_ jsonb)
language sql
stable
set search_path = ''
as $$
  with q as (select x.* from public.questions x where x.objective_id = any (p_skills))
  select 'question', to_jsonb(q) - 'updated_at' from q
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
revoke all on function private.library_question_parts(uuid[]) from public, anon, authenticated, service_role;

create or replace function private.library_practice_state(p_review_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (select x.* from public.activities x where x.review_id = p_review_id),
       k as (select lo.* from public.review_objectives ro join public.learning_objectives lo on lo.id = ro.objective_id where ro.review_id = p_review_id),
       parts (part, row_) as (
         select 'practice', to_jsonb(r) from public.reviews r where r.id = p_review_id
         union all select 'place', to_jsonb(a) - '{unit_id,position,changed_at}'::text[] from a
         union all select 'order', to_jsonb(ro) from public.review_objectives ro where ro.review_id = p_review_id
         union all select 'skill', to_jsonb(k) - '{unit_id,position,changed_at}'::text[] from k
         union all select p.part, p.row_ from private.library_question_parts(array(select k.id from k)) p
         union all select 'resource', to_jsonb(x) from public.resource_links x where x.activity_id in (select a.id from a)
         union all select 'unsaved', to_jsonb(x) from public.unsaved_edits x where x.item_id = p_review_id or x.item_id in (select a.id from a)
       )
  select md5(string_agg(part || row_::text, E'\n' order by part collate "C", row_::text collate "C")) from parts;
$$;

-- As for practice: whole rows, but not where it is in the class or when it was last saved.
create function private.library_check_state(p_assessment_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (select x.* from public.activities x where x.assessment_id = p_assessment_id),
       parts (part, row_) as (
         select 'check', to_jsonb(t) - 'updated_at' from public.assessments t where t.id = p_assessment_id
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
revoke all on function private.library_check_state(uuid) from public, anon, authenticated, service_role;

create or replace function public.add_library_practice(p_course_id uuid, p_unit_id uuid, p_practice_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id));
  v_content  jsonb;
  v_review   uuid;
  v_activity uuid;
  v_skill    uuid;
  v_n        int := 0;
  s          record;
  q          record;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  select l.content into v_content from private.library_practice l where l.id = p_practice_id;
  if v_content is null then
    raise exception 'mastery_lab: that practice isn''t available yet' using errcode = '22023';
  end if;
  -- After the lock, in a statement of its own: it sees what whoever held the lock before added.
  if exists (select 1 from public.activities a join public.reviews r on r.id = a.review_id
              where a.course_id = p_course_id and a.kind = 'practice' and a.archived_at is null
                and r.library_id = p_practice_id and r.archived_at is null) then
    return null;
  end if;

  v_review := public.create_review(p_course_id, p_unit_id, v_content ->> 'title', null);
  update public.reviews r set library_id = p_practice_id where r.id = v_review;
  select a.id into v_activity from public.activities a where a.review_id = v_review;

  for s in select x, n from jsonb_array_elements(v_content -> 'skills') with ordinality t(x, n) order by n loop
    v_skill := public.create_objective(p_course_id, p_unit_id, null, s.x ->> 'title', s.x ->> 'description');
    insert into public.review_objectives (review_id, objective_id, teacher_id, position)
    values (v_review, v_skill, v_uid, s.n::int);
    for q in select x, n from jsonb_array_elements(s.x -> 'questions') with ordinality t(x, n) order by n loop
      v_n := v_n + 1;
      perform private.add_library_question(v_uid, v_skill, q.x, v_n);
    end loop;
  end loop;
  perform public.publish_review(v_review);
  insert into private.library_practice_added (review_id, state) values (v_review, private.library_practice_state(v_review));
  return v_activity;
end;
$$;

create function public.library_check_content(p_check_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return (select l.content from private.library_checks l where l.id = p_check_id);
end;
$$;

create function public.add_library_check(p_course_id uuid, p_unit_id uuid, p_check_id text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.act_teacher('edit', jsonb_build_array(p_course_id, p_unit_id));
  v_content jsonb;
  v_test    uuid;
  v_skill   uuid;
  q         record;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  perform private.require_unit_in_course(p_unit_id, p_course_id);
  select l.content into v_content from private.library_checks l where l.id = p_check_id;
  if v_content is null then
    raise exception 'mastery_lab: that check isn''t available yet' using errcode = '22023';
  end if;
  -- After the lock, in a statement of its own: it sees what whoever held the lock before added.
  if exists (select 1 from public.activities a join public.assessments t on t.id = a.assessment_id
              where a.course_id = p_course_id and a.kind = 'test' and a.archived_at is null
                and t.library_id = p_check_id and t.archived_at is null) then
    return null;
  end if;

  v_test := public.create_test(p_course_id, p_unit_id, v_content ->> 'title', 'quiz');
  update public.assessments t set library_id = p_check_id, time_limit_minutes = (v_content ->> 'minutes')::int
   where t.id = v_test returning t.test_only_objective_id into v_skill;
  perform private.allow_test_writes();
  for q in select x, n from jsonb_array_elements(v_content -> 'questions') with ordinality t(x, n) order by n loop
    insert into public.assessment_items (assessment_id, teacher_id, position, kind, question_id, points)
    values (v_test, v_uid, q.n::int, 'question', private.add_library_question(v_uid, v_skill, q.x, q.n::int), 1);
  end loop;
  perform public.publish_test(v_test);
  insert into private.library_checks_added (assessment_id, state) values (v_test, private.library_check_state(v_test));
  return (select a.id from public.activities a where a.assessment_id = v_test);
end;
$$;

create function public.undo_library_check(p_activity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := private.act_teacher('edit', jsonb_build_array(p_activity_id));
  v_act  public.activities;
  v_test public.assessments;
begin
  select a.* into v_act from public.activities a join public.assessments t on t.id = a.assessment_id
   where a.id = p_activity_id and a.teacher_id = v_uid and t.library_id is not null;
  if v_act.id is null then
    perform private.deny();
  end if;
  -- The quiz and then the class, as remove_test locks them.
  v_test := private.lock_own_test(v_act.assessment_id, v_uid);
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.learning_objectives lo where lo.id = v_test.test_only_objective_id for update;
  perform 1 from public.questions q where q.objective_id = v_test.test_only_objective_id order by q.id for update;
  perform 1 from public.activities a where a.id = v_act.id for update;
  -- In a statement after the locks: it sees whatever was being saved. A check that came with a copied class was never added here.
  if exists (select 1 from public.assessment_assignments x where x.assessment_id = v_test.id)
     or not exists (select 1 from private.library_checks_added l where l.assessment_id = v_test.id and l.state = private.library_check_state(v_test.id)) then
    raise exception 'mastery_lab: this check has been changed or assigned since, so it can''t be undone; archive it instead' using errcode = '55000';
  end if;
  perform public.remove_test(v_test.id);
end;
$$;

revoke all on function public.library_check_content(text), public.add_library_check(uuid, uuid, text), public.undo_library_check(uuid) from public, anon;
grant execute on function public.library_check_content(text), public.add_library_check(uuid, uuid, text), public.undo_library_check(uuid) to authenticated;
