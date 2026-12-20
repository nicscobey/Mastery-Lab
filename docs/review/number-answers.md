# number-answers: Number answers in the question bank and practice

Queue N1, from `docs/number-and-picture-questions-design.md` (Part 1).
Branch `number-answers`, **from `main`**. The plan said to start from
`salty-splash`; that branch (and the video branches N4 needs) is already
in `main`, so `main` is the newer start. Independent of the hand-in
branches (H1–G2); either can go live first.

**Stored data:** nothing here changes how existing questions, answers,
attempts, scores or grades are read. Every existing question stays multiple
choice (`answer_type` defaults to `choice`). `question_responses.
selected_choice_id` becomes nullable: **a schema change, not a data
change**. Every existing row keeps its choice, and a new check makes sure
each answer has exactly one of a choice or a typed number. Multiple choice
grades exactly as before.

**Goes live with N2.** N1 lets teachers write number questions and use them
in practice. Assessments, reviews' teacher preview, print and the
importers learn them in N2, so N1 shouldn't go live alone (see decision 9).

## What's built

- **Teacher, question editor:**
  - **Answer type: Multiple choice | Number.** Multiple choice stays the
    default. Switching a question with filled-in choices asks first
    ("Saving removes the 4 choices").
  - **Number** shows:
    - **Right answer**, typed any way a student could ("0.250",
      "6.02 × 10^23", "6.02e23"), with "✓ reads as 0.250 (3 significant
      figures)".
    - **How close:** Within a % (default **1%**), Within ± an amount,
      Exactly, or Between two numbers. The real window is shown: "accepts
      0.2475 to 0.2525".
    - **+ Also accept another answer** (up to 10).
    - **Significant figures:** Don't check (default) or "Must have N", N
      prefilled from the right answer.
    - **Units:** Not asked (default) or "Students type units": the unit and
      other spellings.
    - **Try it:** type what a student would and see ✓ or the exact hint.
- **Question list:** a "Number" tag on the row; opened, it shows the key in
  one line ("Answer: 0.250 (accepts 0.2475 to 0.2525) · 3 significant
  figures · units: M or mol/L").
- **Student, practice** (plain and Quest looks):
  - an answer box, an optional "× 10^" box, and a units box when asked;
    stacked on a phone;
  - "You entered: 6.02 × 10²³ g" as they type. Unreadable input says
    "STEMwise can't read that as a number. Try 0.025 or 2.5 × 10^-2." and
    can't be checked, so it never counts as a try;
  - Enter checks;
  - feedback, the first thing that's off: "Not quite." / "Your number is
    right. Check your significant figures." / "…Check your units.", then
    "The answer: 0.250 M." and the explanation;
  - the session review lists what they typed and the answer.
  - A number answer counts toward the skill like any other.
- **Copying:** Duplicate and Copy skill copy the type and the number key.

## Migration

`20270117120000_mastery_lab_number_answers.sql` (numbered after the
hand-in migrations so they stay in order in one deploy):

1. `questions.answer_type` ('choice' default).
   - `question_answer_keys.correct_choice_id` becomes nullable: a number
     question's key row holds only its explanation.
   - New tables `question_number_keys` (one row per accepted answer: the
     written form, exact value, window kind and size, or a range) and
     `question_number_rules` (sig figs, unit, other spellings). Both are
     readable by the question's teacher only, like `question_answer_keys`.
     There are no write grants: writes go through the functions.
   - The freeze (I6) covers the answer type and both new tables. Validity
     (I7) covers both kinds: choices with a right choice, or a number key
     and no choices.
2. **The check, in SQL only:**
   - `private.number_value` reads only the plain form the browser sends
     ("-0.250e3"); anything else is refused, never counted.
   - `number_sig_figs`, `unit_matches`, `check_number_spec`,
     `check_number_answer`, `number_answer_shown`.
   - Exact decimals (`numeric`), never floating point.
3. **Writing:**
   - new: `create_number_question`, `update_number_question`;
   - `update_question` (turns a number question back into multiple
     choice), `duplicate_question`, `copy_skill` and
     `add_video_question_from_bank` (refuses number questions for now, in
     plain words) learn the type.
4. **Practice:**
   - `question_responses` gains `typed_answer`, `typed_unit` and `off_part`,
     with checks: one answer kind only; `off_part` only on typed answers.
   - New `submit_number_response`. `submit_response` now calls the same
     body (`private.record_practice_answer`), unchanged for choices.
   - A number card's `choice_order` is empty (a trigger and a widened
     check).
   - The card and attempt payloads say the type and whether a unit is
     asked; answered ones also give what was typed, the part that was off
     and the answer shown.
   - The response check (I26) and the replay's regrade check typed answers
     with the same function.
   - `practice_answers` gains the typed columns at its end.
5. **Until N2:** `random_pool` skips number questions, and a trigger on
   `assessment_items` refuses one (whichever function adds it).

All new functions set `search_path = ''`; the public ones check the
caller (the question's teacher; the student whose card it is) and are
granted to signed-in users only.

**Can the database go first?** Yes. Existing pages never send a number
answer or read the new columns; with no number questions yet, every
changed function behaves exactly as before. Spot check after pushing:

```sql
select answer_type, count(*) from public.questions group by 1;          -- all 'choice'
select count(*) from public.question_responses where selected_choice_id is null;  -- 0
```

## Decisions

1. **One check, in the database.** The browser turns what's typed into the
   plain form and the unit; the database works out the value and sig figs
   itself and compares. `lib/number-answer.ts` repeats the same rules for
   the editor's window line and Try it. One case table
   (`lib/test/number-answer-cases.json`) is run against both, so they
   can't drift.
2. **Try it runs in the browser**, with the TypeScript copy of the check,
   instead of a database call: instant, and it works on an unsaved
   question. The shared cases keep it equal to the database.
3. **Unit spelling:** capital letters matter (mL isn't ML) except for
   other spellings that are lowercase words of 3+ letters ("grams" also
   accepts "Grams"). Spaces at the ends don't matter.
4. **A unit typed in the number box** ("0.250 M") counts when the units box
   is empty. If the teacher doesn't ask for units, a typed unit is ignored.
5. **Commas** are read only as thousands groups ("1,250"). "1,25" is
   refused: a decimal comma would silently read as 125.
6. **Sig figs of zero:** "0" counts 1, "0.00" counts 2 (its places after
   the point). Only matters for a key of zero with sig figs on.
7. **"The answer: …"** shows the first accepted answer as the teacher wrote
   it, with the unit, or "between 2 and 3" for a range. Never the window
   or the other answers.
8. **Exponents** are limited to ±400 and typed answers to 100 characters.
9. **Until N2:**
   - Number questions can't be added to a video ("Number questions can't
     be added to a video yet").
   - The reviews' teacher preview leaves them out, as it already does for
     questions without a right choice.
   - **Tests take multiple choice only:** a number question can't be put
     in a test ("Number questions can't be put in a test yet"), and a
     test's random draw from a skill skips number questions. Both are
     lifted in N2, which teaches tests number answers. Print and the
     importers are N2 too.
   - The most-picked wrong answer on a question's row shows nothing for
     number questions (by value is N2).
10. **A number question's card** has an empty choice order (a small trigger
    fills it), rather than rewriting the dealing functions.
11. **A new shared number reader, not the titration lab's.** The plan
    said to reuse or move the titration parser (`parseQuantity`,
    `sigFigsOf`). It reads numbers as floating point and only the lab's
    forms; number answers need exact decimals, every form in the design,
    and the same rules as the database. So `lib/number-answer.ts` is new,
    and the titration lab keeps its own parser unchanged, so lab scores
    can't move. Moving the lab onto the shared module is a later cleanup.

## Checks (Dec 19, 2026)

- Typecheck, lint, build: no errors.
- Unit tests: 527 passed (new: `lib/test/number-answer.test.ts`, the
  shared case table).
- Database suite (its own fresh database): 432 passed, 0 failed (new:
  `number-answers.test.mjs`, 6 tests, run as the student where it limits
  them). The catalog test counts 2 new tables and 3 new functions; the new
  private helpers can't be run by anyone directly.
- New browser spec `57-number-answers` (Chromium; practice is full
  screen): passed.
- Browser suite, full (`npm run test:e2e`), Chromium and WebKit, on a very
  busy computer (load average up to 208): 348 passed, 6 failed, 18
  skipped, 25 didn't run, in 30 min. Every failure was a time-out. Rerun
  once, each failed file (with the files they build on): `13-late-labs`,
  `15-test-builder`, `16-test-sitting`, `17-test-results`,
  `18-tests-live` and `21-tests-controls` all passed (42 passed).

## Hand test

1. Open a skill › **New question**. Click **Number**. Type 0.250 as the
   right answer. **See** "✓ reads as 0.250 (3 significant figures) ·
   accepts 0.2475 to 0.2525". Is that line clear?
2. Change How close to "Within ± an amount", 0.01. **See** the window
   change to 0.24 to 0.26.
3. Units: "Students type units", unit M, also accept "mol/L". Sig figs:
   "Must have…" (shows 3). In **Try it**, type `0.25 M`, then `.250 mol/L`,
   then `0.250 m`. **See** the sig figs hint, ✓ Right, then the units hint.
4. Save and activate. **See** "Number" on the row; open it and read the
   key line.
5. Make 9 more (or Duplicate it) so the skill has 10, add the skill to a
   practice, and open it as a student. **See** the answer, "× 10^" and
   Units boxes, and "You entered: …" as you type.
6. Type `0,25`: the button stays off with the "can't read" line. Type
   `0.25 M` and check: **see** "Your number is right. Check your
   significant figures. The answer: 0.250 M."
7. On a phone, open the next card. **See** the boxes stacked, a number
   keyboard for the answer box, and nothing running off the side.
8. Finish the session. **See** what you typed listed in "This session".
