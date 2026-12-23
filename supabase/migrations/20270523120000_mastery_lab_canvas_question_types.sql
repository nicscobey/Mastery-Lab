-- Canvas import of the new question types (docs/review/question-types.md,
-- part 8): matching, ordering, categorization, hot spot, essay and file
-- upload. The browser reads each into the settings the editor sends, in
-- `spec` {type, settings}; the database checks them again as it makes the
-- question. `partPoints` false: Canvas gave points only for a wholly right
-- answer, so the question here does too.
--
-- Only the import's two writers change, each gaining one branch. Nothing here
-- changes how existing questions, answers or grades are read.

create function private.import_part_points(p_question_id uuid, p_q jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_q -> 'partPoints' = 'false'::jsonb then
    perform public.set_question_part_points(p_question_id, false);
  end if;
end;
$$;
revoke all on function private.import_part_points(uuid, jsonb) from public, anon, authenticated, service_role;

-- Course import: a Canvas bank's questions, as a skill's.
create or replace function private.import_canvas_questions(p_course_id uuid, p_teacher_id uuid, p_objective_id uuid, p_questions jsonb, p_active boolean)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_q    jsonb;
  v_id   uuid;
  v_n    integer := 0;
  v_key  text;
begin
  if jsonb_typeof(coalesce(p_questions, 'null'::jsonb)) <> 'array' then
    return 0;
  end if;
  for v_q in select value from jsonb_array_elements(p_questions) loop
    v_key := nullif(left(v_q ->> 'sourceId', 100), '');
    if v_key is not null and exists (
         select 1 from public.canvas_links l join public.questions q on q.id = l.target_id and q.status <> 'archived'
          where l.course_id = p_course_id and l.kind = 'question' and l.source_id = v_key) then
      continue;
    end if;
    if jsonb_typeof(v_q -> 'spec') = 'object' then
      -- Matching, order, sort, click the picture, typed, and paper or file.
      v_id := public.create_spec_question(p_objective_id, v_q -> 'spec' ->> 'type', v_q ->> 'prompt', v_q -> 'spec' -> 'settings', v_q ->> 'explanation');
      perform private.import_part_points(v_id, v_q);
    elsif jsonb_typeof(v_q -> 'blanks') = 'array' then
      -- Fill in the blanks (K4): each blank's key, checked again by the database.
      v_id := public.create_blanks_question(p_objective_id, v_q ->> 'prompt', v_q -> 'blanks', v_q ->> 'explanation');
    elsif jsonb_typeof(v_q -> 'correctSet') = 'array' then
      -- All that apply (K2): every right choice, 1-based.
      v_id := public.create_choices_question(
        p_objective_id, v_q ->> 'prompt',
        array(select jsonb_array_elements_text(v_q -> 'choices')),
        array(select (jsonb_array_elements_text(v_q -> 'correctSet'))::integer),
        v_q ->> 'explanation', coalesce((v_q ->> 'shuffle')::boolean, true));
    elsif jsonb_typeof(v_q -> 'number') = 'object' then
      -- A number question (N3). The browser leaves behind any it can't read;
      -- a key the database still won't take fails its item, like any bad question.
      v_id := public.create_number_question(p_objective_id, v_q ->> 'prompt', v_q -> 'number', v_q ->> 'explanation');
    else
      v_id := public.create_question(
        p_objective_id, v_q ->> 'prompt',
        array(select jsonb_array_elements_text(v_q -> 'choices')),
        (v_q ->> 'correct')::integer, v_q ->> 'explanation', coalesce((v_q ->> 'shuffle')::boolean, true));
    end if;
    -- Its pictures (P2), checked as the editor's are: the caller's own uploaded files.
    perform private.import_question_pictures(v_id, v_q);
    if p_active then
      update public.questions q set status = 'active', updated_at = now() where q.id = v_id;
    end if;
    if v_key is not null then
      insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
      values (p_course_id, p_teacher_id, 'question', v_key, v_id)
      on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Course import: a question typed into a quiz that becomes an assessment.
create or replace function public.import_course_item(p_import_id uuid, p_token uuid, p_item_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := private.require_role('teacher');
  v_import  public.course_imports;
  v_item    public.course_import_items;
  v_into    public.course_import_items;
  v_course  uuid;
  v_unit    uuid;
  v_id      uuid;
  v_new     boolean := false;
  v_n       integer := 0;
  v_notes   jsonb;
  v_block   jsonb;
  v_set     jsonb;
  v_skills  uuid[] := '{}';
  v_items   jsonb := '[]'::jsonb;
  v_q       uuid;
  v_own     jsonb := '[]'::jsonb;
  v_ask     integer;
  v_have    integer;
  v_short   integer := 0;
  v_gone    integer := 0;
  v_at      integer;
  v_kept    jsonb;
begin
  v_import := private.lock_course_import_job(p_import_id, v_uid, p_token, 'importing');
  v_course := v_import.course_id;
  perform private.lock_own_course(v_course, v_uid);
  select * into v_item from public.course_import_items i
   where i.id = p_item_id and i.import_id = p_import_id for update;
  if v_item.id is null then
    perform private.deny();
  end if;
  -- Already made (a job that was cut off carries on from here).
  if v_item.status <> 'waiting' then
    return;
  end if;
  v_notes := v_item.notes;

  -- Pictures (P2): each question's pictures become the files the browser
  -- uploaded during review. A question whose picture isn't ready stays
  -- behind, counted in a note.
  if jsonb_typeof(v_item.content -> 'questions') = 'array' then
    v_kept := private.import_with_pictures(v_import.pictures, v_item.content -> 'questions');
    v_item.content := jsonb_set(v_item.content, '{questions}', v_kept -> 'questions');
    v_notes := v_notes || (v_kept -> 'notes');
  elsif jsonb_typeof(v_item.content -> 'blocks') = 'array' then
    v_kept := private.import_with_pictures(v_import.pictures, v_item.content -> 'blocks');
    v_item.content := jsonb_set(v_item.content, '{blocks}', v_kept -> 'questions');
    v_notes := v_notes || (v_kept -> 'notes');
  end if;

  if v_item.kind <> 'unit' and v_item.unit_source_id is not null then
    select i.result_id into v_unit from public.course_import_items i
     where i.import_id = p_import_id and i.kind = 'unit' and i.source_id = v_item.unit_source_id and i.status = 'imported';
    -- A teacher may have deleted the unit meanwhile.
    if v_unit is not null and not exists (select 1 from public.units u where u.id = v_unit and u.course_id = v_course) then
      v_unit := null;
    end if;
  end if;

  if v_item.kind = 'unit' then
    select u.id into v_id from public.units u where u.id = v_item.existing_id and u.course_id = v_course;
    if v_id is null then
      v_id := public.create_unit(v_course, left(v_item.title, 120));
    else
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'existing-unit'));
    end if;

  elsif v_item.kind = 'skill' then
    if v_item.merge_into is not null then
      select * into v_into from public.course_import_items i where i.id = v_item.merge_into;
      v_id := v_into.result_id;
      if v_id is null then
        raise exception 'mastery_lab: the skill it was combined with wasn''t imported' using errcode = '22023';
      end if;
      v_new := v_into.notes @> '[{"code": "new-skill"}]'::jsonb;
    else
      select lo.id into v_id from public.learning_objectives lo
       where lo.id = coalesce(v_item.existing_id,
               (select l.target_id from public.canvas_links l
                 where l.course_id = v_course and l.kind = 'skill' and l.source_id = v_item.source_id))
         and lo.teacher_id = v_uid and lo.kind = 'skill' and lo.archived_at is null and private.skill_in_course(lo.id, v_course);
      if v_id is null then
        v_id := public.create_objective(v_course, v_unit, null, v_item.title, null);
        v_new := true;
        v_notes := v_notes || '[{"code": "new-skill"}]'::jsonb;
      end if;
    end if;
    v_n := private.import_canvas_questions(v_course, v_uid, v_id, v_item.content -> 'questions', v_new);
    if not v_new and v_n > 0 then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'added-as-drafts', 'count', v_n));
    end if;
    if jsonb_array_length(coalesce(v_item.content -> 'questions', '[]'::jsonb)) > v_n then
      v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'already-here',
                   'count', jsonb_array_length(v_item.content -> 'questions') - v_n));
    end if;

  else -- a quiz
    select l.target_id into v_id from public.canvas_links l
      left join public.assessments t on l.kind = 'assessment' and t.id = l.target_id and t.archived_at is null
      left join public.reviews r on l.kind = 'practice' and r.id = l.target_id and r.archived_at is null
     where l.course_id = v_course and l.kind = v_item.target and l.source_id = v_item.source_id
       and coalesce(t.id, r.id) is not null;
    if v_id is not null then
      v_notes := v_notes || '[{"code": "quiz-already-here"}]'::jsonb;
    else
      v_set := v_item.content -> 'settings';
      -- The questions, in order. Banks become their skills; two blocks from
      -- one skill become one block, so a question can't come up twice.
      for v_block in select value from jsonb_array_elements(coalesce(v_item.content -> 'blocks', '[]'::jsonb)) loop
        if v_block ->> 'kind' = 'question' then
          v_own := v_own || jsonb_build_array(v_block -> 'question');
          v_items := v_items || jsonb_build_array(jsonb_build_object('own', jsonb_array_length(v_own)));
          continue;
        end if;
        select coalesce(m.result_id, b.result_id) into v_q
          from public.course_import_items b
          left join public.course_import_items m on m.id = b.merge_into
         where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId' and b.status = 'imported';
        select count(*) into v_have from public.questions q
         where q.objective_id = v_q and q.status = 'active' and not private.question_held(q.id);
        if v_q is null or v_have = 0 then
          v_gone := v_gone + 1;
          continue;
        end if;
        -- "All of them" is the bank's own count, not everything in a combined skill.
        v_ask := coalesce((v_block ->> 'count')::integer,
                          (select greatest(b.questions, 1) from public.course_import_items b
                            where b.import_id = p_import_id and b.kind = 'skill' and b.source_id = v_block ->> 'bankId'));
        v_skills := case when v_q = any (v_skills) then v_skills else v_skills || v_q end;
        select n - 1 into v_at from jsonb_array_elements(v_items) with ordinality as e(v, n) where e.v ->> 'objective_id' = v_q::text;
        if v_at is not null then
          v_items := jsonb_set(v_items, array[v_at::text, 'count'], to_jsonb((v_items -> v_at ->> 'count')::integer + v_ask));
        else
          v_items := v_items || jsonb_build_array(jsonb_build_object('kind', 'random', 'objective_id', v_q, 'count', v_ask,
                       'have', v_have, 'points', least(100, greatest(0.01, coalesce((v_block ->> 'points')::numeric, 1)))));
        end if;
      end loop;
      if v_gone > 0 then
        v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'bank-left-out', 'count', v_gone));
      end if;

      if jsonb_array_length(v_items) = 0 then
        v_notes := v_notes || '[{"code": "nothing-came"}]'::jsonb;
        update public.course_import_items i set status = 'skipped', notes = v_notes, content = '{}'::jsonb where i.id = v_item.id;
        return;
      end if;

      if v_item.target = 'practice' then
        -- Practice is made of skills: questions typed into the quiz itself become one.
        if jsonb_array_length(v_own) > 0 then
          v_q := public.create_objective(v_course, v_unit, null, left(v_item.title, 180) || ' questions', null);
          v_n := private.import_canvas_questions(v_course, v_uid, v_q, v_own, true);
          v_skills := v_skills || v_q;
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'own-skill', 'count', v_n));
        end if;
        v_id := public.create_review(v_course, v_unit, v_item.title, null);
        perform public.set_review_objectives(v_id, v_skills);
        if v_set ->> 'instructions' <> '' then
          perform public.save_practice_settings(v_id, jsonb_build_object('instructions_html', v_set ->> 'instructions'));
        end if;
        if v_set ->> 'calculator' is not null then
          perform public.save_practice_settings(v_id, jsonb_build_object('calculator', v_set ->> 'calculator'));
        end if;
        select count(*) into v_short from unnest(v_skills) s where not private.objective_pool_ok(s);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'skills-short', 'count', v_short));
        end if;
      else
        v_id := public.create_test(v_course, v_unit, v_item.title, 'quiz');
        if v_set ->> 'minutes' is null then
          v_notes := v_notes || '[{"code": "no-time-limit"}]'::jsonb;
        end if;
        v_set := jsonb_strip_nulls(jsonb_build_object(
          'instructions_html', nullif(v_set ->> 'instructions', ''),
          'time_limit_minutes', v_set -> 'minutes',
          'shuffle_questions', v_set -> 'shuffle_questions',
          'shuffle_choices', v_set -> 'shuffle_choices',
          'one_at_a_time', v_set -> 'one_at_a_time',
          'allow_back', v_set -> 'allow_back',
          'calculator', v_set -> 'calculator'));
        if v_set <> '{}'::jsonb then
          perform public.save_assessment_settings(v_id, v_set);
        end if;
        perform public.set_test_attempts(v_id, (v_item.content -> 'settings' ->> 'attempts')::integer, 'none');
        perform public.set_test_attempt_counts(v_id, coalesce(v_item.content -> 'settings' ->> 'attempt_counts', 'highest'));

        v_set := '[]'::jsonb;
        for v_block in select value from jsonb_array_elements(v_items) loop
          if v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec') = 'object' then
            -- Matching, order, sort, click the picture, typed, and paper or file.
            v_q := public.create_test_spec_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec' ->> 'type',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'spec' -> 'settings',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_part_points(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'number') = 'object' then
            -- A number question typed into the quiz (N3).
            v_q := public.create_test_number_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'number',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'blanks') = 'array' then
            -- Fill in the blanks typed into the quiz (K4).
            v_q := public.create_test_blanks_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              v_own -> ((v_block ->> 'own')::integer - 1) -> 'blanks',
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' and jsonb_typeof(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet') = 'array' then
            -- All that apply typed into the quiz (K2): every right choice, 1-based.
            v_q := public.create_test_choices_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              array(select (jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'correctSet'))::integer),
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          elsif v_block ? 'own' then
            v_q := public.create_test_question(v_id, null,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'prompt',
              array(select jsonb_array_elements_text(v_own -> ((v_block ->> 'own')::integer - 1) -> 'choices')),
              (v_own -> ((v_block ->> 'own')::integer - 1) ->> 'correct')::integer,
              v_own -> ((v_block ->> 'own')::integer - 1) ->> 'explanation',
              least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1)),
              coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'shuffle')::boolean, true));
            perform private.import_question_pictures(v_q, v_own -> ((v_block ->> 'own')::integer - 1));
            v_n := v_n + 1;
            v_set := v_set || jsonb_build_array(jsonb_build_object('kind', 'question', 'question_id', v_q,
                       'points', least(100, coalesce((v_own -> ((v_block ->> 'own')::integer - 1) ->> 'points')::numeric, 1))));
          else
            v_ask := (v_block ->> 'count')::integer;
            v_have := (v_block ->> 'have')::integer;
            if v_ask > least(v_have, 50) then
              v_short := v_short + v_ask - least(v_have, 50);
              v_ask := least(v_have, 50);
            end if;
            v_set := v_set || jsonb_build_array((v_block - 'have') || jsonb_build_object('count', v_ask));
          end if;
        end loop;
        perform public.set_test_items(v_id, v_set);
        if v_short > 0 then
          v_notes := v_notes || jsonb_build_array(jsonb_build_object('code', 'fewer-questions', 'count', v_short));
        end if;
      end if;
    end if;
  end if;

  insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
  values (v_course, v_uid, case v_item.kind when 'quiz' then v_item.target else v_item.kind end, v_item.source_id, v_id)
  on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
  update public.course_import_items i
     set status = 'imported', result_id = v_id, imported = v_n, notes = v_notes, content = '{}'::jsonb,
         result_kind = case v_item.kind when 'quiz' then v_item.target else v_item.kind end
   where i.id = v_item.id;
end;
$$;
