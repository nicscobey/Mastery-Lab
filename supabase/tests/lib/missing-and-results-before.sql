-- The two views as they were before 20271213130000_mastery_lab_faster_missing_and_results.sql, for faster-big-class.test.mjs. Also that migration's undo.
create or replace view public.student_missing_work with (security_invoker = true) as
 SELECT assignment_id,
    class_id,
    course_id,
    teacher_id,
    student_id,
    review_id,
    effective_due_at,
    kind,
    lab_assignment_id,
    activity_id,
    late,
    assessment_assignment_id,
    paused,
    hand_in_assignment_id
   FROM ( SELECT g.assignment_id,
            g.class_id,
            g.course_id,
            g.teacher_id,
            g.student_id,
            g.review_id,
            g.effective_due_at,
            'practice'::text AS kind,
            NULL::uuid AS lab_assignment_id,
            g.activity_id,
            g.status = 'late'::text AS late,
            NULL::uuid AS assessment_assignment_id,
            false AS paused,
            NULL::uuid AS hand_in_assignment_id
           FROM gradebook_cells g
          WHERE (g.status = ANY (ARRAY['missing'::text, 'late'::text])) AND g.live AND g.enrollment_status = 'active'::enrollment_status AND NOT (EXISTS ( SELECT 1
                   FROM attention_dismissals d
                  WHERE d.kind = 'missing'::text AND d.teacher_id = g.teacher_id AND d.student_id = g.student_id AND d.assignment_id = g.assignment_id AND d.dismissed_at >
                        CASE
                            WHEN g.status = 'late'::text THEN GREATEST(g.effective_due_at, COALESCE(g.last_activity_at, g.effective_due_at))
                            ELSE g.effective_due_at
                        END))
        UNION ALL
         SELECT NULL::uuid AS assignment_id,
            l.class_id,
            l.course_id,
            l.teacher_id,
            l.student_id,
            NULL::uuid AS review_id,
            l.effective_due_at,
            'lab'::text AS kind,
            l.lab_assignment_id,
            l.activity_id,
            l.status = 'late'::text AS late,
            NULL::uuid AS assessment_assignment_id,
            false AS paused,
            NULL::uuid AS hand_in_assignment_id
           FROM lab_gradebook_cells l
          WHERE (l.status = ANY (ARRAY['missing'::text, 'late'::text])) AND l.live AND l.enrollment_status = 'active'::enrollment_status AND NOT (EXISTS ( SELECT 1
                   FROM attention_dismissals d
                  WHERE d.kind = 'missing'::text AND d.teacher_id = l.teacher_id AND d.student_id = l.student_id AND d.lab_assignment_id = l.lab_assignment_id AND d.dismissed_at >
                        CASE
                            WHEN l.status = 'late'::text THEN GREATEST(l.effective_due_at, COALESCE(l.last_handed_in_at, l.effective_due_at))
                            ELSE l.effective_due_at
                        END))
        UNION ALL
         SELECT NULL::uuid AS assignment_id,
            x.class_id,
            x.course_id,
            x.teacher_id,
            x.student_id,
            NULL::uuid AS review_id,
            x.effective_close_at AS effective_due_at,
            'test'::text AS kind,
            NULL::uuid AS lab_assignment_id,
            x.activity_id,
            false AS late,
            x.assessment_assignment_id,
            false AS paused,
            NULL::uuid AS hand_in_assignment_id
           FROM test_gradebook_cells x
          WHERE x.status = 'missing'::text AND x.live AND x.enrollment_status = 'active'::enrollment_status AND NOT (EXISTS ( SELECT 1
                   FROM attention_dismissals d
                  WHERE d.kind = 'missing'::text AND d.teacher_id = x.teacher_id AND d.student_id = x.student_id AND d.assessment_assignment_id = x.assessment_assignment_id AND d.dismissed_at > x.effective_close_at))
        UNION ALL
         SELECT NULL::uuid AS assignment_id,
            x.class_id,
            x.course_id,
            x.teacher_id,
            x.student_id,
            NULL::uuid AS review_id,
            x.effective_close_at AS effective_due_at,
            'test'::text AS kind,
            NULL::uuid AS lab_assignment_id,
            x.activity_id,
            false AS late,
            x.assessment_assignment_id,
            true AS paused,
            NULL::uuid AS hand_in_assignment_id
           FROM test_gradebook_cells x
          WHERE x.status = 'in_progress'::text AND x.paused_at IS NOT NULL AND now() >= x.effective_close_at AND x.live AND x.enrollment_status = 'active'::enrollment_status
        UNION ALL
         SELECT NULL::uuid AS assignment_id,
            h.class_id,
            h.course_id,
            h.teacher_id,
            h.student_id,
            NULL::uuid AS review_id,
            h.effective_due_at,
            'handin'::text AS kind,
            NULL::uuid AS lab_assignment_id,
            h.activity_id,
            h.status = 'late'::text AS late,
            NULL::uuid AS assessment_assignment_id,
            false AS paused,
            h.hand_in_assignment_id
           FROM hand_in_cells h
          WHERE (h.status = ANY (ARRAY['missing'::text, 'late'::text])) AND h.live AND h.enrollment_status = 'active'::enrollment_status AND NOT (EXISTS ( SELECT 1
                   FROM attention_dismissals d
                  WHERE d.kind = 'missing'::text AND d.teacher_id = h.teacher_id AND d.student_id = h.student_id AND d.hand_in_assignment_id = h.hand_in_assignment_id AND d.dismissed_at >
                        CASE
                            WHEN h.status = 'late'::text THEN GREATEST(h.effective_due_at, h.handed_in_at)
                            ELSE h.effective_due_at
                        END))) w
  WHERE (EXISTS ( SELECT 1
           FROM courses co
          WHERE co.id = w.course_id AND co.closed_at IS NULL AND co.school_year = private.current_school_year()));
create or replace view public.assessment_item_stats with (security_invoker = true) as
 WITH results AS (
         SELECT at.assignment_id,
            at.teacher_id,
            i.question_id,
            q.objective_id,
            (r_1.value ->> 'choice_id'::text)::uuid AS choice_id,
            (r_1.value ->> 'correct'::text)::boolean AS correct,
            r_1.value ->> 'typed'::text AS typed,
            r_1.value ->> 'value'::text AS typed_value,
            r_1.value -> 'choice_ids'::text AS choice_ids,
            r_1.value -> 'blanks'::text AS blanks,
            COALESCE((r_1.value -> 'answered'::text) = 'true'::jsonb, false) AS given
           FROM assessment_attempts at
             JOIN assessment_attempt_scores sc ON sc.attempt_id = at.id
             CROSS JOIN LATERAL jsonb_array_elements(sc.item_results) r_1(value)
             JOIN assessment_attempt_items i ON i.attempt_id = at.id AND i.question_id = ((r_1.value ->> 'question_id'::text)::uuid)
             JOIN questions q ON q.id = i.question_id
          WHERE private.is_given(at.assignment_id, at.student_id) AND (at.teacher_id = (( SELECT auth.uid() AS uid)) OR (at.class_id = ANY ((( SELECT private.shared_class_ids() AS shared_class_ids))::uuid[]))) AND (q.answer_type <> ALL (ARRAY['written'::text, 'paper'::text]))
        )
 SELECT r.assignment_id AS assessment_assignment_id,
    r.teacher_id,
    r.question_id,
    r.objective_id,
    count(*)::integer AS on_paper,
    (count(r.choice_id) + count(r.typed) + count(NULLIF(r.choice_ids, 'null'::jsonb)) + count(NULLIF(r.blanks, 'null'::jsonb)) + count(*) FILTER (WHERE r.given))::integer AS answered,
    count(*) FILTER (WHERE r.correct)::integer AS right_count,
    round(100.0 * count(*) FILTER (WHERE r.correct)::numeric / count(*)::numeric, 1) AS share_right,
    w.choice_id AS top_wrong_choice_id,
    COALESCE(w.n, 0::bigint)::integer AS top_wrong_count,
    v.typed_value AS top_wrong_value,
    COALESCE(v.n, 0::bigint)::integer AS top_wrong_value_count
   FROM results r
     LEFT JOIN LATERAL ( SELECT r2.choice_id,
            count(*) AS n
           FROM results r2
          WHERE r2.assignment_id = r.assignment_id AND r2.question_id = r.question_id AND r2.choice_id IS NOT NULL AND NOT r2.correct
          GROUP BY r2.choice_id
          ORDER BY (count(*)) DESC, r2.choice_id
         LIMIT 1) w ON true
     LEFT JOIN LATERAL ( SELECT r3.typed_value,
            count(*) AS n
           FROM results r3
          WHERE r3.assignment_id = r.assignment_id AND r3.question_id = r.question_id AND r3.typed_value IS NOT NULL AND NOT r3.correct
          GROUP BY r3.typed_value
          ORDER BY (count(*)) DESC, r3.typed_value
         LIMIT 1) v ON true
  GROUP BY r.assignment_id, r.teacher_id, r.question_id, r.objective_id, w.choice_id, w.n, v.typed_value, v.n;
