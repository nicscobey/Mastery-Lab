# number-answers-2: Number answers in quizzes, tests, print and previews

Queue N2, from `docs/number-and-picture-questions-design.md` (Part 1).
Branch `number-answers-2`, **from `number-answers`** (N1, not live yet).
The two go live together: N1 lets teachers write number questions; this
batch lets quizzes and tests use them.

**Stored data:** nothing here changes how existing answers, attempts,
scores or grades are read. Every existing quiz and test answer is a choice
and grades exactly as before: a choice item's graded result has exactly the
same fields as it always had. `assessment_answers` gains two empty columns
for typed answers.

## What's built

- **Test builder, Write new:** the same **Multiple choice | Number** switch
  and number fields as the question editor (window line, other answers,
  sig figs, units, Try it). Number questions from a skill can be picked one
  by one or drawn by a random block (N1 kept them out until now).
- **Student, sitting a quiz or test:**
  - the answer box, the "× 10^" box and (when asked) the units box;
    "You entered: …" as they type;
  - it saves a moment after the last key, showing "Saving…" until it has
    saved, then "Saved"; a reload keeps it;
  - what can't be read is saved as no answer (the box keeps the text, and
    the line under it says it can't be read), so it counts as unanswered in
    the navigator and the Submit check;
  - Clear answer, Flag for review, one at a time and the teacher's pause
    work as for choices.
- **Grading:** the same database check as practice. Number right but sig
  figs or units off is wrong (no partial credit, as designed).
- **Student review** (once answers are shown, the same rule as choices):
  "Your answer: 0.25 M", the hint when the number was right ("Your number
  is right. Check your significant figures."), and "The answer: 0.250 M".
  Never the window or other accepted answers.
- **Teacher:**
  - **View paper:** "Their answer: 0.25 M · the number is right; the
    significant figures are off" and the key line. While the attempt is in
    progress, right/wrong is shown from the same check, as choices are.
  - **Results by question:** "Most common wrong answer: 0.25 (3)", with
    equal answers grouped by value (0.25, .25 and 2.5e-1 are one).
  - **Live view:** a typed answer counts as answered.
  - **Preview as student:** number questions work and score themselves.
  - **Practice preview** (a practice's Try it): number questions are
    included now (N1 left them out) and checked with the same rules.
  - **Question list** (a skill's questions): "Most common wrong answer"
    from practice, by value.
- **Print:** a student copy has "Answer: ______ Units: ____" (units only
  when asked). The answer key shows the answer as written, then the full
  key line; the summary grid shows the answer as written ("0.250 M").
- **Copying:** Duplicate assessment copies a test-only number question
  with its key (bank questions were already shared).

## Migration

`20270118120000_mastery_lab_number_answers_tests.sql`:

1. **Tests take number questions:** N1's guard trigger is dropped and
   `random_pool` is back to what it was before N1. A number question on a
   paper has an empty choice order (the same small trigger as practice).
2. `assessment_answers` gains `typed_answer` and `typed_unit`, with checks:
   a choice or a typed answer, never both; a unit only with an answer.
3. **Saving:** `save_assessment_answer` keeps its signature and now calls
   `private.save_assessment_row`, the same body, which also refuses a
   choice for a number question. New `save_assessment_number_answer` takes
   only the plain form the page sends (anything else is refused; never
   counted); a unit is kept only when the question asks for one.
4. **Grading:** `grade_assessment_attempt` grades each item with
   `private.assessment_item_result`: a choice item exactly as before; a
   number item with `check_number_answer` (practice's check), recording
   what was typed, the unit, the value and the part that was off.
5. **Reading:** the paper (`assessment_paper`), the result
   (`get_assessment_result`: the typed answer, the part off and the answer
   shown, only once answers are shown), the live view's answered count,
   `assessment_item_stats` (two new columns at the end:
   `top_wrong_value`, `top_wrong_value_count`) and `skill_question_stats`
   (likewise `top_wrong_value`, `top_wrong_value_picks`).
6. `duplicate_assessment` copies the type and number key.
7. New `create_test_number_question` (like `create_test_question`).
8. `private.number_value` (reads the plain form; a pure function) can be
   run by signed-in users, so the question stats view, which runs as the
   teacher, can group answers by value. Nothing else is granted.

All new functions set `search_path = ''`; the public ones check the caller
(the student whose attempt it is; the teacher whose test it is).

**Can the database go first?** Yes, after N1's migration. Today's pages
never call the new functions or read the new columns, and with no number
question in any test, every changed function returns what it did before
(the result and paper only gain fields). Spot check after pushing:

```sql
select count(*) from public.assessment_answers where typed_answer is not null;   -- 0
select count(*) from public.assessment_item_stats where top_wrong_value is not null; -- 0
```

## Decisions

1. **The test builder writes number questions too** (the plan listed
   only answering and grading). Leaving it multiple choice only would have
   sent teachers to a skill's bank for every number question.
2. **Typed answers save 0.6 seconds after the last key**, so typing
   "0.250" sends one save, not five. "Saving…" shows until it has saved;
   Submit (and the timer) send anything waiting first. Choices and flags
   still save at once.
3. **What can't be read counts as no answer** in a quiz or test: it's saved
   as empty and the Submit check counts it as unanswered. The line under
   the box says why. (In practice, N1, it can't be checked at all.)
4. **The review's hint** appears only when the number was right (sig figs
   or units off); a wrong number shows just the answer, as "Not quite"
   adds nothing there.
5. **Most common wrong answer by value** in both places. For tests the
   value is stored with each graded number item; for practice the stats
   view works it out, which needs decision 8 of the migration (the reader
   run by signed-in users). It reads nothing from any table.
6. **The teacher's paper view before Submit** judges a number answer with
   the TypeScript copy of the check (the shared case table keeps it equal
   to the database), as it already judged choices against the key. Once
   graded, it shows the grade's own verdict.
7. **Importers:** besides the Canvas course import, the only question
   importer is the single-quiz Canvas (QTI) import; there's no CSV question
   import. It still leaves number questions behind, now with the course
   import's name for them ("Number answer questions aren't supported yet").
   Both learn them in N3 from one shared reading of Canvas's answers.
8. **Test builder lists** don't tag Number questions in the pick list yet
   (the skill's own list does). Small; noted for later.
9. **A flaky N1 browser test, fixed here:** spec 57 wrote a new question
   into the practice's skill, so a student could be dealt it in the next
   test. The new question now goes in a skill of its own.
10. **Dates on the Overview no longer nudge the page in the evening.**
    Not number answers, but found by this branch's full run and fixed here
    (spec 42 failed twice). Until a page wakes up, a date holds its space
    with the UTC date. In the evening that's tomorrow's ("Dec 20" for
    "Dec 19"), and "20" is a hair wider than "19": at phone width, "Missing:
    Rocks practice (due Dec 19)" wrapped and then unwrapped, moving the
    page 20 px. Dates now use equal-width digits (`app/ui/local-time.tsx`),
    so the stand-in and the real date take the same space. Only a change of
    month or of digit count (Dec 9 → Dec 10) can still differ, and only on
    that one evening.

## Checks (Dec 19, 2026)

- Typecheck, lint, build: no errors.
- Unit tests: 530 passed (new: `lib/test/number-answer-shown.test.ts`; more
  cases in `test-sitting.test.ts` and `print.test.ts`).
- Database suite (its own fresh database): 442 passed, 0 failed (new:
  `number-answers-tests.test.mjs`, 9 tests, run as the student where it
  limits them; one more in `number-answers.test.mjs`). The catalog test
  counts 2 new functions and the shared number reader.
- New browser spec `58-number-tests` (Chromium): passed. Spec
  `57-number-answers`' flaky test fixed (decision 9).
- Browser suite, full (`npm run test:e2e`), Chromium and WebKit, on a busy
  computer (load average up to 240): 378 passed, 3 failed, 18 skipped, 2
  didn't run, in 31 min. Rerun once:
  - `15-test-builder` (a 60 s time-out under load): all 12 passed.
  - `41-lab-speed` (density frames a second, load-sensitive): passed.
  - `42-page-jumps`, "Overview with missing work" at phone width: failed
    again, so it was a real bug (decision 10). Fixed; the spec then
    passed (22 passed, 15 skipped as before).

## Hand test

Use a class with a skill of number questions (N1's hand test makes one).

1. A quiz › **Questions** › **Write new**. Click **Number**, write a
   question with right answer 4.00 and units L. **Save and add to test.**
   **See** it in the list.
2. **Preview as student.** **See** the answer and Units boxes and "You
   entered: …". Answer and submit. **See** the score count it.
3. Add a **random block** from the number skill. Assign the quiz to a
   period with scores and answers shown.
4. As a student, start it. Type `0.25`, then `M` in Units. **See**
   "Saving…" then "Saved · 1 of N answered". Reload: the answer is still
   there. Type `0,25`: **see** the "can't read" line and the count drop.
5. On a phone, **see** the boxes stacked and nothing running off the side.
6. Submit. As the teacher, open **Results** › **View paper**. **See**
   "Their answer: 0.25 M · the number is right; the significant figures
   are off" and the key line. Are those clear?
7. **Print** the quiz. **See** "Answer: ____ Units: ____" on the copy, and
   the answer and key line on the answer key and in the grid.
8. After the quiz closes, as the student, open it again. **See** your
   answer, the sig figs hint and "The answer: 0.250 M".
