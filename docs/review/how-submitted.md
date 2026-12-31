# How each assignment is submitted (`claude/how-submitted`)

Live since December 31, 2026 (release 12, main `d01e8ae6`). The design: `docs/how-submitted-design.md`.

Every place that lists work now says how it's submitted, in a quiet column:
Online, On paper, Online or on paper, or In class. On a hand-in the teacher
chooses, the student's page follows, and papers can be checked in.

## Database

One migration, December 14, 2027, 23:59 (`20271214235900`). It can go first: the
app that is live now works with it.

- Two new columns on hand-ins, `submit_by` ("online" to start with) and
  `submit_note`, and a new table, `hand_in_papers`.
- **Hand-ins already here stay "Online"**, which is how they work today. The one
  exception: a hand-in from Canvas that was on paper there, and that no period
  has yet, becomes "On paper".
- Nothing handed in is changed, moved or removed.
- Views and functions that decide what's Missing, for hand-ins that aren't
  online only. New: `check_in_papers`, `papers_to_check_in`, `set_submit_by`,
  `submit_ways`.

## Decisions

- "Digital or virtual" is read as online or on paper. Not confirmed yet.
- The word shows for everything, "Online" too, since the school asked for all
  assignments.
- "Submit" heads the column for students, "Submitted" for teachers.
- Paper has no "late": the day it was checked in isn't the day it came in.
- A paper assignment past due stays in Past due on the student's Home, as "not
  checked in yet", without the word Missing.
- Canvas imports: what was on paper in Canvas comes in as "On paper".
- Copying a hand-in or a class copies the choice and where to put it, never who
  was checked in.
- In lists on a phone, where a row wraps, the whole words show ("Submit on paper").

## Many schools

`submit_ways()` reads `parent_links`: on that branch it must use
`private.open_parent_links`, and the four new functions need the other-school
tests. Functions both branches change are rebuilt from this one's text.

## Checks

In the cloud, on this branch:

- Type check clean; lint has no errors.
- Unit: 1,569 passed. One older test, of fetching pages from the internet
  (`safe-fetch`), can't finish in the cloud container and wasn't changed.
- Database: 1,223 passed, 0 failed.
- Browser, Chromium, everything the cloud can run: 1,005 passed, 1 failed, 9
  not reached because of it. The failure was `89-investigation-lab`, whose lab
  was due four days ahead and so was missing from "Done this week" from
  Thursday to Sunday. It is an older problem, fixed here with the same change
  as the faster-labs branch; the whole file then passes.
- Browser, WebKit: this feature's tests, the class page, observers, Materials,
  moving things in Units, and releasing scores: 45 passed.

Joined with `claude/next-fixes` (branch `claude/release-12`): three clashes, in
the Unit work list, student Home and the student's class data. An attempt the
teacher gave keeps its place, its words and its opening time. On that:

- Type check and lint clean; unit 1,564 passed (without `safe-fetch`). The
  database is as above: the fixes have no migration.
- Browser, Chromium: 34 files on students, hand-ins, quizzes and notes: 302
  passed.
- Browser, WebKit: 15 files. All pass but one: `56-grader-student` test 2 can't pass in
  Linux's WebKit, which names downloads differently (e2e/lanes.mjs), so it
  runs on the Mac. `97-made-notes` test 9 failed once and passed with its whole
  file on the next run: the words box took the cursor as the title was being
  typed. This release doesn't change the notes editor.

After the first retest (typed scores on the hand-in's page, missing marks after
more time and in class, the words for work done in class, three wordings):

- Database: 1,226 passed, 0 failed, with 3 new tests.
- Browser, Chromium: 16 files on hand-ins, grades and the student's pages: 134
  passed. After it, only the Results tab's words changed ("1 of 1 scored").
- Browser, WebKit, with that change: this feature's tests, saving changes,
  releasing scores, the class page and observers: 36 passed.

Not run yet: the rest of the retest, GitHub's checks (the rest of WebKit), and the
Mac-only set.

## Hand test

1. Open a hand-in you haven't given to a class, then Settings. "How do students
   submit it?" is at the top, on Online.
2. Choose On paper and type where it goes. "What students can hand in" goes away.
3. Give it to a period. On Units it says "On paper" in the Submitted column.
4. Choose See as a student and open it. It says to give you the paper and where to
   put it. There is no upload box.
5. As a student, look at Home and its Calendar. Is it easy to see how each thing is
   submitted, without the list looking busy?
6. The day it's due, Units says how many are left to check in. Click that, tick a
   few students, and press "Mark the others missing".
7. In Results, the ones you ticked say "Checked in". Type a score in Grades.
8. In Materials press Select, tick a few hand-ins and choose "On paper" at the
   bottom. Then press Undo.
9. Look at Units and Home on a phone.
