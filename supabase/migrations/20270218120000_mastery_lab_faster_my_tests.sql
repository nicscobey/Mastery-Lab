-- Faster my_tests (a student's list of assessments). Branch faster-my-tests;
-- docs/review/faster-my-tests.md.
--
-- Nothing a student or teacher sees changes: every function keeps its name,
-- arguments, result and rules, and the view keeps its columns. Only how often
-- the same thing is worked out changes:
--
-- 1. Small helper functions written in plain SQL are planned again on every
--    call when another function calls them (PostgreSQL 17), and my_tests calls
--    them thousands of times. The same queries in PL/pgSQL keep their plan for
--    the whole connection. "limit 1" keeps the old "first row" result (each
--    lookup is by a unique key, so there is only ever one row anyway).
-- 2. Where one value was used in several places, PostgreSQL copied the
--    function call into each place (a student's due time was looked up 12
--    times to score one attempt). "offset 0" makes it work the value out once.
--
-- Stored scores, grades and attempts are only read, never changed.

-- 1. A student's own time multiplier, close, due and open times.
create or replace function private.test_student_multiplier(p_assignment_id uuid, p_student_id uuid)
 returns numeric language plpgsql stable set search_path to ''
as $function$
begin
  return (select coalesce(
    (select s.time_multiplier from public.assessment_student_settings s
      where s.assignment_id = p_assignment_id and s.student_id = p_student_id),
    (select sa.time_multiplier
       from public.assessment_assignments aa
       join public.classes c on c.id = aa.class_id
       join public.student_accommodations sa on sa.course_id = c.course_id and sa.student_id = p_student_id
      where aa.id = p_assignment_id),
    1.00));
end;
$function$;

create or replace function private.test_student_close_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamptz language plpgsql stable set search_path to ''
as $function$
begin
  return (select coalesce(s.closes_at, aa.closes_at, 'infinity'::timestamptz)
                 + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                           private.test_student_multiplier(aa.id, p_student_id)))
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
           where aa.id = p_assignment_id
           limit 1);
end;
$function$;

create or replace function private.test_student_due_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamptz language plpgsql stable set search_path to ''
as $function$
begin
  return (select case when s.closes_at is null and aa.due_at is not null then
                   aa.due_at + make_interval(mins => private.test_extra_minutes(t.time_limit_minutes,
                                               private.test_student_multiplier(aa.id, p_student_id)))
                 end
            from public.assessment_assignments aa
            join public.assessments t on t.id = aa.assessment_id
            left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
           where aa.id = p_assignment_id
           limit 1);
end;
$function$;

create or replace function private.test_student_opens_at(p_assignment_id uuid, p_student_id uuid)
 returns timestamptz language plpgsql stable set search_path to ''
as $function$
begin
  return (select coalesce(s.opens_at, aa.opens_at)
            from public.assessment_assignments aa
            left join public.assessment_student_settings s on s.assignment_id = aa.id and s.student_id = p_student_id
           where aa.id = p_assignment_id
           limit 1);
end;
$function$;

-- 2. One attempt's score with any late deduction: each part worked out once.
create or replace function private.test_attempt_graded(p_attempt_id uuid)
 returns table(score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric)
 language plpgsql stable security definer set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  -- Each value is worked out once ("offset 0" keeps PostgreSQL from copying
  -- the expression into every place that uses it).
  select case when x.points > 0 then x.adjusted else s.score_percent end,
         case when x.points > 0 then round(s.points_possible * x.adjusted / 100, 2) else s.points_earned end,
         s.points_possible,
         s.overridden,
         l.late,
         s.score_percent - case when x.points > 0 then x.adjusted else s.score_percent end
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    join public.assessments t on t.id = aa.assessment_id
    join public.classes c on c.id = aa.class_id
    cross join lateral private.test_attempt_score(at.id) s
    cross join lateral (select private.test_student_due_at(aa.id, at.student_id) as due offset 0) d
    cross join lateral (
      select (d.due is not null and at.status <> 'in_progress'
              and (at.started_at > d.due
                   or (at.status = 'submitted' and at.submitted_at > d.due
                       and (t.time_limit_minutes is null or at.submitted_at > at.deadline_at)))) as late
      offset 0
    ) l
    cross join lateral (select private.late_policy(c.course_id) as policy offset 0) p
    cross join lateral (
      select case when l.late and aa.graded and not s.overridden
                       and not private.late_waived('assessment', aa.id, at.student_id)
                  then private.late_points(p.policy, d.due, at.submitted_at)
                  else 0 end as points
      offset 0
    ) pts
    cross join lateral (
      select pts.points, case when pts.points > 0 then private.late_score(p.policy, s.score_percent, pts.points) end as adjusted
      offset 0
    ) x
   where at.id = p_attempt_id;
end;
$function$;

-- 3. Which attempt counts, and the score that counts (unchanged queries).
create or replace function private.test_counted_attempt(p_assignment_id uuid, p_student_id uuid)
 returns uuid language plpgsql stable security definer set search_path to ''
as $function$
begin
  return (
  select at.id
    from public.assessment_attempts at
    join public.assessment_assignments aa on aa.id = at.assignment_id
    cross join lateral private.test_attempt_graded(at.id) s
   where at.assignment_id = p_assignment_id and at.student_id = p_student_id and at.status <> 'in_progress' and not at.practice
     and (p_student_id = (select auth.uid()) or aa.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
   order by case when aa.attempt_counts = 'highest' then s.score_percent end desc nulls last, at.attempt_number desc
   limit 1);
end;
$function$;

create or replace function private.test_counted_score(p_assignment_id uuid, p_student_id uuid)
 returns table(counted_attempt_id uuid, score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean, late boolean, late_deduction numeric, attempts_counted integer)
 language plpgsql stable set search_path to ''
as $function$
#variable_conflict use_column
begin
  return query
  with cnt as (
    select private.test_counted_attempt(p_assignment_id, p_student_id) as id
  ), every_one as (
    select round(avg(g.score_percent), 2) as sp, bool_or(g.overridden) as ov, bool_or(g.late) as lt,
           round(avg(g.late_deduction), 2) as ld, count(*)::int as n
      from public.assessment_attempts at
      cross join lateral private.test_attempt_graded(at.id) g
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
    cross join lateral private.test_attempt_graded(cnt.id) g
   where cnt.id is not null;
end;
$function$;

-- 4. my_tests: the student's own times, attempts and "results released" worked out once a row.
create or replace view public.my_tests with (security_invoker = true) as
 with mine as (
   select aa.id as assessment_assignment_id, aa.class_id, c.course_id, act.id as activity_id, act.unit_id,
          act."position" as activity_position, aa.assessment_id, t.title, t.kind, t.time_limit_minutes,
          t.time_limit_minutes + private.test_extra_minutes(t.time_limit_minutes, f.my_multiplier) as my_time_limit_minutes,
          aa.graded, aa.opens_at, aa.closes_at, f.my_close_at, aa.reference_sheet_ids, aa.results_release,
          aa.attempt_counts as period_attempt_counts, f.my_opens_at, aa.attempt_wait,
          f.my_attempts_allowed, f.my_attempts_used
     from public.assessment_assignments aa
     join public.assessments t on t.id = aa.assessment_id
     join public.activities act on act.assessment_id = aa.assessment_id
     join public.classes c on c.id = aa.class_id
     join public.class_enrollments ce on ce.class_id = aa.class_id and ce.student_id = (select auth.uid()) and ce.status = 'active'
     -- Worked out once per row ("offset 0"), not again in every column that uses it.
     cross join lateral (
       select private.my_test_multiplier(aa.id) as my_multiplier,
              private.my_test_close_at(aa.id) as my_close_at,
              private.my_test_opens_at(aa.id) as my_opens_at,
              private.test_attempts_allowed(aa.id, (select auth.uid())) as my_attempts_allowed,
              private.test_attempts_used(aa.id, (select auth.uid())) as my_attempts_used
       offset 0
     ) f
    where aa.archived_at is null and t.archived_at is null and c.archived_at is null
 )
 select mine.assessment_assignment_id, mine.class_id, mine.course_id, mine.activity_id, mine.unit_id, mine.activity_position,
        mine.assessment_id, mine.title, mine.kind, mine.time_limit_minutes, mine.my_time_limit_minutes, mine.graded,
        mine.opens_at, mine.closes_at,
        nullif(mine.my_close_at, 'infinity'::timestamptz) as my_close_at,
        mine.reference_sheet_ids, mine.results_release,
        att.attempt_id, att.submitted_at,
        case when att.status = 'in_progress' then 'in_progress'
             when att.status is not null then 'submitted'
             when now() < mine.my_opens_at then 'upcoming'
             when now() < mine.my_close_at then 'open'
             else 'closed' end as status,
        coalesce(rel.released, false) as released,
        case when rel.released then sc.points_earned::numeric(7,2) else null::numeric end as points_earned,
        case when rel.released then sc.points_possible::numeric(7,2) else null::numeric end as points_possible,
        case when rel.released then sc.score_percent::numeric(5,2) else null::numeric end as score_percent,
        private.test_question_count(mine.assessment_id) as question_count,
        mine.my_attempts_used as attempts_used,
        mine.my_attempts_allowed as attempts_allowed,
        att.status is not null and att.status <> 'in_progress'
          and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
          and now() >= mine.my_opens_at and now() < mine.my_close_at as another_attempt,
        mine.period_attempt_counts as attempt_counts,
        case when rel.released then cnt.id else null::uuid end as counted_attempt_id,
        case when rel.released then coalesce(sc.late, false) else null::boolean end as late,
        case when rel.released then coalesce(sc.late_deduction, 0::numeric) else null::numeric end as late_deduction,
        case when att.status is not null and att.status <> 'in_progress'
                  and (mine.my_attempts_allowed is null or mine.my_attempts_used < mine.my_attempts_allowed)
             then private.test_next_attempt_at(mine.assessment_assignment_id, (select auth.uid()))
             else null::timestamptz end as next_attempt_at,
        mine.my_attempts_used > 0 and coalesce(att.status, '') <> 'in_progress'
          and (mine.my_attempts_allowed is not null and mine.my_attempts_used >= mine.my_attempts_allowed or now() >= mine.my_close_at)
          and private.test_practice_open(mine.assessment_assignment_id) as practice_retake,
        coalesce(att.practice, false) as practice,
        mine.attempt_wait
   from mine
   left join lateral (
     select at.id as attempt_id, at.status, at.submitted_at, at.attempt_number, at.practice
       from public.assessment_attempts at
      where at.assignment_id = mine.assessment_assignment_id and at.student_id = (select auth.uid())
      order by at.attempt_number desc
      limit 1
   ) att on true
   left join lateral private.test_counted_score(mine.assessment_assignment_id, (select auth.uid()))
          sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) on true
   left join lateral (select sc.counted_attempt_id as id) cnt on true
   left join lateral (select private.results_released(cnt.id) as released offset 0) rel on true;
