# Practice and assigning, ready for students (Nic, Dec 23)

Branch `claude/student-ready`, on top of the third release (`ee79285`), with
`confirm-dates-and-weights` (`051c664`) merged in: the whole fourth release. From
the user experience review. Password reset is left out on purpose: sign-in will
come through the school.

- **Part credit for practice.** Each right answer in a skill's last 10 earns 10%,
  up to 90%; Proficient is 100% (`docs/part-credit-design.md`).
- **Full screen is the teacher's choice**, for each practice, with a default for
  the class (`docs/practice-integrity-design.md`). When it isn't required,
  leaving the page swaps in a new question, with no penalty and no alert, and
  iPhones work.
- **A new class asks about late work**, with "Full credit, marked Late" picked.
- **Assigning is safer** (`docs/safer-assign-design.md`): nothing is ticked in
  advance, the button says exactly what will happen, a missing due date is
  pointed out, opening right away asks first, and Undo or Unassign takes it
  back until a student starts.
- **A quiz's clock starts with its first question.** The extra step in between
  is gone. If the browser refuses full screen, nothing starts. Students with
  extra time see one total ("45 min").

## Migrations

All four work with the old code, so the **database goes live first**:

- `20270401120000_mastery_lab_part_credit.sql`
- `20270401130000_mastery_lab_practice_full_screen.sql`
- `20270401140000_mastery_lab_late_choice.sql`
- `20270401150000_mastery_lab_unassign.sql`

The branch also carries `20270325120000_mastery_lab_weight_drafts.sql`
(`docs/review/confirm-dates-and-weights.md`).

**Practice scores go up the moment the first one is live**, for practice already
assigned too.

## Decisions to look at

1. **Full screen starts at Not required everywhere**, also for practice that
   already existed. Pick Required in Class settings to change the default for
   new practice, or in one practice's Settings.
2. **Existing classes keep their late policy.** Only new classes are asked.
3. **The syllabus line about late work was wrong**: it said late work wasn't
   marked down while the class gave it 0. It now says what the class does.
4. **The Show panel on the Units page is unchanged** and still starts with every
   period chosen: you approved it earlier, and hiding takes it back.
5. **Unassign refuses** once a student starts, when a student there has a grade
   (also one you typed for work on paper), a note or an excuse, or when the
   period has a student's own due time or a recorded date change.

## Checks

Typecheck, lint, unit tests and the full database suite (new:
`part-credit.test.mjs`, `unassign.test.mjs`). Browser, Chromium: new specs
`11-practice-swap` and `29-safer-assign`, and every spec for a page this changed.

- `lib/test/safe-fetch.test.ts`, "too big, not found, and no answer", is
  cancelled on the cloud computer used here, also without this branch. It passes
  on GitHub.

**Live Dec 23, 2026**, as one release (`7aad94e`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51354014374) passed
(browser 672 passed, 0 failed; database 734; unit 938), and Mac-only 66 passed, 0 failed.

Of 173 stored practice scores, part credit raised 161, left 12 the same and lowered none.

## Hand test

1. As a student, answer 6 of 10 right in one skill of a practice. Its score
   shows part credit, not 0%.
2. On an iPhone, open a practice. It starts with no word about full screen.
   Switch to another app and back: a new question, and "The last one doesn't
   count for or against you."
3. In that practice's **Settings**, pick **Required**. On the iPhone, the class
   page now says to use a laptop, Chromebook or iPad.
4. Make a new class. "Full credit, marked Late" is already picked.
5. Open a quiz's **Periods & dates**. Nothing is ticked. Tick two periods and
   read the button, then press it, and press **Cancel**.
6. Press it again and confirm, then press **Undo**. The periods are gone.
7. Assign it to open tomorrow. It doesn't ask. Press **Unassign** on the row.
8. As a student, start a quiz. The first question shows at once, with the full
   time on the clock.
