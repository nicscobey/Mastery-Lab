# STEMwise database design

This document describes the database implemented by the migrations in
`supabase/migrations/` (files `20261130120000` to `20261201120100`). It
consolidates specification revisions 7–11, the four decisions made during
implementation (§13) and two post-review corrections (§2.1). When this
document and the SQL disagree, the SQL is the source of truth, and the
disagreement is a bug to fix.

## Contents

1. [Overview](#1-overview)
2. [Migration files](#2-migration-files)
3. [Security model](#3-security-model)
4. [Business rules](#4-business-rules)
5. [Tables and relationships](#5-tables-and-relationships)
6. [Locking protocol](#6-locking-protocol)
7. [RPC functions](#7-rpc-functions)
8. [Grants](#8-grants)
9. [Row-level security](#9-row-level-security)
10. [Finalization and verification](#10-finalization-and-verification)
11. [Views](#11-views)
12. [Invariants](#12-invariants)
13. [Decisions made during implementation](#13-decisions-made-during-implementation)
14. [Deferred items and known limitations](#14-deferred-items-and-known-limitations)
15. [Testing](#15-testing)
16. [Supabase assumptions and manual configuration](#16-supabase-assumptions-and-manual-configuration)

---

## 1. Overview

Teachers create classes and reviews made of learning objectives, each backed
by a pool of multiple-choice questions. They assign reviews to classes in one
of two modes:

- **Formative:** practice only, with an optional due date.
- **Graded:** a deadline, extensions, a finalized grade and grade overrides.

Students join classes with an enrollment code and practice with immediate
feedback. Mastery of each objective is calculated on the server from the
student's permanent response history.

**Writes go through Postgres functions only.** The `anon`, `authenticated`
and `service_role` roles have no `INSERT`, `UPDATE` or `DELETE` privilege on
any application table. Every change goes through a `SECURITY DEFINER` RPC
function that authorizes the caller explicitly. RLS governs reads. Triggers
and constraints are a backstop for every invariant.

## 2. Migration files

| File | Contents |
|---|---|
| `…120000_mastery_lab_types.sql` | `pgcrypto` in `extensions`, the `private` schema, 11 enum types |
| `…120100_mastery_lab_tables.sql` | 29 tables with primary keys, unique constraints, foreign keys, checks and indexes |
| `…120200_mastery_lab_internal_functions.sql` | Helpers, locking, the replay engine, question issuance, the finalization core, 9 RLS helpers |
| `…120300_mastery_lab_triggers.sql` | Trigger functions and triggers (the backstops for I1–I29), sign-up trigger on `auth.users` |
| `…120400_mastery_lab_rpc_accounts_classes.sql` | 13 RPCs: profile, invitations, classes, enrollment |
| `…120500_mastery_lab_rpc_content.sql` | 19 RPCs: objectives, questions, reviews |
| `…120600_mastery_lab_rpc_assignments.sql` | 8 RPCs: assignments and deadlines |
| `…120700_mastery_lab_rpc_practice_grading.sql` | 7 RPCs: practice and grading |
| `…120800_mastery_lab_rls.sql` | RLS enabled on all 29 tables, `SELECT` policies only |
| `…120900_mastery_lab_views.sql` | 7 `security_invoker` views |
| `…121000_mastery_lab_grants.sql` | Revokes, default privileges and the explicit grants |

| `20261201120000_mastery_lab_response_order_verification.sql` | Correction 1: lets finalization record corrupted response ordering instead of failing (§2.1) |
| `20261201120100_mastery_lab_deferred_trigger_security.sql` | Correction 2: makes the deferred constraint-trigger functions `SECURITY DEFINER` (§2.1) |
| `20261201130000_mastery_lab_question_shuffle_option.sql` | Change 1: per-question `shuffle_choices` option (§2.2) |
| `20261202120000_mastery_lab_practice_loop_integrity.sql` | Change 2: practice loop, integrity events, timing, Fluent, watch list (§2.2) |
| `20261202130000_mastery_lab_assignment_objective_changes.sql` | Change 3: adding and removing an assignment's objectives (§2.2) |
| `20261203120000_mastery_lab_keep_alive.sql` | Change 4: `keep_alive()`, callable by `anon` (§2.2) |
| `20261204120000_mastery_lab_struggling_and_tutorials.sql` | Changes 5 and 6: `student_struggling` view; `user_tutorials`, `complete_tutorial`, `reset_tutorials` (§2.2) |

Views are created before grants so that they can be granted. Revision 7
listed grants before views; only the file order differs. The migration
history is append-only: corrections go in new migrations, never in edits to
earlier files.

### 2.1 Post-review corrections

**Correction 1: response-order verification** (migration
`20261201120000`).

The check `assignment_results_last_seq_is_count` required
`coalesce(last_eligible_response_seq, 0) = eligible_response_count` for every
result. That is always true for valid history. Corrupted history, such as a
`response_seq` gap or an `answered_at` that goes backwards, can only come from
privileged SQL or a restore. In that case:

1. `finalize_student_core` correctly queued `response_order` discrepancies.
2. The result `INSERT` then violated the check.
3. The exception aborted `finalize_assignment` for the **whole class**, and
   no discrepancy was recorded.

The check is now
`verification_mismatch or coalesce(last_eligible_response_seq, 0) =
eligible_response_count`. A result can only differ from the strict rule if
it's flagged. Any history whose sequence isn't exactly 1..n, or whose
`answered_at` decreases, produces `response_order` discrepancies, so those are
the only results the relaxation lets through. Response integrity is
unchanged: the unique `(assignment_id, student_id, response_seq)` constraint
and the insert trigger still reject gaps, duplicates and out-of-order inserts.

**Correction 2: deferred trigger security** (migration `20261201120100`).

Deferred constraint triggers fire at `COMMIT`, after the `SECURITY DEFINER`
RPC has returned, so they run as the **caller's** role (`authenticated` for
Supabase requests). Their functions were `SECURITY INVOKER`. As a result:

- calls to the `private.assert_*` helpers failed with "permission denied",
  which broke, for example, `create_question` and `activate_question` for
  teachers;
- even with execute rights, the checks would have read tables through the
  caller's RLS and seen only part of the data.

All 12 deferred-trigger functions are now `SECURITY DEFINER`, with no
grants. The original PGlite validation missed this because PGlite connects
as a superuser, which bypasses privilege checks. The test suite now runs
migrations as a non-superuser `postgres`, as on Supabase (§15).

### 2.2 Approved changes after Revision 11

**Change 1: per-question choice shuffling** (migration `20261201130000`,
approved 2026-12-01). A requirement change, not a defect.

Teachers can turn off choice shuffling for a question whose choices must
stay in order, such as "All of the above". Shuffling remains the default.

- `questions.shuffle_choices boolean NOT NULL DEFAULT true`. Existing
  questions keep their previous behavior.
- `private.issue_questions` orders an item's `choice_order` by position when
  `shuffle_choices` is false, and randomly otherwise.
- `create_question` gains `p_shuffle_choices` (default `true`).
  `update_question` gains `p_shuffle_choices` (default `null`, which keeps the
  current value). `duplicate_question` copies it. Both re-created functions
  are re-granted to `authenticated` only, so there are still 47 RPCs.
- I6: `shuffle_choices` is frozen once a question is issued, like the prompt.

Grading never depends on choice order, so mastery, replay and finalization
are unchanged.

**Change 2: practice loop and integrity** (migration `20261202120000`,
approved 2026-12-01). Full design: `docs/practice-integrity-design.md`.

- Practice is a continuous loop. `start_attempt` deals no cards. The new
  `next_card` deals one at a time via `private.deal_card`:
  - unmastered objectives are interleaved;
  - every 4th card comes from a mastered objective;
  - a question can't return within 5 cards.

  It replaces `private.issue_questions`, and the per-session question count and
  the "never twice in one session" rule (`attempt_items_attempt_question_key`,
  dropped) no longer apply. `assignments.questions_per_attempt` is kept but
  unused.
- A session idle for 30 minutes is closed (as `completed`, with
  `ended_at` = last activity) the next time the student practices.
- `attempt_item_voids`: a card the student left while it was on screen. It
  can't be answered and never counts.
- `practice_events`: an append-only activity log. `record_practice_event`
  accepts browser-reported events (capped at 500 per session).
- `question_responses.response_ms`: server-measured time from dealing to
  answering.
- Views:
  - `student_objective_fluency`: Fluent = mastered plus 3 repeats no more than
    10% slower;
  - `student_watch_list`;
  - `student_speed_flags`.

  `watch_dismissals` and `dismiss_watch` support dismissing flags.
- 50 RPCs, 32 tables, 10 views. Mastery, replay, finalization and grading are
  unchanged.

**Change 3: changing an assignment's objectives** (migration
`20261202130000`, approved 2026-12-01). Design:
`docs/assignment-objectives-design.md`.

- `add_assignment_objectives(assignment_id, objective_ids[])`:
  - practice assignments any time while live; graded assignments only before
    any history;
  - every student with progress is recalculated over the new total (L1 sh, L3
    x, L4 sh, L5 sorted).
- `remove_assignment_objective(assignment_id, objective_id)`: only before any
  history, and never the last objective.
- `assignment_objectives.added_at` and `added_by` (null = assigned with the
  review).
- I10 now reads: the objective list is never edited in place; it grows by
  explicit teacher action (practice, or graded before history), and shrinks
  only before history. 52 RPCs.

**Change 4: keep-alive for the free plan** (migration `20261203120000`,
approved 2026-12-01). Free Supabase projects pause after a week of low
activity, so a daily Vercel Cron job (`/api/keep-alive`) makes one real
database request.

- `public.keep_alive()` returns `true`. It reads and writes nothing, and it's
  `SECURITY INVOKER`, so it runs with `anon`'s own privileges, which are none.
- It's the only function `anon` can execute. `anon` still has no table, view,
  sequence or `private` access, and `authenticated`'s 52 RPCs are unchanged.
- §8 now reads: `anon` may execute `keep_alive()` and nothing else.

**Change 5: "struggling" on the watch list** (migration `20261204120000`,
approved 2026-12-01).

- View `student_struggling` (`security_invoker`, teachers of the class only):
  a student is flagged for an assignment when their last 20 answers there
  are under 50% correct (fewer than 10 right).
- Only answers after the teacher's last **Ignore** for that student and
  assignment count (the same `watch_dismissals` row clears both this flag and
  the integrity events), so after Ignore it takes 20 new answers to flag again.
- The dashboard shows it on the same row as any integrity flags for that
  student and assignment: "Struggling: 7 of the last 20 right".

**Change 6: guided tutorials** (same migration).

- Table `user_tutorials (user_id, tutorial_key, completed_at)`, RLS: the
  owner only (classmates and teachers can't see it). Keys match
  `^[a-z][a-z_]{0,39}$`; the app uses `student_home`, `student_practice` and
  `teacher_home`.
- `complete_tutorial(key)` (idempotent) and `reset_tutorials()` ("Show
  tutorials again" in Profile).
- 33 tables, 11 views, 54 RPCs.

## 3. Security model

### 3.1 Layers

| Layer | Responsibility |
|---|---|
| Privileges | `anon`: only `keep_alive()` (change 4). `service_role`: nothing. `authenticated`: `SELECT` on 28 tables and 7 views, `EXECUTE` on 47 RPCs and 9 RLS helpers. |
| RPC functions | All writes. `SECURITY DEFINER`, owned by `postgres`, `search_path = ''`, fully qualified names, `READ COMMITTED`. They bypass RLS, so the explicit checks are what authorize them. |
| Trigger functions | Immediate triggers fire inside the definer RPCs and run as `postgres`. Deferred constraint triggers fire at `COMMIT` as the caller's role, so their 12 functions are `SECURITY DEFINER` too (§2.1). None of them can be executed by an API role. |
| RLS | Enabled on all 29 tables, with `SELECT` policies only. |
| Constraints and triggers | Backstops for every invariant (§12). |
| Time | `clock_timestamp()`, read after locks are taken. Client clocks are never used. |

### 3.2 How every public RPC runs

1. **Authorize before locking.** `private.require_user()` or
   `private.require_role()`, then unlocked reads to check ownership. Failures
   raise the generic `mastery_lab: not found or not permitted` (`42501`), so
   callers can't take locks on, or learn about, other users' rows.
2. **Lock** in hierarchy order (§6).
3. **Recheck** ownership and state under the locks.
4. **Write.**

### 3.3 Privileged exceptions

| Exception | Role | Purpose |
|---|---|---|
| Migrations and the SQL editor | `postgres` | Schema management |
| Bootstrapping an admin | `postgres` | `insert into public.user_roles (user_id, role) values ('<uuid>', 'admin');` No function grants admin rights. |
| `private.handle_new_user` trigger on `auth.users` | runs as `postgres` (definer) | Creates the profile and a `student` role membership |
| `redeem_teacher_invite` reading `auth.users` | runs as `postgres` (definer) | Reads only the caller's own email and confirmation time |
| Future automated finalization | `postgres` via `pg_cron` | Calls `private.finalize_student_core(..., 'scheduled')`. Not enabled. |

The app must never use the service-role key. `service_role` has no
privileges on application tables, sequences or functions.

## 4. Business rules

### 4.1 Roles

- `user_roles` holds memberships (`student`, `teacher`, `admin`). Rows are
  permanent, so the role-checking composite foreign keys from historical
  classes, objectives, reviews and enrollments always stay valid.
- Every sign-up becomes a `student`. Sign-up metadata is ignored.
- Becoming a teacher requires an admin-issued, email-bound invitation:
  `create_teacher_invite`, then `redeem_teacher_invite`. Only the SHA-256 hash
  of the code is stored. Redemption requires the caller's current *confirmed*
  `auth.users` email to match the invitation.
- A teacher keeps the `student` role and can enroll in other teachers'
  classes, but never in their own (I4).

### 4.2 Mastery (method version 1)

For each (assignment, student, objective):

- **Evidence set:** the latest response to each distinct question. A repeated
  question replaces its earlier entry and moves to the most recent position.
- **Window:** the 10 most recent entries in the evidence set.
- **Mastered** when all three hold:
  - at least 10 distinct questions;
  - at least 9 of the 10 in the window are correct;
  - at least 4 of the 5 most recent are correct.

  The 4-of-5 check is implied by 9-of-10 at these thresholds but is still
  evaluated explicitly.

**Overall mastery** = objectives mastered ÷ assigned objectives, rounded to
two decimal places.

**Replay order.** `question_responses.response_seq` runs 1, 2, 3, … with no
gaps for each (assignment, student). It's enforced by a unique constraint plus
an insert trigger. Every replay uses ascending `response_seq`, and the lowest
`response_seq` wins ties. `question_responses.id` is a surrogate key, and
nothing depends on its order.

`answered_at = greatest(clock_timestamp(), previous answered_at)`, so it never
decreases along `response_seq`. As a result, a student's eligible responses
are always a gap-free prefix of `response_seq`.

### 4.3 Question rotation and selection

Within an objective, candidates are ranked:

| Tier | Candidates | Order |
|---|---|---|
| 0 | Pending: the question's latest issued item, in an earlier attempt, is unanswered | — |
| 1 | Never answered | random |
| 2 | Latest response wrong | oldest first |
| 3 | Latest response correct | oldest first |

Tiers 2 and 3 are only used once every active question on the objective has
been answered. A question is never issued twice in one attempt.

Across objectives the selection is **round-robin, unmastered objectives first**
(in review order); mastered objectives fill any remaining slots (§13, decision
1). Choice order is shuffled for every issued item, unless the question's
`shuffle_choices` is false; then the authored order is used (§2.2).

### 4.4 Availability, deadlines and modes

- **Live:** `assignments.archived_at` and `classes.archived_at` are both null.
- **Practice available:** the assignment is live, the student's enrollment is
  active, and `opens_at ≤ clock_timestamp()`. Due dates never affect
  availability.
- **Effective deadline** (graded only) =
  `greatest(assignments.due_at, assignment_student_deadlines.due_at)`. A
  response counts toward the grade when `answered_at ≤ effective deadline`.

| | Formative | Graded |
|---|---|---|
| `due_at` | optional, informational, moves either way (`set_formative_due_date`) | required; only moves later, and every change is audited |
| `original_due_at` | always null | set at creation, never changes |
| Best score before the deadline, results, overrides, extensions | impossible | yes |
| Mode | fixed at creation (§13, decision 3) | fixed at creation |

### 4.5 Eligibility and history

- **Eligible for a result:** the student was enrolled at some moment in
  `[opens_at, effective deadline]`, according to a replay of
  `class_enrollment_events`.
- **History:** any attempt, progress row or result for the assignment. An
  attempt with zero responses counts. History never depends on enrollment
  status or archive state.

### 4.6 Archiving

| Action | Precondition | Effect |
|---|---|---|
| `archive_assignment` | Graded: every effective deadline has passed, unless no student has started it (`private.assignment_started`, 20270208120000) | In-progress attempts become `abandoned` (`assignment_archived`) |
| `unarchive_assignment` | Class not archived; every objective passes the pool check | — |
| `archive_class` | Every live graded assignment in the class has passed every effective deadline | Attempts become `abandoned` (`class_archived`); join code disabled |
| `unarchive_class` | Every assignment that would become live passes the pool check (all-or-nothing) | Join code stays disabled |

### 4.7 Review lifecycle

`status` is `draft` or `published`; `archived_at` is a separate flag.

**Publication eligibility E:** the review is not archived, has at least one
objective, none of its objectives are archived, and each has at least 10
active questions.

| Function | Allowed when | Effect |
|---|---|---|
| `publish_review` | draft and not archived; E holds | becomes `published` |
| `unpublish_review` | published (archived or not) | becomes `draft` |
| `archive_review` / `unarchive_review` | — / E if published | status unchanged |
| `update_review`, `set_review_objectives` | not archived | E is rechecked if published |
| `create_assignment` | published and not archived | — |

### 4.8 Pool and review invariants

- **P:** every objective of every live assignment is not archived and has at
  least 10 active questions.
- **R:** every published, non-archived review has at least one objective, and
  none of its objectives are archived.
- `archive_objective` is rejected while the objective is in a live assignment
  or a published, non-archived review.

## 5. Tables and relationships

### 5.1 Conventions

- Every foreign key is `ON DELETE RESTRICT`. There are no cascades.
- Composite foreign keys carry `teacher_id`, `class_id`, `mode` or
  `student_id` so that rows can't reference another teacher's, class's,
  mode's or student's records.
- Unique constraints that include `id` exist only as composite foreign-key
  targets.
- Every foreign key has a supporting index.

### 5.2 Entity relationships

```
auth.users 1─1 profiles 1─* user_roles ──(teacher)── teacher_invitations
user_roles[teacher] 1─* classes 1─1 class_join_codes
classes *─* user_roles[student] via class_enrollments 1─* class_enrollment_events
profiles 1─* enrollment_code_attempts
user_roles[teacher] 1─* learning_objectives 1─* questions 1─* question_choices
questions 1─1 question_answer_keys; questions 0..1─* questions (revised_from)
user_roles[teacher] 1─* reviews *─* learning_objectives via review_objectives
reviews + classes → assignments 1─* assignment_objectives
assignments 1─* assignment_deadline_changes; 1─* assignment_student_deadlines
assignments × enrollment → assignment_progress 1─* practice_attempts 1─* attempt_items 1─0..1 question_responses
question_responses 1─1 mastery_snapshots
assignment_progress 1─* objective_mastery
assignment_results 1─* assignment_result_discrepancies, result_discrepancy_reviews, grade_overrides 1─1 grade_override_internal_notes
```

### 5.3 The 29 tables

The full column lists, checks and indexes are in
`…120100_mastery_lab_tables.sql`.

| Group | Table | Key relationships and rules |
|---|---|---|
| Accounts | `profiles` | PK → `auth.users` |
| | `user_roles` | PK (user_id, role); `teacher` rows require `invitation_id`; append-only |
| | `teacher_invitations` | stores `code_hash` only; one open invitation per email |
| Classes | `classes` | (teacher_id, teacher_role) → `user_roles` |
| | `class_join_codes` | 8 characters, `^[A-HJ-NP-Z2-9]{8}$` |
| | `class_enrollments` | (student_id, student_role) → `user_roles`; never deleted |
| | `class_enrollment_events` | append-only; the source of truth for eligibility |
| | `enrollment_code_attempts` | rate-limit log; `kind` is `class_join` or `teacher_invite`; no client access |
| Content | `learning_objectives` | (teacher_id, teacher_role) → `user_roles` |
| | `questions` | (objective_id, teacher_id) → objectives; (revised_from_id, teacher_id) → questions; unique (id, objective_id) |
| | `question_choices` | unique (question_id, id) and (question_id, position) |
| | `question_answer_keys` | (question_id, correct_choice_id) → choices; teacher-only |
| | `reviews` | `status` `draft`/`published`, plus `archived_at` |
| | `review_objectives` | both foreign keys include `teacher_id` |
| Assignments | `assignments` | (review_id, teacher_id) and (class_id, teacher_id) foreign keys; unique (review_id, class_id); v1 mastery settings fixed by checks |
| | `assignment_objectives` | (assignment_id, teacher_id) and (objective_id, teacher_id); immutable; the denominator for overall mastery |
| | `assignment_student_deadlines` | graded only, via (assignment_id, class_id, mode) |
| | `assignment_deadline_changes` | append-only audit trail; a null `student_id` means class-wide (N2) |
| Practice | `assignment_progress` | created before the first attempt; best columns (N3) |
| | `practice_attempts` | (assignment_id, class_id), (class_id, student_id) and (assignment_id, student_id) → progress; at most one in-progress attempt |
| | `attempt_items` | (attempt_id, assignment_id, student_id) → attempts; (question_id, objective_id) → questions; (assignment_id, objective_id) → assignment_objectives |
| | `question_responses` | 6-column foreign key to `attempt_items`; (question_id, selected_choice_id) → choices; `response_seq`; append-only |
| Mastery | `objective_mastery` | → progress and → assignment_objectives; check `is_mastered = (distinct ≥ 10 ∧ window ≥ 9 ∧ last-5 ≥ 4)` |
| | `mastery_snapshots` | (response_id, assignment_id, student_id, response_seq, answered_at) → responses |
| Results | `assignment_results` | graded only; references the best, last-eligible and snapshot-best responses; immutable |
| | `assignment_result_discrepancies` | → results; `kind` determines which columns are filled in |
| | `result_discrepancy_reviews` | → results; only for flagged results |
| | `grade_overrides` | → results; append-only; the newest row wins (ordered by `created_at`, then `id`) |
| | `grade_override_internal_notes` | teacher-only internal reason; exactly one per override |

### 5.4 Nullable composite foreign keys

Postgres skips a composite foreign-key check when any of its columns is null
(`MATCH SIMPLE`). In this schema that happens only in the eight cases below.

| # | Reference | When null is allowed |
|---|---|---|
| N1 | `questions.revised_from_id` | Original question; null is always valid |
| N2 | `assignment_deadline_changes.student_id` | **Class-wide change: the check against enrollments is skipped on purpose.** The `(assignment_id, class_id, mode)` key is always checked. A trigger branches on `student_id`, and deferred checks keep `assignments.due_at` and `assignment_student_deadlines` in line with the audit trail. |
| N3 | `assignment_progress` best columns | Null together; null when formative or before any eligible response |
| N4 | `assignment_results` best columns | Null together, and exactly when `eligible_response_count = 0`. Set even for a 0% grade. |
| N5 | `assignment_results.last_eligible_*` | Null exactly when the count is 0. `coalesce(last_seq, 0) = count` unless the result is flagged for corrupted ordering (§2.1). |
| N6 | `assignment_results.snapshot_best_*` | Null together; null when no snapshot exists before the deadline |
| N7, N8 | discrepancy `response_id` / `objective_id` | Determined by the `kind` check |

### 5.5 Deletes

Only four kinds of delete ever happen, all inside functions and children
first:

- `delete_question`: never-issued questions only, and not if another question
  is a revision of it;
- `update_question`: replaces the choices and answer key wholesale;
- `set_review_objectives`: replaces the review's objective rows;
- `delete_assignment`.

`delete_assignment` refuses whenever the assignment has history:
`practice_attempts`, `assignment_progress`, `assignment_results`,
`assignment_student_deadlines`, `assignment_deadline_changes`, or a set
`first_finalized_at`. Every other dependent requires one of those first. It
raises `assignment_has_history` (`23503`) and names the dependent tables. All
other tables are append-only, immutable, or reject `DELETE` via a trigger.

## 6. Locking protocol

A function may skip levels but never acquires a lower level while holding a
higher one. Within a level, locks are taken in ascending order of the key.
`clock_timestamp()` is read after the last lock.

| Level | Resource | Shared | Exclusive |
|---|---|---|---|
| L0 | Per-user advisory lock (rate limiting) | — | `pg_advisory_xact_lock` |
| L1 | `classes` row, then its `class_join_codes` row | `FOR SHARE` | `FOR NO KEY UPDATE` |
| L2 | `reviews` row | `FOR SHARE` | `FOR NO KEY UPDATE` |
| L3 | `assignments` rows, by id | `FOR SHARE` | `FOR NO KEY UPDATE` (`FOR UPDATE` in `delete_assignment`) |
| L4 | `learning_objectives` rows, by id (the pool lock) | `FOR SHARE` | `FOR NO KEY UPDATE` |
| L5 | Per-(assignment, student) advisory lock, by `private.student_lock_key` | — | `pg_advisory_xact_lock` |
| L6 | `class_enrollments` rows | — | `FOR NO KEY UPDATE` |
| L7 | `questions` rows, by id | — | `FOR NO KEY UPDATE` (`FOR UPDATE` for deletes and objective changes) |
| L8 | `teacher_invitations` rows | — | `FOR NO KEY UPDATE` |

**Rules:**

- **Per-student rows.** Attempts, items, responses, progress, mastery,
  snapshots, results and overrides are written only under L5.
- **Pool changes.** Anything that reduces a pool takes L4 exclusive; anything
  that relies on one takes L4 shared.
- **`remove_student`** takes **L1 exclusive**, then L5 for every assignment in
  the class, then L6. This stops assignment creation and all practice in the
  class until the removal finishes.
- **`move_student_period`** (redesign phase 4) takes L0 for the student,
  then L1 on both periods in id order (the old period exclusive, the new one
  shared), then L5 for every assignment in the old period, then L6. The
  move is Remove plus a join in one transaction. **`restore_student`** takes
  L0 first, so it can't race a join or a move into another period of the
  same class.
- **Updates that change a unique column** use `FOR UPDATE`, and only while
  the protocol lock on that row is held:
  - `rotate_join_code` (`class_join_codes.code`);
  - `update_question` (`questions.objective_id`);
  - `delete_assignment` and `delete_question` (row deletes).
- **Helpers called under locks are `VOLATILE`**, so each statement sees the
  latest committed data.

Because locks are always acquired in ascending order, and the automatic
`FOR KEY SHARE` locks that foreign keys take don't conflict with these modes,
no cycle of waits can form.

## 7. RPC functions

All 47 are in the `public` schema, `SECURITY DEFINER`, and executable by
`authenticated` only.

| Area | Function | Caller | Notes |
|---|---|---|---|
| Profile | `update_my_profile(display_name)` | any user | |
| Accounts | `create_teacher_invite(email, expires_in = 14 days) → text` | admin | Returns the code once |
| | `revoke_teacher_invite(invitation_id)` | admin | |
| | `redeem_teacher_invite(code) → jsonb` | any user | `{status: redeemed / invalid / rate_limited}` |
| Classes | `create_class(name, section, school_year) → uuid` | teacher | Also creates the join code |
| | `update_class(class_id, …)` | owner | |
| | `archive_class(class_id)` / `unarchive_class(class_id)` | owner | §4.6 |
| | `rotate_join_code(class_id) → text` | owner | |
| | `set_join_code_status(class_id, enabled, expires_at)` | owner | |
| Enrollment | `join_class(code) → jsonb` | student | `{status: joined / invalid / rate_limited, class_id}` |
| | `remove_student(class_id, student_id)` | owner | |
| | `restore_student(class_id, student_id)` | owner | |
| Objectives | `create_objective`, `update_objective`, `archive_objective`, `unarchive_objective` | teacher / owner | |
| Questions | `create_question(objective_id, prompt, choices[], correct_index, explanation, shuffle_choices = true) → uuid` | owner | Created as a draft; `correct_index` is 1-based |
| | `update_question(question_id, objective_id, prompt, choices[], correct_index, explanation, shuffle_choices = null)` | owner | Never-issued questions only; a null `shuffle_choices` keeps the current value |
| | `activate_question`, `archive_question`, `reactivate_question` | owner | |
| | `duplicate_question(question_id) → uuid` | owner | Draft copy linked through `revised_from_id` |
| | `delete_question(question_id)` | owner | Never-issued questions only |
| Reviews | `create_review`, `update_review`, `set_review_objectives(review_id, objective_ids[])`, `publish_review`, `unpublish_review`, `archive_review`, `unarchive_review`, `duplicate_review → uuid` | teacher / owner | §4.7 |
| Assignments | `create_assignment(review_id, class_id, mode, opens_at, due_at, questions_per_attempt) → uuid` | owner of both | |
| | `update_assignment(assignment_id, opens_at, questions_per_attempt)` | owner | Live; no attempts yet |
| | `set_formative_due_date(assignment_id, due_at)` | owner | Formative only |
| | `extend_deadline(assignment_id, new_due_at, reason)` | owner | Class-wide |
| | `extend_student_deadline(assignment_id, student_id, new_due_at, reason)` | owner | Individual |
| | `delete_assignment`, `archive_assignment`, `unarchive_assignment` | owner | |
| Practice | `start_attempt(assignment_id) → jsonb` | student | Never returns answers for unanswered items |
| | `get_attempt(attempt_id) → jsonb` | own attempt | Read-only (answered items only) unless practice is available |
| | `submit_response(attempt_item_id, choice_id) → jsonb` | own item | Returns correctness, correct choice, explanation and mastery |
| | `complete_attempt(attempt_id)` | own attempt | |
| Grading | `finalize_assignment(assignment_id) → jsonb` | owner | `{finalized, already_finalized, pending, ineligible, mismatches}` |
| | `override_grade(assignment_id, student_id, pct, internal_reason, student_explanation)` | owner | A null `pct` clears the override |
| | `acknowledge_result_discrepancy(assignment_id, student_id, note)` | owner | Flagged results only |

**Error conventions:**

| Situation | SQLSTATE |
|---|---|
| Not authorized | `42501` |
| Invalid argument | `22023` |
| Invariant or check failure | `23514` |
| Frozen, append-only or locked row | `55000` |
| Deleting an assignment with history | `23503` |
| Duplicate assignment | `23505` |

Every message starts with `mastery_lab:`.

**Internal functions** live in `private`, with no grants:

- `replay_mastery`: the single replay engine;
- `recompute_progress`, `issue_questions`, `attempt_payload`, `abandon_attempts`;
- `finalize_student_core`;
- `effective_due_at`, `was_enrolled_during`, `practice_available`, `graded_deadlines_passed`;
- the pool, review and question assertions;
- locking helpers, code helpers, `require_*` and `deny`;
- all trigger functions.

**RLS helpers** (9, `EXECUTE` granted): `is_admin`, `is_teacher`,
`is_class_teacher`, `is_active_student`, `has_enrollment`, `has_history`,
`can_read_assignment`, `can_read_review`, `can_read_objective`. Each answers
only about the caller.

## 8. Grants

| Role | Privileges |
|---|---|
| `anon` | `EXECUTE` on `public.keep_alive()` only (change 4) |
| `service_role` | None on STEMwise tables, sequences or functions |
| `authenticated` | `SELECT` on 27 tables, plus every column of `teacher_invitations` except `code_hash` (28 tables in total). `SELECT` on the 7 views. `EXECUTE` on the 47 RPCs and 9 RLS helpers. `USAGE` on `private`. |
| `postgres` | Owner of everything |

`enrollment_code_attempts` is not granted at all.

### 8.1 Default privileges for future objects

Supabase grants `anon`, `authenticated` and `service_role` access to objects
that `postgres` creates in `public`. The migrations revoke those defaults for
`public` and `private`, so **new tables and sequences start with no API
access**. The catalog test checks this.

**New functions are different.** PostgreSQL grants `EXECUTE` to `PUBLIC` on
every new function through a *global* default. A schema-level
`ALTER DEFAULT PRIVILEGES … REVOKE` can't remove a global default, so a new
function in `public` starts executable by everyone, including `anon`. The
original text of this section, and the comment in migration 11, overstated
this. The catalog test documents the behavior.

I didn't change the global default for `postgres`. That would also strip
`EXECUTE` from functions in extensions that `postgres` installs later, which
risks breaking them. Instead:

- **Every migration that adds a function must end with**
  `revoke all on function … from public, anon, authenticated, service_role;`,
  plus an explicit `grant execute … to authenticated` if it's an RPC.
- `catalog.test.mjs` fails if any function in `public` or `private` is
  executable by `PUBLIC` or `service_role`, by `anon` (other than
  `keep_alive()`), or if `authenticated` can
  execute anything outside the 47 RPCs and 9 RLS helpers.

## 9. Row-level security

All 29 tables have RLS enabled and `SELECT` policies only.

| Table | Students | Teachers | Admins |
|---|---|---|---|
| `profiles` | own row; teachers of classes they were ever enrolled in | own row; every student ever enrolled in their classes | all |
| `user_roles` | own | own | all |
| `teacher_invitations` | — | — | all (columns as granted) |
| `classes` | any enrollment | own | — |
| `class_join_codes` | — | own classes | — |
| `class_enrollments`, `class_enrollment_events` | own | their classes | — |
| `enrollment_code_attempts` | — (no policy) | — | — |
| `learning_objectives`, `reviews`, `review_objectives`, `assignment_objectives` | linked to an assignment they can read | own | — |
| `questions`, `question_choices`, `question_answer_keys` | **none**; content only through `start_attempt` and `get_attempt` | own | — |
| `assignments` | active, live and opened, **or history** | own | — |
| `assignment_student_deadlines` | own | their classes | — |
| `assignment_deadline_changes`, `grade_override_internal_notes`, `assignment_result_discrepancies`, `result_discrepancy_reviews` | **none** | their classes | — |
| progress, attempts, items, responses, mastery, snapshots, results, overrides | **own, regardless of enrollment or archive state** | their classes | — |

## 10. Finalization and verification

`finalize_assignment` (manual in v1):

1. Takes L3 exclusive on the assignment.
2. Takes L5 for each enrolled student without a result, in lock-key order.
3. Calls `private.finalize_student_core` for each.

`finalize_student_core`:

1. If a result exists, returns `already_finalized`.
2. If `clock_timestamp() ≤ effective deadline`, returns `pending`.
3. If the student wasn't enrolled during `[opens_at, effective deadline]`,
   returns `ineligible`.
4. Checks every response's ordering: `response_seq` runs 1..n and
   `answered_at` never decreases. Each response that breaks the rule becomes a
   `response_order` discrepancy. After a gap, every later response is
   flagged; after a backwards `answered_at`, every response earlier than an
   earlier maximum is flagged. The result is still written, flagged, with
   `last_eligible_response_seq` allowed to differ from the count (§2.1).
5. Replays the eligible responses, **re-graded from the frozen answer keys**.
   The final % is the highest overall mastery reached. The best response is
   the lowest `response_seq` that reached it, set even at 0%.
6. Compares stored and recalculated values. The discrepancy kinds are
   `regrade`, `missing_snapshot`, `snapshot_overall`, `snapshot_objectives`
   (one row per objective), `best_score` and `progress_best`.
7. Inserts the **recalculated** result with `ON CONFLICT DO NOTHING`, then its
   discrepancy rows.

The result records `effective_due_at_used`, `eligible_response_count`, the
last eligible response, `enrollment_status_at_finalization`, the
snapshot-based best, `verification_mismatch` and `discrepancy_count`. An
eligible student with no responses gets 0%.

Results can't be changed. An insert trigger rejects any response added at or
before a result's `effective_due_at_used` (I19). Practice after the deadline
continues, but it only changes current mastery.

## 11. Views

All views use `security_invoker = true`, so RLS on every underlying table
applies to the reader.

| View | Contents |
|---|---|
| `class_progress_summary` | Per class: active students, live assignments, students fully mastered (100% on every live assignment), average current % across active students × live assignments (missing progress counts as 0) |
| `assignment_summary` | Mode, live flag, deadlines, objective and pool counts, class-wide and individual extension counts, eligible / finalized / pending counts (graded), mismatch count, % of active students at 100% |
| `student_assignment_grades` | Current %, best % before the deadline, finalized %, adjusted %, effective %, student explanation. Also the internal reason and discrepancy count, which come from teacher-only tables and so are null or 0 for students. |
| `student_objective_progress` | Mastery state per objective |
| `my_assignments` | Students: practice-available assignments only |
| `my_grade_history` | Students: every result, including from classes they were removed from |
| `my_attempt_history` | Students: every attempt, including attempts with zero responses |
| `gradebook_cells` | Redesign phase 5. Teachers, current school year only: one row per assignment and student who was in the period while it was open (removed students kept and flagged), with status (`not_started`, `in_progress`, `proficient`, `graded`, `missing`), grade (adjusted, else finalized, else best before the deadline; Missing 0), late work, and skills counts. Read by the Grades tab, its CSV and `student_missing_work`. |
| `student_missing_work` | Redesign phase 5. Missing graded practice for active students in live periods, minus `attention_dismissals` made after the student's deadline |
| `student_inactive` | Redesign phase 5. Active students in a current-year period with open practice and no answer in the class for 7 days (counted from the latest of their last answer, joining, and the earliest open practice opening), minus dismissals made after their last answer |
| `my_recent_answers` | Redesign phase 6. Students, own rows only: per assignment and skill, the latest answer to each question, newest 10 first (`recency` 1 = newest): exactly the evidence the proficiency rule checks. Feeds the ✓ / ✕ marks and "how close" on My skills. Read rule for students on `courses`, `units`, `activities` and `course_shared_skills` via `private.is_course_student` (an active enrollment in a period of the class). Because of that, `skill_question_stats` and `skill_proficiency_by_period` now check the class's teacher explicitly (they had relied on `courses` hiding every row from students). |

## 12. Invariants

Every invariant has a function-level check and a database-level backstop.

| # | Invariant | Database backstop |
|---|---|---|
| I1 | No cross-teacher references | Composite foreign keys including `teacher_id`; immutable-column triggers |
| I2 | Role requirements | Foreign keys to `user_roles(user_id, role)`; `user_roles` append-only |
| I3 | Roles granted only through invitations | No grants; `teacher` rows need an accepted invitation (check and trigger) |
| I4 | No enrolling in your own class | Trigger on `class_enrollments` |
| I5 | Enrollment status matches its events | Deferred trigger; transition trigger; events append-only |
| I6 | Issued questions are frozen | Triggers on questions, choices and answer keys |
| I7 | Active questions are valid | Deferred triggers on all three tables |
| I8 | Pool invariant P | Deferred triggers on questions, assignment objectives, assignments, classes and objectives |
| I9 | Review integrity R | Deferred triggers on review objectives, reviews and objectives |
| I10 | Assignment objective list is never edited in place and never empty; it grows only through `add_assignment_objectives` (practice any time; graded before history) and shrinks only before history (change 3) | Update/delete trigger; deferred "at least one" check; RPC rules |
| I11 | Formative and graded kept separate | Foreign keys on `(…, mode)` plus fixed-value checks |
| I12 | Assignment locks | Immutable columns; graded `due_at` changes only under the extension flag; settings locked after the first attempt |
| I13 | Extension rules | Checks; the N2 branch trigger; deferred consistency checks |
| I14 | Archive preconditions for graded work | Triggers on `archived_at` |
| I15 | Practice only when available | Insert triggers on attempts, items and responses; status trigger |
| I16 | One in-progress attempt | Partial unique index |
| I17 | Attempt items are valid | Composite foreign keys; permutation and active-question trigger |
| I18 | Responses are permanent | Append-only |
| I19 | No eligible response after a result | Insert trigger |
| I20 | Results are immutable | Primary key; append-only |
| I21 | Every override has one internal note | Deferred trigger |
| I22 | Only flagged results can be acknowledged | Trigger |
| I23 | No enabled join code on an archived class | Deferred triggers |
| I24 | Audit tables are append-only | Triggers |
| I25 | Practice records have consistent identity; `response_seq` and `answered_at` order | Composite foreign keys; insert trigger |
| I26 | `is_correct` matches the answer key | Insert trigger |
| I27 | Derived records are consistent | Composite foreign keys and checks; snapshot trigger; mastery check constraint |
| I28 | The recorded actor is the right person | Actor triggers |
| I29 | Deleting never removes history | `RESTRICT` foreign keys; no-delete triggers; assignment delete guard |

## 13. Decisions made during implementation

Revision 11 didn't settle these four points; they were decided before the
SQL was written.

1. **Question selection across objectives:** round-robin, unmastered
   objectives first (in review order), then mastered objectives fill
   remaining slots. Rotation within each objective is as in §4.3.
2. **Rate-limiting teacher invitations:** `enrollment_code_attempts` gained a
   `kind` column (`class_join` / `teacher_invite`). Each kind has its own
   limits: more than 5 failures in 15 minutes, or 20 in 24 hours. Still 29
   tables.
3. **Assignment mode is fixed at creation.** `update_assignment` edits only
   `opens_at` and `questions_per_attempt`. To change mode, delete the
   assignment (allowed while it has no history) and create it again.
4. **Join and redeem failures are returned, not raised.** Raising an error
   would roll back the attempt log row. `join_class` and
   `redeem_teacher_invite` therefore return jsonb statuses. Other errors still
   raise.

**Smaller implementation choices:**

- **Rate-limited requests aren't logged.** When a user is rate limited, the
  request is refused without a log row. Only real code checks are logged, so
  being rate limited doesn't extend the lockout.
- **Initial display name** is the email's local part, or `Student`. Students
  change it with `update_my_profile`.
- **Joining twice:** `join_class` for an already-active enrollment returns
  `joined` without a new event. A removed student gets `invalid` and must be
  restored by the teacher.
- **Generated codes:** invitation codes are 32 hex characters (128 bits). Join
  codes are 8 characters from a 32-character alphabet, drawn without bias.
- **Text length limits** (for example, names up to 120 characters and prompts
  up to 5,000) are implementation choices.
- **Newest override wins:** ordered by `created_at`, then `id`.
- **Archiving questions:** `archive_question` accepts `draft` or `active`
  questions.
- **`objective_mastery.is_mastered`** is enforced by a check constraint
  rather than a trigger.

## 14. Deferred items and known limitations

**Not yet built:**

- account deletion and anonymisation (foreign keys to `auth.users` are
  `RESTRICT`);
- correcting an extension entered by mistake;
- `practice_closes_at`;
- revoking teacher roles;
- automated finalization with `pg_cron`.

**Known limitations:**

- **Future functions** start executable by `PUBLIC` unless their migration
  revokes it (§8.1).
- **One student's error stops the class.** `finalize_assignment` finalizes
  every eligible student in one transaction, so an unexpected error for one
  student aborts the call for the class. The known cause, corrupted ordering,
  is fixed (§2.1). Any other error would block finalization until the cause
  is investigated, rather than producing partial results.

## 15. Testing

The tests are in `supabase/tests/`. They're a separate package with their own
dependencies, `pg` and `embedded-postgres`, so the app's dependencies are
untouched. Full instructions are in `supabase/tests/README.md`.

| File | Covers |
|---|---|
| `catalog.test.mjs` | All tables have RLS and the policies are `SELECT`-only. Exact grants for `anon`, `authenticated` and `service_role`. The function allowlist and that no function is executable by `PUBLIC`. Definer, owner and `search_path` settings. Every deferrable trigger runs a definer function. Views use `security_invoker`. Default privileges for future objects. |
| `functional.test.mjs` | Sign-up (including firing the trigger as `supabase_auth_admin`), invitations, cross-teacher isolation, practice and rotation, the pool and freeze backstops, finalization (including a 0% all-wrong result), overrides, removal and history, extensions, formative rules, the rate limit |
| `response-order.test.mjs` | Ordinary inserts can't create gaps, duplicates or out-of-order rows. Three deliberately corrupted histories (a gap, a backwards `answered_at`, a flipped `is_correct`) are finalized and flagged with the expected discrepancies; valid history isn't flagged. The relaxed check still rejects an unflagged inconsistent result. |
| `concurrency.test.mjs` | 15 scenarios on separate connections (below) |
| `shuffle.test.mjs` | Change 1: the default, fixed-order issuance in authored order (and shuffled issuance otherwise), `update_question` keeping or changing the setting, `duplicate_question` copying it, the freeze after issue, and the privileges of the re-created RPCs |

**Concurrency method.** Session A runs an RPC and keeps its transaction open.
Session B starts a competing RPC on its own connection. A monitor connection
confirms through `pg_stat_activity` that B is waiting on a lock (and, where it
matters, which kind: advisory or row). Then A commits. Where B shouldn't
wait, the test checks that B finishes while A is still open. Every scenario
then checks the final database state. Every session sets
`lock_timeout = 20s`, so a stuck lock fails the test instead of hanging it.

| # | Scenario | What the test checks |
|---|---|---|
| 1a | Two submissions (different items), same student and assignment | B waits on the L5 advisory lock. `response_seq` = [1, 2], `answered_at` in order, two snapshots, mastery matches a fresh replay. |
| 1b | Same item submitted twice | Exactly one response; B gets "already been answered" |
| 1c | Two students in the same class | No waiting |
| 2 | Two `start_attempt` calls, same student | One attempt, one progress row, 8 distinct items; B returns A's attempt |
| 3a | Question archived while `start_attempt` issues it | B waits, re-picks, and issues 10 questions. The archived question is never issued. |
| 3b | `archive_question` while issuance holds the question | The archive waits, then archives the issued question |
| 4a | Removal during `start_attempt` | The removal waits, then abandons the new attempt (`student_removed`) |
| 4b | Submission during removal | The submission waits, then is rejected; no response is written |
| 5a | Removal during `create_assignment` | The removal waits on the class row and covers the new assignment |
| 5b | `create_assignment` during removal | It waits; the removed student can't practice, but an active student can |
| 6 | Two finalizations | Three results, one per student; the second call finalizes none |
| 7a | Individual extension during finalization | The extension is rejected; the result keeps the original deadline; no audit rows |
| 7b | Finalization during an individual extension | That student is left pending; the others are finalized; the deadline and progress are updated |
| 8a | Same student redeems the same code twice | One enrollment, one event, two successful attempt-log rows |
| 8b | Two students use the same code | Neither waits; both enrolled |
| — | After all scenarios | No ungranted locks left behind and no deadlocks (`40P01` fails any test) |

**Embedded test server.** With no `DATABASE_URL`, the runner starts a
throwaway PostgreSQL **17.12** (real binaries) in a temporary directory. It
applies `lib/supabase-stub.sql`, a minimal stand-in for Supabase's roles,
`auth` schema and default privileges with a non-superuser `postgres`, then
applies every migration as `postgres`. The server is deleted afterwards.
`MASTERY_MIGRATIONS_SKIP` or `MASTERY_MIGRATIONS_UNTIL` reproduce behavior
from before a fix.

**Results on the embedded server:**

- All 64 tests pass (38, plus 4 for change 1, plus 10 for change 2, plus 5
  for change 3, plus 1 for change 4, plus 4 for changes 5 and 6; the earlier suites were adapted to dealing one card at a
  time).
- The concurrency file passed four times in a row.
- With `MASTERY_MIGRATIONS_SKIP=20261201120000`, finalization fails with
  `violates check constraint "assignment_results_last_seq_is_count"`,
  reproducing correction 1.
- Without migration `20261201120100`, creating questions fails with
  `permission denied for function assert_question_valid`, reproducing
  correction 2.

## 16. Supabase assumptions and manual configuration

### 16.1 Reviewed assumptions

| Area | Assumption | Status |
|---|---|---|
| Ownership | Migrations run as `postgres`, which isn't a superuser on Supabase, so every object is owned by `postgres` | Emulated by the embedded server and checked by the catalog test. Confirm with `supabase db reset`. |
| `SECURITY DEFINER` | RPCs and deferred-trigger functions run as `postgres`, the table owner, which bypasses RLS (`postgres` also has `BYPASSRLS` on Supabase). Authorization is explicit. | Tested as `authenticated` with RLS in force |
| Deferred triggers | Fire at `COMMIT` as the caller's role (PostgREST commits as `authenticated`) | Fixed by correction 2 and tested |
| Grants and default privileges | Supabase's `public` defaults are neutralised for tables and sequences, but not for `PUBLIC EXECUTE` on future functions | Tested; §8.1 |
| RLS | Policies apply to `authenticated`; `anon` and `service_role` have no table privileges (`anon` can execute only `keep_alive()`) | Tested |
| `security_invoker` views | Need PostgreSQL 15 or later; RLS applies to the reader | Tested on 17.12. Confirm your project runs 15 or later. |
| `auth.uid()` | Reads `request.jwt.claims` (or `request.jwt.claim.sub`), as Supabase's definition does | The stub copies Supabase's definition. Confirm on local Supabase. |
| `auth.users` | `postgres` needs `REFERENCES` (profile foreign key), `TRIGGER` (sign-up trigger) and `SELECT` (redeeming invitations) | Assumed, and granted in the stub. **Confirm with `supabase db reset`:** a missing privilege makes migration 1, 2 or 4 fail loudly. |
| Sign-up trigger | Supabase Auth inserts as `supabase_auth_admin`, which has no access to schema `private`. The definer trigger still works because triggers are invoked by OID. | Tested as `supabase_auth_admin` |
| `pgcrypto` | Installed in `extensions` (Supabase default); called as `extensions.gen_random_bytes` and `extensions.digest` | Emulated |
| Custom setting | `mastery_lab.deadline_extension` is set with `set_config(..., true)` inside a transaction | Standard PostgreSQL |

### 16.2 Dashboard settings to verify manually

The migrations don't change any of these:

1. **Data API → Exposed schemas** must **not** include `private`. The default
   is `public` and `graphql_public`. If `private` were exposed, the RLS
   helpers, which are executable by `authenticated`, would become callable
   endpoints.
2. **Data API → Extra search path:** leave the default (`public, extensions`).
   No STEMwise function depends on it.
3. **Authentication → Email → Confirm email** must be **on**.
   `redeem_teacher_invite` requires `email_confirmed_at`. With confirmation
   off, Auth sets it at sign-up, so anyone who registers with an invited
   teacher's email first could redeem that invitation.
4. **The service-role key** must never reach the app or `.env.local`. The
   database grants `service_role` nothing on STEMwise objects, but the key
   still has Auth admin powers.
5. **GraphQL (`pg_graphql`):** if it's enabled, the same grants and RLS apply,
   so reads are limited to what RLS allows and only the RPCs can write. If
   GraphQL isn't needed, consider turning it off.
6. **Bootstrap admin:** after the first deploy, insert the admin role by hand
   (§3.3).
