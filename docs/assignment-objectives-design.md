# Changing an assignment's objectives: design (for approval)

Status: **implemented** in migration
`20261202130000_mastery_lab_assignment_objective_changes.sql` (approved
2026-12-01).

## 1. Problem

When a review is assigned, its objectives are copied into the assignment
(`assignment_objectives`). Later edits to the review don't reach existing
assignments.

That protects grades: overall mastery is *objectives mastered ÷ objectives
assigned*, and graded results are re-checked at finalization against the
student's history.

But teachers sometimes need to add an objective to a class that's already
practicing. Today the only route is duplicating the review and assigning it
again, and students restart at 0%.

The screens now show when a review and its assignments differ ("option A",
already built). This design adds the ability to change the assignment itself.

## 2. Rules

| Change | Practice assignment | Graded assignment |
|---|---|---|
| **Add** objectives | Any time while the assignment is live | Only before any student has practice history |
| **Remove** an objective | Only before any student has practice history | Only before any student has practice history |
| Reorder | Not offered | Not offered |

"Practice history" is any session, progress row, result or deadline change,
the same test the database already uses to protect deletions
(`assignment_has_history`).

**Why graded assignments lock once practice starts:** a graded result is the
best mastery reached by the deadline, and finalization re-checks it by
replaying every answer against the *current* objective list. Adding an
objective mid-way would make the replay disagree with what students were shown
during practice, and every result would be flagged. For graded assignments
with history, the screen suggests the existing route: duplicate the review and
assign the copy.

**Each added objective must** belong to the teacher, not be archived, have at
least 10 active questions (the pool rule P), and not already be in the
assignment. An assignment always keeps at least one objective.

## 3. What happens to students when an objective is added (practice, with history)

- Every student's overall mastery is recalculated **at once** with the new
  denominator. For example, 1 of 1 objectives mastered (100%) becomes 1 of 2
  (50%).
- Per-objective mastery is unchanged. The new objective starts at "Not
  started".
- Students mid-session get cards from the new objective straight away: it's
  unmastered, so the loop deals it in turn.
- Past progress snapshots keep the values they had at the time (they're
  history). Practice assignments aren't finalized, so there's nothing to
  re-check.
- Canvas (when built): the lower live mastery is sent after each student's
  next session ends.

The teacher confirms first: *"Students' mastery will be recalculated over 2
objectives. Anyone at 100% now will be at 50% until they master Second
Objective."*

## 4. Database (one new migration)

- **New RPC** `add_assignment_objectives(assignment_id, objective_ids[])`:
  - teacher owner only;
  - checks the rules in §2;
  - appends the objectives at the end, in the given order;
  - then recalculates progress (`private.recompute_progress`) for every
    student with a progress row;
  - **locks:** L1 shared (class), L3 exclusive (assignment: pauses dealing and
    answering on this assignment for the moment it takes), L4 shared (each
    objective, in id order), then L5 for each affected student in lock-key
    order. This follows the existing hierarchy, so there are no deadlocks.
- **New RPC** `remove_assignment_objective(assignment_id, objective_id)`:
  - teacher owner only;
  - deletes the row. The existing trigger already refuses this when there's
    history, and the existing deferred check already refuses removing the last
    objective.
- **New columns on `assignment_objectives`:** `added_at timestamptz` and
  `added_by uuid`, both nullable. Null means "assigned with the review". They
  show the teacher when each objective was added.
- **Unchanged:** the update trigger (rows are still never edited), the pool
  check, mastery replay, finalization, grading, and the integrity features.
- **Design doc changes:**
  - invariant I10 becomes "the objective list is never edited; it grows only
    by an explicit teacher action (practice assignments) or before history
    (graded); objectives are removed only before history";
  - the RPC count goes from 50 to 52.

## 5. Screens

**Assignment page (teacher):** the Objectives section gets:
- **Add objectives** (when allowed), which opens a picker of the teacher's
  ready objectives. Objectives in the review but missing from the assignment
  are listed first and pre-selected.
- A **Remove** button per objective (when allowed).
- The "objectives the review has that this assignment doesn't" banner gets an
  **Add to this assignment** button.
- For graded assignments with history, the banner explains why it's locked and
  links to **Duplicate review**.

**Review page:** each "doesn't have" line links to the assignment, where the
teacher can add the objective (already built in option A).

## 6. Tests

- **Database:**
  - adding to practice with and without history;
  - adding to graded before and after history (refused);
  - the ownership, archived, pool and duplicate checks;
  - recalculation (100% → 50%, and objective rows unchanged);
  - a concurrent `next_card` during the add (it waits, then deals the new
    objective);
  - removing before history, after history (refused), and the last one
    (refused);
  - the catalog (52 RPCs, no new grants to `service_role`).
- **Browser:**
  - add from the drift banner with the confirmation;
  - the student overview shows the new objective and the recalculated %;
  - graded with history shows the locked explanation;
  - remove before practice.
