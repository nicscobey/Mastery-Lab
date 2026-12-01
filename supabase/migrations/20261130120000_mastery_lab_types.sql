-- =============================================================================
-- Mastery Lab — 01: extensions, schemas and enum types
-- Implements docs/database-design.md (specification Revision 11).
-- =============================================================================

-- pgcrypto supplies gen_random_bytes() and digest(). Supabase installs it in the
-- "extensions" schema; this is a no-op on a fresh Supabase project.
create extension if not exists pgcrypto with schema extensions;

-- "private" holds helpers, internal functions and trigger functions. It is NOT
-- exposed through the Supabase Data API. Only the RLS helper functions in it are
-- executable by "authenticated" (granted explicitly in migration 11).
create schema if not exists private;
revoke all on schema private from public;
comment on schema private is
  'Mastery Lab internal schema: RLS helpers, internal functions and trigger functions. Not exposed via the Data API.';

create type public.app_role as enum ('student', 'teacher', 'admin');
create type public.enrollment_status as enum ('active', 'removed');
create type public.enrollment_event as enum ('joined', 'removed', 'restored');
create type public.review_status as enum ('draft', 'published');
create type public.question_status as enum ('draft', 'active', 'archived');
create type public.assignment_mode as enum ('formative', 'graded');
create type public.attempt_status as enum ('in_progress', 'completed', 'abandoned');
create type public.attempt_end_reason as enum (
  'completed_by_student', 'student_removed', 'assignment_archived', 'class_archived'
);
create type public.finalization_method as enum ('teacher', 'scheduled');
create type public.discrepancy_kind as enum (
  'regrade', 'missing_snapshot', 'snapshot_objectives', 'snapshot_overall',
  'best_score', 'progress_best', 'response_order'
);
-- Decision (implementation round): enrollment_code_attempts records both class
-- join codes and teacher-invitation redemptions, rate-limited per kind.
create type public.code_attempt_kind as enum ('class_join', 'teacher_invite');
