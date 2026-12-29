-- Score so far: while a teacher still has answers to grade on a quiz or test,
-- the student sees their points on the questions scored right away, and how
-- many are still being graded (docs/review/score-so-far.md). Nothing stored
-- changes, and no score, percent or class grade is any different.
--
-- What each part does:
--   1. private.results_out: the teacher's "Show scores" setting lets this
--      attempt's score be seen. results_released is now that, AND nothing left
--      to grade: exactly what it was.
--   2. private.score_so_far: the points, worked out here so that nothing else
--      about the ungraded paper is ever sent. Null whenever a score couldn't
--      be shown, there's nothing left to grade, or nothing scored by itself.
--   3. It comes with the student's own result, and with the items of their
--      Grades page (and so an observer's), where the item itself still has no
--      score: the class grade can't count it.
--   4. my_score_news: my_scores, with "part of your score is ready", and which
--      scores became final when the grading was finished.
--   5. test_scores_so_far: the same points for the class's teacher.
--   6. my_test_hand_graded: for the sentence on the start page.
--
-- The functions changed here are changed where they stand: read, one piece
-- replaced, made again; it stops if the piece isn't there.
--
-- The app before this keeps working on it: it only adds.

create function pg_temp.change(p_function text, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_oid oid;
  v_def text;
begin
  select p.oid into strict v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname || '.' || p.proname = p_function;
  v_def := pg_get_functiondef(v_oid);
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> 1 then
    raise exception '% isn''t as expected: % should be there once', p_function, p_old;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. What "Show scores" allows, apart from the grading
-- ---------------------------------------------------------------------------

do $$
declare
  v_def text := pg_get_functiondef('private.results_released(uuid)'::regprocedure);
  v_new text;
begin
  -- Called only from functions that check who asks, so it needs no rights of its own.
  v_new := replace(replace(replace(v_def, 'FUNCTION private.results_released(', 'FUNCTION private.results_out('),
                   ' and not private.attempt_to_grade(at.id)), false)', '), false)'), ' SECURITY DEFINER', '');
  if v_new like '%attempt_to_grade%' or v_new like '%SECURITY DEFINER%' or v_new not like '%private.results_out(%' or v_new not like '%results_hidden_at%' then
    raise exception 'private.results_released isn''t as expected';
  end if;
  execute v_new;
end;
$$;
revoke all on function private.results_out(uuid) from public, anon, authenticated;

create or replace function private.results_released(p_attempt_id uuid)
returns boolean
language sql
stable
security definer
cost 5000
set search_path = ''
as $$
  select not private.attempt_to_grade(p_attempt_id) and private.results_out(p_attempt_id);
$$;

-- ---------------------------------------------------------------------------
-- 2. The score so far
-- ---------------------------------------------------------------------------

-- Only the questions that score themselves count in it. Every question the
-- teacher grades is "still being graded" until the whole paper is done, one
-- they've already given points included, so those points never show early.
create function private.score_so_far(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when p.scored > 0 and p.hand > 0 then jsonb_build_object(
           'earned', p.earned, 'possible', p.possible, 'scored', p.scored,
           'waiting', p.hand, 'waiting_points', p.hand_points, 'waiting_numbers', p.hand_numbers,
           'attempt_number', at.attempt_number, 'attempt_counts', aa.attempt_counts,
           'attempts', (select count(*) from public.assessment_attempts o
                         where o.assignment_id = at.assignment_id and o.student_id = at.student_id and o.status <> 'in_progress' and not o.practice),
           'kind', (select t.kind from public.assessments t where t.id = aa.assessment_id),
           'teacher', (select pr.display_name from public.profiles pr where pr.id = private.main_teacher(c.course_id)),
           -- It will count in the class grade.
           'counts', aa.graded and not private.is_excused('test', aa.id, at.student_id),
           -- The class takes points off, and this was handed in late.
           'late', aa.graded and not private.late_waived('assessment', aa.id, at.student_id)
                   and private.late_points(private.late_policy(c.course_id), private.test_student_due_at(aa.id, at.student_id), at.submitted_at) > 0
                   and (select g.late from private.test_attempt_graded(at.id) g)) end
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.classes c on c.id = aa.class_id
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral (
      select coalesce(sum((r.value ->> 'points')::numeric) filter (where private.checks_itself(q.answer_type)), 0) as earned,
             coalesce(sum(i.points) filter (where private.checks_itself(q.answer_type)), 0) as possible,
             count(*) filter (where private.checks_itself(q.answer_type)) as scored,
             count(*) filter (where not private.checks_itself(q.answer_type)) as hand,
             coalesce(sum(i.points) filter (where not private.checks_itself(q.answer_type)), 0) as hand_points,
             jsonb_agg(i.position order by i.position) filter (where not private.checks_itself(q.answer_type)) as hand_numbers
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join lateral jsonb_array_elements(sc.item_results) r(value) on (r.value ->> 'question_id')::uuid = i.question_id
       where i.attempt_id = at.id
    ) p
   where at.id = p_attempt_id and not at.practice
     and private.attempt_to_grade(at.id) and private.results_out(at.id);
$$;
revoke all on function private.score_so_far(uuid) from public, anon, authenticated;

-- The final score in its two parts, once every answer has its points. Null when
-- it has only one, or the teacher set the score for the whole paper.
create function private.score_parts(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when p.scored > 0 and p.hand > 0 then jsonb_build_object(
           'earned', p.earned, 'possible', p.possible, 'hand', p.hand, 'hand_earned', p.hand_earned, 'hand_possible', p.hand_possible,
           'teacher', (select pr.display_name from public.profiles pr
                        where pr.id = private.main_teacher((select c.course_id from public.classes c where c.id = at.class_id)))) end
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral (
      select sum((r.value ->> 'points')::numeric) filter (where private.checks_itself(q.answer_type)) as earned,
             sum(i.points) filter (where private.checks_itself(q.answer_type)) as possible,
             count(*) filter (where private.checks_itself(q.answer_type)) as scored,
             count(*) filter (where not private.checks_itself(q.answer_type)) as hand,
             sum((r.value ->> 'points')::numeric) filter (where not private.checks_itself(q.answer_type)) as hand_earned,
             sum(i.points) filter (where not private.checks_itself(q.answer_type)) as hand_possible
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join lateral jsonb_array_elements(sc.item_results) r(value) on (r.value ->> 'question_id')::uuid = i.question_id
       where i.attempt_id = at.id
    ) p
   where at.id = p_attempt_id and not at.practice and sc.to_grade = 0
     and (select o.score_percent from public.assessment_score_overrides o where o.attempt_id = at.id order by o.id desc limit 1) is null;
$$;
revoke all on function private.score_parts(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. With the result, and on the Grades page
-- ---------------------------------------------------------------------------

-- Another attempt that's still being graded comes with the one that counts,
-- when either could be the score (the highest, or the average).
create function private.other_scores_so_far(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(x.so_far order by o.attempt_number desc), '[]'::jsonb)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id and aa.attempt_counts <> 'latest'
    join public.assessment_attempts o on o.assignment_id = at.assignment_id and o.student_id = at.student_id
                                     and o.id <> at.id and o.status <> 'in_progress' and not o.practice
    cross join lateral (select private.score_so_far(o.id) as so_far offset 0) x
   where at.id = p_attempt_id and not at.practice and x.so_far is not null;
$$;
revoke all on function private.other_scores_so_far(uuid) from public, anon, authenticated;

-- When the average counts, the student's finished attempts, newest first, as the
-- result itself gives them: what the average is made of. While the latest one is
-- still being graded there's no average yet, and nothing in the class grade.
create function private.finished_attempt_scores(p_attempt_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'attempt_number', o.attempt_number, 'points_earned', sc.points_earned, 'points_possible', sc.points_possible,
           'score_percent', sc.score_percent, 'overridden', sc.overridden,
           'late_deduction', (select g.late_deduction from private.test_attempt_graded(o.id) g)) order by o.attempt_number desc), '[]'::jsonb)
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id and aa.attempt_counts = 'average'
    join public.assessment_attempts o on o.assignment_id = at.assignment_id and o.student_id = at.student_id
                                     and o.status <> 'in_progress' and not o.practice
    cross join lateral private.test_attempt_score(o.id) sc
   where at.id = p_attempt_id and not at.practice and private.results_released(o.id);
$$;
revoke all on function private.finished_attempt_scores(uuid) from public, anon, authenticated;

select pg_temp.change('public.get_assessment_result',
  $old$'being_graded', private.attempt_to_grade(v_at.id), 'results_release'$old$,
  $new$'being_graded', private.attempt_to_grade(v_at.id),
                              'so_far', private.score_so_far(v_at.id), 'others_so_far', private.other_scores_so_far(v_at.id),
                              'finished', private.finished_attempt_scores(v_at.id), 'results_release'$new$);
select pg_temp.change('public.get_assessment_result',
  $old$    'overridden', v_eff.overridden,
$old$,
  $new$    'overridden', v_eff.overridden,
    -- Percent off for being late, for the score they see; a practice retake loses nothing.
    'late_deduction', case when v_at.practice then 0 else (select g.late_deduction from private.test_attempt_graded(v_at.id) g) end,
    'parts', private.score_parts(v_at.id), 'others_so_far', private.other_scores_so_far(v_at.id),
    'finished', private.finished_attempt_scores(v_at.id), 'attempt_counts', v_aa.attempt_counts,
$new$);

-- The item keeps everything a hidden score has: no points, no percent, not in the grade.
select pg_temp.change('public.my_class_grade',
  $old$                                   else 'score_pending' end) end order by n), '[]'::jsonb)$old$,
  $new$                                   else 'score_pending' end)
                    || case when i ->> 'kind' = 'test' and i ->> 'status' <> 'excused'
                            then jsonb_build_object('so_far', private.score_so_far(private.test_counted_attempt((i ->> 'item_id')::uuid, v_uid)))
                            else '{}'::jsonb end end order by n), '[]'::jsonb)$new$);

-- ---------------------------------------------------------------------------
-- 4. News
-- ---------------------------------------------------------------------------

-- `part`: 'so_far' when the rest is still being graded; 'final' when the
-- grading being finished is what made it ready; null for any other score. Not
-- said when they saw the score so far the moment they submitted. 'now' when it
-- isn't final, because another attempt that could change it is still being
-- graded: `waiting_attempt` is that one, and `from_attempt` the one the score is
-- from (null for an average). An average is news again when any of its attempts
-- is graded, because the score changed.
create function public.my_score_news()
returns table (kind text, assignment_id uuid, title text, test_kind text, course_id uuid, course_name text, teacher text, at timestamptz, has_note boolean, part text, from_attempt integer, waiting_attempt integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  return query
  select x.* from (
    select m.kind, m.assignment_id, m.title, m.test_kind, m.course_id, m.course_name, m.teacher, greatest(m.at, w.last_graded) as at, m.has_note,
           case when w.waiting is not null then 'now'
                when exists (select 1 from public.assessment_answer_grades g
                              where g.attempt_id = w.counted and g.points is not null and g.graded_at = m.at)
                  or w.last_graded >= m.at
                then 'final' end as part,
           case when w.attempt_counts = 'highest' and w.waiting is not null then w.from_number end, w.waiting
      from public.my_scores() m
      left join lateral (
        select k.id as counted, aa.attempt_counts, k.attempt_number as from_number,
               (select max(o.attempt_number) from public.assessment_attempts o
                 where aa.attempt_counts <> 'latest' and o.assignment_id = aa.id and o.student_id = v_uid and o.id <> k.id
                   and o.status <> 'in_progress' and not o.practice and private.attempt_to_grade(o.id)) as waiting,
               (select max(g.graded_at) from public.assessment_attempts o
                  join public.assessment_answer_grades g on g.attempt_id = o.id and g.points is not null
                 where aa.attempt_counts = 'average' and o.assignment_id = aa.id and o.student_id = v_uid
                   and o.status <> 'in_progress' and not o.practice) as last_graded
          from public.assessment_assignments aa
          join public.assessment_attempts k on k.id = private.test_counted_attempt(aa.id, v_uid)
         where m.kind = 'test' and aa.id = m.assignment_id) w on true
    union all
    select 'test', aa.id, t.title, t.kind::text, co.id, co.name, tp.display_name, w.at, false, 'so_far', null::integer, null::integer
      from public.class_enrollments ce
      join public.classes c on c.id = ce.class_id and c.archived_at is null
      join public.courses co on co.id = c.course_id
      join public.profiles tp on tp.id = private.main_teacher(c.course_id)
      join public.assessment_assignments aa on aa.class_id = c.id and aa.archived_at is null
      join public.assessments t on t.id = aa.assessment_id and t.archived_at is null and t.status = 'published'
      -- Their latest attempt, the one they're waiting on.
      join lateral (
        select o.id, o.submitted_at from public.assessment_attempts o
         where o.assignment_id = aa.id and o.student_id = v_uid and o.status <> 'in_progress' and not o.practice
         order by o.attempt_number desc limit 1) at on true
      cross join lateral (
        select greatest(at.submitted_at, least(
                 aa.results_released_at,
                 case when aa.results_release = 'on_submit' then at.submitted_at end,
                 case when aa.results_release = 'after_close'
                      then greatest(private.test_results_close(aa.id), private.test_student_results_close(aa.id, v_uid)) end)) as at offset 0) w
     where ce.student_id = v_uid and ce.status = 'active' and private.is_given(aa.id, v_uid)
       and private.attempt_to_grade(at.id)
       and not private.is_excused('test', aa.id, v_uid)
       and w.at > at.submitted_at and w.at > now() - interval '14 days' and w.at <= now()
       and private.score_so_far(at.id) is not null
  ) x
  order by x.at desc, x.assignment_id
  limit 50;
end;
$$;
revoke all on function public.my_score_news() from public, anon;
grant execute on function public.my_score_news() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. For the teacher: who is waiting, and the points so far
-- ---------------------------------------------------------------------------

-- One row for each student whose counted attempt still has answers to grade.
-- `waiting`: answers without points yet, and what they're worth. `shown`: the
-- student sees the score so far now. `in_class`: false for the Test student,
-- someone removed or excused, who are in no count.
create function public.test_scores_so_far(p_assessment_id uuid)
returns table (assignment_id uuid, student_id uuid, earned numeric, possible numeric, scored integer, waiting integer, waiting_points numeric, shown boolean, in_class boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid uuid := private.act_teacher('see', jsonb_build_array(p_assessment_id));
begin
  if not exists (select 1 from public.assessments t where t.id = p_assessment_id and t.teacher_id = v_uid) then
    perform private.deny();
  end if;
  return query
  select aa.id, at.student_id, p.earned, p.possible, p.scored, p.waiting, p.waiting_points,
         p.scored > 0 and private.results_out(at.id),
         not private.is_test_student(at.student_id) and private.is_given(aa.id, at.student_id)
           and not private.is_excused('test', aa.id, at.student_id)
           and exists (select 1 from public.class_enrollments e where e.class_id = aa.class_id and e.student_id = at.student_id and e.status = 'active')
    from public.assessment_assignments aa
    join public.assessment_attempts at on at.assignment_id = aa.id and at.status <> 'in_progress' and not at.practice
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id and sc.to_grade > 0
    cross join lateral (
      select coalesce(sum((r.value ->> 'points')::numeric) filter (where private.checks_itself(q.answer_type)), 0) as earned,
             coalesce(sum(i.points) filter (where private.checks_itself(q.answer_type)), 0) as possible,
             (count(*) filter (where private.checks_itself(q.answer_type)))::int as scored,
             (count(*) filter (where r.value ? 'waiting'))::int as waiting,
             coalesce(sum(i.points) filter (where r.value ? 'waiting'), 0) as waiting_points
        from public.assessment_attempt_items i
        join public.questions q on q.id = i.question_id
        join lateral jsonb_array_elements(sc.item_results) r(value) on (r.value ->> 'question_id')::uuid = i.question_id
       where i.attempt_id = at.id
    ) p
   where aa.assessment_id = p_assessment_id and private.attempt_to_grade(at.id)
     -- Someone who helps with only some periods reads only those.
     and (aa.teacher_id = (select auth.uid()) and not coalesce(aa.class_id = any ((select private.given_away_class_ids())::uuid[]), false)
          or aa.class_id = any ((select private.shared_class_ids())::uuid[]))
     and private.test_counted_attempt(aa.id, at.student_id) = at.id;
end;
$$;
revoke all on function public.test_scores_so_far(uuid) from public, anon;
grant execute on function public.test_scores_so_far(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. For the start page
-- ---------------------------------------------------------------------------

-- 'none', 'some' or 'all' of its questions are ones a teacher grades. Nothing
-- about which, or what they ask. A random block counts as scoring itself.
create function public.my_test_hand_graded(p_assignment_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_role('student');
begin
  if not exists (select 1 from public.assessment_assignments aa
                   join public.class_enrollments e on e.class_id = aa.class_id and e.student_id = v_uid and e.status = 'active'
                  where aa.id = p_assignment_id and private.is_given(aa.id, v_uid)) then
    perform private.deny();
  end if;
  return (
    select case when count(*) filter (where not private.checks_itself(q.answer_type)) = 0 then 'none'
                when count(*) filter (where not private.checks_itself(q.answer_type)) = count(*) then 'all'
                else 'some' end
      from public.assessment_assignments aa
      join public.assessment_items i on i.assessment_id = aa.assessment_id
      left join public.questions q on q.id = i.question_id
     where aa.id = p_assignment_id);
end;
$$;
revoke all on function public.my_test_hand_graded(uuid) from public, anon;
grant execute on function public.my_test_hand_graded(uuid) to authenticated;

drop function pg_temp.change(text, text, text);
