-- Two views that stay quick in a big class with many quizzes. Same names,
-- columns, rows and access as before: only how they're worked out changes.
--
--   student_missing_work   worked out the score of every quiz for every student,
--                          twice, to find the few that are missing or paused.
--                          Now it looks first at whether there's an attempt, and
--                          only once: a missing quiz has none, a paused one has
--                          one that's paused.
--   assessment_item_stats  counted every quiz the teacher ever gave to show one.
--                          Now the one asked for is picked out first.
--
-- Both run as the person asking (security_invoker), so row security decides
-- what they see, as before. Replacing a view keeps its grants.
--
-- Undo (this file alone): supabase/tests/lib/missing-and-results-before.sql.

create or replace view public.student_missing_work with (security_invoker = true) as
select w.* from (
  select g.assignment_id, g.class_id, g.course_id, g.teacher_id, g.student_id, g.review_id, g.effective_due_at,
         'practice'::text as kind, null::uuid as lab_assignment_id, g.activity_id,
         (g.status = 'late') as late, null::uuid as assessment_assignment_id, false as paused,
         null::uuid as hand_in_assignment_id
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
         (l.status = 'late'), null::uuid, false, null::uuid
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
         'test'::text, null::uuid, x.activity_id, false, x.assessment_assignment_id, (x.status = 'in_progress'), null::uuid
  from public.test_gradebook_cells x
  where (x.attempt_id is null or x.paused_at is not null) -- before any score is worked out
    and x.live
    and x.enrollment_status = 'active'
    and case x.status
          when 'missing' then not exists (
            select 1 from public.attention_dismissals d
            where d.kind = 'missing' and d.teacher_id = x.teacher_id and d.student_id = x.student_id
              and d.assessment_assignment_id = x.assessment_assignment_id
              and d.dismissed_at > x.effective_close_at)
          when 'in_progress' then now() >= x.effective_close_at
          else false
        end
  union all
  select null::uuid, h.class_id, h.course_id, h.teacher_id, h.student_id, null::uuid, h.effective_due_at,
         'handin'::text, null::uuid, h.activity_id, (h.status = 'late'), null::uuid, false, h.hand_in_assignment_id
  from public.hand_in_cells h
  where h.status in ('missing', 'late')
    and h.live
    and h.enrollment_status = 'active'
    and not exists (
      select 1 from public.attention_dismissals d
      where d.kind = 'missing' and d.teacher_id = h.teacher_id and d.student_id = h.student_id
        and d.hand_in_assignment_id = h.hand_in_assignment_id
        and d.dismissed_at > case when h.status = 'late'
                                  then greatest(h.effective_due_at, h.handed_in_at)
                                  else h.effective_due_at end)
) w
where exists (select 1 from public.courses co where co.id = w.course_id and co.closed_at is null and co.school_year = private.current_school_year());

create or replace view public.assessment_item_stats with (security_invoker = true) as
-- Not kept as a whole: each use below reads only the assessment asked for.
with results as not materialized (
  select at.assignment_id, at.teacher_id, i.question_id, q.objective_id,
         (r.value->>'choice_id')::uuid as choice_id, (r.value->>'correct')::boolean as correct,
         r.value->>'typed' as typed, r.value->>'value' as typed_value,
         r.value->'choice_ids' as choice_ids,
         r.value->'blanks' as blanks,
         coalesce(r.value->'answered' = 'true'::jsonb, false) as given
    from public.assessment_attempts at
    join public.assessment_attempt_scores sc on sc.attempt_id = at.id
    cross join lateral jsonb_array_elements(sc.item_results) r(value)
    join public.assessment_attempt_items i
      on i.attempt_id = at.id and i.question_id = (r.value->>'question_id')::uuid
    join public.questions q on q.id = i.question_id
   where private.is_given(at.assignment_id, at.student_id)
     and (at.teacher_id = (select auth.uid()) or at.class_id = any ((select private.shared_class_ids())::uuid[]))
     -- Right and wrong only: what a teacher grades has points, not a right answer.
     and q.answer_type not in ('written', 'paper')
), wrong_choices as (
  select assignment_id, question_id, choice_id, count(*) as n,
         row_number() over (partition by assignment_id, question_id order by count(*) desc, choice_id) as place
    from results
   where choice_id is not null and not correct
   group by assignment_id, question_id, choice_id
), wrong_values as (
  select assignment_id, question_id, typed_value, count(*) as n,
         row_number() over (partition by assignment_id, question_id order by count(*) desc, typed_value) as place
    from results
   where typed_value is not null and not correct
   group by assignment_id, question_id, typed_value
)
select r.assignment_id as assessment_assignment_id, r.teacher_id, r.question_id, r.objective_id,
       count(*)::int as on_paper,
       (count(r.choice_id) + count(r.typed) + count(nullif(r.choice_ids, 'null'::jsonb)) + count(nullif(r.blanks, 'null'::jsonb))
        + count(*) filter (where r.given))::int as answered,
       count(*) filter (where r.correct)::int as right_count,
       round(100.0 * count(*) filter (where r.correct) / count(*), 1) as share_right,
       w.choice_id as top_wrong_choice_id,
       coalesce(w.n, 0)::int as top_wrong_count,
       v.typed_value as top_wrong_value,
       coalesce(v.n, 0)::int as top_wrong_value_count
  from results r
  left join wrong_choices w on w.assignment_id = r.assignment_id and w.question_id = r.question_id and w.place = 1
  left join wrong_values v on v.assignment_id = r.assignment_id and v.question_id = r.question_id and v.place = 1
 group by r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n, v.typed_value, v.n;
