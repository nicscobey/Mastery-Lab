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
--   undo_library_practice      takes back what the last one made, while nothing
--                              in it has been changed, assigned or used.
--
-- Also changed: private.tg_no_delete lets undo_library_practice delete what it
-- names, as it does undo_class_copy.
--
-- Undo: drop the three functions, the column and the table, and put back
-- private.tg_no_delete from 20271017120000.

create table private.library_practice (
  id       text primary key check (id ~ '^practice-[a-z0-9-]{1,60}$'),
  content  jsonb not null check (jsonb_typeof(content -> 'skills') = 'array')
);
revoke all on table private.library_practice from public, anon, authenticated, service_role;

alter table public.reviews add column library_id text check (library_id ~ '^practice-[a-z0-9-]{1,60}$');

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
  -- What add_library_practice makes is all made within a few milliseconds. A practice that came with a
  -- copied class, or one with a skill or question of the teacher's own in it, stays.
  if exists (select 1 from public.assignments x where x.review_id = v_act.review_id)
     or exists (select 1 from public.learning_objectives lo where lo.id = any (v_skills) and lo.course_id is distinct from v_act.course_id)
     or exists (select 1 from unnest(v_skills) k
                 where not exists (select 1 from public.questions q where q.objective_id = k and q.created_at between v_act.created_at and v_act.created_at + interval '10 milliseconds'))
     or exists (select 1 from public.questions q
                 where q.objective_id = any (v_skills)
                   and (q.created_at not between v_act.created_at and v_act.created_at + interval '10 milliseconds' or q.copied_from_id is not null or q.first_issued_at is not null)) then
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
