# Practice and quizzes, the last bits (Dec 23)

Branch `claude/practice-quiz-finish`, on `d74bb8f` with `0439591` merged in. It
finishes two pieces of the "ready for students" work that went live today. No
migrations.

- **A started quiz or test has no "Previous" and "Next" links.** They showed under
  the "Enter full screen" step when a student reloaded or came back, with the
  clock running.
- **Grades shows a practice's score before it's due:** "15% so far", with
  "0 of 2 skills" under it. The cell used to give only the skills, while the
  export gave the score.
- **A student's page (Students tab)** gave a practice the share of skills at
  Proficient, so 0% with part credit earned. It now gives the same score.
- **"Average proficiency" on the teacher's Home** is now "Average practice score",
  which is what it has averaged since part credit.

## Decisions to look at

1. **The start page of a quiz keeps Previous and Next.** Nothing is running yet.
   They're also back once it's submitted.
2. **Opening a Grades cell for practice under way starts empty,** as before: the
   score so far isn't a grade yet.

3. **Grades used to show only words before a due date** ("0 of 2 skills"), which
   you approved when the page was redesigned. With part credit, the score comes
   first and those words are under it.

## Checks

Typecheck, lint of the changed files and unit tests. Browser, Chromium: 01, 08,
09, 15, 16, 20, 73, 75 and 88.

- `88-look` failed once and passed when run again: it ticked "Iron" while the
  practice page was still settling after a change of window size, and "Neon"
  was ticked instead. This branch doesn't touch that page.
- `lib/test/safe-fetch.test.ts`, "too big, not found, and no answer", is
  cancelled on the cloud computer used here, as before.

**Live Dec 23, 2026** (`1f3adb5`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51407252510) passed
(browser, Chromium and WebKit: 684 passed, 0 failed; database 743; unit 947), and Mac-only
66 passed, 0 failed.

## Hand test

1. As a student, start a quiz, then reload the page. Under "Enter full screen"
   there are no links to other work.
2. As a teacher, open Grades and find a practice that isn't due yet. A student
   who has started shows "…% so far", and Export CSV has the same number.
3. Click that student on the Students tab. The practice has the same percent.
4. Open Home. The first tiles say "Average practice score".
