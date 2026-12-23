# Big classes: Grades that open, and a whole class signing in at once (Dec 22)

Branch `faster-big-grades`, on `main` at `25c521c` (student view and look 38 are in
it). It also holds Needs grading (`docs/review/needs-grading.md`), so the two go
live together. Database first: `20270305120000`, then `20270310120000`.

- **Grades, Students and your Home page** open for a class of 150 students with
  30 assessments. Before, the database gave up after 8 seconds and the page
  failed. Nothing on the pages looks different.
- **Signing in:** when Supabase says "too many at once", STEMwise now waits
  and tries again for up to 25 seconds, instead of showing "Too many tries".
- **Staying signed in:** a session is renewed every hour. If a renewal is
  refused only because Supabase is busy, the student stays signed in. Before,
  they were sent to the sign-in page in the middle of their work.

## Migration

`20270305120000_mastery_lab_faster_big_grades.sql`. It rewrites five functions
and one view, with the same names, columns, rules and answers. It reads scores,
grades and attempts, and never changes them.

The database can go first: the app that is live now works with it. It must go
in after `20270228120000` (student view), which it builds on. That one is live.

## Decisions to look at

1. **A sign-in waits up to 25 seconds.** After 4 seconds the page says "Lots of
   people are signing in. Keep this page open and you'll be in soon."
2. **Creating an account doesn't wait and retry.** Only signing in does.
3. **If the sign-in service stays busy for a long time**, a signed-in person
   sees a short "One moment" page that tries again by itself.
4. **A wrong password is still refused right away.**
5. **Supabase's own limit is unchanged.** It lets in 30 at once, then one more
   every 2 seconds, so about 40 people can sign in together. Raising the limit
   in Supabase is a free setting, and makes the wait shorter. It is Nic's to
   change.

## Checks

On a private copy, never on the live site or its database:

| | Before | Now |
|---|---|---|
| Grades, 150 students and 30 assessments | failed | opens in about 3 s |
| Students, same class | failed | opens in about 4 s |
| Teacher Home, same class | not measured | opens in about 6 s |
| 36 students signing in at the same moment | 30 in, 6 refused | 36 in, the last after 13 s |
| The same, with Supabase's limit raised | 30 in, 6 refused | 36 in, the last after 3 s |
| An hourly renewal while Supabase is busy | signed out | still signed in |

- `supabase/tests/faster-my-tests.test.mjs` compares the old and new versions,
  as the teacher, the system and each student: late work, extra time, excused,
  removed, in progress, average, highest and changed scores. Every answer is the
  same. A sample of the big class matched too.
- Database suite, on the combined version: 694 passed. Test students are still
  left out of when results come out. Typecheck and lint: no errors.
- Unit tests: 898 passed. One, "too big, not found, and no answer" in
  `lib/test/safe-fetch.test.ts`, can't finish on the cloud computer used here.
  It does the same on `main` without this branch.
- The full cloud checks passed on the first copy (`ab940abd`), before student
  view was combined: GitHub run 51238367613.
- With student view combined, the nearest browser tests passed (`01`, `09`, `96`,
  `97`, in Chromium: 47). The full checks must pass again on the final copy
  before any deploy.

## Hand test

1. Sign out, then sign in. It should feel the same as before.
2. Sign in with a wrong password. It should be refused right away.
3. Open **Grades** for your biggest class. The scores should be the ones you
   saw before.
4. Choose **All units** in Grades, and check one late score and one excused
   item.
5. Open **Students** for the same class.
6. Open **Home** and check the missing work list.
7. With a class: have everyone sign in at the same moment. Everyone should get
   in, some after a few seconds.
