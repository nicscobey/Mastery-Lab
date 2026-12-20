# Review: `more-choices` (K1)

Up to 20 answer choices (`docs/canvas-import-phase-2-design.md`, step 1).
Branch from `rich-text-everywhere` (R1b), as the plan says; R1b already
has P2's work, so nothing was merged in.

## What's built

- **2 to 20 choices everywhere** a question can be written: a skill's
  question editor, the test builder's "write a question", video
  questions, the Canvas course import and the single-quiz Canvas import.
- **Letters A to T** from one shared constant (`lib/choice-letters.ts`)
  in practice, assessments, the review preview, the question list, the
  teacher's attempt view, the Canvas import preview and print.
- **A quiet note past 10 choices** in both editors: "Long lists are
  harder to read; most questions use 4 or 5."
- **Canvas**: questions with 7 to 20 choices come over (the "All of the
  above" order rule reads letters a to t); 21 or more stay behind as
  before.
- **Existing questions read exactly as before.** Only limits are raised:
  no stored question, choice, card, answer, attempt, score or grade
  changes, and nothing reads them differently.

## Migration

`20270128120000_mastery_lab_more_choices.sql` (raises limits only; undoable
by putting 6 back, as long as no question has more than 6 choices by then):

- `attempt_items.choice_order`: 2 to 20 entries (was 2 to 6).
- `video_question_choices.position`: 1 to 20.
- `private.assert_question_valid`, `private.write_question_children`,
  `private.check_video_question`: 2 to 20, with messages that say so.

**The database can go live before the code**: the old code never offers
more than 6 choices.

## Decisions

1. **No CSV question import exists** (the plan lists one): STEMwise only
   exports grades as CSV, so there was nothing to change there.
2. **The made-up Canvas course's "too many choices" question now has 21
   choices** (it had 7), so the tests still cover a question that stays
   behind, and the course's other counts stay the same. A separate test
   checks that 7 and 20 come over.
3. **Print letters** come from the same constant (they went to J before).

## Checks

Pending.

## Hand test

Pending.
