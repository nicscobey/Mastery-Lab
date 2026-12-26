# The menu holds still, and the grading view opens faster (Dec 26, 2026)

**Live since Dec 26, 2026** (`059cd535`).

Branch `claude/steadier-checks`, two commits on the lessons release. No
migration. Code only.

## 1. The menu jumped 10 pixels while a page loaded

While the menu waits to know who is signed in, it shows a gray square with a
gray bar under it. The two were centered. When a page arrived in pieces, the
square could be painted before the bar, then move up 10 pixels to make room. It
now stays at the top, like the real menu items (`app/ui/nav-link.tsx`). This is
what the Saturday test in `e2e/42` caught now and then.

## 2. The grading view's first page

What took the time, and what changed:

- **The page loaded the whole class** (every unit, skill, question and
  assignment) to find one hand-in and its periods' names. It now asks only for
  those (`loadGraderItem` in `lib/grader-data.ts`), so a big class shouldn't
  slow it down.
- **The size in "3 comments · 4 pages · 0.9 MB" was the slowest question of
  all**, about 0.1 seconds, because it listed the folder. The file is now looked
  up by name.
- **Things that don't depend on each other are asked for together:** the sign-in
  check and the hand-in, names and groups, the score and the file's link.
- **The browser waited too.** React keeps a loading picture up for at least 0.3
  seconds, and the PDF reader only started after that. Now the reader and the
  PDF load meanwhile (`app/ui/grader/warm-pdf.tsx`).

What a teacher sees and may open is the same, and the test's limit is still 1
second. The first page can't get much under 0.4 seconds because of React's 0.3.

Milliseconds, medians, same computer, same class of 28 (12 openings; 8 for the
slowed-down browser):

| | Before | After |
| --- | --- | --- |
| The server has sent everything | 283 | 168 |
| First page on screen | 511 | 416 |
| First page, browser slowed to a quarter | 737 | 629 |

`e2e/55` itself: 669 before, 479 after (medians of 3).

## Checks

- Chromium, 19 spec files (photo hand-in, the grader, rubrics, co-teachers, some
  students, student view, needs grading, page jumps and more): 139 passed, 0
  failed. The Saturday test 16 more times: 16 passed.
- New test 4 in `98-needs-grading`: two periods graded together, which nothing
  tested before.
- Unit tests: 1,299 of 1,300. The other one needs the open internet, which this
  computer doesn't have. Typecheck, lint and build pass.
- **Not run yet:** WebKit, the full suite and the times on GitHub's computers.

## Hand test

1. Results tab of a hand-in with photos: **Grade**. **See:** the first student's
   page, then press **J** a few times. Same as before, only sooner?
2. Home, **Grade** across every period. **See:** everyone is in the list, under
   their own period.
