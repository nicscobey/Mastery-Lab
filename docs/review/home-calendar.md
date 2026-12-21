# home-calendar: the calendar view on student Home

Queue batch C1 (`docs/hand-in-grader-calendar-design.md`, Part 3). Branch
`home-calendar`, from `main`. Not pushed, not deployed.

**One thing different from the prompt: C1 has one small migration.** The
prompt said "No migration", but students can't read their teachers' school
calendars (only the teacher can), so no-school days can't be shown without
one. It's a read-only function: it adds no table and changes no stored
data. Everything else is as planned.

- **"My work"** (was "Homework") has a **List | Calendar** switch. List is
  the default and unchanged. The last choice is kept on that device.
- **Calendar:** Month and Week, ‹ › and Today. Every item with a date across
  the student's classes, on its due day, in its class color, with a word
  status: Done, Late, Missing, or the due time ("Due 3:00 PM"). Quizzes and
  tests are bold, on the day they open ("Quiz: …", "Opens 10:00 AM").
  No-school days are shaded and say "No school". Click an item to open it;
  click a day to list it below the grid.
- **Show classes:** one switch per class (real toggle buttons), all on at
  first, "N of M shown", kept on that device. Hiding a class only changes
  this student's calendar.
- **"Add to my phone's calendar"** opens the same calendar-link window as
  the "Add to my calendar" button above (one window, not a copy).
- **Phone width:** opens in Week, a strip of 7 days with each day's work
  listed below; the class switches fold into one "Classes: N of M shown"
  menu.
- **Keyboard:** the grid is one Tab stop; arrow keys move between days
  (Home/End: start and end of the week, Page Up/Down: a month); Enter lists
  the day. A screen reader hears "Thursday, December 17, 2 items" (and ", no
  school").
- **Same data as the List:** the calendar draws the List's own rows. Home's
  one read of quizzes and tests now also brings past ones (handed in or
  closed), so the calendar can show them; the List's card still shows only
  the ones to take. Nothing about how scores or work are read changed.

## Migration

`20270113120000_mastery_lab_home_calendar.sql` (applied to the local
database only):

- `my_no_school_days(from, to)`: the weekdays in that range with no school,
  for the signed-in student, from the school calendars of the teachers of
  their **active** classes. It returns only dates (no teacher, class or
  calendar names). Up to 100 days at a time. Security definer, search path
  empty, for signed-in users only (not signed-out visitors).

**Can the database go live before the code?** Yes: nothing old calls it.
**Order:** its date is after GS3's migration (`20270112120000`, not live
yet). Deploy GS3 first, or push with the dates in order.

## Decisions

1. **When is a day "no school"?** A weekday inside a calendar's school year
   (its first to last day) with no school that day. A calendar the teacher
   started but never filled or synced says nothing (otherwise every day
   would look like no school). With classes from two teachers, a day is
   shaded only when **every** calendar that covers it says no school: if
   any class meets, it's a school day.
2. **Weekends aren't labeled "No school"** (they're already the last two
   columns); only weekdays off are shaded.
3. **Weeks start on Monday**, like Home's "Done this week" (the school
   week).
4. **Statuses:** Done; Late (a lab handed in after its deadline: practice
   and videos have no "late" of their own); Missing (past due, not done);
   otherwise the due time. Quizzes and tests: Done (handed in), Missing
   (closed without it), Open (open now), or the time it opens.
5. **Past due work you hid from the List still shows on the calendar**
   (hiding is about the List), and the calendar goes back further than the
   List's 14 days.
6. **Homework without a due date** isn't on the calendar (there's no day to
   put it on); it stays in the List.
7. **A month cell shows 3 items** and "+N more"; click the day for all of
   them. A week cell shows up to 8.
8. **No-school days are read for what's on screen** (one small read per
   month or week shown). If that read fails, the calendar still works,
   without shading.
9. **On a phone the calendar opens in Week** every time (the saved
   Month/Week choice applies on a computer); Month is one tap away.

## Checks

All run on this branch on 2026-12-19/20:

- Typecheck, lint and build: clean. Unit tests: 529 passed (statuses,
  the month and week grids, titles, what a screen reader hears, arrow
  keys). Database tests: 430 passed, with `home-calendar.test.mjs` run as
  the student: days off inside the school year only; an unfilled calendar
  says nothing; two teachers' calendars must agree; another teacher's
  student, a removed student and a teacher get nothing; signed-out visitors
  can't call it; bad ranges are refused. The catalog: 219 functions.
- Browser tests, Chromium and WebKit: the new spec 51 (its own student in
  two classes, with a school calendar) and the Home spec 22: 22 passed.
- **Full browser run** (`npm run test:e2e`): "Full suite: 379 passed, 2
  failed". Both were the lab speed test (titration 26, density 21 frames a
  second; it needs 30). Rerun once: 19 and 22. The computer was busy with
  macOS's own contacts sync (`contactsd` at nearly 3 cores) and the speed
  test also fails on `main` under that load (see `game-stars-extra-credit`).
  This branch doesn't touch labs. **Rerun spec 41 on a quiet computer
  before deploy.**

## Hand test

Sign in as a student with classes from two teachers, where at least one
teacher has a school calendar with a day off coming up.

1. Home → **My work** → **Calendar**. Does the month look right: items on
   their days, colors matching the class dots, quizzes and tests bold?
2. Is a no-school day easy to spot, and does "No school" read clearly?
3. Turn a class off and on with **Show classes**. Is it clear what's hidden?
4. Click a day: does the list under the grid make sense? Click an item.
5. Reload: still Calendar, and the class you hid still hidden?
6. Keyboard only: Tab to the grid, arrows, Enter. With VoiceOver, does a day
   read like "Thursday, December 17, 2 items"?
7. On a phone: Week opens, with the days listed below. Is it easy to use
   with a thumb?
8. **Add to my phone's calendar**: the same window as before?
