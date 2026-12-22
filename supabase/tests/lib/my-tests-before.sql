-- The functions and the my_tests view as they were before
-- 20270218120000_mastery_lab_faster_my_tests.sql, copied into the schema
-- before_change so faster-my-tests.test.mjs can check the new ones give exactly
-- the same answers. Test databases only (loaded by that test).
create schema if not exists before_change;
grant usage on schema before_change to authenticated;

CREATE OR REPLACE FUNCTION before_change.test_student_multiplier(p_assignment_id uuid, p_student_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(
    (select s.time_multiplier from public.assessment_student_settings s
      where s.assignment_id = p_assignment_id and s.student_id = p_student_id),
    (select sa.time_multiplier
       from public.assessment_assignments aa
       join public.classes c on c.id = aa.class_id
       join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = p_student_id
      where aa.id = p_assignment_id),
    1.00);
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz)
         + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                   before_change.test_student_multiplier(aa.id, p_student_id)))
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_student_due_at(p_assignment_id uuid, p_student_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case when s.closes_at is null and aa.due_at is not null then
           aa.due_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                       before_change.test_student_multiplier(aa.id, p_student_id)))
         end
    from public.assessment_assignments aa
    join public.assessments t on t.id = aa.assessment_id
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_student_opens_at(p_assignment_id uuid, p_student_id uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(s.opens_at, aa.opens_at)
    from public.assessment_assignments aa
    left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
   where aa.id = p_assignment_id;
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_attempt_graded(p_attempt_id uuid)
 RETURNS TABLE(score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when x.points > 0 then private.late_score(x.policy, s.score_percent, x.points) else s.score_percent end,
         case when x.points > 0
              then round(s.points_possible * private.late_score(x.policy, s.score_percent, x.points) / 100, 2)
              else s.points_earned end,
         s.points_possible,
         s.overridden,
         x.late,
         s.score_percent - case when x.points > 0 then private.late_score(x.policy, s.score_percent, x.points)
                                else s.score_percent end
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id
    cross join lateral private.test_attempt_score(at.id) s
    cross join lateral (select before_change.test_student_due_at(aa.id, at.student_id) as due) d
    cross join lateral (
      select (d.due is not null and at.status <> 'in_progress'
              and (at.started_at > d.due
                   or (at.status = 'submitted' and at.submitted_at > d.due
                       and (t.time_limit_minutes is null or at.submitted_at > at.deadline_at)))) as late
    ) l
    cross join lateral (
      select l.late,
             private.late_policy(c.course_id) as policy,
             case when l.late and aa.graded and not s.overridden
                       and not private.late_waived('assessment', aa.id, at.student_id)
                  then private.late_points(private.late_policy(c.course_id), d.due, at.submitted_at)
                  else 0 end as points
    ) x
   where at.id = p_attempt_id;
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_counted_attempt(p_assignment_id uuid, p_student_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select at.id
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    cross join lateral before_change.test_attempt_graded(at.id) s
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status <> 'in_progress' and not at.practice
     and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
   order by case when aa.attempt_counts = 'highest' then s.score_percent end desc nulls last, at.attempt_number desc
   limit 1;
$function$

;

CREATE OR REPLACE FUNCTION before_change.test_counted_score(p_assignment_id uuid, p_student_id uuid)
 RETURNS TABLE(counted_attempt_id uuid, score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric, attempts_counted integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with cnt as (
    select before_change.test_counted_attempt(p_assignment_id, p_student_id) as id
  ), every_one as (
    select round(avg(g.score_percent), 2) as sp, bool_or(g.overridden) as ov, bool_or(g.late) as lt,
           round(avg(g.late_deduction), 2) as ld, count(*)::int as n
      from public.assessment_attempts at
      cross join lateral before_change.test_attempt_graded(at.id) g
     where at.assignment_id = p_assignment_id and at.student_id = p_student_id
       and at.status <> 'in_progress' and not at.practice
  )
  select cnt.id,
         case when aa.attempt_counts = 'average' then e.sp else g.score_percent end,
         case when aa.attempt_counts = 'average' then round(g.points_possible * e.sp / 100, 2) else g.points_earned end,
         g.points_possible,
         case when aa.attempt_counts = 'average' then e.ov else g.overridden end,
         case when aa.attempt_counts = 'average' then e.lt else g.late end,
         case when aa.attempt_counts = 'average' then e.ld else g.late_deduction end,
         e.n
    from cnt
    join public.assessment_assignments aa on aa.id = p_assignment_id
    cross join every_one e
    cross join lateral before_change.test_attempt_graded(cnt.id) g
   where cnt.id is not null;
$function$

;

-- The view's own text before the change (it calls today's private functions, so
-- comparing it with public.my_tests checks the view's rewrite on its own).
create view before_change.my_tests with (security_invoker = true) as
 WITH mine AS (
          SELECT aa.id AS assessment_assignment_id,
             aa.class_id,
             c.course_id,
             act.id AS activity_id,
             act.unit_id,
             act."position" AS activity_position,
             aa.assessment_id,
             t.title,
             t.kind,
             t.time_limit_minutes,
             t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, private.my_test_multiplier(aa.id)) AS my_time_limit_minutes,
             aa.graded,
             aa.opens_at,
             aa.closes_at,
             private.my_test_close_at(aa.id) AS my_close_at,
             aa.reference_sheet_ids,
             aa.results_release,
             aa.attempt_counts AS period_attempt_counts,
             private.my_test_opens_at(aa.id) AS my_opens_at,
             aa.attempt_wait,
             private.test_attempts_allowed(aa.id, ( SELECT auth.uid() AS uid)) AS my_attempts_allowed,
             private.test_attempts_used(aa.id, ( SELECT auth.uid() AS uid)) AS my_attempts_used
            FROM public.assessment_assignments aa
              JOIN public.assessments t ON t.id = aa.assessment_id
              JOIN public.activities act ON act.assessment_id = aa.assessment_id
              JOIN public.classes c ON c.id = aa.class_id
              JOIN public.class_enrollments ce ON ce.class_id = aa.class_id AND ce.student_id = (( SELECT auth.uid() AS uid)) AND ce.status = 'active'::public.enrollment_status
           WHERE aa.archived_at IS NULL AND t.archived_at IS NULL AND c.archived_at IS NULL
         )
  SELECT mine.assessment_assignment_id,
     mine.class_id,
     mine.course_id,
     mine.activity_id,
     mine.unit_id,
     mine.activity_position,
     mine.assessment_id,
     mine.title,
     mine.kind,
     mine.time_limit_minutes,
     mine.my_time_limit_minutes,
     mine.graded,
     mine.opens_at,
     mine.closes_at,
     NULLIF(mine.my_close_at, 'infinity'::timestamp with time zone) AS my_close_at,
     mine.reference_sheet_ids,
     mine.results_release,
     att.attempt_id,
     att.submitted_at,
         CASE
             WHEN att.status = 'in_progress'::text THEN 'in_progress'::text
             WHEN att.status IS NOT NULL THEN 'submitted'::text
             WHEN now() < mine.my_opens_at THEN 'upcoming'::text
             WHEN now() < mine.my_close_at THEN 'open'::text
             ELSE 'closed'::text
         END AS status,
     COALESCE(private.results_released(cnt.id), false) AS released,
         CASE
             WHEN private.results_released(cnt.id) THEN sc.points_earned::numeric(7,2)
             ELSE NULL::numeric
         END AS points_earned,
         CASE
             WHEN private.results_released(cnt.id) THEN sc.points_possible::numeric(7,2)
             ELSE NULL::numeric
         END AS points_possible,
         CASE
             WHEN private.results_released(cnt.id) THEN sc.score_percent::numeric(5,2)
             ELSE NULL::numeric
         END AS score_percent,
     private.test_question_count(mine.assessment_id) AS question_count,
     mine.my_attempts_used AS attempts_used,
     mine.my_attempts_allowed AS attempts_allowed,
     att.status IS NOT NULL AND att.status <> 'in_progress'::text AND (mine.my_attempts_allowed IS NULL OR mine.my_attempts_used < mine.my_attempts_allowed) AND now() >= mine.my_opens_at AND now() < mine.my_close_at AS another_attempt,
     mine.period_attempt_counts AS attempt_counts,
         CASE
             WHEN private.results_released(cnt.id) THEN cnt.id
             ELSE NULL::uuid
         END AS counted_attempt_id,
         CASE
             WHEN private.results_released(cnt.id) THEN COALESCE(sc.late, false)
             ELSE NULL::boolean
         END AS late,
         CASE
             WHEN private.results_released(cnt.id) THEN COALESCE(sc.late_deduction, 0::numeric)
             ELSE NULL::numeric
         END AS late_deduction,
         CASE
             WHEN att.status IS NOT NULL AND att.status <> 'in_progress'::text AND (mine.my_attempts_allowed IS NULL OR mine.my_attempts_used < mine.my_attempts_allowed) THEN private.test_next_attempt_at(mine.assessment_assignment_id, ( SELECT auth.uid() AS uid))
             ELSE NULL::timestamp with time zone
         END AS next_attempt_at,
     mine.my_attempts_used > 0 AND COALESCE(att.status, ''::text) <> 'in_progress'::text AND (mine.my_attempts_allowed IS NOT NULL AND mine.my_attempts_used >= mine.my_attempts_allowed OR now() >= mine.my_close_at) AND private.test_practice_open(mine.assessment_assignment_id) AS practice_retake,
     COALESCE(att.practice, false) AS practice,
     mine.attempt_wait
    FROM mine
      LEFT JOIN LATERAL ( SELECT at.id AS attempt_id,
             at.status,
             at.submitted_at,
             at.attempt_number,
             at.practice
            FROM public.assessment_attempts at
           WHERE at.assignment_id = mine.assessment_assignment_id AND at.student_id = (( SELECT auth.uid() AS uid))
           ORDER BY at.attempt_number DESC
          LIMIT 1) att ON true
      LEFT JOIN LATERAL private.test_counted_score(mine.assessment_assignment_id, ( SELECT auth.uid() AS uid)) sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) ON true
      LEFT JOIN LATERAL ( SELECT sc.counted_attempt_id AS id) cnt ON true;

grant execute on all functions in schema before_change to authenticated;
grant select on before_change.my_tests to authenticated;
