# Review: `all-that-apply` (K2)

All that apply questions (`docs/canvas-import-phase-2-design.md`, step 1:
"Multiple answers" and "Part points on tests"). Branch from `more-choices`
(K1, not live yet), with its latest commits merged in.

## Look at first

- **Ticking every box earns 0, even when the formula would give more.** The
  design gives the formula, (right ticked − wrong ticked) ÷ right answers,
  never below 0, and also says "ticking every box can't earn points". Those
  disagree when a question has more right choices than wrong ones (3 right
  of 5: ticking all 5 would be (3 − 2) ÷ 3 = a third of the points). Both
  rules are kept: the formula, except that ticking every box earns nothing
  unless every choice is right. Easy to change if you meant only the
  formula.

## What's built

- **Writing.** The answer switch is now **One answer | All that apply |
  Number** in a skill's question editor and the test builder. All that apply
  has a tick box by each choice; at least one must be ticked. Switching
  between One answer and All that apply keeps what's marked right. 2 to 20
  choices, pictures and rich text as for One answer.
- **The question list** shows an "All that apply" tag and marks every right
  choice "Correct".
- **Practice** (and the teacher's Try-it preview): "Select all that apply."
  under the question (STEMwise adds it), square tick boxes, "Check answer"
  once a box is ticked. Right only when exactly the right boxes are ticked;
  otherwise "Not quite. You found 2 of the 3 right answers, and ticked 1
  that isn't right." and "The answers: A, C and E". Skill status counts it
  right or wrong like any question.
- **Quizzes and tests**: tick boxes that save as they're ticked (none ticked
  clears the answer), count as answered, and come back after a reload.
  **Part points** as above. The student's review (once answers are shown),
  the teacher's paper and the live view show the ticks, the right boxes and
  "Partly right: 2 of 3 points". The teacher's preview scores it the same.
- **Print**: square boxes and "Select all that apply."; the key lists every
  right letter ("A, C").
- **Copying**: duplicate a question, copy a skill, duplicate an assessment
  all keep the right set. (Copying a class to next year isn't built; copying
  a skill is how a question moves on.)
- **Freeze rule (I6)**: the right set is frozen with the rest of a question
  once students have seen it.
- **Canvas**: "Multiple answers" questions now come over as All that apply,
  in the course import (banks, practice and quizzes) and the one-quiz
  import. The right set is read from Canvas's full-marks rule (an `<and>` of
  right choices and `<not>` wrong ones, with or without the `<and>`).
  Anything else stays behind: "Multiple answers: its right answers couldn't
  be read". Tested with made-up questions only.
- **Videos** don't take All that apply yet: the picker leaves them out, and
  the database refuses them with a plain message.

**Existing answers, attempts, scores and grades are read exactly as
before.** New columns are empty for every existing row; a choice or
number item's result has exactly the keys it always had; only All that
apply items get part points.

## Migration

`20270129120000_mastery_lab_all_that_apply.sql`:

- `questions.answer_type` may be `'choices'`.
- New table `question_choice_keys` (question, right choice): RLS on,
  teacher-only select like `question_answer_keys`, no writes from the app
  (only through the functions), frozen with the question, checked at commit
  (an active All that apply question needs 2–20 choices, an explanation row
  with no single choice, and at least one right choice).
- `question_responses.selected_choice_ids` and
  `assessment_answers.choice_ids` (uuid[], up to 20), with one kind of
  answer per row.
- One check, `private.check_choices_answer`: right or wrong plus right
  ticked, wrong ticked and right total. Practice, the I26 trigger, saving
  and grading all use it.
- New functions: `create_choices_question`, `update_choices_question`,
  `create_test_choices_question`, `submit_choices_response`,
  `save_assessment_choices_answer` (each checks the caller through the
  existing functions it calls; `search_path = ''`; execute for signed-in
  users only).
- Updated: practice recording, saving and grading on assessments, the
  paper, the review, the live count, `assessment_item_stats` (answered),
  question validity, duplicate/copy functions, the video guard and both
  Canvas import functions.

**The database can go live before the code**: the old code never writes
`'choices'`, and every changed function behaves as before for choice and
number questions.

## Decisions

1. **Every box ticked earns 0** (see the top).
2. **Videos**: All that apply isn't offered for videos yet (the design
   doesn't cover it).
3. **Teacher's paper wording**: "Correct answer · ticked", "Ticked · not
   right", and "Partly right: 2 of 3 points" in the heading.
4. **Spec 69 runs in Chromium only**, like the other practice and quiz specs
   (they run full screen).
5. **The Canvas skip list** said "STEMwise takes 2 to 6" choices (K1 left
   it); it now says 2 to 20.

## Checks

- Typecheck: clean. Lint: clean.
- Build (`npm run build`, against the local Supabase): passed.
- Unit tests, full suite: 595 passed, 0 failed. New:
  `lib/test/choices-answer.test.ts`, `lib/test/canvas-choices.test.ts`;
  more in `course-import.test.ts` and `print.test.ts`.
- DB, full suite: 472 passed, 2 failed, both in
  `question-pictures.test.mjs` (from P1). The test's own loop never
  skipped the question an earlier test had given a picture (it read a
  field the card doesn't have). Fixed on `more-choices` (8882a9c) and
  merged here: that file and `all-that-apply.test.mjs` then passed 3 runs
  in a row (13 of 13 each). New for K2: `all-that-apply.test.mjs`
  (7 tests, as the student: no key before or after, a crafted call scores
  what the page would, every box earns 0, a direct table write changes
  nothing), an All that apply course-import test, and the catalog (94
  tables, 233 RPCs).
- Browser: spec 69 (new), 8 of 8 in its run. With 04, 15, 57 and 58:
  passed. Spec 68 (K1's) fails twice the same way here and is K1's: it
  saves its question as a draft, then looks for it on the skill page,
  which opens on the Active tab. Fixed on `more-choices` and merged here.
- Full browser suite (Chromium and WebKit, with K1's fixes merged): 410
  passed, 0 failed, 0 flaky, 18 skipped.

### Fixed along the way

React resets a form after a save that fails, which put a tick box (or the
One answer dot) back to how it was first drawn while the page still
counted it the other way: the teacher could see A ticked and save without
it. The right-answer boxes and dots are now outside the form's reset (the
hidden field posts them), in the skill editor and the test builder.

## Hand test

1. Open a skill, **New question**. The switch reads One answer | All that
   apply | Number. Pick **All that apply**: the dots turn into tick boxes.
   Is it clear you can tick more than one?
2. Untick everything and save: "Tick at least one right answer." Tick two
   and save. In the list, the question has an "All that apply" tag and
   both right choices say Correct.
3. As a student, practice it. "Select all that apply." sits under the
   question. Tick one right and one wrong box and check: does "Not quite.
   You found 1 of the 2 right answers, and ticked 1 that isn't right." read
   well? Are the right answers clear?
4. On a phone (or a narrow window), do the boxes and choices still read
   well?
5. Put it on a quiz worth 3 points. As a student tick 2 of 3 right boxes
   and submit: 2 of 3 points. Open the teacher's paper: is "Partly right"
   and "Correct answer · ticked" clear?
6. Print the quiz: square boxes and "Select all that apply."; the key lists
   every right letter.
7. Import a Canvas quiz with a Multiple answers question. It comes over as
   All that apply with the same right answers.
