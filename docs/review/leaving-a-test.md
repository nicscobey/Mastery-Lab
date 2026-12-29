# Leaving a quiz or test locks the student out (Dec 28, 2026)

**Not live.** Branch `claude/leaving-a-test`, on release 8 (`00946ce9`), for release 9.
One migration: `20271214235000_mastery_lab_leaving_a_test.sql` (December 14, 2027, 23:50: after the
bone lists at 23:45, before many schools on December 15). The rule is in
`docs/assessments-design.md`, §4.5.

## What changes

- **Students:** if they leave, the questions go and the page says to speak with their teacher. One
  5-second return per attempt, for a pop-up or full screen closing. The start page says all this first.
- **Teachers:** a red box says who is waiting, with "Let back in", on the live view, in its pop-out
  and on Home. A paper's history says when a student was locked out and let in.
- **The switch:** "Lock students out if they leave", in a quiz's or test's Settings and in the class's
  defaults.

## To know before it goes live

- **It's on for every quiz and test, also ones made before.** That's the approved design. A quiz taken
  at home, with nobody to let students in, needs the switch off.
- **Database first, then the app straight away.** The pages of before work with the new database, but
  don't know about being locked out: they'd show "Your teacher paused your test" or an empty quiz to
  a student who left. Do it when nobody is taking one.
- An attempt already under way when the database changes follows the new rule from then on.
- **Signing in again with Google** in the middle of a quiz opens another tab, which counts as leaving.
  Signing in with a password happens on the page and doesn't.
- **Choosing a photo or file isn't leaving.** For a strict test, leave out questions that take files.
- A web page can't stop anyone from leaving, or from looking at a second device. Only a lock on the
  computer itself could.
- The Mac app's side was tried with a pretend app only, not with the real one.

## Choices made while building

- During a teacher's pause, only closing the page counts as leaving. Whoever is in another tab when
  the teacher resumes is locked out then.
- The box is above everything else on the live view, also above "Turn on alerts".
- In the teacher's preview, leaving shows the student's page with a button to go on.
- The live view no longer scrolls sideways on a phone.
- The browser tests of the live view and the teacher's controls (16, 17, 18, 21) turn the switch off,
  so they go on testing a quiz where leaving only alerts.

## Checked

- Database: `supabase/tests/leaving-a-test.test.mjs`, and the whole set.
- Unit: `lib/test/leaving-a-test.test.ts`.
- Browser (Chromium): `e2e/85-leaving-a-test.spec.ts`, 10 tests, and the other quiz and test files.
- Not checked: Safari, a real Mac going to sleep, a real pop-up from the computer (the tests say so in
  the browser's own words), the real Mac app.

## Hand test

Two computers or two browsers: the teacher in one, a student in the other.

1. Teacher: open a quiz's Settings. "Lock students out if they leave" is on.
2. Student: open the quiz. The yellow box says to stay until you submit. Press Start and answer one.
3. Teacher: open the live view.
4. Student: open another tab, then come back. The questions are gone, and the clock is running.
5. Teacher: the red box says "1 waiting to get back in". Press "Let back in".
6. Student: press "Continue the quiz". The answer is still there.
7. Student: press Esc. A count starts from 5: press "Go back to the quiz" in time. Press Esc again: locked
   out at once.
8. Teacher: go to Home and let the student in from there.
9. Student: close the tab, wait 10 seconds and open the quiz again: locked out.
10. Leave the student waiting until the time runs out: the saved answers are handed in.
