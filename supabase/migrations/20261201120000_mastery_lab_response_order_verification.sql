-- =============================================================================
-- Mastery Lab — 12: let finalization record corrupted response ordering
--
-- Defect (found in review after Revision 11):
--   assignment_results_last_seq_is_count required, unconditionally,
--     coalesce(last_eligible_response_seq, 0) = eligible_response_count.
--   That equality holds for every VALID history: response_seq is 1..n with no
--   gaps and answered_at never decreases, so the eligible responses are always
--   the prefix 1..k. For CORRUPTED history (a gap in response_seq, or an
--   answered_at that goes backwards — both impossible through the RPCs, but
--   possible through privileged SQL or a restore), private.finalize_student_core
--   correctly detected the problem and queued a 'response_order' discrepancy,
--   but the INSERT into assignment_results then violated this check. The
--   exception aborted finalize_assignment for the WHOLE class, and the
--   discrepancy was never recorded.
--
-- Correction (smallest safe change):
--   Keep the equality for every result that is not flagged, and allow it to
--   differ only when verification_mismatch is true. finalize_student_core
--   flags every response whose response_seq differs from its position or whose
--   answered_at is earlier than a previous response, so a result can only
--   reach this relaxation if a 'response_order' discrepancy was recorded.
--   (If response_seq is exactly 1..n and answered_at is non-decreasing, the
--   eligible set is a prefix and last_eligible_response_seq = count.)
--
-- Unchanged: response integrity. The unique (assignment_id, student_id,
-- response_seq) constraint and the question_responses insert trigger still
-- reject duplicates, gaps and out-of-order answered_at for every insert.
-- =============================================================================

alter table public.assignment_results
  drop constraint assignment_results_last_seq_is_count;

alter table public.assignment_results
  add constraint assignment_results_last_seq_is_count
  check (verification_mismatch or coalesce(last_eligible_response_seq, 0) = eligible_response_count);

comment on constraint assignment_results_last_seq_is_count on public.assignment_results is
  'Eligible responses are the gap-free prefix 1..k, so last_eligible_response_seq = eligible_response_count. '
  'Only a result flagged by verification (corrupted historical ordering, recorded as response_order '
  'discrepancies) may differ.';
