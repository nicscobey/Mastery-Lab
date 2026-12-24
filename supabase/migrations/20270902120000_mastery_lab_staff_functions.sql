-- Co-teachers and helpers, part 2 (docs/co-teachers-design.md). Needs 20270901120000.
--
-- Every teacher function starts by asking who is calling, and then checks
-- that what it's given is theirs. Here that first question becomes
-- private.act_teacher(level, every id it was given), and the rest of each
-- function stays as it is. The functions are changed where they stand, from
-- the version in the database, so this works on whatever came before it. It
-- stops if any function isn't as expected.
--
-- A teacher function that isn't listed keeps private.require_role('teacher'):
-- it stays with the class's owner, and does nothing for anyone who helps.
-- supabase/tests/co-teachers.test.mjs lists those, with the reason for each.
--
-- Undo: put the earlier versions of the changed functions and views back.

-- Replaces one piece of a function, which must be there exactly p_times.
create function pg_temp.change(p_function text, p_old text, p_new text, p_times integer default 1)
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
  if (length(v_def) - length(replace(v_def, p_old, ''))) / length(p_old) <> p_times then
    raise exception '% isn''t as expected: % should be there % time(s)', p_function, p_old, p_times;
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Teacher functions, by what they need
-- ---------------------------------------------------------------------------

do $$
declare
  v_levels constant jsonb := jsonb_build_object(
    -- Anyone who helps with the class.
    'see', array[
      'assessment_code_locks', 'assessment_missed_stats', 'class_overview_setup', 'class_post_unseen', 'course_defaults_of', 'course_draft_counts',
      'get_assessment_live', 'item_term_view', 'late_policy_of', 'next_class_meetings', 'only_test_student_started', 'period_meeting',
      'points_back_earners', 'rubric_uses', 'test_answers_seen', 'test_wrong_answers', 'video_pending_of', 'open_test_student'],
    -- And score work, or look after a test while it's on.
    'grade', array[
      'acknowledge_result_discrepancy', 'add_student_time', 'dismiss_attention', 'dismiss_hand_in_attention', 'dismiss_watch',
      'grade_test_answer_rubric', 'let_student_try_code_again', 'override_grade', 'override_test_score', 'pause_student', 'record_connection_lost',
      'record_paper_score', 'remove_hand_in_mark', 'set_grade_entries', 'set_late_waiver', 'set_test_student_time', 'set_video_student_excused',
      'set_work_excused', 'submit_for_student', 'unpause_student'],
    -- Co-teachers: the class's work, dates, news and students.
    'edit', array[
      'accept_test_answer', 'add_assignment_objectives', 'add_lab_activity', 'add_video_question', 'add_video_question_from_bank',
      'allow_another_attempt', 'apply_video_changes', 'archive_assignment', 'archive_review', 'assign_assessment', 'assign_hand_in', 'assign_test',
      'assign_video', 'change_who_gets_it', 'choose_who_next', 'clear_dates_for_students', 'clear_video_problem', 'close_test_period_now', 'copy_rubric', 'copy_settings_to_periods', 'create_assignment',
      'create_held_question', 'create_lab_assignment', 'create_objective', 'create_print_set', 'create_review', 'create_rubric', 'create_test',
      'create_test_blanks_question', 'create_test_number_question', 'create_test_question', 'create_test_spec_question', 'create_unit',
      'delete_assignment', 'delete_class_post', 'delete_course_date', 'delete_rubric', 'delete_unit', 'duplicate_assessment', 'duplicate_resource',
      'duplicate_review', 'duplicate_video', 'extend_deadline', 'extend_student_deadline', 'finalize_assignment', 'keep_unsaved_edits', 'move_activity',
      'move_student_period', 'move_video_question', 'new_assessment', 'new_hand_in', 'new_resource', 'new_unit_file', 'new_unit_link',
      'new_unit_note', 'new_video', 'open_work_version', 'publish_review', 'publish_test', 'release_hand_in_results', 'release_held_question',
      'release_test_results', 'remove_assignment_objective', 'remove_hand_in', 'remove_lab_activity', 'remove_resource', 'remove_student',
      'remove_test', 'remove_unit_note', 'remove_video', 'remove_video_question', 'rename_unit', 'reorder_units', 'replace_video_link',
      'reset_test_students', 'restore_student', 'rotate_join_code', 'save_assessment_period', 'save_assessment_settings', 'save_class_post',
      'save_course_date', 'save_groups', 'save_hand_in', 'save_hand_in_results_release', 'save_open_work', 'save_practice_lock', 'save_practice_settings',
      'save_resource', 'save_rubric', 'save_unit_link', 'save_unit_note', 'save_unit_overview', 'save_video_settings',
      'set_dates_for_students', 'set_on_list', 'set_who_gets_it', 'set_assessment_access_code', 'set_assignment_reference_sheets', 'set_current_unit', 'set_extra_time', 'set_formative_due_date',
      'set_hand_in_archived', 'set_hand_in_assignment_archived', 'set_hand_in_student_due', 'set_item_category', 'set_item_grade_view',
      'set_item_points', 'set_item_term', 'set_join_code_status', 'set_lab_activity_archived', 'set_lab_assignment_archived',
      'set_lab_student_deadline', 'set_resource_links', 'set_resource_pinned', 'set_resource_visible', 'set_review_objectives', 'set_rubric_archived',
      'set_score_changes', 'set_test_archived', 'set_test_attempt_counts', 'set_test_attempts', 'set_test_items', 'set_test_period_archived',
      'set_unit_note_visible', 'set_unit_visibility', 'set_video_archived', 'set_video_assignment_archived', 'set_video_duration',
      'set_video_question_pictures', 'set_video_question_rich_text', 'set_video_student_due', 'set_video_student_extra_tries', 'stop_class_post',
      'unarchive_assignment', 'unarchive_review', 'unassign_period', 'undo_video_changes', 'unpublish_review', 'unpublish_test', 'update_assignment',
      'update_hand_in_assignment', 'update_lab_assignment', 'update_review', 'update_rubric_uses', 'update_test', 'update_test_period',
      'update_video_assignment', 'update_video_question'],
    -- Co-teachers, on a skill or its questions: only in the class they're from.
    'skill', array[
      'save_video_question_to_bank', 'activate_question', 'archive_objective', 'archive_question', 'copy_skill', 'create_blanks_question', 'create_number_question', 'create_passage',
      'create_question', 'create_spec_question', 'delete_passage', 'delete_question', 'duplicate_question', 'move_skill', 'reactivate_question',
      'revise_passage', 'set_question_difficulty', 'set_question_feedback', 'set_question_part_points', 'set_question_passage', 'set_question_pictures',
      'set_question_rich_text', 'share_skill', 'unarchive_objective', 'unshare_skill', 'update_blanks_question', 'update_number_question',
      'update_objective', 'update_passage', 'update_question', 'update_spec_question'],
    -- Co-teachers with every period: the class's settings, and dates set for every period at once.
    'all', array[
      'apply_course_defaults_to_drafts', 'apply_drops', 'apply_late_policy', 'apply_weights', 'delete_group_set', 'discard_late_policy_draft', 'mark_semester_ready',
      'request_semester_update', 'save_answer_feedback', 'save_categories', 'save_course_defaults', 'save_drop_draft', 'save_game_settings',
      'save_gradebook_categories', 'save_hand_in_file_types', 'save_late_policy_draft', 'save_photo_sharpness', 'save_star_extra_credit',
      'save_syllabus', 'set_course_color', 'set_course_grade_view', 'set_course_grades_by_period', 'set_course_letters', 'set_course_runs',
      'set_item_due_day', 'set_student_unit_view', 'set_student_unit_view_switch', 'set_syllabus_options', 'set_video_excused', 'undo_drops',
      'undo_semester_ready', 'undo_weights', 'update_class', 'update_course', 'update_period']);
  v_level text;
  v_name  text;
  v_refs  text;
begin
  for v_level, v_name in select l.key, n from jsonb_each(v_levels) l, jsonb_array_elements_text(l.value) n loop
    -- Every id it's given: single ones, lists, and inside JSON.
    select string_agg(quote_ident(p.proargnames[a.i]), ', ' order by a.i) into v_refs
      from pg_proc p, generate_subscripts(p.proargnames, 1) a(i)
     where p.pronamespace = 'public'::regnamespace and p.proname = v_name and a.i <= p.pronargs
       and p.proargtypes[a.i - 1] in ('uuid'::regtype, 'uuid[]'::regtype, 'jsonb'::regtype);
    if v_refs is null then
      raise exception '% isn''t given anything to check', v_name;
    end if;
    perform pg_temp.change('public.' || v_name, 'private.require_role(''teacher'')',
                           format('private.act_teacher(%L, jsonb_build_array(%s))', v_level, v_refs));
  end loop;
end;
$$;

-- Hiding every student's scores is for every period; one period's is for whoever teaches it.
select pg_temp.change('public.set_scores_hidden', 'private.require_role(''teacher'')',
  'private.act_teacher(case when p_class_id is null then ''all'' else ''edit'' end, jsonb_build_array(p_activity_id, p_class_id))');

select pg_temp.change('private.grade_answer', 'private.require_role(''teacher'')', 'private.act_teacher(''grade'', jsonb_build_array(p_attempt_id, p_question_id))');
select pg_temp.change('private.hand_in_version_for_grading', 'private.require_role(''teacher'')', 'private.act_teacher(''grade'', jsonb_build_array(p_version_id))');

-- Only the class's main teacher.
select pg_temp.change('public.archive_class', 'private.require_role(''teacher'')', 'private.act_main_teacher((select c.course_id from public.classes c where c.id = p_class_id))');
select pg_temp.change('public.unarchive_class', 'private.require_role(''teacher'')', 'private.act_main_teacher((select c.course_id from public.classes c where c.id = p_class_id))');
select pg_temp.change('public.merge_courses', 'private.require_role(''teacher'')', 'nullif(private.act_main_teacher(p_from_course_id), nullif(private.act_main_teacher(p_from_course_id), private.act_main_teacher(p_into_course_id)))');

-- One student's grade, and a setting for the whole class.
select pg_temp.change('public.student_class_grade', 'private.require_course_teacher(p_course_id)', 'private.require_course_teacher(p_course_id, ''see'', p_student_id)');
select pg_temp.change('public.student_star_weeks', 'private.require_course_teacher(p_course_id)', 'private.require_course_teacher(p_course_id, ''see'', p_student_id)');
select pg_temp.change('public.save_group_set', 'private.require_course_teacher(p_course_id)', 'private.require_course_teacher(p_course_id, ''edit'')');
select pg_temp.change('public.set_keep_apart', 'private.require_course_teacher(p_course_id)', 'private.require_course_teacher(p_course_id, ''edit'')');
select pg_temp.change('public.set_keep_apart', 'if p_apart is null', 'if not (private.may_see_student(p_course_id, p_student_a) and private.may_see_student(p_course_id, p_student_b)) then
    perform private.deny();
  end if;
  if p_apart is null');
select pg_temp.change('public.set_score_comparison', 'private.require_course_teacher(p_course_id)', 'private.require_course_teacher(p_course_id, ''all'')');

-- ---------------------------------------------------------------------------
-- 2. Reading a whole class, for someone with only some of its periods
-- ---------------------------------------------------------------------------

select pg_temp.change('public.assessment_code_locks', 'and aa.code_lock_after is not null', 'and aa.code_lock_after is not null and private.may_see_class(aa.class_id)');
select pg_temp.change('public.get_assessment_live', 'and (p_assignment_ids is null or', 'and private.may_see_class(aa.class_id) and (p_assignment_ids is null or');
select pg_temp.change('public.test_wrong_answers', 'where aa.assessment_id = p_assessment_id', 'where private.may_see_class(aa.class_id) and aa.assessment_id = p_assessment_id');
select pg_temp.change('public.class_star_activity', 'where c.course_id = p_course_id
         and not exists', 'where c.course_id = p_course_id and private.may_see_class(c.id)
         and not exists');
select pg_temp.change('public.star_extra_credit_grades', 'from private.star_extra_credit_rows(p_course_id, null) r', 'from private.star_extra_credit_rows(p_course_id, null) r where private.may_see_student(p_course_id, r.student_id)');
select pg_temp.change('public.class_grade_setup', 'from private.class_grade_extra(p_course_id, null) x', 'from private.class_grade_extra(p_course_id, null) x where private.may_see_student(p_course_id, x.student_id)');
select pg_temp.change('public.test_students_of', 'where c.course_id = p_course_id', 'where c.course_id = p_course_id and private.may_see_class(c.id)');
select pg_temp.change('public.semester_state', 'g.replaced_at is null', 'g.replaced_at is null and private.may_see_student(p_course_id, g.student_id)');
select pg_temp.change('public.semester_state', 'where q.course_id = p_course_id', 'where q.course_id = p_course_id and private.may_see_student(p_course_id, q.student_id)');
select pg_temp.change('public.rubric_uses', 'join public.questions q on q.teacher_id = v_uid and q.status = ''active''',
  'join public.questions q on q.teacher_id = v_uid and q.status = ''active'' and (v_uid = (select auth.uid()) or private.shares(''question'', q.id))');

-- Reads that ask who's calling in their own way.
do $$
declare
  c constant text := ' = any ((select private.shared_class_ids())::uuid[])';
begin
  perform pg_temp.change('public.student_emails', 'c.teacher_id = v_uid', '(c.teacher_id = v_uid or c.id' || c || ')');
  perform pg_temp.change('public.student_parents', 'c.teacher_id = v_uid', '(c.teacher_id = v_uid or c.id' || c || ')');
end;
$$;
-- A student's observers, with their email: for the class's teachers, not helpers.
select pg_temp.change('public.student_observers', 'c.teacher_id = v_uid', '(c.teacher_id = v_uid or exists (
         select 1 from private.staff_periods(v_uid) p where p.class_id = c.id and p.role <> ''helper''))');
select pg_temp.change('public.closed_units', 'co.id = p_course_id and co.teacher_id = v_uid)', 'co.id = p_course_id and (co.teacher_id = v_uid or co.id = any (private.shared_course_ids())))');
select pg_temp.change('public.syllabus_of', 'v_course.teacher_id = v_uid', 'v_course.teacher_id = v_uid or v_course.id = any (private.shared_course_ids())');
select pg_temp.change('public.video_question_picture_files', 'q.teacher_id = (select auth.uid())', '(q.teacher_id = (select auth.uid()) or private.shares(''video_question'', q.id))');

-- ---------------------------------------------------------------------------
-- 3. The checks behind the policies and views
-- ---------------------------------------------------------------------------

do $$
declare
  v_me constant text := 'teacher_id = (select auth.uid())';
  v_rule text[];
begin
  -- Function, table alias, how to tell, how many times.
  foreach v_rule slice 1 in array array[
    ['private.is_class_teacher', 'c', 'c.id', '1'],
    ['private.teaches_student', 'c', 'c.id', '1'],
    ['private.can_read_assignment', 'c', 'c.id', '1'],
    ['private.can_read_test_attempt', 'at', 'at.class_id', '1'],
    ['private.can_watch_assessment', 'aa', 'aa.class_id', '1'],
    ['private.can_read_hand_in', 'ts', 'ts.class_id', '1'],
    ['private.can_read_hand_in', 'ha', 'ha.class_id', '1'],
    ['private.can_read_hand_in', 'aa', 'aa.class_id', '1'],
    ['private.can_remove_hand_in_file', 'ts', 'ts.class_id', '1'],
    ['private.hand_in_version_for_stitch', 'v', 'v.class_id', '1'],
    ['private.is_lab_attempt_teacher', 'la', 'la.class_id', '1'],
    ['private.left_out_students', 'ts', 'ts.class_id', '1'],
    ['private.points_back', 'aa', 'aa.class_id', '1'],
    ['private.practice_lock_at', 'a', 'a.class_id', '1'],
    ['private.practice_pct_at_lock', 'a', 'a.class_id', '1'],
    ['private.practice_policy_grade', 'a', 'a.class_id', '1'],
    ['private.test_attempt_score', 'at', 'at.class_id', '1'],
    ['private.test_counted_attempt', 'aa', 'aa.class_id', '1'],
    ['private.test_counted_score', 'aa', 'aa.class_id', '1'],
    ['private.can_read_note', 'n', 'note', '1'],
    ['private.can_read_objective', 'lo', 'skill', '1'],
    ['private.can_read_passage', 'p', 'passage', '1'],
    ['private.can_read_post', 'p', 'post', '1'],
    ['private.can_read_question_passage', 'q', 'question', '1'],
    ['private.can_read_resource', 'r', 'resource', '1'],
    ['private.can_read_review', 'r', 'review', '1'],
    ['private.can_read_syllabus', 's', 'syllabus', '1'],
    ['private.can_see_content_item', 'a', 'test', '1'],
    ['private.can_see_content_item', 'h', 'hand_in', '1'],
    ['private.can_see_question_picture', 'q', 'question', '1'],
    ['private.can_see_video_question_picture', 'q', 'video_question', '1']] loop
    perform pg_temp.change(v_rule[1], v_rule[2] || '.' || v_me,
      format(case when v_rule[3] like '%.%' then '(%1$s.%2$s or %3$s = any ((select private.shared_class_ids())::uuid[]))'
                  else '(%1$s.%2$s or private.shares(%4$L, %1$s.id))' end, v_rule[2], v_me, v_rule[3], v_rule[3]), v_rule[4]::integer);
  end loop;
end;
$$;

select pg_temp.change('private.test_question_count', 'i.teacher_id = (select auth.uid())', 'i.teacher_id = (select auth.uid()) or private.shares(''test'', p_assessment_id)');
select pg_temp.change('private.test_next_attempt_at', 'v_aa.teacher_id is distinct from (select auth.uid())', '(v_aa.teacher_id is distinct from (select auth.uid()) and not private.may_see_class(v_aa.class_id))');
select pg_temp.change('private.can_upload_hand_in', 'v.teacher_id = v_uid', 'v.teacher_id = v_uid or v.class_id = any (private.shared_class_ids())');
select pg_temp.change('private.late_policy', 'lp.teacher_id = (select auth.uid())', '(lp.teacher_id = (select auth.uid()) or lp.course_id = any (private.shared_course_ids()))');
select pg_temp.change('private.late_waived', 'w.teacher_id = (select auth.uid())', 'w.teacher_id = (select auth.uid()) or private.shares(case p_kind when ''practice'' then ''practice_period'' when ''lab'' then ''lab_period'' when ''assessment'' then ''test_period'' when ''video'' then ''video_period'' else ''hand_in_period'' end, p_item_id)');
select pg_temp.change('private.video_scores', 'va.teacher_id = (select auth.uid())', '(va.teacher_id = (select auth.uid()) or private.may_see_class((select x.class_id from public.video_assignments x where x.id = va.id)))', 2);
select pg_temp.change('private.video_is_graded', 'v.teacher_id = (select auth.uid())', '(v.teacher_id = (select auth.uid()) or private.shares(''video'', v.id))');
-- Looking at a resource isn't a student opening it.
select pg_temp.change('public.mark_resource_opened', 'r.teacher_id = (select auth.uid())', '(r.teacher_id = (select auth.uid()) or private.shares(''resource'', r.id))');
-- Used while changing a question, after the function's own check.
select pg_temp.change('private.own_open_objective', 'lo.teacher_id = (select auth.uid())', 'lo.teacher_id = private.act_teacher(''skill'', jsonb_build_array(p_objective_id))');

-- ---------------------------------------------------------------------------
-- 4. Files and unsaved changes stay with the person
-- ---------------------------------------------------------------------------

select pg_temp.change('private.tg_content_file_uses', 'f.teacher_id = new.teacher_id', 'private.works_with(new.teacher_id, f.teacher_id)');
select pg_temp.change('public.new_unit_file', 'f.teacher_id = v_uid', 'f.teacher_id in (v_uid, (select auth.uid()))');
select pg_temp.change('public.set_question_pictures', '(storage.foldername(o.name))[1] = v_uid::text', '(storage.foldername(o.name))[1] in (v_uid::text, (select auth.uid())::text)');
select pg_temp.change('public.set_question_pictures', '(storage.foldername(b))[1] = v_uid::text', '(storage.foldername(b))[1] = (select auth.uid())::text');
select pg_temp.change('public.set_video_question_pictures', '(storage.foldername(o.name))[1] = v_uid::text', '(storage.foldername(o.name))[1] in (v_uid::text, (select auth.uid())::text)');
select pg_temp.change('public.set_video_question_pictures', '(storage.foldername(b))[1] = v_uid::text', '(storage.foldername(b))[1] = (select auth.uid())::text');
-- How someone likes a new rubric to start is their own too.
select pg_temp.change('public.create_rubric', 'values (v_uid, (p_start', 'values ((select auth.uid()), (p_start');
select pg_temp.change('public.keep_unsaved_edits', 'u.teacher_id = v_uid', 'u.teacher_id = (select auth.uid())');
select pg_temp.change('public.keep_unsaved_edits', 'values (v_uid,', 'values ((select auth.uid()),');
select pg_temp.change('public.save_open_work', 'u.teacher_id = v_uid', 'u.teacher_id = (select auth.uid())');

-- ---------------------------------------------------------------------------
-- 5. Views that ask who's calling
-- ---------------------------------------------------------------------------

do $$
declare
  v_me   constant text := '.teacher_id = ( SELECT auth.uid() AS uid)';
  v_mine constant text := '( SELECT private.shared_class_ids() AS shared_class_ids)::uuid[]';
  v_rule text[];
  v_def  text;
  v_opts text;
begin
  foreach v_rule slice 1 in array array[
    ['assessment_item_stats', 'at', 'at.class_id = any (' || v_mine || ')'],
    ['hand_in_gradebook_cells', 'ha', 'ha.class_id = any (' || v_mine || ')'],
    ['held_questions', 'h', 'private.shares(''question'', h.question_id)'],
    ['lab_gradebook_cells', 'la', 'la.class_id = any (' || v_mine || ')'],
    ['skill_proficiency_by_period', 'co', 'c.id = any (' || v_mine || ')'],
    ['skill_question_stats', 'co', 'c.id = any (' || v_mine || ')'],
    ['student_speed_flags', 'd', 'd.teacher_id = any (( SELECT private.shared_teacher_ids() AS shared_teacher_ids)::uuid[])'],
    ['test_gradebook_cells', 'aa', 'aa.class_id = any (' || v_mine || ')'],
    ['video_gradebook_cells', 'va', 'va.class_id = any (' || v_mine || ')']] loop
    select pg_get_viewdef(c.oid), array_to_string(c.reloptions, ', ') into strict v_def, v_opts
      from pg_class c where c.oid = ('public.' || v_rule[1])::regclass;
    if (length(v_def) - length(replace(v_def, v_rule[2] || v_me, ''))) / length(v_rule[2] || v_me) <> 1 then
      raise exception 'the view % isn''t as expected', v_rule[1];
    end if;
    execute format('create or replace view public.%I with (%s) as %s', v_rule[1], v_opts,
                   replace(v_def, v_rule[2] || v_me, '(' || v_rule[2] || v_me || ' or ' || v_rule[3] || ')'));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. A teacher's Home, with the classes they help with
-- ---------------------------------------------------------------------------

-- The periods whose work they want on their Home.
create function private.home_class_ids()
returns uuid[]
language sql
stable
set search_path = ''
as $$
  select coalesce(array_agg(p.class_id), '{}')
    from private.staff_periods((select auth.uid())) p
    join public.class_staff s on s.id = p.staff_id and s.work_on_home
   where p.class_id is not null;
$$;
revoke all on function private.home_class_ids() from public, anon, authenticated, service_role;

-- These two answer for every class (its own pages count with them too); Home leaves out what isn't wanted there.
select pg_temp.change('public.teacher_day', 'c.teacher_id = v_uid', '(c.teacher_id = v_uid or c.id = any (private.shared_class_ids()))');
select pg_temp.change('public.work_to_grade', 'ha.teacher_id = v_uid', '(ha.teacher_id = v_uid or ha.class_id = any (private.shared_class_ids()))');
select pg_temp.change('public.work_to_grade', 'at.teacher_id = v_uid', '(at.teacher_id = v_uid or at.class_id = any (private.shared_class_ids()))');
select pg_temp.change('public.teacher_news_events', 'aa.teacher_id = v_uid', '(aa.teacher_id = v_uid or aa.class_id = any (private.home_class_ids()))');
do $$
declare
  v_alias text;
begin
  -- "where a." and so on: "a.teacher_id" is also the end of "la.teacher_id".
  foreach v_alias in array array['a', 'la', 'va', 'ha', 'aa'] loop
    perform pg_temp.change('public.teacher_dated_work', 'where ' || v_alias || '.teacher_id = v_uid',
                           'where (' || v_alias || '.teacher_id = v_uid or ' || v_alias || '.class_id = any (private.home_class_ids()))');
  end loop;
end;
$$;
-- Putting a student back on Home also undoes what was dismissed for a class they help with.
select pg_temp.change('public.put_back_on_home', 'x.teacher_id = v_uid', '(x.teacher_id = v_uid or x.teacher_id in (select p.owner_id from private.staff_periods(v_uid) p))', 2);
-- News they posted, and news for the classes they help with as a co-teacher.
select pg_temp.change('public.teacher_class_posts', 'x.teacher_id = v_uid', '(x.teacher_id = v_uid or exists (
        select 1 from public.class_post_periods g join private.staff_periods(v_uid) s on s.class_id = g.class_id and s.role <> ''helper'' where g.post_id = x.id))', 2);
select pg_temp.change('public.teacher_class_posts', 'join public.courses co on co.id = c.course_id', 'join public.courses co on co.id = c.course_id and private.may_see_class(c.id)');

-- Questions students reported, for the class's teachers: the ones who can change a question.
-- Dismissing is for the class, like the rest of "Needs attention".
do $$
declare
  v_name text;
begin
  foreach v_name in array array['teacher_question_notes', 'dismiss_question_notes'] loop
    perform pg_temp.change('public.' || v_name, 'n.teacher_id = v_uid', '(n.teacher_id = v_uid or exists (
        select 1 from private.staff_periods(v_uid) p where p.class_id = n.class_id and p.role <> ''helper''))');
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- 7. Admin > People: a teacher's classes are the ones they help with too
-- ---------------------------------------------------------------------------

-- Everyone who teaches each period today; class_id is null for a class with no periods of theirs.
create view private.who_teaches as
  select co.teacher_id, co.id as course_id, c.id as class_id from public.courses co left join public.classes c on c.course_id = co.id
  union
  select s.teacher_id, s.course_id, c.id
    from public.class_staff s
    left join public.classes c on c.course_id = s.course_id
         and (s.all_periods or exists (select 1 from public.class_staff_periods p where p.staff_id = s.id and p.class_id = c.id))
   where s.ended_at is null and (s.last_day is null or s.last_day >= private.star_school_day(s.course_id));
revoke all on private.who_teaches from public, anon, authenticated, service_role;

select pg_temp.change('public.admin_people', 'select co.teacher_id as id', 'select w.teacher_id as id');
select pg_temp.change('public.admin_people', 'from public.courses co
        left join public.classes c on c.course_id = co.id and c.archived_at is null', 'from private.who_teaches w
        join public.courses co on co.id = w.course_id
        left join public.classes c on c.id = w.class_id and c.archived_at is null');
select pg_temp.change('public.admin_person', 'co.teacher_id = p.id', 'co.id in (select w.course_id from private.who_teaches w where w.teacher_id = p.id)');
select pg_temp.change('public.admin_person', 'where c.course_id = co.id and c.archived_at is null', 'where c.course_id = co.id and c.archived_at is null and c.id in (select w.class_id from private.who_teaches w where w.teacher_id = p.id)', 2);
select pg_temp.change('public.admin_person', 't.id = co.teacher_id', 't.id = private.main_teacher(co.id)');

-- ---------------------------------------------------------------------------
-- 8. "The teacher", for students, observers and admins: the main one, also after a handover
-- ---------------------------------------------------------------------------

select pg_temp.change('public.parent_student_view', 'tp.id = c.teacher_id', 'tp.id = private.main_teacher(c.course_id)');
select pg_temp.change('public.my_scores', 'tp.id = c.teacher_id', 'tp.id = private.main_teacher(c.course_id)', 2);
select pg_temp.change('public.my_groups', 'tp.id = s.teacher_id', 'tp.id = private.main_teacher(s.course_id)');
select pg_temp.change('public.pick_teams', 'tp.id = s.teacher_id', 'tp.id = private.main_teacher(s.course_id)');
select pg_temp.change('private.student_posts', 't.id = p.teacher_id', 't.id = private.main_teacher(c.course_id)');
select pg_temp.change('public.admin_grading', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_closing', 'p.id = co.teacher_id', 'p.id = private.main_teacher(co.id)');
select pg_temp.change('public.admin_closing', 't.id = co.teacher_id', 't.id = private.main_teacher(co.id)');

drop function pg_temp.change(text, text, text, integer);
