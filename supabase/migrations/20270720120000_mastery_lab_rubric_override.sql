-- =============================================================================
-- Override a rubric's score (docs/rubrics-design.md, "The teacher's own score").
--
-- The rows still say what the work earned. The teacher can give another final
-- score, and students see both.
--
--   hand_in_grades.own_total             the final score, when it isn't the rows' sum
--   assessment_answer_grades.own_points  the same, for one answer on a quiz or test
--
-- Every row has to be scored first: until then own_total waits and nothing
-- counts. Scores typed over unfinished rows before this keep counting.
--
-- grade_hand_in keeps its arguments (p_total is the final score). The same goes
-- for grade_test_answer_rubric, with one more that may be left out, so the app
-- before this works with it: the database can go live first.
-- =============================================================================

alter table public.hand_in_grades add column own_total numeric(7,2) check (own_total >= 0);
alter table public.assessment_answer_grades add column own_points numeric(7,2) check (own_points >= 0);

-- As before (20270702120000), but a final score still waiting for its rows is
-- let go when the scoring changes: it was meant for the old rubric.
create or replace function private.change_hand_in_rubric(p_hand_in_id uuid, p_was numeric, p_now numeric, p_use public.hand_in_rubrics, p_redo boolean)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_old public.hand_in_rubrics;
begin
  select * into v_old from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id for update;
  if p_use.hand_in_id is null then
    delete from public.hand_in_rubrics u where u.hand_in_id = p_hand_in_id;
  else
    insert into public.hand_in_rubrics as u (hand_in_id, teacher_id, rubric_id, rubric, sets_score, show_before, show_total, self_score)
    values (p_hand_in_id, p_use.teacher_id, p_use.rubric_id, p_use.rubric, p_use.sets_score, p_use.show_before, p_use.show_total, p_use.self_score)
    on conflict (hand_in_id) do update
       set rubric_id = excluded.rubric_id, rubric = excluded.rubric, sets_score = excluded.sets_score, show_before = excluded.show_before,
           show_total = excluded.show_total, self_score = excluded.self_score;
  end if;
  if p_was = p_now and coalesce(v_old.sets_score, false) = coalesce(p_use.sets_score, false)
     and private.rubric_key(v_old.rubric) is not distinct from private.rubric_key(p_use.rubric) then
    return;
  end if;

  update public.hand_in_self_scores s
     set points = private.map_rubric_rows(v_old.rubric, p_use.rubric, s.points, 'null'::jsonb)
   where s.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Started, not graded.
  update public.hand_in_grades g
     set rubric_points = private.map_rubric_rows(v_old.rubric, p_use.rubric, g.rubric_points, 'null'::jsonb),
         rubric_comments = private.map_rubric_rows(v_old.rubric, p_use.rubric, g.rubric_comments, '""'::jsonb),
         own_total = null
   where g.graded_at is null and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Graded: the first rubric it was given with stays with it.
  update public.hand_in_grades g
     set out_of = coalesce(g.out_of, p_was),
         scored_with = coalesce(g.scored_with, jsonb_build_object('rubric', v_old.rubric, 'sets_score', coalesce(v_old.sets_score, false))),
         regrade = case when p_redo and g.regrade is not null then jsonb_build_object(
                          'points', private.map_rubric_rows(v_old.rubric, p_use.rubric, g.regrade -> 'points', 'null'::jsonb),
                          'comments', private.map_rubric_rows(v_old.rubric, p_use.rubric, g.regrade -> 'comments', '""'::jsonb))
                        when p_redo then private.regrade_from(g, case when g.scored_with is not null then nullif(g.scored_with -> 'rubric', 'null'::jsonb) else v_old.rubric end, p_use.rubric)
                   end
   where g.graded_at is not null and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
  -- Changed back to the rubric a score was given with: nothing set aside any more.
  update public.hand_in_grades g
     set out_of = null, scored_with = null, regrade = null
   where g.out_of = p_now and (g.scored_with -> 'sets_score')::boolean = coalesce(p_use.sets_score, false)
     and private.rubric_key(nullif(g.scored_with -> 'rubric', 'null'::jsonb)) is not distinct from private.rubric_key(p_use.rubric)
     and g.assignment_id in (select ha.id from public.hand_in_assignments ha where ha.hand_in_id = p_hand_in_id);
end;
$$;

-- As before (20270702120000), plus own_total.
create or replace function private.write_hand_in_grade(p_version public.hand_in_versions, p_points jsonb, p_comments jsonb, p_total numeric, p_note text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_h      public.hand_ins;
  v_use    public.hand_in_rubrics;
  v_g      public.hand_in_grades;
  v_rubric jsonb;
  v_sets   boolean;
  v_of     numeric;
  v_note   text := coalesce(p_note, '');
  v_sum    numeric;
  v_done   boolean;
  v_all    boolean;
  v_own    numeric;
begin
  select h.* into v_h from public.hand_ins h join public.hand_in_assignments ha on ha.hand_in_id = h.id
   where ha.id = p_version.assignment_id for share of h;
  select * into v_use from public.hand_in_rubrics u where u.hand_in_id = v_h.id;
  select * into v_g from public.hand_in_grades g where g.version_id = p_version.id for update;
  if v_g.out_of is not null and v_g.regrade is null then
    v_rubric := nullif(v_g.scored_with -> 'rubric', 'null'::jsonb);
    v_sets := (v_g.scored_with -> 'sets_score')::boolean;
    v_of := v_g.out_of;
  else
    v_rubric := v_use.rubric;
    v_sets := coalesce(v_use.sets_score, false);
    v_of := v_h.points;
  end if;
  p_points := private.valid_row_points(v_rubric, p_points);
  p_comments := private.valid_row_comments(v_rubric, coalesce(p_comments,
                  case when v_g.regrade is not null then v_g.regrade -> 'comments' else v_g.rubric_comments end));
  -- Rows can go over, as extra; without rows, the score is at most the points.
  if v_sets then
    select sum((x #>> '{}')::numeric) into v_sum from jsonb_array_elements(p_points) x where jsonb_typeof(x) = 'number';
  end if;
  if p_total is not null and (p_total < 0 or p_total > greatest(v_of, coalesce(v_sum, 0))) then
    raise exception 'mastery_lab: the score must be between 0 and %', trim_scale(greatest(v_of, coalesce(v_sum, 0))) using errcode = '22023';
  end if;
  if char_length(v_note) > 5000 then
    raise exception 'mastery_lab: the note is too long (5000 characters at most)' using errcode = '22023';
  end if;
  v_all := v_rubric is not null and private.rubric_done(v_rubric, p_points, p_comments);
  if v_sets then
    -- The teacher's own final score, instead of the rows' sum. It counts once every row
    -- is scored, except in scores typed before that was the rule.
    v_done := p_total is not null
              and (v_all or (v_g.total is not null and v_g.regrade is null and not private.rubric_done(v_rubric, v_g.rubric_points, v_g.rubric_comments)));
    v_own := case when p_total is distinct from v_sum or not v_all then round(p_total, 2) end;
  else
    v_done := p_total is not null or v_all;
  end if;
  if v_g.regrade is not null then
    v_done := v_done and (v_rubric is null or v_all);
    if not v_done then
      -- The score given before stands until this one is finished.
      update public.hand_in_grades g set regrade = jsonb_build_object('points', p_points, 'comments', p_comments, 'own_total', v_own), note = v_note, updated_at = now()
       where g.version_id = p_version.id returning * into v_g;
      return jsonb_build_object('graded_at', v_g.graded_at, 'updated_at', v_g.updated_at, 'waiting', true);
    end if;
  end if;

  -- A kept score taken away again: what's left is for the rubric it has now.
  if v_g.out_of is not null and v_g.regrade is null and not v_done then
    p_points := private.map_rubric_rows(v_rubric, v_use.rubric, p_points, 'null'::jsonb);
    p_comments := private.map_rubric_rows(v_rubric, v_use.rubric, p_comments, '""'::jsonb);
    v_own := null;
  end if;

  insert into public.hand_in_grades as g (version_id, assignment_id, class_id, teacher_id, student_id,
                                          rubric_points, rubric_comments, total, own_total, note, graded_at, updated_at)
  values (p_version.id, p_version.assignment_id, p_version.class_id, p_version.teacher_id, p_version.student_id,
          p_points, p_comments, case when v_done then round(p_total, 2) end, v_own, v_note, case when v_done then now() end, now())
  on conflict (version_id) do update
     set rubric_points = excluded.rubric_points,
         rubric_comments = excluded.rubric_comments,
         total = excluded.total,
         own_total = excluded.own_total,
         note = excluded.note,
         graded_at = case when not v_done then null when g.regrade is not null then now() else coalesce(g.graded_at, now()) end,
         -- Graded again, or no score left to keep: the rubric is the one it has now.
         out_of = case when v_done and g.regrade is null then g.out_of end,
         scored_with = case when v_done and g.regrade is null then g.scored_with end,
         regrade = null,
         updated_at = now()
  returning * into v_g;
  return jsonb_build_object('graded_at', v_g.graded_at, 'updated_at', v_g.updated_at);
end;
$$;

-- As before (20270702120000), plus the teacher's own points.
drop function public.grade_test_answer_rubric(uuid, uuid, jsonb, jsonb, text);

create function public.grade_test_answer_rubric(p_attempt_id uuid, p_question_id uuid, p_rubric_points jsonb, p_row_comments jsonb, p_comment text, p_own_points numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := private.require_role('teacher');
  v_at     public.assessment_attempts := private.lock_teacher_attempt(p_attempt_id, v_uid);
  v_rubric jsonb;
  v_max    numeric;
  v_points numeric;
  v_reply  jsonb;
begin
  select s.spec #> '{rubric,rubric}', i.points into v_rubric, v_max
    from public.assessment_attempt_items i join public.question_specs s on s.question_id = i.question_id
   where i.attempt_id = v_at.id and i.question_id = p_question_id;
  if v_rubric is null then
    perform private.deny();
  end if;
  p_rubric_points := private.valid_row_points(v_rubric, p_rubric_points);
  p_row_comments := private.valid_row_comments(v_rubric, p_row_comments);
  if p_own_points not between 0 and v_max then
    raise exception 'mastery_lab: points are from 0 to %', trim_scale(v_max) using errcode = '22023';
  end if;
  if private.rubric_done(v_rubric, p_rubric_points, p_row_comments) then
    select least(v_max, round(sum((x #>> '{}')::numeric) / private.rubric_total(v_rubric) * v_max, 2)) into v_points
      from jsonb_array_elements(p_rubric_points) x where jsonb_typeof(x) = 'number';
    if round(p_own_points, 2) = v_points then
      p_own_points := null;
    end if;
    v_points := coalesce(round(p_own_points, 2), v_points);
  end if;
  v_reply := private.grade_answer(p_attempt_id, p_question_id, v_points, p_comment, p_rubric_points, p_row_comments);
  update public.assessment_answer_grades a set own_points = round(p_own_points, 2)
   where a.attempt_id = v_at.id and a.question_id = p_question_id and a.own_points is distinct from round(p_own_points, 2);
  return v_reply || jsonb_build_object('points', v_points);
end;
$$;

revoke all on function public.grade_test_answer_rubric(uuid, uuid, jsonb, jsonb, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.grade_test_answer_rubric(uuid, uuid, jsonb, jsonb, text, numeric) to authenticated;
