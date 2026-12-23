-- What 20270305120000_mastery_lab_faster_big_grades.sql replaced, as it was
-- before, copied into the schema before_change (made by my-tests-before.sql,
-- which also holds the older test_* functions these use), so
-- faster-my-tests.test.mjs can check the new ones give exactly the same
-- answers. Test databases only (loaded by that test).

CREATE OR REPLACE FUNCTION before_change.test_attempt_score(p_attempt_id uuid) RETURNS TABLE(score_percent numeric, points_earned numeric, points_possible numeric, overridden boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  return query
  select coalesce(o.score_percent, sc.score_percent),
         case when o.score_percent is null then sc.points_earned
              else round(sc.points_possible * o.score_percent / 100, 2) end,
         sc.points_possible,
         o.score_percent is not null
    from public.assessment_attempt_scores sc
    join public.assessment_attempts at on at.id = sc.attempt_id
    left join lateral (
      select x.score_percent from public.assessment_score_overrides x
       where x.attempt_id = sc.attempt_id order by x.id desc limit 1
    ) o on true
   where sc.attempt_id = p_attempt_id
     and (at.student_id = (select auth.uid()) or at.teacher_id = (select auth.uid())
          or (select auth.uid()) is null);
end;
$$;

CREATE OR REPLACE FUNCTION before_change.late_policy(p_course_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return (
  select private.late_policy_effective(
           case when lp.pending is not null
                     and current_setting('mastery_lab.policy_preview', true) = p_course_id::text
                     and lp.teacher_id = (select auth.uid())
                then lp.pending
                when lp.applied_at is not null then private.late_policy_json(lp)
           end)
    from public.course_late_policy lp
   where lp.course_id = p_course_id
   limit 1);
end;
$$;

CREATE OR REPLACE FUNCTION before_change.late_waived(p_kind text, p_item_id uuid, p_student_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  return (
  select coalesce((
    select w.waived from public.late_waivers w
     where w.student_id = p_student_id
       and case p_kind when 'practice' then w.assignment_id
                       when 'lab' then w.lab_assignment_id
                       when 'assessment' then w.assessment_assignment_id
                       when 'video' then w.video_assignment_id
                       when 'handin' then w.hand_in_assignment_id end = p_item_id
       and (w.student_id = (select auth.uid()) or w.teacher_id = (select auth.uid()) or (select auth.uid()) is null)
     order by w.id desc
     limit 1), false));
end;
$$;

CREATE OR REPLACE FUNCTION before_change.test_attempts_used(p_assignment_id uuid, p_student_id uuid) RETURNS integer
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  return (select count(*)::int from public.assessment_attempts at
           where at.assignment_id = p_assignment_id and at.student_id = p_student_id and not at.practice);
end;
$$;

create or replace function before_change.test_results_close(p_assignment_id uuid)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
begin
  if exists (select 1 from public.assessment_attempts at
              where at.assignment_id = p_assignment_id and at.status = 'in_progress' and at.paused_at is not null
                and not at.practice
                and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
                and not exists (select 1 from public.assessment_student_settings s
                                 where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                   and s.closes_at is not null)) then
    return 'infinity'::timestamptz;
  end if;
  return (select greatest(
           coalesce(aa.closes_at, 'infinity'::timestamptz),
           (select max(before_change.test_student_close_at(aa.id, e.student_id))
              from public.class_enrollments e
             where e.class_id = aa.class_id and e.status = 'active'
               and not exists (select 1 from public.test_students ts where ts.student_id = e.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = aa.id and s.student_id = e.student_id and s.closes_at is not null)),
           (select max(at.deadline_at) from public.assessment_attempts at
             where at.assignment_id = aa.id and at.status = 'in_progress' and not at.practice
               and not exists (select 1 from public.test_students ts where ts.student_id = at.student_id)
               and not exists (select 1 from public.assessment_student_settings s
                                where s.assignment_id = at.assignment_id and s.student_id = at.student_id
                                  and s.closes_at is not null)))
    from public.assessment_assignments aa
   where aa.id = p_assignment_id);
end;
$$;

CREATE VIEW before_change.test_gradebook_cells WITH (security_invoker='true') AS
 WITH cells AS (
         SELECT aa.id AS assessment_assignment_id,
            aa.teacher_id,
            c.course_id,
            aa.class_id,
            act.id AS activity_id,
            aa.assessment_id,
            act.unit_id,
            act."position" AS activity_position,
            aa.graded,
            aa.opens_at,
            aa.closes_at,
            aa.attempt_counts,
            aa.grade_locks_at,
            ((aa.archived_at IS NULL) AND (t.archived_at IS NULL) AND (c.archived_at IS NULL)) AS live,
            ce.student_id,
            ce.status AS enrollment_status,
            before_change.test_student_close_at(aa.id, ce.student_id) AS effective_close_at,
            before_change.test_student_due_at(aa.id, ce.student_id) AS student_due_at,
                CASE
                    WHEN aa.graded THEN before_change.late_policy(c.course_id)
                    ELSE NULL::jsonb
                END AS policy,
            (aa.graded AND (ew.student_id IS NOT NULL)) AS is_excused
           FROM ((((((public.assessment_assignments aa
             JOIN public.assessments t ON ((t.id = aa.assessment_id)))
             JOIN public.activities act ON ((act.assessment_id = aa.assessment_id)))
             JOIN public.classes c ON ((c.id = aa.class_id)))
             JOIN public.courses co ON ((co.id = c.course_id)))
             JOIN public.class_enrollments ce ON ((ce.class_id = aa.class_id)))
             LEFT JOIN public.excused_work ew ON (((ew.activity_id = act.id) AND (ew.student_id = ce.student_id))))
          WHERE ((co.school_year = private.current_school_year()) AND (aa.teacher_id = ( SELECT auth.uid() AS uid)))
        ), worked AS (
         SELECT cells.assessment_assignment_id,
            cells.teacher_id,
            cells.course_id,
            cells.class_id,
            cells.activity_id,
            cells.assessment_id,
            cells.unit_id,
            cells.activity_position,
            cells.graded,
            cells.opens_at,
            cells.closes_at,
            cells.attempt_counts,
            cells.grade_locks_at,
            cells.live,
            cells.student_id,
            cells.enrollment_status,
            cells.effective_close_at,
            cells.student_due_at,
            cells.policy,
            cells.is_excused,
            att.attempt_id,
            att.attempt_status,
            att.started_at,
            att.submitted_at,
            att.deadline_at,
            before_change.test_attempts_used(cells.assessment_assignment_id, cells.student_id) AS attempts_used,
            att.paused_at,
            cnt.counted_attempt_id,
            (sc.points_earned)::numeric(7,2) AS points_earned,
            (sc.points_possible)::numeric(7,2) AS points_possible,
            (sc.score_percent)::numeric(5,2) AS score_percent,
            sc.overridden,
            sc.late AS counted_late,
            sc.late_deduction AS counted_deduction,
                CASE
                    WHEN (cells.policy IS NOT NULL) THEN LEAST(COALESCE(cells.student_due_at, cells.effective_close_at), cells.effective_close_at)
                    ELSE cells.effective_close_at
                END AS grade_from,
            ( SELECT (count(*))::integer AS count
                   FROM public.assessment_events ev
                  WHERE ((ev.attempt_id = COALESCE(cnt.counted_attempt_id, att.attempt_id)) AND (ev.kind = 'left'::text) AND (NOT (EXISTS ( SELECT 1
                           FROM public.assessment_events x
                          WHERE (x.excuses_event_id = ev.id)))))) AS departures
           FROM (((cells
             LEFT JOIN LATERAL ( SELECT at.id AS attempt_id,
                    at.status AS attempt_status,
                    at.started_at,
                    at.submitted_at,
                    at.deadline_at,
                    at.paused_at
                   FROM public.assessment_attempts at
                  WHERE ((at.assignment_id = cells.assessment_assignment_id) AND (at.student_id = cells.student_id) AND (NOT at.practice))
                  ORDER BY at.attempt_number DESC
                 LIMIT 1) att ON (true))
             LEFT JOIN LATERAL before_change.test_counted_score(cells.assessment_assignment_id, cells.student_id) sc(counted_attempt_id, score_percent, points_earned, points_possible, overridden, late, late_deduction, attempts_counted) ON (true))
             LEFT JOIN LATERAL ( SELECT sc.counted_attempt_id) cnt ON (true))
          WHERE (EXISTS ( SELECT 1
                   FROM public.class_enrollment_events ev
                  WHERE ((ev.class_id = cells.class_id) AND (ev.student_id = cells.student_id) AND (ev.event = ANY (ARRAY['joined'::public.enrollment_event, 'restored'::public.enrollment_event])) AND (ev.occurred_at <= cells.effective_close_at) AND (COALESCE(( SELECT rm.occurred_at
                           FROM public.class_enrollment_events rm
                          WHERE ((rm.class_id = ev.class_id) AND (rm.student_id = ev.student_id) AND (rm.event = 'removed'::public.enrollment_event) AND (rm.id > ev.id))
                          ORDER BY rm.id
                         LIMIT 1), 'infinity'::timestamp with time zone) >= cells.opens_at))))
        )
 SELECT assessment_assignment_id,
    teacher_id,
    course_id,
    class_id,
    activity_id,
    assessment_id,
    unit_id,
    activity_position,
    graded,
    opens_at,
    closes_at,
    NULLIF(effective_close_at, 'infinity'::timestamp with time zone) AS effective_close_at,
    live,
    student_id,
    enrollment_status,
    attempt_id,
    attempt_status,
    started_at,
    submitted_at,
    deadline_at,
    points_earned,
    points_possible,
    score_percent,
    COALESCE(departures, 0) AS departures,
    (now() >= effective_close_at) AS past_close,
        CASE
            WHEN is_excused THEN 'excused'::text
            WHEN (attempt_status = 'in_progress'::text) THEN 'in_progress'::text
            WHEN (counted_attempt_id IS NOT NULL) THEN 'submitted'::text
            WHEN (graded AND (now() >= grade_from) AND (attempt_status IS NULL)) THEN 'missing'::text
            ELSE 'not_started'::text
        END AS status,
        CASE
            WHEN (graded AND (NOT is_excused) AND (now() >= grade_from) AND (COALESCE(attempt_status, ''::text) <> 'in_progress'::text)) THEN COALESCE(score_percent, private.missing_grade(policy))
            ELSE NULL::numeric
        END AS grade_pct,
    COALESCE(attempts_used, 0) AS attempts_used,
    attempt_counts,
    counted_attempt_id,
    COALESCE(overridden, false) AS overridden,
    paused_at,
        CASE
            WHEN is_excused THEN (0)::numeric
            ELSE COALESCE(counted_deduction, (0)::numeric)
        END AS late_deduction,
        CASE
            WHEN (policy IS NOT NULL) THEN before_change.late_waived('assessment'::text, assessment_assignment_id, student_id)
            ELSE false
        END AS late_waived,
        CASE
            WHEN is_excused THEN 'none'::text
            WHEN (counted_attempt_id IS NOT NULL) THEN
            CASE
                WHEN COALESCE(counted_late, false) THEN 'late'::text
                ELSE 'none'::text
            END
            WHEN (graded AND (now() >= grade_from) AND (attempt_status IS NULL)) THEN 'missing'::text
            ELSE 'none'::text
        END AS late_policy_status,
    is_excused AS excused,
    ((grade_locks_at IS NOT NULL) AND (now() >= effective_close_at)) AS locked,
    (policy IS NOT NULL) AS policy_on,
    private.test_attempts_allowed(assessment_assignment_id, student_id) AS attempts_allowed
   FROM worked;

grant select on before_change.test_gradebook_cells to authenticated;
