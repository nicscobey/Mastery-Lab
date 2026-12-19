# game-stars-teacher: the teacher's side of stars, and the period race

Game mode, step 3, batch GS2 (`docs/game-mode-design.md`, "Steps 2 to 4:
build plan"). Branch `game-stars-teacher`, from `game-stars` (GS1), which
is from `game-quest` (GQ1). None of them is live yet; they go live
together, in that order. Not pushed, not deployed.

- **Class settings › Game mode (practice only)** now has:
  - **Quest look and stars** (on), as before;
  - **Daily star goal**: 20 by default, any whole number from 5 to 100.
    A number outside that says so, and the goal stays as it was;
  - **Period race** (on), its own switch;
  - **Power-ups** and **Choose your path**: shown off and greyed, marked
    "Coming later". They can't be turned on until steps 4 and 5 exist.
- **Students** has two new columns: **Practice days (7)** (days in the last
  7 with any practice answer) and **Stars (7)** (stars in the last 7 days).
- **A student's page** has **Practice, last 4 weeks**: for each week
  (Monday to Sunday, this week last), the days with practice ("3 of 7") and
  the stars, with a small bar. It says stars don't change grades.
- **The period race:** one bar per period: that period's **average share of
  the unit's skills at Proficient**. Never stars, never names, never a
  ranking of students; periods stay in their own order. It shows:
  - for students, on the start screen and the results screen of practice,
    their own period in bold ("Your period is in bold."), for the
    practice's unit;
  - for the teacher, on the class page, for the current unit.
  - Only periods with **5 or more active students** are in it, and it shows
    only when **2 or more periods** are; otherwise it's simply not there.
- **Nothing here changes** answers, levels, Proficient, scores or grades,
  and nothing changes how they're read.

## Migration

`20270111120000_mastery_lab_game_stars_teacher.sql` (applied to the local
database only):

- `courses.game_race` (on).
- `save_game_settings`: also takes `race` and `daily_goal` (whole number,
  5 to 100); returns all three settings. The class teacher only, as before.
- `class_star_activity(class)` and `student_star_weeks(class, student)`:
  the class's teacher only (anyone else is refused, and a student who was
  never in the class is refused too).
- `period_race(practice)`: a student in the practice's period only.
  `course_period_race(class)`: the class's teacher only. Both return
  nothing when the race or the Quest look is off, or when fewer than 2
  periods qualify.
- Private helpers (not callable by users): the teacher check, the class's
  time zone, a unit's skills, the race's rows.

**Can the database go live before the code?** Yes: the old code doesn't
call the new functions, and `save_game_settings` still accepts what GQ1's
page sends. **Order:** after GS1's migration (20270110).

## Decisions

1. **"The unit" for a student's race** is the unit the practice is in: all
   of that unit's skills in the class, including skills shared into it, not
   only the practice's. A practice in no unit races on its own skills (no
   unit name is shown).
2. **"The unit" on the class page** is the class's current unit. No current
   unit, no race there.
3. **Proficient** is counted as on My skills: Proficient in that skill in
   any practice in this class.
4. **The share** is per student, then averaged over the period's active
   students, so a big period and a small one compare fairly. Removed
   students don't count, and a period that drops below 5 leaves the race.
5. **Periods stay in their own order** (Period 1, 2, 3…), not sorted by
   share, so it reads as a shared goal more than a leaderboard. No
   "1st/2nd".
6. **The race on the results screen** is as it was when the page opened,
   not updated mid-run (it moves slowly; reading it again after every
   answer would slow practice down).
7. **Practice days** count any practice answer in this class on that day,
   stars or not (so a student on Plain look, or a class with stars off,
   still shows their days). Days and weeks are in the teacher's school
   calendar's time zone, else Pacific time, as for stars.
8. **The daily goal saves as the teacher types**, like the rest of the
   page, once it's a valid number; leaving the box saves too.
9. **Power-ups and Choose your path are visible but disabled** with "Coming
   later", so the teacher sees what's planned, and nobody can switch on
   something that doesn't exist yet.
10. **If the stars or the race can't be read,** those parts show a dash, a
    one-line "couldn't be loaded" or nothing at all; the rest of each page
    works as before.
11. **Next school year:** the three settings are on the class, so a copied
    class keeps them; stars and the race are per class, so next year's
    class starts at zero. ("Copy this class for next year" isn't built.)
12. **Spec 49 has its own class** (`e2e/stars-fixture.mjs`): two periods of
    5, so the race shows, without changing the shared test data.

## Checks

All run on this branch, with `main` in it, on 2026-12-18/19:

- Typecheck, lint and build: clean.
- Unit tests: 488 passed (the race read as given, fewer than 2 periods is
  no race; the settings' defaults and database names).
- Database tests: 367 passed, with `game-stars-teacher.test.mjs`: the
  settings for the class teacher only, bad goals refused (4, 101, 7.5, "20",
  empty), and the goal is what stars use; Practice days and Stars and the 4
  weeks for the class teacher only (another teacher, a student and a
  student never in the class are refused); the race at 20% and 0% with a
  3-student period left out, the student's own period marked, no names or
  stars in it, the class page's race for the current unit, off when the race
  or the Quest look is off, and gone when a removed student leaves only one
  period of 5. GQ1's settings test now expects all three settings back.
  The catalog: 187 functions.
- Spec 08 now expects the two new Students columns (they come after Extra
  time, so its other checks are unchanged).
- **Full browser run** (`npm run test:e2e`): "Full suite: 339 passed, 4
  failed, 0 flaky, 18 skipped, 11 didn't run". Spec 15 (assessment
  builder) failed at its Archive step, and 18 and 21 build on its Period
  3, so they failed after it. Spec 31 test 5: the student's page didn't
  load because the sidebar's class list read failed once ("Could not load
  your classes." in the server log). These branches don't change that code.
  The same test failed the same way in `game-quest`'s full run. **Rerun
  once** (15, 18, 21, 31 with the specs they depend on): 68 passed, 0
  failed. The new spec 49 (settings, Students, a student's 4 weeks, the
  class page's race, the student's race, phone width) passed.

### After merging `main` with the video line and Message N (Dec 19, 2026)

Two files clashed, both bookkeeping: the catalog test's counts (now 89
tables, 86 readable, 218 functions) and the queue's Done list. Hard cards
and stars don't replace the same database functions: stars read the
skill's level after hard cards' rules have worked it out.

- Typecheck, lint and build: clean. Unit tests: 523 passed. Database
  tests: 426 passed.
- Browser tests, Chromium and WebKit: "Full suite: 376 passed, 0 failed,
  0 flaky, 18 skipped, 0 didn't run".

## Hand test

Sign in as the teacher.

1. Class settings › **Game mode (practice only)**: the Daily star goal box
   says 20. Type 3: it says what to type, and the goal stays 20. Type 25 and
   click away: "✓ Saved" and "not the default". Put it back to 20.
2. **Power-ups** and **Choose your path** are greyed out with "Coming
   later". Is that clear?
3. **Students**: the Practice days (7) and Stars (7) columns. Do the
   headings read well?
4. Open a student who has practiced: **Practice, last 4 weeks**. Does
   "This week · 2 of 7 · 14" make sense at a glance?
5. In a class with 2 or more periods of 5+ students and a current unit:
   the class page shows **Period race: <unit>**, one bar per period, no
   names. Does it feel like a team goal rather than a ranking?
6. Sign in as a student in that class and open a practice in that unit:
   the start screen shows the race with your period in bold. End a run:
   the results show it too.
7. At phone width, the class page's race and the student's 4 weeks fit.
