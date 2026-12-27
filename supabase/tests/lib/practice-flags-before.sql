-- The two views as they were before 20271211120000_mastery_lab_faster_practice_flags.sql,
-- copied into the schema flags_before so faster-practice-flags.test.mjs can check
-- the new ones give exactly the same rows. Test databases only (loaded by that test).
create schema if not exists flags_before;
grant usage on schema flags_before to authenticated;

create or replace view flags_before.student_speed_flags with (security_invoker = true) as
 WITH timed AS (
         SELECT qr.id,
            qr.assignment_id,
            qr.student_id,
            qr.question_id,
            qr.response_ms,
            qr.answered_at
           FROM public.question_responses qr
          WHERE (qr.is_correct AND (qr.response_ms IS NOT NULL))
        ), rated AS (
         SELECT t.student_id,
            t.assignment_id,
            t.answered_at,
            (((t.response_ms)::numeric)::double precision / NULLIF(o.median_ms, (0)::double precision)) AS ratio,
            o.others
           FROM (timed t
             CROSS JOIN LATERAL ( SELECT percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ((x.response_ms)::double precision)) AS median_ms,
                    count(DISTINCT x.student_id) AS others
                   FROM timed x
                  WHERE ((x.question_id = t.question_id) AND (x.student_id <> t.student_id))) o)
        )
 SELECT student_id,
    (count(*))::integer AS answers,
    (count(DISTINCT assignment_id))::integer AS assignments,
    round((percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ratio))::numeric, 3) AS median_ratio
   FROM rated r
  WHERE ((others >= 5) AND (ratio IS NOT NULL) AND ( SELECT private.is_teacher() AS is_teacher) AND (answered_at > COALESCE(( SELECT max(d.dismissed_at) AS max
           FROM public.watch_dismissals d
          WHERE (((d.teacher_id = ( SELECT auth.uid() AS uid)) OR (d.teacher_id = ANY (( SELECT private.shared_teacher_ids() AS shared_teacher_ids)::uuid[]))) AND (d.student_id = r.student_id) AND (d.assignment_id IS NULL))), '-infinity'::timestamp with time zone)))
  GROUP BY student_id
 HAVING ((count(*) >= 20) AND (count(DISTINCT assignment_id) >= 2) AND (percentile_cont((0.5)::double precision) WITHIN GROUP (ORDER BY ratio) <= (0.33)::double precision));

create or replace view flags_before.student_struggling with (security_invoker = true) as
 WITH recent AS (
         SELECT qr.assignment_id,
            qr.student_id,
            qr.is_correct,
            qr.answered_at,
            row_number() OVER (PARTITION BY qr.assignment_id, qr.student_id ORDER BY qr.response_seq DESC) AS rn
           FROM (public.question_responses qr
             JOIN public.assignments a_1 ON ((a_1.id = qr.assignment_id)))
          WHERE (private.is_class_teacher(a_1.class_id) AND (qr.answered_at > COALESCE(( SELECT max(d.dismissed_at) AS max
                   FROM public.watch_dismissals d
                  WHERE ((d.teacher_id = a_1.teacher_id) AND (d.student_id = qr.student_id) AND (d.assignment_id = a_1.id))), '-infinity'::timestamp with time zone)))
        )
 SELECT r.assignment_id,
    a.class_id,
    a.teacher_id,
    r.student_id,
    (count(*))::integer AS recent_answers,
    (count(*) FILTER (WHERE r.is_correct))::integer AS recent_correct,
    max(r.answered_at) AS latest_answer_at
   FROM (recent r
     JOIN public.assignments a ON ((a.id = r.assignment_id)))
  WHERE ((r.rn <= 20) AND private.is_given(r.assignment_id, r.student_id))
  GROUP BY r.assignment_id, a.class_id, a.teacher_id, r.student_id
 HAVING ((count(*) = 20) AND (count(*) FILTER (WHERE r.is_correct) < 10));

grant select on all tables in schema flags_before to authenticated;
