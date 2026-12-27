# Lighter pages (Dec 26, 2026)

**Live since Dec 26, 2026** (`df565964`).

Branch `claude/lighter-pages`, on `main` at `6a9d13c4`. No migration. No
scoring, grade or permission change: every page shows what it showed before.

The database is small, and pages asked it for the same things many times over,
often all at once. Now a page asks for less, at most two heavy lists at a time,
and says so quickly when the database doesn't answer.

## What changed

- **A class's items come in one request** instead of about fifteen
  (`lib/class-content.ts`). Every class tab uses it.
- **Grades** reads a list of scores only for the kinds of work the class has,
  two kinds at a time, and doesn't read settings twice (`lib/grades-data.ts`).
- **Home and the News list** read nearly the same things. On opening the site
  at Home, the page hands its News list over instead of reading it all again.
- **The News list waits 1.5 seconds** on other pages, so the page itself goes
  first, and reads two things at a time.
- **Who is signed in** is one request less on every page.
- **A page gives up after 12 seconds** without an answer (20 for saving), and
  shows "This page didn't load" with Try again. Before, it could wait for
  minutes, asking again and again while the database was already struggling.
- **A person whose roles can't be read** sees that error too. Before, a teacher
  could be shown a student's Home for a moment.

## Decisions to look at

1. **The News number appears a second or two after the page**, except on
   Home, where it comes with the page.
2. **12 and 20 seconds.** The database itself stops any one question after 8
   seconds, so a page that is merely slow still opens.

## Numbers

Requests to the database for one page, opened fresh, on a private copy with
made-up classes:

| Page | Before | Now |
|---|---|---|
| Home (teacher) | 50 | 32 |
| Home (150 students) | 45 | 29 |
| Grades | 68 | 41 |
| Grades (150 students) | 62 | 44 |
| Dashboard | 55 | 39 |
| Units | 56 | 40 |
| Students | 49 | 45 |
| An assessment | 92 | 76 |
| Home (student) | 46 | 39 |

Database work for the 150-student class: Home 1.9 s to 0.9 s, Grades 2.6 s to
2.0 s, Units 1.0 s to 0.8 s.

When the database stops answering: before, still blank after 75 seconds; now
"This page didn't load" after 12 seconds.

## Checks

- Old and new code over the same private database: 219 comparisons (every
  class tab, items, student pages, Home, admin, observer and student pages, the
  News list and the Grades file) for eleven people. All the same.
- Typecheck and lint: no errors. Unit tests: all pass but "too big, not found,
  and no answer" (`lib/test/safe-fetch.test.ts`), which can't finish on the
  cloud computer's Node 22, on `main` either.
- Browser checks on a cloud computer, before the newest `main` (which only
  touches the 3D labs) was merged in: 719 passed, 0 failed. Chromium only, and
  without the 3D labs. Still to run: GitHub's full checks (Safari's engine and
  the database suite) and the Mac-only ones.

**At release** (`df565964`, both branches together): GitHub run 52040622137 green, 996
browser tests passed, 0 failed (Safari's engine and the database suite too). Mac-only: 143
passed, 0 failed.

## Hand test

1. Open STEMwise at Home. **The News number is right**, and the page looks the
   same as before.
2. Open a class and click Dashboard, Units, Materials, Students and Grades.
   **Everything is there**, and News gets its number a moment after the page.
3. In Grades, choose another unit, then "All units". **Scores and class grades
   are what you expect.**
4. Type a score, then reload. **It's saved.**
5. Open one assessment and its results. **Same as before.**
