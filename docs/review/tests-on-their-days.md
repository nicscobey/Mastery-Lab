# Tests on Home only on their days (Dec 29, 2026)

Branch `claude/tests-on-their-days`, on `claude/release-9` (`6cf1aa30`). NOT live. Nic approved the
drawings and the build on Dec 29, 2026; going live needs a separate yes. The rules are in
`docs/home-news-design.md` §2.

- **Happening now** has a quiz or test from the day it opens through the day it's due, in the teacher's own
  time zone. Without a due time, only the day it opens. Each period follows its own days.
- **A student on it** (taking it, or waiting to be let back in) brings it back on any day, a make-up included.
- **A line under Today** says how many from earlier days are still open, and opens `/still-open`: each one with
  Open live view and Close now.
- Nothing changes about when students can take a test.

## Migration

`20271214235600_mastery_lab_tests_on_their_days.sql` (December 14, 2027, 23:56). It changes one function that only
reads, `teacher_dated_work`: one more column at the end (`test_due_at`), and a test whose period closed more than a
day ago stays in the list while a student is taking it. No tables, no stored data. It's read where it stands, and
stops with an error if the text isn't the one expected. **Database first:** the app before this one ignores the new
column. This app without the migration shows tests with a due time only on the day they open.

## Decisions

- Due at midnight counts as the day before.
- A test whose grade locks after it's due leaves Home after the due day, and is in "still open" until it locks:
  students can still hand it in late.
- A paused student counts as on it while the test is open. Once the period has been closed for a day, Needs
  attention has them ("Paused: resume or submit"), as before.
- Helpers see the page without Close now, as on the test's own page.
- The red box for students waiting to be let back in still checks every open test, not only the ones listed.

## Hand test

1. Open Home on a day with no quiz or test. "Happening now" isn't there.
2. Under Today, press "See them". Each one says the day it opened and how many haven't started.
3. Press Close now on one you're done with, and confirm. It leaves the list, and a message says so.
4. Assign a quiz to open today with no due date. It's in Happening now today, and not tomorrow.
5. As a student, start one from an earlier day. It's back in Happening now until the student finishes.

## Checks (in the cloud container)

- The full database suite, unit tests, types, lint and the production build.
- `e2e/98-tests-on-their-days` in Chromium and WebKit: the days, a later grade lock, Close now, a make-up after the
  period closed, a student waiting to be let back in, a helper, a student.
- In Chromium: 01, 07, 15 to 18, 21 to 23, 26, 51, 83 (leaving), 88-look, 89-co-teachers, 98-home-news and 98-needs-grading. In WebKit: 98-home-news and
  83-leaving-and-score.
- Not run: GitHub's full checks, and Mac-only.
- After joining `claude/scroll-shadow` (9eccdc85): types, lint, 1,538 unit tests (all but the safe-fetch file) and the
  build; in Chromium 98-tests-on-their-days, 89-scroll-shadow, 89-tabs-line, 98-home-news, 83 (leaving), 85-early-typing
  and 88-look; in WebKit the first three. No migration changed, so the database suite wasn't run again.
