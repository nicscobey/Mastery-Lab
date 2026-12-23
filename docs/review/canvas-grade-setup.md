# Canvas import: grade setup and hand-ins (Dec 23)

Branch `claude/canvas-grade-setup`, on top of `claude/student-ready`. Design:
`docs/canvas-grade-setup-design.md`.

- Assignment groups, weights, drop-lowest and the late policy come over.
- Graded assignments become hand-ins with their points, in their category.
- Canvas due dates fill in Due when you assign.
- The review has a new Grade setup card. It's ready as it is; anything can be changed.

## Migration

`20270405120000_mastery_lab_canvas_grade_setup.sql`. Put the **database live
first**: the new code needs its columns, and the old code works with it. It comes
after student-ready's migrations.

## Decisions to look at

1. **Work graded on paper or in class becomes a hand-in too**, so it has a place in
   Grades. One checkbox in the review turns that off.
2. **A class that already has categories or late rules keeps them.**
3. **Groups worth 0% make no category.** Changed on `claude/canvas-ungraded-groups`:
   see `canvas-ungraded-groups.md`.
4. **Due dates already past are left blank**, not guessed.
5. **An assessment's points stay the total of its questions.** The report lists
   those that were worth something else in Canvas.

## Checks

First full run on GitHub (0a7a104): typecheck, lint, build, unit tests and the
database suite passed. No problem in the app was found. Two problems in the test
setup, fixed since:

- The import specs shared one test teacher, who hit the app's limit of 30
  imports a day. Specs 67 and 99 now have their own (`importTeacher`).
- Lane a ran past its 30 minutes. The browser tests are now five lanes, evened
  out by measured times (`e2e/lanes.mjs`). No test was dropped and no limit raised.

With both fixes, every spec the cloud runs passes in Chromium in the new lanes:
526 passed, 0 failed. The next full run on GitHub adds WebKit. Mac-only passed on 0a7a104
(63 of 63); only test setup and notes changed after it.

**Live Dec 23, 2026**, as one release (`7aad94e`): [GitHub, all jobs](https://github.com/nicscobey/Mastery-Lab/actions/runs/51354014374) passed
(browser 672 passed, 0 failed; database 734; unit 938), and Mac-only 66 passed, 0 failed.

## Hand test

1. In an empty class, open Import from Canvas and choose a course file.
2. Grade setup lists your Canvas groups with the right weights, and "Total 100% ✓".
3. The late rules read the way you set them in Canvas.
4. Change a weight: the total changes. Put it back.
5. Open a unit. An assignment says Hand-in; change one to Resource. Click Import.
6. The report lists the grade categories and hand-ins. Click Change it in Class
   settings: the categories, weights and late rules are there.
7. Open a hand-in. Its instructions, points and category are filled in.
8. In Grades, a paper assignment has its column once it's assigned. Type a score.
