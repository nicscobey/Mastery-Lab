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

CHECKS

## Hand test

1. Open your biggest class → Grades → All periods, and scroll to the last
   students. You should see a grade or a status wherever one belongs.
2. Open Students and one skill in the same class. Both should look as before
   and feel no slower.
