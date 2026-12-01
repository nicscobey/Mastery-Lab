-- =============================================================================
-- Mastery Lab — 11: privileges (design §8)
--
--   anon          : nothing
--   service_role  : nothing on application tables, sequences or functions
--                   (the app never uses the service-role key)
--   authenticated : SELECT on 28 tables (teacher_invitations by column) and
--                   7 views; EXECUTE on 47 public RPCs and 9 RLS helpers;
--                   NO insert/update/delete/truncate/references/trigger.
--   postgres      : owner of everything; owner of all SECURITY DEFINER functions
-- =============================================================================

-- Start from nothing.
revoke all on all tables    in schema public  from anon, authenticated, service_role;
revoke all on all tables    in schema private from anon, authenticated, service_role;
revoke all on all sequences in schema public  from anon, authenticated, service_role;
revoke all on all sequences in schema private from anon, authenticated, service_role;
revoke all on all functions in schema public  from public, anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;

-- Future objects created by postgres in these schemas start with no API access.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema private
  revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema private
  revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public
  revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges for role postgres in schema private
  revoke execute on functions from public, anon, authenticated, service_role;

revoke all on schema private from public, anon, service_role;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- SELECT on 28 tables (enrollment_code_attempts is the only table not granted).
-- -----------------------------------------------------------------------------
grant select on
  public.profiles,
  public.user_roles,
  public.classes,
  public.class_join_codes,
  public.class_enrollments,
  public.class_enrollment_events,
  public.learning_objectives,
  public.questions,
  public.question_choices,
  public.question_answer_keys,
  public.reviews,
  public.review_objectives,
  public.assignments,
  public.assignment_objectives,
  public.assignment_student_deadlines,
  public.assignment_deadline_changes,
  public.assignment_progress,
  public.practice_attempts,
  public.attempt_items,
  public.question_responses,
  public.objective_mastery,
  public.mastery_snapshots,
  public.assignment_results,
  public.assignment_result_discrepancies,
  public.result_discrepancy_reviews,
  public.grade_overrides,
  public.grade_override_internal_notes
to authenticated;

-- teacher_invitations: every column except code_hash.
grant select (id, email, created_by, created_at, expires_at, accepted_at, accepted_by, revoked_at)
  on public.teacher_invitations to authenticated;

-- -----------------------------------------------------------------------------
-- SELECT on 7 views
-- -----------------------------------------------------------------------------
grant select on
  public.class_progress_summary,
  public.assignment_summary,
  public.student_assignment_grades,
  public.student_objective_progress,
  public.my_assignments,
  public.my_grade_history,
  public.my_attempt_history
to authenticated;

-- -----------------------------------------------------------------------------
-- EXECUTE on 47 public RPCs (each re-checks the caller's role internally)
-- -----------------------------------------------------------------------------
grant execute on function
  -- profile and accounts (4)
  public.update_my_profile(text),
  public.create_teacher_invite(text, interval),
  public.revoke_teacher_invite(uuid),
  public.redeem_teacher_invite(text),
  -- classes and enrollment (9)
  public.create_class(text, text, text),
  public.update_class(uuid, text, text, text),
  public.archive_class(uuid),
  public.unarchive_class(uuid),
  public.rotate_join_code(uuid),
  public.set_join_code_status(uuid, boolean, timestamptz),
  public.join_class(text),
  public.remove_student(uuid, uuid),
  public.restore_student(uuid, uuid),
  -- objectives (4)
  public.create_objective(text, text, text),
  public.update_objective(uuid, text, text, text),
  public.archive_objective(uuid),
  public.unarchive_objective(uuid),
  -- questions (7)
  public.create_question(uuid, text, text[], integer, text),
  public.update_question(uuid, uuid, text, text[], integer, text),
  public.activate_question(uuid),
  public.archive_question(uuid),
  public.reactivate_question(uuid),
  public.duplicate_question(uuid),
  public.delete_question(uuid),
  -- reviews (8)
  public.create_review(text, text),
  public.update_review(uuid, text, text),
  public.set_review_objectives(uuid, uuid[]),
  public.publish_review(uuid),
  public.unpublish_review(uuid),
  public.archive_review(uuid),
  public.unarchive_review(uuid),
  public.duplicate_review(uuid),
  -- assignments (8)
  public.create_assignment(uuid, uuid, public.assignment_mode, timestamptz, timestamptz, integer),
  public.update_assignment(uuid, timestamptz, integer),
  public.set_formative_due_date(uuid, timestamptz),
  public.extend_deadline(uuid, timestamptz, text),
  public.extend_student_deadline(uuid, uuid, timestamptz, text),
  public.delete_assignment(uuid),
  public.archive_assignment(uuid),
  public.unarchive_assignment(uuid),
  -- practice (4)
  public.start_attempt(uuid),
  public.get_attempt(uuid),
  public.submit_response(uuid, uuid),
  public.complete_attempt(uuid),
  -- grading (3)
  public.finalize_assignment(uuid),
  public.override_grade(uuid, uuid, numeric, text, text),
  public.acknowledge_result_discrepancy(uuid, uuid, text)
to authenticated;

-- -----------------------------------------------------------------------------
-- EXECUTE on the 9 RLS helpers (called by policies; private is not exposed)
-- -----------------------------------------------------------------------------
grant execute on function
  private.is_admin(),
  private.is_teacher(),
  private.is_class_teacher(uuid),
  private.is_active_student(uuid),
  private.has_enrollment(uuid),
  private.has_history(uuid),
  private.can_read_assignment(uuid),
  private.can_read_review(uuid),
  private.can_read_objective(uuid)
to authenticated;
