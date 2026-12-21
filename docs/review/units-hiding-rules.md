# Review: `units-hiding-rules`

Your answers of Dec 20, 2026 to "Waiting for you" items 6 and 7. Branch
from `units-week-view` (U5), so it goes live after U1–U5.

## What's built

1. **Graded practice nobody has started can be hidden before its due
   date** (item 6, "go with your recommendation"). The eye hides it at
   once, like ungraded practice, and showing it again brings back the
   same practice. Once any student has done anything in it, the old rule
   still holds: it can't be hidden before its due date (and any
   extension) has passed. The message now says why: "Students have
   started this graded practice, so it can't be hidden before its due
   date…"
2. **A hidden heading or text leaves no trace for students** (item 7,
   "tighten it"). Before, a student in a shown unit could read a hidden
   heading's or text's place in the list (its id, kind and order, never
   its words). Now that row isn't returned to them at all. Shown headings
   and text, and every other item, are unchanged. The teacher sees
   everything, as before.

## Migration

`20270208120000_mastery_lab_units_hiding_rules.sql` (no data changes):

- `private.assignment_started(id)`: has any student done anything in
  this period's practice? It counts attempts, practice events, progress,
  results, carried progress, voided items, late waivers, stars, and a
  finalized grade. Anything at all counts as started (fails closed). It
  is not a definer and isn't granted to anyone. It's only used inside
  the two places below, which already run as the owner.
- `archive_assignment` and the assignments row trigger (rule I14): a
  graded practice before its deadlines is refused only when
  `assignment_started` is true. The check runs after the row lock, and a
  student starting a practice waits on that lock. So a first start can't
  slip between the check and the hide.
- `private.note_shown(id)` and the `activities_select` policy: a student
  reads a heading or text row only when that heading or text is shown.
  No note, not shown (fails closed).
- `docs/database-design.md`: the `archive_assignment` row says so.

**Undo:** re-run the earlier definitions (20261130120300's trigger,
20261130120600's `archive_assignment`, 20270130120000's policy) and drop
the two functions. Nothing stored changes.

**Can the database go first?** Yes. The old code calls the same
functions; it would only start hiding unstarted graded practice sooner,
and show students fewer rows of hidden headings. Neither needs the new
code.

**Stored scores and attempts:** not touched. A practice nobody has
started has no attempts or grades to lose. Practice with any student
work is refused, as before.

## Decisions

1. **"Started" means any student record at all**, not only attempts:
   attempts, events, progress, results, carried progress, voided items,
   late waivers, stars, or a finalized grade. A teacher-set later Due for
   one student doesn't count as started; hiding just closes it for them
   too, and showing again restores it.
2. **Only headings and text were tightened**, as the question asked.

## Checks

- Typecheck: pass. Lint (changed files): pass.
- Unit tests: 636 of 636 pass.
- DB tests: full suite **518 of 518 pass**.
  - `units-visibility.test.mjs`: the graded-practice test now checks the
    new rule. With nobody started it hides, students in that period no
    longer have it, and showing brings it back. After a student starts
    (as that student), it's refused and stays shown. Before, this test
    expected a refusal even with nobody started: that was the old rule
    you changed, not a loosened test.
  - `unit-headings.test.mjs`, new, run as each student: a hidden heading
    and text have no row for the student in the period, the one in the
    other period, or the outsider. Showing the heading gives both
    classmates its row only, and hiding it again takes the row away. The
    teacher sees both, and a shown resource is unaffected.
  - Both tests fail without the migration (checked with
    `MASTERY_MIGRATIONS_SKIP`).
  - Catalog: `note_shown` added to the row-security helpers (48).
- Browser specs 70, 72, 75, 77 (Chromium and WebKit): **29 of 29 pass** (with the spec 75 fix from U5 merged in).
- Full browser suite (Chromium and WebKit, `npm run test:e2e`): **452 passed, 0 failed** (18 skipped, as every full run). Build: pass (the browser suite builds first).

## Hand test

1. In a class, add a practice to a unit and show it to all periods with a
   **Due** next week (graded). Before any student opens it, click its
   eye: it hides at once, with the usual toast.
2. Show it again. As a student, open it and answer one question.
3. As the teacher, click its eye again. It asks, then explains in plain
   words that students have started it, so it can't be hidden before its
   due date. Does that message read clearly?
4. In a shown unit, add a heading "Week 3" and leave it hidden. As a
   student, open the class page: no gap, marker or empty row where it
   would be.
