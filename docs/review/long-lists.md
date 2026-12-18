# long-lists: big classes show everything

Branch `long-lists`, from `main`. Not deployed. **No database change.** Found
while importing the real Canvas course; worth deploying first.

**The problem, in the live app today:**

- **Blank grades.** The database hands out at most 1,000 rows at a time and
  doesn't say when it has left some out. Grades reads one row for each student
  and each assigned item. Past 1,000 (for example 150 students and 7
  practices), the rest show "—", and the CSV has the same gaps. In the test
  class, 200 of 1,200 were blank. No stored grade was ever wrong or lost.
- **A class with more than about 215 skills doesn't open at all.**
- Past 1,000 active questions in all classes together, the number of
  questions shown on a skill could be too low.

**Now** every list that can get that long is read in full, or the page says it
couldn't load. A list is never shown partly.

## Where it applies

Class pages, Grades and its CSV, Students, the skill page, practice and
assessment pages, printing, question import (its check for copies), Needs your
attention, Home, and student pages.

## Decisions

1. **Nothing stored changes,** and neither does how a grade is worked out.
   Only blanks that should have shown a grade are filled in. Averages on
   Grades for a very big class can change, because they now count everyone.
2. **"Last active" on Students** still reads only the newest 1,000 practice
   sessions, plus every skill's last answer. Reading years of sessions would
   slow the page and change almost nothing.

## Checks

- Typecheck, lint and build: clean.
- Unit tests: 434 passed. Database tests: 326 passed.
- Browser tests (Chromium and WebKit): 284 passed, 2 failed, then both passed
  when run again (12, lab results; 31, the practice page). 12 failed because
  the separate copy the tests ran in had the wrong signing key. 31 was a real
  slowdown that was there before this branch: a student's pages time out once
  a database holds several hundred practices. `canvas-course-import` fixes it
  (migration `20270101120000`), and 31 passed with that fix in the database.
- New tests: `lib/supabase/rows.test.ts` and `e2e/44-long-lists.spec.ts`. On
  the old code, 200 of 1,200 grades were blank and the class wouldn't open.

## Hand test

1. Open your biggest class → Grades → All periods, and scroll to the last
   students. You should see a grade or a status wherever one belongs.
2. Open Students and one skill in the same class. Both should look as before
   and feel no slower.
