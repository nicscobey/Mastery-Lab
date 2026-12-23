-- Full screen for practice is the teacher's choice (Nic, 2026-12-23;
-- docs/practice-integrity-design.md, rule 8).
--
-- Each practice says whether it needs full screen, starting from the class's
-- default for new practice. It starts at not required, for practice already
-- made too, so it works on a phone.
--
--   Required: as before. Leaving full screen, the tab or the window voids the
--     question on screen and tells the teacher.
--   Not required: only leaving the tab or the page swaps the question for
--     another. It counts neither way and never reaches the watch list.
--
-- Quizzes and tests don't change.
--
-- Undo: put the functions and views back, then drop reviews.full_screen.

alter table public.reviews add column full_screen boolean not null default false;
comment on column public.reviews.full_screen is
  'Practice needs full screen. False: it works on a phone, and leaving the tab swaps the question without an alert.';

-- ---------------------------------------------------------------------------
-- 1. The class's default for new practice
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION private.builtin_course_defaults(p_kind text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_kind
    when 'assessment' then jsonb_build_object(
      'category_id', null,
      'time_limit_minutes', 30,
      'shuffle_questions', true,
      'shuffle_choices', true,
      'one_at_a_time', false,
      'allow_back', true,
      'calculator', 'off',
      'reference_sheet_ids', jsonb_build_array('periodic-table'),
      'results_release', 'on_submit',
      'show_answers', false,
      'code_lock_after', null,
      'attempt_counts', 'highest',
      'attempts_allowed', 1,
      'attempt_wait', 'none')
    when 'practice' then jsonb_build_object(
      'category_id', null,
      'reference_sheet_ids', '[]'::jsonb,
      'calculator', 'off',
      'after_lock', 'practice',
      'full_screen', false)
    when 'lab' then jsonb_build_object(
      'category_id', null,
      'lab_grading', 'score')
    when 'video' then jsonb_build_object(
      'category_id', null,
      'tries_per_question', 2,
      'later_try_credit', 'full',
      'show_answer_after', true,
      'rewatch_with_answers', true,
      'skip_mode', 'watched',
      'max_speed', 2,
      'captions_on', true)
  end;
$function$;

CREATE OR REPLACE FUNCTION private.clean_course_defaults(p_course_id uuid, p_kind text, p_settings jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_builtin jsonb := private.builtin_course_defaults(p_kind);
  v_out     jsonb := '{}'::jsonb;
  v_key     text;
  v_val     jsonb;
begin
  if v_builtin is null then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_settings) loop
    if not v_builtin ? v_key then
      raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end if;
    case v_key
      when 'category_id' then
        if jsonb_typeof(v_val) <> 'null' and not (
             jsonb_typeof(v_val) = 'string'
             and (v_val #>> '{}') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
             and exists (select 1 from public.gradebook_categories g
                          where g.id = (v_val #>> '{}')::uuid and g.course_id = p_course_id)) then
          raise exception 'mastery_lab: that category isn''t in this class' using errcode = '22023';
        end if;
      when 'time_limit_minutes' then
        if jsonb_typeof(v_val) <> 'number' or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
           or (v_val #>> '{}')::numeric not between 1 and 300 then
          raise exception 'mastery_lab: the time limit is 1 to 300 minutes' using errcode = '22023';
        end if;
      when 'shuffle_questions', 'shuffle_choices', 'show_answers', 'one_at_a_time', 'allow_back', 'full_screen' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: invalid %', v_key using errcode = '22023';
        end if;
      when 'calculator' then
        if jsonb_typeof(v_val) <> 'string' or (v_val #>> '{}') not in ('off', 'basic', 'scientific') then
          raise exception 'mastery_lab: the calculator is off, basic or scientific' using errcode = '22023';
        end if;
      when 'code_lock_after' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 3 and 20) then
          raise exception 'mastery_lab: lock after 3 to 20 wrong codes' using errcode = '22023';
        end if;
      when 'reference_sheet_ids' then
        if not private.valid_sheet_ids(v_val) then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        v_val := coalesce((select jsonb_agg(s order by first) from (
                   select s, min(o) as first from jsonb_array_elements_text(v_val) with ordinality as e(s, o) group by s) d),
                 '[]'::jsonb);
      when 'results_release' then
        if coalesce(v_val #>> '{}', '') not in ('on_submit', 'after_close', 'manual') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid results setting' using errcode = '22023';
        end if;
      when 'attempt_counts' then
        if coalesce(v_val #>> '{}', '') not in ('highest', 'latest', 'average') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid attempt setting' using errcode = '22023';
        end if;
      when 'attempts_allowed' then
        if jsonb_typeof(v_val) <> 'null' and (jsonb_typeof(v_val) <> 'number'
             or (v_val #>> '{}')::numeric <> floor((v_val #>> '{}')::numeric)
             or (v_val #>> '{}')::numeric not between 1 and 10) then
          raise exception 'mastery_lab: attempts are 1 to 10, or unlimited' using errcode = '22023';
        end if;
      when 'attempt_wait' then
        if coalesce(v_val #>> '{}', '') not in ('none', 'hour', 'next_day') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid wait between attempts' using errcode = '22023';
        end if;
      when 'after_lock' then
        if coalesce(v_val #>> '{}', '') not in ('practice', 'closed') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid setting for after the lock' using errcode = '22023';
        end if;
      when 'lab_grading' then
        if coalesce(v_val #>> '{}', '') not in ('score', 'completion') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: invalid lab grading' using errcode = '22023';
        end if;
      when 'tries_per_question', 'later_try_credit', 'show_answer_after', 'rewatch_with_answers',
           'skip_mode', 'max_speed', 'captions_on' then
        perform private.check_video_setting(v_key, v_val);
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
    v_out := v_out || jsonb_build_object(v_key, v_val);
  end loop;
  return v_out;
end;
$function$;

CREATE OR REPLACE FUNCTION private.tg_activities_practice_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_d jsonb;
begin
  if new.kind = 'practice' and new.review_id is not null
     and exists (select 1 from public.reviews r where r.id = new.review_id and r.status = 'draft')
     and not exists (select 1 from public.assignments a where a.review_id = new.review_id) then
    v_d := private.course_defaults_for(new.course_id, 'practice');
    update public.reviews r
       set calculator = coalesce(v_d ->> 'calculator', 'off'),
           full_screen = coalesce((v_d ->> 'full_screen')::boolean, false),
           reference_sheet_ids = coalesce(array(select jsonb_array_elements_text(v_d -> 'reference_sheet_ids')), '{}')
     where r.id = new.review_id;
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.apply_course_defaults_to_drafts(p_course_id uuid, p_kind text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid  uuid := private.require_role('teacher');
  v_set  jsonb;
  v_cat  uuid;
  v_ids  uuid[];
  v_n    integer;
  v_test uuid;
begin
  perform private.lock_own_course(p_course_id, v_uid);
  if p_kind is null or p_kind not in ('assessment', 'practice', 'lab') then
    raise exception 'mastery_lab: unknown kind of item' using errcode = '22023';
  end if;
  v_set := private.course_defaults_for(p_course_id, p_kind);
  v_cat := (v_set ->> 'category_id')::uuid;

  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d);
  -- Lock them, then check again (a period may have been assigned meanwhile).
  perform 1 from public.activities a where a.id = any (v_ids) order by a.id for update;
  v_ids := array(select d from private.course_drafts(p_course_id, p_kind) d where d = any (v_ids));
  v_n := cardinality(v_ids);

  update public.activities a set category_id = v_cat
   where a.id = any (v_ids) and a.category_id is distinct from v_cat;
  if p_kind = 'assessment' then
    for v_test in select a.assessment_id from public.activities a where a.id = any (v_ids) order by a.id loop
      perform private.apply_test_defaults(v_test, v_set);
      update public.assessments t set updated_at = now() where t.id = v_test;
    end loop;
  end if;
  if p_kind = 'practice' then
    update public.reviews r
       set calculator = coalesce(v_set ->> 'calculator', 'off'),
           full_screen = coalesce((v_set ->> 'full_screen')::boolean, false),
           reference_sheet_ids = coalesce(array(select jsonb_array_elements_text(v_set -> 'reference_sheet_ids')), '{}')
      from public.activities a
     where a.id = any (v_ids) and r.id = a.review_id;
  end if;
  return v_n;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 2. The practice's own setting, and copies of it
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_practice_settings(p_review_id uuid, p_set jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
  v_r   public.reviews;
  v_key text;
  v_val jsonb;
  v_sheets text[];
begin
  select * into v_r from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid for update;
  if v_r.id is null then
    perform private.deny();
  end if;
  if v_r.archived_at is not null then
    raise exception 'mastery_lab: archived practice can''t change' using errcode = '22023';
  end if;
  if jsonb_typeof(p_set) is distinct from 'object' then
    raise exception 'mastery_lab: invalid settings' using errcode = '22023';
  end if;
  for v_key, v_val in select * from jsonb_each(p_set) loop
    case v_key
      when 'title' then
        if jsonb_typeof(v_val) <> 'string' or length(btrim(v_val #>> '{}')) not between 1 and 200 then
          raise exception 'mastery_lab: the name is 1 to 200 characters' using errcode = '22023';
        end if;
        update public.reviews set title = btrim(v_val #>> '{}') where id = p_review_id;
      when 'instructions_html' then
        if jsonb_typeof(v_val) not in ('string', 'null') or length(coalesce(v_val #>> '{}', '')) > 20000 then
          raise exception 'mastery_lab: invalid instructions' using errcode = '22023';
        end if;
        -- The rich text replaces the old plain description (shown until then).
        update public.reviews set instructions_html = nullif(v_val #>> '{}', ''), description = null where id = p_review_id;
      when 'calculator' then
        if coalesce(v_val #>> '{}', '') not in ('off', 'basic', 'scientific') or jsonb_typeof(v_val) <> 'string' then
          raise exception 'mastery_lab: the calculator is off, basic or scientific' using errcode = '22023';
        end if;
        update public.reviews set calculator = v_val #>> '{}' where id = p_review_id;
      when 'full_screen' then
        if jsonb_typeof(v_val) <> 'boolean' then
          raise exception 'mastery_lab: full screen is on or off' using errcode = '22023';
        end if;
        update public.reviews set full_screen = (v_val #>> '{}')::boolean where id = p_review_id;
      when 'reference_sheet_ids' then
        if not private.valid_sheet_ids(v_val) then
          raise exception 'mastery_lab: invalid reference sheets' using errcode = '22023';
        end if;
        v_sheets := array(select x.id from (select e #>> '{}' as id, min(n) as first
                                             from jsonb_array_elements(v_val) with ordinality as t(e, n) group by 1) x
                          order by x.first);
        update public.reviews set reference_sheet_ids = v_sheets where id = p_review_id;
        update public.assignments set reference_sheet_ids = v_sheets where review_id = p_review_id;
      else
        raise exception 'mastery_lab: unknown setting %', v_key using errcode = '22023';
    end case;
  end loop;
end;
$function$;

CREATE OR REPLACE FUNCTION public.duplicate_review(p_review_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('teacher');
  v_act public.activities;
  v_id  uuid;
begin
  if not exists (select 1 from public.reviews r where r.id = p_review_id and r.teacher_id = v_uid) then
    perform private.deny();
  end if;
  select * into v_act from public.activities a where a.review_id = p_review_id;
  perform private.lock_own_course(v_act.course_id, v_uid);
  perform 1 from public.reviews r where r.id = p_review_id for share;                              -- L2 sh

  insert into public.reviews (teacher_id, title, description, instructions_html, calculator, full_screen, reference_sheet_ids)
  select v_uid, r.title, r.description, r.instructions_html, r.calculator, r.full_screen, r.reference_sheet_ids
    from public.reviews r where r.id = p_review_id
  returning id into v_id;

  update public.activities a
     set position = a.position + 1
   where a.course_id = v_act.course_id and a.unit_id is not distinct from v_act.unit_id
     and a.position > v_act.position;
  insert into public.activities (teacher_id, course_id, unit_id, position, kind, review_id)
  values (v_uid, v_act.course_id, v_act.unit_id, v_act.position + 1, 'practice', v_id);
  update public.activities a set points = v_act.points where a.review_id = v_id;
  -- The copy keeps its source's calculator, full screen and sheets, not the class defaults
  -- activities_practice_defaults just gave the new draft.
  update public.reviews r set calculator = src.calculator, full_screen = src.full_screen, reference_sheet_ids = src.reference_sheet_ids
    from public.reviews src where r.id = v_id and src.id = p_review_id;

  insert into public.review_objectives (review_id, objective_id, teacher_id, position)
  select v_id, ro.objective_id, v_uid, ro.position
  from public.review_objectives ro where ro.review_id = p_review_id;
  return v_id;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Leaving while a question is showing
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.record_practice_event(p_attempt_id uuid, p_kind text, p_attempt_item_id uuid, p_detail jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := private.require_role('student');
  v_attempt record;
  v_kind public.practice_event_kind;
  v_detail jsonb := coalesce(p_detail, '{}'::jsonb);
  v_reason public.card_void_reason;
  v_voided boolean := false;
  v_strict boolean;
  v_count int;
begin
  select pa.id, pa.assignment_id, pa.class_id, pa.status into v_attempt
  from public.practice_attempts pa where pa.id = p_attempt_id and pa.student_id = v_uid;
  if v_attempt.id is null then
    perform private.deny();
  end if;
  if p_kind is null or p_kind not in ('left', 'returned', 'copy_blocked', 'page_modified', 'fullscreen_unavailable') then
    raise exception 'mastery_lab: unknown event kind' using errcode = '22023';
  end if;
  v_kind := p_kind::public.practice_event_kind;
  if jsonb_typeof(v_detail) <> 'object' or octet_length(v_detail::text) > 900 then
    v_detail := jsonb_build_object('truncated', true);
  end if;
  if p_attempt_item_id is not null
     and not exists (select 1 from public.attempt_items ai
                     where ai.id = p_attempt_item_id and ai.attempt_id = p_attempt_id) then
    perform private.deny();
  end if;

  perform 1 from public.classes c where c.id = v_attempt.class_id for share;                       -- L1 sh
  perform 1 from public.assignments a where a.id = v_attempt.assignment_id for share;              -- L3 sh
  perform private.lock_student(v_attempt.assignment_id, v_uid);                                    -- L5

  -- Ended sessions (e.g. a late 'left' from closing the tab) are ignored.
  if not exists (select 1 from public.practice_attempts pa where pa.id = p_attempt_id and pa.status = 'in_progress') then
    return jsonb_build_object('voided', false, 'ignored', true);
  end if;

  select count(*) into v_count
  from public.practice_events e
  where e.attempt_id = p_attempt_id
    and e.kind in ('left', 'returned', 'copy_blocked', 'page_modified', 'fullscreen_unavailable');
  if v_count >= 500 then
    return jsonb_build_object('voided', false, 'capped', true);
  end if;

  -- Full screen not required: only a hidden tab or a closed page swaps the
  -- question, and the swap never reaches the watch list.
  select r.full_screen into v_strict
  from public.assignments a join public.reviews r on r.id = a.review_id
  where a.id = v_attempt.assignment_id;
  if v_kind = 'left' and not v_strict and coalesce(v_detail->>'reason', '') in ('window_blur', 'fullscreen_exit') then
    return jsonb_build_object('voided', false, 'ignored', true);
  end if;

  if v_kind = 'left' and p_attempt_item_id is not null
     and p_attempt_item_id = private.current_card(p_attempt_id) then
    v_reason := case when v_detail->>'reason' in ('tab_hidden', 'window_blur', 'fullscreen_exit', 'page_left')
                     then (v_detail->>'reason')::public.card_void_reason else 'page_left' end;
    insert into public.attempt_item_voids (attempt_item_id, attempt_id, assignment_id, class_id, student_id, reason)
    values (p_attempt_item_id, p_attempt_id, v_attempt.assignment_id, v_attempt.class_id, v_uid, v_reason);
    perform private.log_practice_event(p_attempt_id, p_attempt_item_id, 'card_voided',
                                       jsonb_build_object('reason', v_reason)
                                         || case when v_strict then '{}'::jsonb else '{"swapped": true}'::jsonb end);
    v_voided := true;
  end if;

  perform private.log_practice_event(
    p_attempt_id, p_attempt_item_id, v_kind,
    case when v_kind = 'left' then v_detail || jsonb_build_object('during_card', v_voided) else v_detail end);
  return jsonb_build_object('voided', v_voided);
end;
$function$;

create or replace view public.student_watch_list with (security_invoker = true) as
 SELECT a.id AS assignment_id,
    a.class_id,
    a.teacher_id,
    e.student_id,
    count(*) FILTER (WHERE e.kind = 'card_voided'::practice_event_kind)::integer AS voided_cards,
    count(*) FILTER (WHERE e.kind = 'copy_blocked'::practice_event_kind)::integer AS copy_attempts,
    count(*) FILTER (WHERE e.kind = 'page_modified'::practice_event_kind)::integer AS page_modifications,
    max(e.occurred_at) AS latest_event_at
   FROM practice_events e
     JOIN assignments a ON a.id = e.assignment_id
  WHERE NOT (e.kind = 'card_voided'::practice_event_kind AND COALESCE((e.detail ->> 'swapped')::boolean, false))
    AND (e.kind = ANY (ARRAY['card_voided'::practice_event_kind, 'copy_blocked'::practice_event_kind, 'page_modified'::practice_event_kind])) AND private.is_class_teacher(a.class_id) AND e.occurred_at > COALESCE(( SELECT max(d.dismissed_at) AS max
           FROM watch_dismissals d
          WHERE d.teacher_id = a.teacher_id AND d.student_id = e.student_id AND d.assignment_id = a.id), '-infinity'::timestamp with time zone)
  GROUP BY a.id, a.class_id, a.teacher_id, e.student_id;

-- ---------------------------------------------------------------------------
-- 4. Students see it before they start
-- ---------------------------------------------------------------------------

create or replace view public.my_assignments with (security_invoker = true) as
 SELECT a.id AS assignment_id,
    a.class_id,
    c.name AS class_name,
    c.section AS class_section,
    r.title AS review_title,
    a.mode,
    a.opens_at,
        CASE
            WHEN a.mode = 'graded'::assignment_mode THEN GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at))
            ELSE a.due_at
        END AS due_at,
    ( SELECT count(*) AS count
           FROM assignment_objectives ao
          WHERE ao.assignment_id = a.id) AS objective_count,
    pr.current_pct,
    pr.best_pct_before_due,
    ar.assignment_id IS NOT NULL AS finalized,
        CASE
            WHEN ar.assignment_id IS NOT NULL THEN COALESCE(lo.override_pct, ar.final_pct)
            ELSE NULL::numeric
        END AS effective_pct,
        CASE
            WHEN pg.grade IS NOT NULL THEN COALESCE(lo.override_pct, pg.grade)
            ELSE NULL::numeric
        END AS policy_grade_pct,
        CASE
            WHEN pg.grade IS NOT NULL AND lo.override_pct IS NULL THEN pg.late_deduction
            ELSE NULL::numeric
        END AS late_deduction,
    lk.lock_at AS grade_locks_at,
    a.after_lock,
    COALESCE(now() >= lk.lock_at, false) AS grade_locked,
    a.mode = 'graded'::assignment_mode AND (EXISTS ( SELECT 1
           FROM excused_work ew
             JOIN activities act ON act.id = ew.activity_id
          WHERE act.review_id = a.review_id AND ew.student_id = ce.student_id)) AS excused,
    r.full_screen
   FROM class_enrollments ce
     JOIN assignments a ON a.class_id = ce.class_id
     JOIN classes c ON c.id = a.class_id
     JOIN reviews r ON r.id = a.review_id
     LEFT JOIN assignment_student_deadlines sd ON sd.assignment_id = a.id AND sd.student_id = ce.student_id
     LEFT JOIN assignment_progress pr ON pr.assignment_id = a.id AND pr.student_id = ce.student_id
     LEFT JOIN assignment_results ar ON ar.assignment_id = a.id AND ar.student_id = ce.student_id
     LEFT JOIN LATERAL ( SELECT go.override_pct
           FROM grade_overrides go
          WHERE go.assignment_id = a.id AND go.student_id = ce.student_id
          ORDER BY go.created_at DESC, go.id DESC
         LIMIT 1) lo ON true
     CROSS JOIN LATERAL ( SELECT private.practice_lock_at(a.id, ce.student_id) AS lock_at) lk
     LEFT JOIN LATERAL private.practice_policy_grade(
        CASE
            WHEN a.mode = 'graded'::assignment_mode AND now() > GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)) THEN private.late_policy(c.course_id)
            ELSE NULL::jsonb
        END, a.id, ce.student_id, GREATEST(a.due_at, COALESCE(sd.due_at, a.due_at)), ar.final_pct, pr.best_pct_before_due, pr.current_pct, private.late_waived('practice'::text, a.id, ce.student_id)) pg(grade, late_deduction) ON true
  WHERE ce.student_id = (( SELECT auth.uid() AS uid)) AND ce.status = 'active'::enrollment_status AND a.archived_at IS NULL AND c.archived_at IS NULL AND a.opens_at <= now() AND private.practice_unit_shown(c.course_id, a.review_id);
