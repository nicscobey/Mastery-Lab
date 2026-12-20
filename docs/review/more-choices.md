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

## Real course (local only, never committed)

Planned on this computer before and after: the 10 questions that stayed
behind for having 7 choices now come over; none stays behind for its number
of choices.

## Checks

- Typecheck, lint, build: pass.
- Unit tests: 587 pass.
- DB suite: 466 pass.
- Full browser suite (Chromium and WebKit): 407 passed, 0 failed, 0
  flaky, 18 skipped.
- Fixed before that run:
  - Spec 68 looked for its new question on the Active tab; a question
    saved as a draft is under Drafts.
  - `question-pictures.test.mjs` (from P1) sometimes failed. Its loop meant
    to skip the one question with an earlier test's picture read a field
    the dealt card doesn't have, so it never skipped. It now looks the
    question up and picks one nobody has been dealt for the edit test.
    6 runs in a row pass. The read rule it tests was right all along.

## Hand test

1. Open any skill and press **New question**. Press **Add choice** until
   there are 11 choices. A small grey note appears: "Long lists are harder
   to read; most questions use 4 or 5." Is it quiet enough?
2. Keep adding: the button goes away after **T** (20 choices). Mark T as
   right and save.
3. On a phone (or a narrow window), assign a practice with that skill and
   answer it as a student. Do 20 choices still read well, one under the
   other?
4. In an assessment, add the question and print it. The letters run A to T.
5. Import a Canvas quiz that has a question with 7 choices. It comes over
   (it used to stay behind).
