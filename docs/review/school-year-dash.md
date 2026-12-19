# school-year-dash: the "2026–27" database test

Branch `school-year-dash`, from `main` at `fc036cc`. No database changes.
Test setup only: nothing changes in the app.

## What was wrong

The database test "school years: every accepted spelling becomes 2026-27"
failed on "2026–27" (a long dash). The app was right all along: the hosted
and local databases accept it. The database tests start their own small
database, and it took its text encoding from the computer's language
setting. When that setting is empty (as in Claude's shell), the database
got no encoding (SQL_ASCII), so a long dash was three separate bytes and
didn't match.

## What changed

- `supabase/tests/lib/embedded.mjs`: the tests' database is always UTF-8
  (`en_US.UTF-8`), like the hosted and local ones.
- `supabase/tests/courses.test.mjs`: a new test checks the tests'
  database is UTF-8, so this can't come back unnoticed.

## Decisions

- Fixed in the test setup, not in the app: the app's check is correct, and
  changing it would only hide the difference between the test database and
  the real one.

## Checks (Dec 18, 2026)

- Database suite (its own fresh database): 356 passed, 0 failed (was 1
  failing), including the new test. Also passes with the shell's language
  set to UTF-8.
- Browser suite: not judged yet. Run the old way (on the shared dev
  database) it gave 206 passed, 47 failed, 18 skipped in 68 minutes. This
  branch changes no app or browser-test file (only two database-test
  files), and the failures are the ones the `faster-checks` branch fixes:
  timeouts on the crowded dev database, hidden earlier pages making a
  link match twice, and the lab frame rate measured while other tests ran.
  To do: once `faster-checks` is on main, merge main in here and run the
  full suite the new way.
- Typecheck, lint, build, unit tests: no app code changed; see below.

## Can the database go first?

Nothing to push: no database changes.

## Hand test

None: nothing changes on screen.
