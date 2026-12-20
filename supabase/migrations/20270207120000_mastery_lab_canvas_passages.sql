-- Canvas import: passages (K6, docs/canvas-import-phase-2-design.md "Canvas
-- import of all three"). A New Quizzes stimulus comes over as a K5 passage
-- in the same skill as its questions, and the questions link to it.
--
-- The browser-free reader (lib/canvas-course/passage.ts) puts the passage on
-- each of its questions as {"passage": {"ref", "title", "html", "text"}}.
-- Every imported question already goes through private.import_question_pictures
-- (skills, a practice's own questions and an assessment's own questions), so
-- that is where the passage is attached. Nothing about scores, attempts or
-- answers changes.

-- 1. A passage brought over is remembered, so a re-import (or a second
--    question about it) uses the same one. Keyed by the stimulus and the
--    skill, since the same stimulus can land in more than one skill.
--    The list keeps every kind earlier batches added, in whatever order
--    they go live.
alter table public.canvas_links drop constraint if exists canvas_links_kind_check;
alter table public.canvas_links add constraint canvas_links_kind_check
  check (kind in ('unit', 'skill', 'question', 'practice', 'assessment', 'resource', 'syllabus', 'passage'));

-- 2. Attach a question's passage: the one brought over before into the same
--    skill, or a new one. Runs inside import_course_item (the teacher's own
--    import), as the teacher.
create function private.import_question_passage(p_question_id uuid, p_q jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_p jsonb := p_q -> 'passage';
  v_uid uuid := (select auth.uid());
  v_objective uuid;
  v_course uuid;
  v_key text;
  v_id uuid;
begin
  if jsonb_typeof(v_p) <> 'object' or nullif(btrim(coalesce(v_p ->> 'ref', '')), '') is null then
    return;
  end if;
  select q.objective_id into v_objective from public.questions q where q.id = p_question_id and q.teacher_id = v_uid;
  if v_objective is null then
    perform private.deny();
  end if;
  -- The course whose import this is: the skill's course, else (an
  -- assessment's own skill) the course of the assessment it belongs to.
  select lo.course_id into v_course from public.learning_objectives lo where lo.id = v_objective;
  if v_course is null then
    select act.course_id into v_course
      from public.assessments t join public.activities act on act.assessment_id = t.id
     where t.test_only_objective_id = v_objective
     limit 1;
  end if;
  v_key := left(btrim(v_p ->> 'ref'), 63) || '@' || v_objective::text;

  if v_course is not null then
    select p.id into v_id
      from public.canvas_links l
      join public.question_passages p on p.id = l.target_id and p.objective_id = v_objective and p.teacher_id = v_uid
     where l.course_id = v_course and l.kind = 'passage' and l.source_id = v_key;
  end if;
  if v_id is null then
    v_id := public.create_passage(v_objective, v_p ->> 'title', v_p ->> 'html', v_p ->> 'text');
    if v_course is not null then
      insert into public.canvas_links (course_id, teacher_id, kind, source_id, target_id)
      values (v_course, v_uid, 'passage', v_key, v_id)
      on conflict (course_id, kind, source_id) do update set target_id = excluded.target_id, created_at = now();
    end if;
  end if;
  perform public.set_question_passage(p_question_id, v_id);
end;
$$;

-- 3. Every imported question: its pictures (P2), then its passage.
create or replace function private.import_question_pictures(p_question_id uuid, p_q jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(p_q -> 'pictures') = 'array' and jsonb_array_length(p_q -> 'pictures') > 0 then
    perform public.set_question_pictures(p_question_id, p_q -> 'pictures');
  end if;
  perform private.import_question_passage(p_question_id, p_q);
end;
$$;

revoke all on function private.import_question_passage(uuid, jsonb) from public, anon, authenticated, service_role;
revoke all on function private.import_question_pictures(uuid, jsonb) from public, anon, authenticated, service_role;
