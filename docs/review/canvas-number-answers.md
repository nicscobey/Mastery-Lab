# Review: Canvas import of number answers (N3)

Branch `canvas-number-answers`, from `number-answers-2` (N2), which is from
`number-answers` (N1). Design: `docs/number-and-picture-questions-design.md`,
"Canvas import of number answers". Queue item N3.

## What it does

Canvas "Numerical" questions now come over as STEMwise number questions,
with their right answers, in both importers:

- **The Canvas course import** (Units › Import a Canvas course): number
  questions in banks, typed into practice quizzes, and typed into quizzes
  that become assessments.
- **The single-quiz import** (Skills › Import from Canvas): the preview
  shows "Number answer. Answer: 6 exactly" (or the window) in place of the
  choices, and they import into the chosen skill.

Sig figs and units stay off, as Canvas had them. A question whose right
answer can't be read stays behind and says so.

## The real export, by answer form

The real course export (`canvas-exports/`, not in git) has **284** number
questions in 46 quiz files, all from New Quizzes. Each has exactly one rule
that gives full marks. None is written in e-notation.

| How Canvas wrote the right answer | Questions | Becomes |
|---|---|---|
| Exact answer, margin 0: `or(varequal V, and(vargte V, varlte V))` | 263 | Exactly V |
| Precision answer (`significantDigits`): `or(varequal V, and(vargt V−½, varlte V+½))` | 18 | V ± half its last place |
| Answer in a range: `and(vargte L, varlte H)` | 3 | Between L and H |

Re-running the real file with this branch (the same reading the import page
does):

| | Before (N2) | After (N3) |
|---|---|---|
| Questions that come over | 1,664 | **1,902** |
| Number questions among them | 0 | **238** (217 exact, 18 ±, 3 ranges) |
| Number questions left behind | 284 ("STEMwise doesn't have this kind of question yet") | **46**, all exact: 42 have a picture (they come with P2), 4 go with a shared passage |
| Left behind because the answer couldn't be read | n/a | **0** |

`docs/canvas-course-import-plan.md` §7.2 now has these counts: pictures
223 (181 before, plus the 42), passages 44 (40 plus 4).

## Migration

`20270119120000_mastery_lab_canvas_number_answers.sql` replaces two
functions; no tables change.

- `private.import_canvas_questions`: a question carrying a `number` key is
  made with `create_number_question`. Multiple choice is made exactly as
  before.
- `public.import_course_item`: a number question typed into a quiz that
  becomes an assessment is made with `create_test_number_question`, with its
  points. Everything else is as before.

**Can the database go first?** Yes, after N1's and N2's migrations (it
calls their functions). Today's import page never sends a `number` key, so
until the code is live every import works exactly as now.

**Stored data:** nothing existing is read or written differently.

## Decisions

1. **One reader for both importers** (`lib/canvas-number.ts`). The course
   import reads XML with its own small parser, and the single-quiz import
   with the browser's. Each turns an answer rule into the same small
   shape, and one function reads it, so both bring the same questions over
   the same way.
2. **How each form maps.**
   - A margin of 0 → **exactly**.
   - The same margin both ways → **± that amount**. Canvas writes percent
     margins already worked out, so they arrive as ± too.
   - Precision answers → **± half the last place** (2.5 → 2.45 to 2.55).
     Canvas leaves out the bottom end itself (2.45 is wrong there; it's
     right here). Nobody types that by chance, so it's kept simple.
   - A range → **between**.
   - A margin that isn't the same both ways (not in the real file) → the
     same bounds, as **between**.
3. **Sig figs and units are off.** Canvas never asked for them. The teacher
   can turn them on per question afterwards.
4. **Anything else stays behind with its reason:** a rule STEMwise doesn't
   know, numbers it can't read, a range written backwards, more than 10
   right answers. The course report lists it under "Number answer: its
   right answer couldn't be read". The single-quiz preview lists it as
   "Its right answer couldn't be read." Nothing is ever brought over with a
   guessed answer. The real file has none.
5. **Big and small numbers keep the shared plain form** ("6.02e23"), the
   same as a teacher typing them in the editor.
6. **A key the database still refuses fails its bank**, as a broken
   multiple choice question does. It isn't skipped quietly. The browser
   already leaves behind anything it can't read, so this only guards
   against the impossible. Skipping would also have hidden "this skill is
   archived", which uses the same error code.
7. **Importing a quiz twice into one skill makes no copies.** Number
   questions match by prompt and accepted answers, compared by value
   (0.50 is 0.5).
8. **Wording.** The single-quiz page now says it brings "multiple-choice,
   true/false and number questions". Its result says "skipped (a kind
   STEMwise doesn't have yet, or one it couldn't read)", not "not multiple
   choice".
9. **A lost file on the single-quiz page, fixed.** The file box worked
   before the page finished loading, and a file chosen then was silently
   dropped (found by the new browser test). It now waits, like the course
   import's.
10. **Classic quizzes.** The real course is all New Quizzes, so only those
    shapes could be checked. The made-up fixtures
    (`lib/canvas-course/test/made-up-course.ts`, `numberRule`) use the
    shapes Canvas writes for both. If a classic export writes a shape not
    listed above, its questions stay behind with the reason. They're never
    brought over wrong.
11. **The local database** was missing `main`'s
    `20270104120000` (the hard-cards rule, switched off), and N1 needs it.
    It's now applied, then N1, N2 and N3, each whole in its own transaction.
    The hand-in and grader migrations already there were left as they
    were. None of them changes the same functions.

## Checks (Dec 19, 2026)

- Typecheck, lint, build: no errors.
- Unit tests: 532 passed (new in `lib/canvas-course/course-import.test.ts`:
  every number form, and every way one is left behind).
- Database suite (its own fresh database): 444 passed, 0 failed (new in
  `course-import.test.mjs`: number questions from banks, practice and
  quizzes with their keys, a second import makes no copies, and a key the
  database refuses fails its bank). The catalog test is unchanged: no new
  tables or functions.
- New browser spec `59-canvas-number-import` (Chromium): passed. Spec
  `45-course-import` passed (Chromium and WebKit).
- The real export re-run: the counts above.
- Browser suite, full (`npm run test:e2e`), Chromium and WebKit: 382
  passed, 2 failed, 18 skipped, in 30 min. Both failures were the density
  lab. They passed when rerun once (20 passed):
  - `39-every-lab`: a heading briefly on screen twice;
  - `41-lab-speed`: frames a second, load-sensitive.

## Hand test

Needs a Canvas export with number questions. Any New Quizzes quiz export
works, or the course export.

1. **Skills › Import from Canvas.** Choose a quiz export that has number
   questions. **See** each one's card say "Number answer. Answer: …" where
   the choices would be, with the window ("accepts 2.4 to 2.6") for ±
   answers. Does it read clearly?
2. Import into a new skill. Open the skill, then a number question. **See**
   its key match what Canvas had, with no sig figs or units.
3. **Edit** that question and use **Try it** with the right answer and a
   wrong one. **See** each marked as Canvas would.
4. Import the same file into the same skill again. **See** "already in this
   skill, so not imported again" for every question.
5. **Units › Import a Canvas course** with the course export. On the
   report, **see** about 1,900 questions come over. Under what stayed behind,
   **see** no "Number answer: STEMwise doesn't have this kind of question
   yet".
6. Open an imported assessment that had a number question typed into it.
   **See** the question with its points, and the key in the builder.
