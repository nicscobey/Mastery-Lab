-- =============================================================================
-- Mastery Lab — student_skill_status, fast for one student or one class
-- (docs/review/skill-status-speed.md)
--
-- The view's rows don't change: the same columns, types and values for
-- every caller (tested row for row against the old definition). What
-- changes is how it's worked out:
--
--   * Before: answers and proficiency were worked out for every student and
--     class, then full-joined, and each key column was coalesce(answers',
--     proficiency's). A filter such as "student_id = me" can't go through a
--     coalesce of a full join, so every query worked out the whole view
--     (every answer, each one checked against its read rule) and then threw
--     most of it away: 7–8 s for one student on the local data, near the
--     8 s statement timeout.
--   * Now: answers and proficiency are one list (union all), grouped once by
--     course, student and skill. A filter on those columns goes through the
--     grouping and the union into each table's scan, so only that student's
--     (or that class's) rows are read.
--   * Two indexes, so "this student's rows" is an index lookup:
--     question_responses (student_id) and objective_mastery (student_id).
--
-- Security: unchanged. The view stays security_invoker (each table's read
-- rules apply to the caller, as before), with the same grants.
--
-- Can go live before the code: the code doesn't change. Additive and safe
-- to undo: the old definition is in 20261210120000 (section 6).
-- =============================================================================

create index if not exists question_responses_student_idx
  on public.question_responses (student_id, objective_id);
create index if not exists objective_mastery_student_idx
  on public.objective_mastery (student_id, objective_id);

-- Per class, student and skill, across every period of the class:
-- "proficient" if proficient in any of their practice there, else
-- "developing" (they've answered at least one of its questions). No row =
-- not started. Last 10 = their 10 most recent answers on the skill in this
-- class. Reads existing rows only; runs as the signed-in user (RLS applies).
create or replace view public.student_skill_status
with (security_invoker = true) as
with answers as (
  select c.course_id, qr.student_id, qr.objective_id, qr.is_correct, qr.answered_at,
         row_number() over (partition by c.course_id, qr.student_id, qr.objective_id
                            order by qr.answered_at desc, qr.id desc) as recency
    from public.question_responses qr
    join public.assignments a on a.id = qr.assignment_id
    join public.classes c on c.id = a.class_id
), facts as (
  select x.course_id, x.student_id, x.objective_id,
         1 as answered, x.recency, x.is_correct, x.answered_at, false as proficient
    from answers x
  union all
  select c.course_id, om.student_id, om.objective_id,
         0, null::bigint, null::boolean, null::timestamptz, true
    from public.objective_mastery om
    join public.assignments a on a.id = om.assignment_id
    join public.classes c on c.id = a.class_id
   where om.is_mastered
)
select f.course_id,
       f.student_id,
       f.objective_id,
       case when bool_or(f.proficient) then 'proficient' else 'developing' end as status,
       sum(f.answered)::int as answers,
       (count(*) filter (where f.recency <= 10))::int as last10_answers,
       (count(*) filter (where f.recency <= 10 and f.is_correct))::int as last10_correct,
       max(f.answered_at) as last_answered_at
  from facts f
 group by f.course_id, f.student_id, f.objective_id;

revoke all on public.student_skill_status from anon, authenticated, service_role;
grant select on public.student_skill_status to authenticated;
