# game-stars-extra-credit: extra credit for stars

Game mode, step 3, batch GS3 (`docs/game-mode-design.md`; the plan in
`docs/review/README.md`). Built after Nic's "go GS3" (2026-12-19). Branch
`game-stars-extra-credit`, from `game-stars-teacher` (GS2), with `main`
merged in after GS2 went live (Dec 19), so it can go live on its own. Not
pushed, not deployed.

- **Off unless the teacher adds it.** Class settings › **Extra credit for
  stars**: "Add extra credit for" a unit or one practice, and its gradebook
  category. It starts at 2 points for 100 stars; the teacher changes the
  points (more than 0, up to 100) and the star target (1 to 10000). An item
  can be switched off again ("On").
- **Partial credit:** points × stars ÷ target, never more than the points
  (50 of 100 stars, half the points). The daily goal already limits stars
  from answers.
- **Only stars earned by the due date count** (each practice's own due date
  for that student, a later Due of their own included), unless the teacher
  ticks "Count stars earned after the due date too".
- **Grades:** its own column after the unit's work, marked "Extra credit",
  with its category and "up to N points"; each student's "0.6 / 2". **It's
  never in a column's grade or the average**, and never changes a practice's
  own grade. **The export** has it as its own column after Missing and Late:
  "Extra credit: Moles stars (Practice)".
- **Students aren't told it exists:** nothing on the practice or its card.
  It appears on their class page, under its unit, **once the due date has
  passed**, or before then if the teacher ticks "Show it to students before
  the due date". The star target shows only if the teacher ticks "Tell
  students the star target".
- **Nothing changes a stored score, an attempt or a level:** each student's
  points are worked out from their stars when Grades is read.

## Migration

`20270112120000_mastery_lab_star_extra_credit.sql` (applied to the local
database only):

- `star_extra_credit`, a new table: one row per item (for one unit or one
  practice, at most one each), its category (from this class), points,
  target and the four switches. RLS: the teacher reads their own; writes
  only through `save_star_extra_credit`.
- `save_star_extra_credit(class, item or null, settings)`: adds or changes
  one; the class teacher only; the unit, practice and category must be this
  class's; what an item is for can't change; bad values say what to fix.
- `star_extra_credit_grades(class)`: for its teacher, each student's stars
  and points on each switched-on item.
- `my_star_extra_credit(class)`: for a student in the class, only the items
  they may see, with their own points; the target only when shown.

**Can the database go live before the code?** Yes: nothing old reads the new
table. **Order:** after GS2's migration (20270111), which is live.

## Decisions

1. **Not in the average yet.** Grades averages the work shown; it doesn't
   work out category grades yet (that's builder step 6). Adding the points
   to the plain average would put extra credit somewhere you didn't choose,
   so for now the item is its own column with its category, in Grades and
   the export. When category grades are built, its points go into the
   category you chose. **This is the main thing to check.**
2. **Points are percentage points of that category**, the way Canvas extra
   credit usually works; the number is stored as given (up to 2 decimals).
   **What a student earns is rounded to one decimal** (2 points for 1 of 3
   stars is 0.7), as in the plan you saw.
3. **For a unit, every practice in that unit counts** toward one target, in
   any of its periods. A practice's item counts that practice only.
4. **Due date per star:** a star counts if it was earned by the due date of
   the practice it came from, for that student. A practice with no due date
   (formative) counts all its stars.
5. **When students see it:** after the latest due date of the item's
   practices for them. An item whose practices have no due date only shows
   when the teacher ticks "Show it to students before the due date".
6. **Where students see it:** a line under the unit on their class page,
   "Extra credit: Moles stars · 0.6 / 2 points", not on the practice, so it
   doesn't become what practice is about.
7. **"Off" keeps the item** (and its settings) instead of deleting it, so
   switching it back on needs no setup. Nothing is ever deleted.
8. **New categories** added on the same page show in the extra-credit
   category list after a reload.
9. **Removed students** keep their stars and so their points; their row
   follows the Grades tab's rules for removed students.
10. **Next school year:** items aren't copied (they point at this year's
    units and practices); stars start at zero.

## Checks

All run on this branch, with `main` merged in (GS2 and the video line
live), on 2026-12-19:

- Typecheck, lint and build: clean. Unit tests: 525 passed. Database
  tests: 430 passed, with `star-extra-credit.test.mjs`: only the class
  teacher can add or change an item, and only for this class's unit,
  practice and category; bad points and targets are refused; partial credit,
  never more than the points, rounded to one decimal (2 points for 1 of 3
  stars is 0.7); a practice's own grade untouched; stars after the due date
  left out unless ticked, a student's own later Due counted; a student sees
  an item only once it's shown, the target only when shown, and never
  another student's points; other teachers and students are refused. The
  catalog: 90 tables, 221 functions.
- Browser tests, Chromium and WebKit: the new spec 50 (settings, Grades,
  the export, the student's class page, phone width) passed on its first
  run, with Grades, Class settings and game-teacher (30 passed).
- **Full browser run** (`npm run test:e2e`): "Full suite: 377 passed, 0
  failed, 0 flaky, 18 skipped, 0 didn't run".
- **After rounding to one decimal** (a one-line database change and its
  test), the full run again: "376 passed, 1 failed": the titration speed
  test, 23 frames a second (it needs 30). Rerun twice on this branch: 26
  and 25. **The same test on `main` fails the same way right now (24)**:
  the computer was busy (a macOS photo-analysis task and the database's
  virtual machine). It passed in the first full run above, and this branch
  doesn't touch labs. Rerun it when the computer is quiet, before deploy.

## Hand test

Sign in as the teacher, in a class with gradebook categories and a unit
whose practice students have used.

1. Class settings › **Extra credit for stars**: does the explanation make
   sense? Add extra credit for the unit. Change points and the target.
2. **Grades** for that unit: the "Extra credit" column, its category and
   "up to N points", and each student's points. Is it clear it isn't in the
   average?
3. **Export CSV**: the extra-credit column at the end. Does it import into
   your gradebook the way you'd want?
4. As a student in that class: the class page shows **nothing** about it.
5. Tick **Show it to students before the due date**: the student now sees
   "Extra credit: … points" under the unit. Tick **Tell students the star
   target**: "· 3 of 100 stars" appears. Is the wording right for students?
