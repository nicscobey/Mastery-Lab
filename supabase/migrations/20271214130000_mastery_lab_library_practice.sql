-- Practice in the library (docs/library-design.md §6): a set of skills with
-- their questions, put in a class as the teacher's own copy.
--
--   private.library_practice   what each one holds. Filled apart from the
--                              migrations: this repository is public, and it
--                              holds the answers. No role can read the table.
--   reviews.library_id         which one a practice came from. Copying a class
--                              copies it too.
--   library_practice_content   its skills and questions with their answers, for
--                              a teacher to look over before adding.
--   add_library_practice       takes the class's lock; null when it's in the
--                              class already. Otherwise makes the skills, their
--                              questions and the practice, ready to assign, last
--                              in the unit. Students see nothing until then.
--   library_practice_state     everything in a practice that a teacher can change
--                              or add to, as one short value.
--   library_practice_added     that value as it was when it was added.
--   undo_library_practice      takes back what add_library_practice made, while
--                              the value is the same: nothing in it has been
--                              changed, added, assigned or used.
--
-- Also changed: private.tg_no_delete lets undo_library_practice delete what it
-- names, as it does undo_class_copy.
--
-- Undo: drop the four functions, the column and the two tables, and put back
-- private.tg_no_delete from 20271017120000.

create table private.library_practice (
  id       text primary key check (id ~ '^practice-[a-z0-9-]{1,60}$'),
  content  jsonb not null check (jsonb_typeof(content -> 'skills') = 'array')
);
revoke all on table private.library_practice from public, anon, authenticated, service_role;

alter table public.reviews add column library_id text check (library_id ~ '^practice-[a-z0-9-]{1,60}$');

create table private.library_practice_added (
  review_id  uuid primary key references public.reviews (id) on delete cascade,
  state      text not null
);
revoke all on table private.library_practice_added from public, anon, authenticated, service_role;

-- Whole rows, so a column added later counts too. Not where it is in the class:
-- moving a unit's things around loses nothing. Nor when a row was last saved,
-- since saving with no changes is no change.
create function private.library_practice_state(p_review_id uuid)
returns text
language sql
stable
set search_path = ''
as $$
  with a as (select x.* from public.activities x where x.review_id = p_review_id),
       k as (select lo.* from public.review_objectives ro join public.learning_objectives lo on lo.id = ro.objective_id where ro.review_id = p_review_id),
       q as (select x.* from public.questions x where x.objective_id in (select k.id from k)),
       parts (part, row_) as (
         select 'practice', to_jsonb(r) from public.reviews r where r.id = p_review_id
         union all select 'place', to_jsonb(a) - '{unit_id,position,changed_at}'::text[] from a
         union all select 'order', to_jsonb(ro) from public.review_objectives ro where ro.review_id = p_review_id
         union all select 'skill', to_jsonb(k) - '{unit_id,position,changed_at}'::text[] from k
         union all select 'question', to_jsonb(q) - 'updated_at' from q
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
         union all select 'passage', to_jsonb(x) from public.question_passages x where x.objective_id in (select k.id from k)
         union all select 'resource', to_jsonb(x) from public.resource_links x where x.activity_id in (select a.id from a)
         union all select 'unsaved', to_jsonb(x) from public.unsaved_edits x
                    where x.item_id = p_review_id or x.item_id in (select a.id from a) or x.item_id in (select k.id from k) or x.item_id in (select q.id from q)
       )
  select md5(string_agg(part || row_::text, E'\n' order by part collate "C", row_::text collate "C")) from parts;
$$;
revoke all on function private.library_practice_state(uuid) from public, anon, authenticated, service_role;

create or replace function private.tg_no_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if TG_OP = 'DELETE' and private.test_student_reset_row(to_jsonb(old)) then
    return old;
  end if;
  -- Taking back a copy nobody has used (undo_class_copy), and only what that copy made.
  if TG_OP = 'DELETE' and TG_TABLE_NAME in ('reviews', 'learning_objectives')
     and exists (select 1 from public.class_copy_items i
                  where i.copy_id::text = nullif(current_setting('mastery_lab.undo_copy', true), '')
                    and i.kind in ('practice', 'skill', 'test_skill') and i.target_id = (to_jsonb(old) ->> 'id')::uuid and not i.kept) then
    return old;
  end if;
  if TG_OP = 'DELETE' and TG_TABLE_NAME = 'courses'
     and exists (select 1 from public.class_copies k where k.id::text = nullif(current_setting('mastery_lab.undo_copy', true), '')
                    and k.undone_at is not null and k.course_id = (to_jsonb(old) ->> 'id')::uuid) then
    return old;
  end if;
  -- Taking back practice just added from the library (undo_library_practice), and only what it brought.
  if TG_OP = 'DELETE' and TG_TABLE_NAME in ('reviews', 'learning_objectives')
     and (to_jsonb(old) ->> 'id') = any (string_to_array(current_setting('mastery_lab.undo_library', true), ',')) then
    return old;
  end if;
  raise exception 'mastery_lab: rows in %.% are never deleted', TG_TABLE_SCHEMA, TG_TABLE_NAME
    using errcode = '55000';
end;
$$;

create function public.library_practice_content(p_practice_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_role('teacher');
  return (select l.content from private.library_practice l where l.id = p_practice_id);
end;
$$;

create function public.add_library_practice(p_course_id uuid, p_unit_id uuid, p_practice_id text)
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
  v_question uuid;
  v_type     text;
  v_blanks   jsonb;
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
      v_type := q.x ->> 'type';
      v_n := v_n + 1;
      -- A skill's page lists its questions by when they were written: a microsecond apart keeps their order.
      insert into public.questions (teacher_id, objective_id, prompt, prompt_html, status, answer_type, shuffle_choices, created_at)
      values (v_uid, v_skill, q.x ->> 'prompt', q.x ->> 'prompt_html', 'active', v_type, coalesce((q.x ->> 'shuffle')::boolean, true), now() + v_n * interval '1 microsecond')
      returning id into v_question;
      case v_type
        when 'choice' then
          perform private.write_question_children(v_question, array(select jsonb_array_elements_text(q.x -> 'choices')), (q.x ->> 'correct')::int, q.x ->> 'note');
        when 'number' then
          perform private.write_number_children(v_question, private.valid_number_spec(q.x -> 'number'), q.x ->> 'note');
        when 'blanks' then
          v_blanks := private.valid_blanks(q.x -> 'blanks');
          perform private.check_blank_markers(q.x ->> 'prompt', jsonb_array_length(v_blanks));
          perform private.write_blanks_children(v_question, v_blanks, q.x ->> 'note');
        else
          raise exception 'mastery_lab: unknown question type %', v_type using errcode = '22023';
      end case;
    end loop;
  end loop;
  perform public.publish_review(v_review);
  insert into private.library_practice_added (review_id, state) values (v_review, private.library_practice_state(v_review));
  return v_activity;
end;
$$;

create function public.undo_library_practice(p_activity_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.act_teacher('edit', jsonb_build_array(p_activity_id));
  v_act    public.activities;
  v_skills uuid[];
  v_ids    uuid[];
begin
  select a.* into v_act from public.activities a join public.reviews r on r.id = a.review_id
   where a.id = p_activity_id and a.teacher_id = v_uid and r.library_id is not null;
  if v_act.id is null then
    perform private.deny();
  end if;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.reviews r where r.id = v_act.review_id for update;
  v_skills := array(select ro.objective_id from public.review_objectives ro where ro.review_id = v_act.review_id);
  perform 1 from public.learning_objectives lo where lo.id = any (v_skills) order by lo.id for update;
  perform 1 from public.questions q where q.objective_id = any (v_skills) order by q.id for update;
  perform 1 from public.activities a where a.id = v_act.id for update;
  -- In a statement after the locks: it sees whatever was being saved. A practice that came with a copied class was never added here.
  if exists (select 1 from public.assignments x where x.review_id = v_act.review_id)
     or not exists (select 1 from private.library_practice_added l where l.review_id = v_act.review_id and l.state = private.library_practice_state(v_act.review_id)) then
    raise exception 'mastery_lab: this practice has been changed or assigned since, so it can''t be undone; archive it instead' using errcode = '55000';
  end if;
  v_ids := array(select q.id from public.questions q where q.objective_id = any (v_skills));
  perform set_config('mastery_lab.undo_library', array_to_string(v_act.review_id || v_skills, ','), true);
  begin
    delete from public.activities a where a.id = v_act.id;
    delete from public.review_objectives ro where ro.review_id = v_act.review_id;
    delete from public.reviews r where r.id = v_act.review_id;
    delete from public.question_answer_keys k where k.question_id = any (v_ids);
    delete from public.question_choices ch where ch.question_id = any (v_ids);
    delete from public.questions q where q.id = any (v_ids);
    delete from public.learning_objectives lo where lo.id = any (v_skills);
  exception when foreign_key_violation or restrict_violation then
    raise exception 'mastery_lab: something else uses this practice''s skills now, so it can''t be undone; archive it instead' using errcode = '55000';
  end;
  perform set_config('mastery_lab.undo_library', '', true);
  perform private.renumber_activities(v_act.course_id, v_act.unit_id);
  perform private.renumber_skills(v_act.course_id, v_act.unit_id);
end;
$$;

revoke all on function public.library_practice_content(text), public.add_library_practice(uuid, uuid, text), public.undo_library_practice(uuid) from public, anon;
grant execute on function public.library_practice_content(text), public.add_library_practice(uuid, uuid, text), public.undo_library_practice(uuid) to authenticated;
