// Catalog checks: RLS, grants, function security configuration and the exact
// object inventory (design §3, §8, §9).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { Session } from './lib/db.mjs';

const RPCS = [
  'acknowledge_result_discrepancy', 'activate_question', 'add_assignment_objectives', 'add_lab_activity', 'add_library_activity', 'add_library_practice',
  'add_student_time', 'allow_another_attempt', 'archive_assignment', 'archive_class', 'archive_objective',
  'archive_question', 'archive_review', 'assessment_heartbeat', 'assign_test', 'calendar_feed',
  'close_test_period_now', 'complete_attempt', 'complete_tutorial', 'copy_skill', 'create_assignment', 'create_class',
  'create_course', 'create_lab_assignment', 'create_objective', 'create_question', 'create_review',
  'create_teacher_invite', 'create_test', 'create_test_question', 'create_unit', 'delete_assignment',
  'delete_question', 'delete_unit', 'delete_unit_into', 'dismiss_attention', 'dismiss_watch', 'duplicate_question', 'duplicate_review',
  'extend_deadline', 'extend_student_deadline', 'finalize_assignment', 'get_assessment_live', 'get_assessment_result',
  'get_attempt', 'get_lab_attempt', 'hand_in_lab_attempt', 'hide_past_due_items', 'join_class', 'make_calendar_feed',
  'merge_courses', 'move_activity', 'move_skill', 'move_student_period', 'my_calendar_feed', 'my_new_results', 'my_no_school_days', 'my_test_skills',
  'next_card', 'override_grade', 'override_test_score', 'pause_student', 'publish_review', 'open_assessment_attempt', 'assessment_page_asked', 'let_students_back_in', 'students_waiting_to_get_in', 'publish_test',
  'reactivate_question', 'record_assessment_event', 'record_connection_lost', 'record_lab_score',
  'record_practice_event', 'redeem_teacher_invite', 'release_held_question', 'release_test_results',
  'remove_assignment_objective', 'remove_lab_activity', 'remove_student', 'remove_test', 'rename_unit',
  'reorder_units', 'reset_tutorials', 'restore_student', 'revoke_teacher_invite', 'rotate_join_code',
  'save_assessment_answer', 'save_lab_progress', 'set_assignment_reference_sheets', 'set_course_color',
  'set_current_unit', 'set_extra_time', 'set_formative_due_date', 'set_join_code_status', 'set_lab_activity_archived',
  'set_lab_assignment_archived', 'set_lab_student_deadline', 'set_review_objectives', 'set_test_archived',
  'set_test_attempt_counts', 'set_test_items', 'set_test_period_archived', 'set_test_student_time', 'share_skill',
  'show_hidden_item', 'start_assessment_attempt', 'start_attempt', 'start_lab_attempt', 'submit_assessment_attempt',
  'submit_for_student', 'submit_response', 'turn_off_calendar_feed', 'unarchive_assignment', 'unarchive_class',
  'unarchive_objective', 'unarchive_review', 'unpause_student', 'unpublish_review', 'unpublish_test', 'unshare_skill',
  'update_assignment', 'update_class', 'update_course', 'update_lab_assignment', 'update_my_profile',
  'update_objective', 'update_period', 'update_question', 'update_review', 'update_test', 'update_test_period',
  // The school calendar (docs/due-days-design.md Part C).
  'add_day_type', 'apply_calendar_moves', 'calendar_moves', 'clear_school_day_marks', 'copy_last_year_calendar',
  'delete_day_type', 'delete_day_type_time_set', 'fill_school_year', 'keep_calendar_times', 'link_school_period', 'mark_school_days',
  'next_class_meetings', 'period_meeting', 'record_school_calendar_sync_error', 'save_day_type_times',
  'save_school_calendar', 'set_item_due_day', 'sync_school_calendar',
  // Gradebook categories and course defaults (docs/one-page-builder-design.md §9).
  'apply_course_defaults_to_drafts', 'course_defaults_of', 'course_draft_counts', 'save_course_defaults',
  'save_gradebook_categories', 'set_item_category',
  // The assessment page (docs/one-page-builder-design.md §4–§5, steps 3 and 4).
  // After a score (docs/after-score-design.md).
  'answer_missed_card', 'assessment_missed_stats', 'my_missed_skills', 'my_missed_work', 'next_missed_card', 'points_back_earners',
  'assessment_code_locks', 'assessment_needs_code', 'assessment_reached', 'assign_assessment', 'copy_settings_to_periods',
  // After assigning (step 5).
  'duplicate_assessment',
  'let_student_try_code_again', 'new_assessment', 'save_assessment_period', 'save_assessment_settings',
  'set_assessment_access_code',
  // Late and missing work (step 6).
  'apply_late_policy', 'discard_late_policy_draft', 'late_policy_of', 'save_late_policy_draft', 'set_late_waiver', 'set_not_finished',
  // Class-wide attempts (step 7).
  'set_test_attempts',
  // Who has seen the right answers (builder-2 review).
  'test_answers_seen',
  // The practice page (step 9).
  'save_practice_lock', 'save_practice_settings',
  // Printing (step 10).
  'create_print_set', 'record_paper_score',
  // The Hard-card rule, switched off (docs/game-mode-path-rule-design.md).
  'set_question_difficulty',
  // Help: problems and ideas, and questions students report (docs/help-design.md).
  'dismiss_question_notes', 'help_inbox', 'help_waiting', 'join_help', 'my_help', 'report_question', 'send_help',
  'set_help_status', 'split_help', 'teacher_question_notes', 'undo_help_status',
  // Canvas course import, phase 1 (docs/canvas-course-import-plan.md).
  'begin_course_import', 'cancel_course_import', 'claim_course_import', 'course_import_uploaded', 'fail_course_import',
  'fail_course_item', 'finish_course_import', 'import_course_item', 'save_course_import_choices', 'stage_course_import',
  'start_course_import',
  // Canvas import of pictures (P2).
  'save_course_import_pictures',
  // Unit videos (docs/unit-videos-design.md, V1).
  'assign_video', 'duplicate_video', 'mark_video_watched', 'new_video', 'remove_video', 'replace_video_link', 'save_video_progress',
  'save_video_settings', 'set_video_archived', 'set_video_assignment_archived', 'set_video_duration',
  'set_video_student_due', 'update_video_assignment',
  // Unit videos, V2: questions, answers and extra tries.
  'add_video_question', 'add_video_question_from_bank', 'answer_video_question', 'move_video_question', 'my_video_questions',
  'remove_video_question', 'save_video_question_to_bank', 'set_video_student_extra_tries', 'update_video_question',
  // Unit videos, V3: changes waiting to be applied, excuse, links that stopped working.
  'apply_video_changes', 'clear_video_problem', 'report_video_problem', 'set_video_excused', 'set_video_student_excused',
  'undo_video_changes', 'video_pending_of',
  // Message students: a teacher reads their own active students' emails.
  'student_emails',
  // Game mode, step 2: the Quest look (docs/game-mode-design.md, GQ1).
  'save_game_settings', 'set_practice_look', 'my_stars',
  'class_star_activity', 'student_star_weeks', 'period_race', 'course_period_race',
  // Number answers (docs/number-and-picture-questions-design.md, N1).
  'create_number_question', 'submit_number_response', 'update_number_question',
  // Number answers in quizzes and tests (N2).
  'create_test_number_question', 'save_assessment_number_answer',
  // Pictures in questions (P1).
  'set_question_pictures',
  // Number answers in unit videos (N4).
  'answer_video_number_question',
  // Rich text in questions (R1b).
  'set_question_rich_text', 'set_video_question_rich_text',
  'set_question_feedback', 'save_answer_feedback', 'set_question_part_points', 'accept_test_answer', 'test_wrong_answers',
  // Files and pictures stored in STEMwise (R2).
  'forget_content_file', 'my_storage', 'register_content_file',
  // Resources in units (R3).
  'duplicate_resource', 'new_resource', 'remove_resource', 'save_resource', 'set_resource_links', 'set_resource_visible',
  // R4: pinned resources and the syllabus.
  'set_resource_pinned', 'save_syllabus', 'set_syllabus_options', 'syllabus_of',
  // R5: Canvas pages, assignments, the syllabus and files.
  'fill_course_page', 'import_course_page', 'save_course_import_files',
  // U1: show and hide from the Units list.
  'set_unit_visibility',
  // U2: headings, text and unit overviews.
  'new_unit_note', 'remove_unit_note', 'save_unit_note', 'save_unit_overview', 'set_unit_note_visible',
  // U3: link and file items.
  'new_unit_file', 'new_unit_link', 'save_unit_link',
  // U4: the student's class page (scheduled work, "✓ Opened").
  'mark_resource_opened', 'my_upcoming_work',
  // U5: where a class's students start (List or Week by week).
  'set_student_unit_view',
  // Matching, order, sort and click the picture in practice.
  'submit_given_response',
  // Whether a class's students may switch between the two.
  'set_student_unit_view_switch',
  // U6: the Canvas import's headings, links and home-page tables, and its two choices.
  'import_course_note', 'save_course_import_options',
  // The Canvas import's grade setup.
  'save_course_import_grades',
  // Rubrics and announcements from a Canvas course.
  'import_course_news', 'import_course_rubric',
  // All that apply (K2).
  'create_choices_question', 'update_choices_question', 'create_test_choices_question',
  'submit_choices_response', 'save_assessment_choices_answer',
  // Fill in the blanks (K3).
  'create_blanks_question', 'update_blanks_question', 'create_test_blanks_question',
  'submit_blanks_response', 'save_assessment_blanks_answer',
  // Typed answers, and answers on paper or in a file: their questions, a student's answer, and the teacher's points.
  'create_spec_question', 'update_spec_question', 'create_test_spec_question', 'save_assessment_given_answer', 'grade_test_answer',
  // K5: shared passages.
  'create_passage', 'update_passage', 'revise_passage', 'delete_passage', 'set_question_passage', 'passages_for_questions',
  // Pictures in unit-video questions.
  'set_video_question_pictures', 'video_question_picture_files',
  // GS3: extra credit for stars.
  'save_star_extra_credit', 'star_extra_credit_grades', 'my_star_extra_credit',
  // Safer Assign: Undo and Unassign (docs/safer-assign-design.md).
  'unassign_period',
  // Photo hand-in, H1 (docs/hand-in-grader-calendar-design.md): the item, a student's pages, handing in.
  'new_hand_in', 'save_hand_in', 'save_photo_sharpness', 'save_hand_in_file_types', 'remove_hand_in', 'set_hand_in_archived', 'assign_hand_in',
  'update_hand_in_assignment', 'set_hand_in_assignment_archived', 'set_hand_in_student_due', 'add_hand_in_page',
  'arrange_hand_in_pages', 'remove_hand_in_page', 'hand_in_work', 'start_hand_in_again', 'begin_hand_in_stitch',
  'finish_hand_in_stitch', 'dismiss_hand_in_attention',
  // H2: the phone handoff (the computer's side; the phone's three are also anon's).
  'start_hand_in_phone', 'stop_hand_in_phone', 'claim_hand_in_phone_pages', 'drop_hand_in_phone_page', 'hand_in_phone_state',
  'redeem_hand_in_phone_code', 'hand_in_phone_info', 'add_hand_in_phone_page',
  // G1: the grader (scores, marks, saved comments, when students see scores).
  'save_hand_in_grade', 'save_hand_in_mark', 'remove_hand_in_mark', 'save_teacher_comment', 'remove_teacher_comment',
  'save_hand_in_results_release', 'release_hand_in_results', 'my_hand_in_feedback',
  // Cleaning up unused pictures and files: the teacher's log.
  'my_file_cleanups',
  // Parents (20270215120100): the student's family code, the parent's link and read-only view.
  'my_family', 'my_linked_students', 'parent_student_view', 'student_parents', 'remove_parent_link',
  // The class grade: a student's own, one student's for their teacher, and the Grades table's setup.
  'my_class_grade', 'student_class_grade', 'class_grade_setup', 'set_item_points',
  // Points or percent on the Grades page: the class's default and an item's own.
  'set_course_grade_view', 'set_item_grade_view',
  // Group the Grades page by period, or not.
  'set_course_grades_by_period',
  // Excused work, for every kind of item.
  'set_work_excused',
  // Fill in empty scores, and curve scores.
  'set_score_changes',
  // Type grades and statuses in the gradebook's cells.
  'set_grade_entries',
  // Hide an assessment's or hand-in's scores from students.
  'set_scores_hidden',
  // Student view: each period's Test student.
  'only_test_student_started', 'open_test_student', 'reset_test_students', 'test_students_of',
  // Letter grades: the admin's settings, the class's switch, and what a class uses.
  'admin_grading', 'save_grading_draft', 'apply_grading', 'undo_grading_draft', 'clear_course_grading',
  'set_course_letters', 'course_grading_view',
  // Drop the lowest: a class's own categories.
  'save_drop_draft', 'apply_drops', 'undo_drops',
  // Category weights wait for a click.
  'save_categories', 'apply_weights', 'undo_weights',
  // Needs grading: a teacher's handed-in work with no score yet.
  'work_to_grade',
  // Answers in a file, and photos of paper answers.
  'add_answer_page', 'remove_answer_page', 'my_paper_photos',
  // Semesters: the admin's dates, what a class runs, and where an item counts.
  'admin_terms', 'save_term_dates', 'clear_term_dates', 'set_course_runs', 'set_item_term', 'item_term_view',
  // Closing a semester.
  'semester_state', 'mark_semester_ready', 'undo_semester_ready', 'request_semester_update', 'admin_closing', 'close_semester',
  'reopen_semester', 'decide_semester_update', 'my_semester_grades', 'closed_units',
  'admin_semester_rules', 'save_semester_rules', 'apply_semester_rules', 'undo_semester_rules', 'save_quarter_dates', 'late_work_closed',
  // Save changes: edits to open work wait on the page, then go out together.
  'keep_unsaved_edits', 'open_work_version', 'create_held_question', 'save_open_work', 'reading_version',
  // The class's Overview for students and parents: contact details, added dates, and its readers.
  'class_overview_setup', 'delete_course_date', 'family_class_overview', 'family_reading', 'family_syllabus', 'my_class_overview',
  'save_course_date', 'save_teacher_contact',
  // Home, class news and the News list (docs/home-news-design.md).
  'save_class_post', 'stop_class_post', 'delete_class_post', 'teacher_class_posts', 'class_post_unseen', 'my_class_news', 'see_class_posts',
  'unsee_class_post', 'family_class_news', 'read_all_news', 'open_news', 'save_news_choices', 'set_show_seen', 'dismiss_student_from_home',
  'dismiss_from_home', 'put_back_on_home', 'teacher_day', 'teacher_dated_work', 'teacher_news_events', 'my_scores',
  // The score so far, while answers are being graded (docs/review/score-so-far.md).
  'my_score_news', 'test_scores_so_far', 'my_test_hand_graded',
  // The Grades page: the student's, a linked observer's, and how the class did on a score.
  'mark_grades_seen', 'my_grades_page', 'my_score_comparison', 'observer_class_grades', 'observer_grades_page', 'observer_score_comparison',
  'observer_missed_skills', 'observer_missed_work',
  'set_hide_comparisons', 'set_score_comparison',
  // Notes: slides, the handout, the answer key and videos (docs/notes-design.md).
  'new_notes', 'rename_notes', 'save_notes_part', 'save_notes_sharing', 'set_notes_periods',
  'new_made_notes', 'save_notes_slide', 'remove_notes_slide', 'order_notes_slides', 'read_made_notes', 'save_my_notes',
  'save_notes_video', 'remove_notes_video', 'order_notes_videos', 'save_notes_video_sharing',
  // Rubrics (docs/review/rubrics.md).
  'create_rubric', 'save_rubric', 'copy_rubric', 'share_rubric', 'set_rubric_archived', 'delete_rubric', 'shared_rubrics', 'other_teachers',
  'rubric_uses', 'update_rubric_uses', 'grade_hand_in', 'regrade_hand_in', 'my_hand_in_self_score', 'send_hand_in_self_score',
  'grade_test_answer_rubric', 'observer_hand_in_rubric',
  // Co-teachers and helpers, private notes, and who is grading what (docs/co-teachers-design.md).
  'add_class_teacher', 'change_class_teacher', 'remove_class_teacher', 'leave_class', 'hand_over_class', 'dismiss_class_notice', 'set_class_work_on_home',
  'class_access', 'class_teachers', 'class_teacher_names', 'my_shared_classes', 'my_class_teachers',
  'student_notes_of', 'student_note_counts', 'notes_while_grading', 'add_student_note', 'delete_student_note', 'show_note_while_grading', 'grading_open', 'hand_in_history',
  // The school office invites observers (docs/observers-design.md); joining and sign-in links are also anon's.
  'accept_observer_invitation', 'add_invited_student', 'add_office_staff', 'am_i_office', 'cancel_observer_invitation', 'confirm_observer_email',
  'make_observer_invitations', 'make_observer_sign_in_link', 'observer_invitation_info', 'observer_new_scores', 'observer_sign_in_link_name', 'observer_work',
  'office_observers', 'office_staff_list', 'office_students', 'prove_my_email', 'remake_observer_invitation', 'remove_office_staff',
  'save_school_office', 'school_office_contact', 'set_invited_student', 'set_observer_student', 'student_observers', 'use_observer_sign_in_link',
  // A class's bone list for the bone labs (docs/labs/dissection-lab.md).
  'class_bone_list', 'lab_bone_list', 'save_bone_list',
  // Admin › People (docs/admin-pages-design.md). check_sign_in runs before every request.
  'admin_people', 'admin_person', 'admin_set_sign_in', 'admin_sign_out_everywhere', 'admin_rename_person', 'admin_change_email', 'admin_set_admin',
  'check_sign_in',
  // Who gets it, and student groups (docs/review/some-students.md).
  'set_who_gets_it', 'change_who_gets_it', 'choose_who_next', 'set_dates_for_students', 'clear_dates_for_students',
  'save_group_set', 'delete_group_set', 'save_groups', 'set_on_list', 'set_keep_apart', 'my_groups', 'pick_teams', 'pick_team',
  'my_hand_in_group', 'set_group_member_score',
  // Admin › Classes: moving a class to another teacher.
  'admin_classes', 'admin_teachers', 'admin_move_classes', 'admin_undo_move', 'my_moved_classes', 'set_moves_seen',
  // School years: making classes, copying one, closing (migrations 20271015120000 to 20271018120000)
  'admin_drop_planned_class', 'admin_give_planned_class', 'admin_make_classes', 'admin_planned_classes', 'admin_remind_teachers', 'admin_year_classes', 'admin_class_meets',
  'admin_set_meets', 'admin_start_list', 'admin_years', 'ask_to_change_grade',
  'class_copy_choices', 'my_class_years', 'close_school_year', 'copy_class', 'reopen_closed_class',
  'reopen_school_year', 'save_school_year', 'show_questions_after_close', 'show_test_questions_after_close',
  'undo_class_copy', 'undo_library_practice', 'library_practice_content', 'add_library_check', 'undo_library_check', 'library_check_content', 'add_library_notes', 'undo_library_notes', 'library_notes_content',
  'add_library_test', 'undo_library_test', 'library_test_content', 'draw_library_question', 'swap_library_question', 'confirm_library_questions', 'my_class_grades', 'observed_class_years',
  // Many schools (docs/many-schools-design.md): the school being used, and changing it.
  'my_schools', 'choose_school', 'schools_waiting', 'class_elsewhere', 'school_logo',
  // Admin › Your school: name and look, the school's calendar, and choices for classes.
  'school_settings', 'save_school_look', 'check_school_choices', 'save_school_choices', 'undo_school_choices', 'class_choices_fixed',
  'teachers_calendars', 'use_calendar_for_school', 'stop_school_calendar', 'school_calendar_use', 'school_calendar_keeper',
  // STEMwise staff.
  'am_i_staff', 'staff_schools', 'staff_add_school', 'staff_save_school', 'staff_set_agreement', 'staff_agreement', 'staff_invite_admin',
  'staff_cancel_invite', 'staff_turn_off', 'staff_turn_on', 'staff_list', 'staff_add', 'staff_remove', 'staff_record_list', 'staff_help',
  'staff_help_done', 'pass_help_on',
  // Lessons: an answer to one of the six questions, or what they wrote after them.
  'answer_lesson_question',
  // Attendance and conduct (docs/attendance-conduct-design.md).
  'student_record', 'student_missed_days', 'invite_observers', 'set_observer_relation', 'set_invited_relation', 'office_observer_relations',
  // A lab's written proof, read by a teacher.
  'proofs_to_read', 'save_lab_reading',
].sort();
// The daily calendar sync has no session: anon, and each refuses without the sync key.
// The hand-in phone (H2) has no session either: each refuses without a live code.
// The daily cleanup of unused pictures and files likewise (claim and finish need the
// key; file_cleanup_may_remove is the bucket's rule for Storage's removal as anon).
const ANON_RPCS = [
  'add_hand_in_phone_page', 'calendar_feed', 'calendars_to_sync', 'check_sign_in', 'claim_unused_files', 'file_cleanup_may_remove',
  'finish_file_cleanup', 'hand_in_phone_info', 'join_as_observer', 'keep_alive',
  // Joining as an observer, or a one-time sign-in link: the code or link is what they have. And the office's phone and email.
  'observer_invitation_info', 'observer_sign_in_link_name',
  'record_school_calendar_sync_error_by_key', 'redeem_hand_in_phone_code', 'school_logo', 'school_office_contact', 'sync_school_calendar_by_key', 'use_observer_sign_in_link',
];
const RLS_HELPERS = [
  // An owner's classes that the school office moved to another teacher.
  'given_away_class_ids', 'given_away_course_ids', 'gave_away',
  // A picture sent with Help: its sender, and an admin.
  'help_picture_for_admin', 'help_picture_unused', 'help_picture_upload_ok',
  // A teacher's Test students, hidden from everything they read unless asked for.
  'left_out_students',
  'can_read_assignment', 'can_read_objective', 'can_watch_assessment', 'can_read_review', 'can_read_test', 'can_read_test_attempt', 'has_enrollment', 'has_history',
  'is_active_student', 'is_admin', 'is_class_teacher', 'is_course_student', 'is_lab_attempt_teacher', 'is_teacher', 'my_time_multiplier', 'question_held',
  // Security definer for my_tests: a student's own count of a test's questions.
  'test_question_count',
  'results_released', 'teaches_student',
  // 8c: the student's own channel, override-aware scores and the attempt
  // that counts, and a student's own settings for my_tests.
  'can_follow_attempt', 'test_attempt_score', 'test_counted_attempt',
  'my_test_close_at', 'my_test_multiplier', 'my_test_opens_at',
  // Step 6: the class policy, waivers and late-aware scores for the grade views.
  'class_late_policy', 'late_policy', 'late_waived', 'practice_policy_grade', 'test_attempt_graded',
  // Step 7: the wait before a student's next attempt (their own or their
  // teacher's), and whether practice retakes are open.
  'test_next_attempt_at', 'test_practice_open',
  // The upload policy on the course-imports bucket.
  'can_upload_course_import',
  // Unit videos: a student with the video open in an active period.
  'can_watch_video',
  // V2: a video's score (the student's own, or their teacher's view) and
  // whether it counts toward the grade, for the video views.
  'video_is_graded', 'video_scores',
  // P1: who can see a question's picture (its row, and its file), who may
  // upload one (a teacher with room), and whether a file is unused (only then removed).
  'can_see_question_picture', 'can_see_question_picture_file', 'question_picture_unused', 'question_picture_upload_ok',
  // R2: who can see a stored file (by the item that uses it), who may upload
  // (a teacher with room), and whether a file is unused (only then removed).
  'can_see_content_file', 'can_see_content_item', 'can_see_content_object', 'content_object_unused', 'content_upload_ok',
  // R3: a resource is read by its teacher, and by its class's students once shown.
  'can_read_resource',
  // R4: a syllabus is read by its teacher, and by its class's students once shown.
  'can_read_syllabus',
  // U1: a unit shown to students (hidden, or not yet at its date: nothing in it is read).
  'practice_unit_shown', 'unit_shown',
  // U2: a heading or text is read by its teacher, and by its class's students once shown (in a shown unit).
  'can_read_finished', 'can_read_note',
  // Dec 20 answer: a hidden heading or text has no placement row for students.
  'note_shown',
  // K5: who can read a passage (its teacher, or a student given one of its questions).
  'can_read_passage', 'can_read_question_passage',
  // Pictures in unit-video questions: who can see one (its row, and its file).
  'can_see_video_question_picture',
  // Hand-ins: a student with it open; the hand-ins bucket's upload, read and delete rules.
  'can_see_hand_in', 'can_upload_hand_in', 'can_read_hand_in', 'can_remove_hand_in_file',
  // After a score: the points practice earned back (the student's own, or their teacher's view).
  'points_back',
  // Co-teachers and helpers: the classes, periods, students and owners they've been given, and whether one thing is in them.
  'shared_class_ids', 'shared_course_ids', 'shared_student_ids', 'shared_teacher_ids', 'shares',
  // Many schools: an admin's own school, its people and classes, and a teacher's classes at another school.
  'my_school', 'my_school_people', 'my_school_courses', 'my_school_calendar_ids', 'schools_aside', 'classes_aside',
  // Who gets it: the student was given this work, and it's open for them.
  'is_given', 'opens_for', 'open_to',
];
// Called by the statistics views, which run as the signed-in teacher.
const VIEW_HELPERS = [
  // Number answers: reading the plain form (the question stats group equal answers).
  'number_value',
  'current_school_year', 'school_year_for', 'test_extra_minutes', 'test_student_close_at', 'test_student_multiplier',
  // Step 6: the late rules.
  'late_points', 'late_score', 'missing_grade', 'test_student_due_at',
  // Step 7: attempts allowed and used, and the score that counts.
  'test_attempts_allowed', 'test_attempts_used', 'test_counted_score',
  // Step 9: when a practice grade locks, and the score it locked at.
  'practice_lock_at', 'practice_pct_at_lock',
  // Labs a teacher reads: a redo waiting to be read leaves the score in the grade.
  'lab_is_read',
  // A practice's % over time, with work carried from another period.
  'practice_steps',
  // Hand-ins: a student's own due time and last time to hand in.
  'hand_in_due_at', 'hand_in_close_at',
];
const DEFERRED_TRIGGER_FUNCTIONS = [
  'tg_check_assignment_has_objectives', 'tg_check_deadline_consistency', 'tg_check_enrollment_events',
  'tg_check_join_code_archived', 'tg_check_objective_archive', 'tg_check_override_note',
  'tg_check_pool_assignment', 'tg_check_pool_assignment_objectives', 'tg_check_pool_class',
  'tg_check_pool_questions', 'tg_check_question_valid', 'tg_check_review_has_activity', 'tg_check_review_integrity',
  'tg_check_shared_skill',
];
const VIEWS = [
  'assessment_item_stats', 'assessment_skill_stats', 'assignment_summary', 'class_progress_summary', 'grade_sync_states', 'gradebook_cells', 'hand_in_cells', 'hand_in_gradebook_cells', 'held_questions', 'lab_gradebook_cells', 'my_assignments', 'my_attempt_history',
  'my_grade_history', 'my_hand_ins', 'my_lab_assignments', 'my_recent_answers', 'my_tests', 'my_video_assignments', 'practice_answers', 'skill_proficiency_by_period', 'skill_question_stats', 'student_assignment_grades', 'student_inactive', 'student_missing_work', 'student_objective_fluency', 'student_objective_progress', 'student_skill_status',
  'student_speed_flags', 'student_struggling', 'student_watch_list', 'test_gradebook_cells', 'video_gradebook_cells',
];

let s;
before(async () => {
  s = await Session.open('catalog');
});
after(async () => {
  await s.close();
});

test('206 tables, all with RLS enabled', async () => {
  const rows = await s.query(`select c.relname, c.relrowsecurity from pg_class c
    join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`);
  assert.equal(rows.length, 206);
  assert.deepEqual(rows.filter((r) => !r.relrowsecurity).map((r) => r.relname), []);
});

test('RLS policies are SELECT-only and cover every table except the two wrong-code logs, the log of hand-in scores, what a teacher just chose, and what only functions read about schools', async () => {
  const nonSelect = await s.query(`select tablename, policyname, cmd from pg_policies
    where schemaname = 'public' and cmd <> 'SELECT'`);
  assert.deepEqual(nonSelect, []);
  const uncovered = await s.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r'
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname)
    order by 1`);
  assert.deepEqual(uncovered.map((r) => r.relname), ['enrollment_code_attempts', 'hand_in_code_guesses', 'hand_in_score_log', 'school_choice_changes', 'school_choice_undo', 'school_logos', 'school_members',
    'school_papers', 'schools', 'staff_record', 'stemwise_staff', 'work_who_next']);
});

test('authenticated: SELECT on 175 tables (not calendar_feeds, parent_family_codes or work_who_next) + teacher_invitations without code_hash; no other table privilege', async () => {
  const full = await s.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'SELECT')`);
  assert.equal(full.length, 175);
  assert.ok(!full.some((r) => ['calendar_feeds', 'enrollment_code_attempts', 'parent_family_codes', 'teacher_invitations'].includes(r.relname)));
  const cols = await s.query(`select column_name from information_schema.column_privileges
    where grantee = 'authenticated' and table_schema = 'public' and table_name = 'teacher_invitations'
      and privilege_type = 'SELECT' order by 1`);
  assert.equal(cols.length, 8);
  assert.ok(!cols.some((c) => c.column_name === 'code_hash'));
  const writes = await s.query(`
    select c.relname, p.privilege from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) as p(privilege)
     where n.nspname in ('public', 'private') and c.relkind in ('r', 'v')
       and has_table_privilege('authenticated', c.oid, p.privilege)
    union all
    select c.relname, 'column ' || p.privilege from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      cross join unnest(array['INSERT','UPDATE','REFERENCES']) as p(privilege)
     where n.nspname in ('public', 'private') and c.relkind in ('r', 'v')
       and has_any_column_privilege('authenticated', c.oid, p.privilege)`);
  assert.deepEqual(writes, []);
});

test('anon and service_role: no table, column, sequence or private-schema access; anon executes only calendar_feed, keep_alive, the calendar sync, the hand-in phone, joining as an observer and the check before every request; service_role only that check', async () => {
  for (const role of ['anon', 'service_role']) {
    const tables = await s.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'S')
        and (has_table_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
             or has_any_column_privilege($1, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES'))`, [role]);
    assert.deepEqual(tables, [], `${role} has table access`);
    const fns = await s.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and has_function_privilege($1, p.oid, 'EXECUTE') order by 1`, [role]);
    assert.deepEqual(fns.map((f) => f.proname), role === 'anon' ? ANON_RPCS : ['check_sign_in'], `${role} can execute functions`);
    const [{ usage }] = await s.query(`select has_schema_privilege($1, 'private', 'USAGE') as usage`, [role]);
    assert.equal(usage, false);
  }
});

test('authenticated can execute exactly the 647 RPCs, 77 RLS helpers and 19 view helpers; no function is executable by PUBLIC', async () => {
  const rows = await s.query(`select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'EXECUTE')
    order by 1, 2`);
  assert.deepEqual(rows.filter((r) => r.nspname === 'public').map((r) => r.proname), RPCS);
  assert.deepEqual(rows.filter((r) => r.nspname === 'private').map((r) => r.proname), [...RLS_HELPERS, ...VIEW_HELPERS].sort());
  const publicExec = await s.query(`select n.nspname, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    cross join lateral aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
    where n.nspname in ('public', 'private') and a.grantee = 0 and a.privilege_type = 'EXECUTE'`);
  assert.deepEqual(publicExec, []);
});

test('keep_alive: anon can call it, and it runs as the caller (security invoker)', async () => {
  await s.begin();
  try {
    await s.query('set local role anon');
    const [{ keep_alive }] = await s.query('select public.keep_alive()');
    assert.equal(keep_alive, true);
  } finally {
    await s.rollback();
  }
  const [{ prosecdef }] = await s.query(`select p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'keep_alive'`);
  assert.equal(prosecdef, false);
});

test('function security configuration', async () => {
  const fns = await s.query(`select n.nspname, p.proname, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) as owner
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private')`);
  assert.ok(fns.every((f) => f.owner === 'postgres'), 'every function is owned by postgres');
  assert.deepEqual(
    fns.filter((f) => !(f.proconfig || []).some((c) => c === 'search_path=""')).map((f) => f.proname),
    [],
    "every function sets search_path = ''",
  );
  const definers = fns.filter((f) => f.prosecdef).map((f) => `${f.nspname}.${f.proname}`).sort();
  const expected = [
    // Runs as the caller: a student reads only what row security already lets them.
    ...RPCS.filter((n) => n !== 'reading_version').map((n) => `public.${n}`),
    ...ANON_RPCS.filter((n) => n !== 'keep_alive' && !RPCS.includes(n)).map((n) => `public.${n}`),
    ...RLS_HELPERS.map((n) => `private.${n}`),
    'private.handle_new_user',
    // Kept, but nobody may call them: students no longer make observer codes.
    'public.link_family_code', 'public.make_family_code',
    // Writes a grade's history, which nobody else may.
    'private.log_grade_change',
    // Writes who gave a hand-in's score, which nobody else may.
    'private.tg_hand_in_score_log',
    // Asked only inside can_see_content_item: what a linked parent may open.
    'private.family_can_read',
    // When a thing in Materials last changed: run inside a teacher's own change to what's kept beside it.
    'private.tg_activity_changed', 'private.tg_skill_changed', 'private.tg_skill_question_changed',
    // Who gets it and groups: run inside a teacher's or a student's own change.
    'private.hand_in_group', 'private.tg_group_work', 'private.tg_groups_follow_enrollment', 'private.tg_only_given',
    'private.tg_member_score_worth', 'private.tg_share_grade', 'private.tg_share_stitch', 'private.tg_who_joins', 'private.tg_work_assigned', 'private.tg_work_unassigned',
    ...DEFERRED_TRIGGER_FUNCTIONS.map((n) => `private.${n}`),
    // Refuses changes to a closed class, whose rows the caller may not be able to read.
    'private.tg_closed_class',
  ].sort();
  assert.deepEqual(definers, expected);
});

// Deferred constraint triggers fire at COMMIT, outside the definer RPC, as the
// caller's role. Their functions must be SECURITY DEFINER (migration 13).
// Priced as free, a check can be run on every row in the database before the
// id is looked up (migration 20270101120000). "create or replace" resets it.
test('the functions row security asks are priced as slow, so ids are looked up first', async () => {
  const rows = await s.query(`
    select distinct p.oid::regprocedure::text as name, p.procost as cost
      from pg_catalog.pg_proc p
      join pg_catalog.pg_policies pol on coalesce(pol.qual, '') || coalesce(pol.with_check, '') ~ ('private\\.' || p.proname || '\\(')
     where p.pronamespace = 'private'::regnamespace`);
  assert.ok(rows.length >= 16, `${rows.length} found`);
  assert.deepEqual(rows.filter((r) => Number(r.cost) < 1000), []);
});

test('every deferrable constraint trigger runs a SECURITY DEFINER function', async () => {
  const rows = await s.query(`select distinct p.proname, p.prosecdef from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and t.tgdeferrable and not t.tgisinternal order by 1`);
  assert.deepEqual(rows.map((r) => r.proname), [...DEFERRED_TRIGGER_FUNCTIONS].sort());
  assert.ok(rows.every((r) => r.prosecdef));
});

test('32 views, all security_invoker and readable by authenticated only', async () => {
  const rows = await s.query(`select c.relname, c.reloptions, has_table_privilege('authenticated', c.oid, 'SELECT') as sel
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v' order by 1`);
  assert.deepEqual(rows.map((r) => r.relname), VIEWS);
  assert.ok(rows.every((r) => (r.reloptions || []).includes('security_invoker=true') && r.sel));
});

test('a new table created by postgres in public gets no API privileges (Supabase defaults neutralised)', async () => {
  await s.begin();
  try {
    await s.query('create table public.zz_default_privilege_probe (id int)');
    const [{ granted }] = await s.query(`select
      has_table_privilege('anon', 'public.zz_default_privilege_probe', 'SELECT')
      or has_table_privilege('authenticated', 'public.zz_default_privilege_probe', 'SELECT')
      or has_table_privilege('service_role', 'public.zz_default_privilege_probe', 'SELECT') as granted`);
    assert.equal(granted, false);
  } finally {
    await s.rollback();
  }
});

// Documents a PostgreSQL rule rather than a STEMwise choice: schema-level
// ALTER DEFAULT PRIVILEGES cannot revoke the global default EXECUTE-to-PUBLIC,
// so a NEW function still starts executable by everyone. Every future migration
// that adds a function must revoke it explicitly (docs §8.1); the allowlist
// test above fails if one is missed.
test('known limitation: a new function still starts with EXECUTE for PUBLIC', async () => {
  await s.begin();
  try {
    await s.query('create function public.zz_default_privilege_probe() returns int language sql as $$ select 1 $$');
    const [{ anon }] = await s.query(`select has_function_privilege('anon', 'public.zz_default_privilege_probe()', 'EXECUTE') as anon`);
    assert.equal(anon, true);
  } finally {
    await s.rollback();
  }
});
