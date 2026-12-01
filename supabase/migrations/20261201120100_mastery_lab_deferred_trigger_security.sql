-- =============================================================================
-- Mastery Lab — 13: run deferred constraint-trigger checks as the owner
--
-- Defect (found when the suite first ran on a real PostgreSQL server with a
-- non-superuser "postgres" owner, as on Supabase; PGlite runs as a superuser
-- and skips privilege checks, which hid it):
--   Deferred constraint triggers fire at COMMIT, after the SECURITY DEFINER
--   RPC has returned. At that point current_user is the CALLER's role
--   ("authenticated" for PostgREST/Supabase requests), not postgres. The
--   trigger functions were SECURITY INVOKER, so:
--     1. calling private.assert_* helpers failed with
--        "permission denied for function ..." (authenticated has no EXECUTE on
--        them), breaking e.g. create_question/activate_question for teachers;
--     2. even with EXECUTE, their queries would have run under the caller's RLS
--        and seen only part of the data, making the backstops unreliable.
--
-- Correction: make every trigger function used by a DEFERRABLE constraint
-- trigger SECURITY DEFINER (owner postgres, search_path '' already set), so
-- the checks always run with full visibility, exactly as the immediate
-- triggers do inside the definer RPCs. These functions still have no EXECUTE
-- grants, and trigger functions cannot be called directly.
-- Immediate (non-deferred) triggers are unchanged: they fire inside the
-- SECURITY DEFINER RPCs (or privileged SQL) and already run as postgres.
-- =============================================================================

alter function private.tg_check_join_code_archived()        security definer;
alter function private.tg_check_enrollment_events()         security definer;
alter function private.tg_check_objective_archive()         security definer;
alter function private.tg_check_question_valid()            security definer;
alter function private.tg_check_pool_questions()            security definer;
alter function private.tg_check_review_integrity()          security definer;
alter function private.tg_check_pool_assignment()           security definer;
alter function private.tg_check_pool_class()                security definer;
alter function private.tg_check_assignment_has_objectives() security definer;
alter function private.tg_check_pool_assignment_objectives() security definer;
alter function private.tg_check_deadline_consistency()      security definer;
alter function private.tg_check_override_note()             security definer;

-- Belt and braces: these must never be executable by API roles.
revoke all on function
  private.tg_check_join_code_archived(),
  private.tg_check_enrollment_events(),
  private.tg_check_objective_archive(),
  private.tg_check_question_valid(),
  private.tg_check_pool_questions(),
  private.tg_check_review_integrity(),
  private.tg_check_pool_assignment(),
  private.tg_check_pool_class(),
  private.tg_check_assignment_has_objectives(),
  private.tg_check_pool_assignment_objectives(),
  private.tg_check_deadline_consistency(),
  private.tg_check_override_note()
from public, anon, authenticated, service_role;
