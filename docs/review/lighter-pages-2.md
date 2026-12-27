# Lighter pages, second batch (Dec 26, 2026)

**Live since Dec 26, 2026** (`586927c1`).

Branch `claude/lighter-pages-2`, on `claude/lighter-pages`
(`docs/review/lighter-pages.md`). No migration. No scoring, grade or permission
change: every page shows what it showed before.

## What changed

- **Student pages:** a class with its units, items, resources, notes and skills
  comes in two requests instead of about ten. Their assessments, the slowest
  part, are read once for Home instead of twice.
- **Pages about one thing** (live view, results, grading, one student's paper,
  a hand-in, a lab, a video, a resource, a practice) no longer read every skill,
  question and page of text in the class (`getClassWork`, `getClassOutline`).
- **An assessment's page and a student's page** read only that assessment's or
  that student's missing work, not the whole class's.
- **The News list** reads each thing once.

## Decision to look at

**The News number is read again at most every 5 minutes** while someone moves
around the site. It was every 2. Reloading the page, opening the panel's items
and "Mark all as read" work as before.

## Numbers

Requests to the database, opened fresh, on a private copy. "Before" is `main`
without either batch.

| Page | Before | Now |
|---|---|---|
| Live view of an assessment | 62 | 29 |
| Grading an assessment | 61 | 38 |
| Results of an assessment | 68 | 45 |
| One student's paper | 70 | 47 |
| An assessment's page | 95 | 71 |
| A hand-in, imported-size class | 71 | 44 |
| Student: Home | 46 | 33 |
| Student: class page | 40 | 33 |

Clicking from one class tab to another: Grades 44 to 20, Units 32 to 19,
Dashboard 31 to 18, Materials 33 to 20, Students 25 to 24.

In a class the size of a real imported one, a hand-in's page reads 199 KB
from the database instead of 963 KB, and an assessment's 1.0 MB instead of
1.7 MB. An assessment with 150 students takes half the database time.

## Checks

- Old `main` and the new code over the same private database, page by page, as
  teachers and students, with results, grading, live view, papers, and an
  imported-size class: all the same, apart from countdown clocks.
- Typecheck and lint: no errors. Unit tests: all pass but "too big, not found,
  and no answer", which can't finish on the cloud computer's Node 22, on `main`
  either.
- Browser checks (Chromium, in the cloud, without the 3D labs): 719 passed, 0
  failed. Still to run: GitHub's checks and the Mac-only ones.

## Hand test

1. As a student, open Home, a class, and its work. **Everything is there**,
   with the same scores and due dates.
2. As a teacher, open an assessment students have taken: Results, Grade
   answers, then Live view. **Names, scores and counts are right.**
3. Open one student from Students. **Their work, skills and notes about what's
   missing are there.**
4. Open a hand-in, a lab, a video and a resource from Units. **Each looks as
   before.**
