# Leaving a quiz or test locks the student out (Dec 28, 2026)

**Joined for release 9** in `claude/release-9`, with the score so far (`score-so-far.md`). The two meet when a locked-out student has
answers the teacher grades: `supabase/tests/leaving-and-score-so-far.test.mjs` and
`e2e/83-leaving-and-score.both.spec.ts`. Each migration now drops its own helper at the end, so both can
run one after the other in the same session.

**Live since Dec 29, 2026, evening** (release 9, `9eccdc85`). Branch `claude/leaving-a-test`, on release 8 (`00946ce9`), for release 9.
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
- **Choosing a photo or file isn't leaving on a computer.** The questions are covered until the file's window
  closes, for up to 2 minutes, and it's logged. On some phones and tablets choosing a photo may hide the page,
  which locks the student out: try it by hand (below) before giving a quiz with a file question on one.
- **An answer held up by the connection** can still fill an empty question later if it was given before they
  left. It never replaces a saved answer. The teacher sees "Came in late, after they left" beside it.
- A web page can't stop anyone from leaving, or from looking at a second device. Only a lock on the
  computer itself could.
- The Mac app's side was tried with a pretend app only, not with the real one.
- A slow reload (over 5 seconds) may still raise an alert on the live view before the page is back. The student
  isn't locked out, and it isn't counted.

## Choices made while building

- Closing the page and coming back within 5 seconds works 3 times an attempt, then locks. A reload can't be
  told apart for certain, so it's one of the 3.
- A slow reload has up to 15 seconds more, only while the page stays in front. Stopping it and loading it again
  doesn't start that over. In a tab behind another, the quiz opens nothing until the student looks at it.
- The full screen step after a reload counts down from 30 seconds (60 in the Mac app), then locks.
- Esc with the calculator, a sheet, Help or the Submit box open doesn't use up the 5-second return: the questions
  are covered until they're back in full screen, and it's logged.
- The time left is counted from the server's, not from the computer's clock. After a sleep the page asks the server
  again at once, and it hands in for time only when the server says so (`e2e/83-quiz-clock.both.spec.ts`).
- During a teacher's pause, only closing the page counts as leaving. Whoever is in another tab when
  the teacher resumes is locked out then.
- The box is above everything else on the live view, also above "Turn on alerts".
- In the teacher's preview, leaving shows the student's page with a button to go on.
- The live view no longer scrolls sideways on a phone.
- The browser tests of the live view and the teacher's controls (16, 17, 18, 21) turn the switch off,
  so they go on testing a quiz where leaving only alerts. So does the reference sheets' (20), which opens the
  same quiz again in a new tab.

## Checked

- Database: `supabase/tests/leaving-a-test.test.mjs`, and the whole set.
- Unit: `lib/test/leaving-a-test.test.ts`.
- Browser (Chromium): `e2e/83-leaving-a-test.spec.ts`, 22 tests, and the other quiz and test files.
- The time left (`e2e/83-quiz-clock.both.spec.ts`, Chromium and WebKit): the computer's clock set 2 hours forward and
  back, a sleep of 40 minutes, a sleep past the end, a page that thinks the time is up when the server doesn't,
  and replies that take 9, 18 and 25 seconds, also when the teacher has paused or let the student back in meanwhile.
  Time added while the last answer is still saving, and answers that were saved though their reply never came.
  The sleep is made up in the browser; a real computer going to sleep wasn't tried.
- Not checked: real Safari, a real iPad or phone, a Mac going to sleep, a real pop-up or file window (the tests
  say so in the browser's own words), the real Mac app.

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

On real devices, which no test here can stand in for. Each needs a fresh start, or "Let back in" first:

11. Safari on a Mac: steps 2 to 9 again.
12. A computer pop-up during the quiz (a calendar alert you click, or Spotlight): the count from 5, once.
13. A quiz with a file question, on a computer: press "Choose a file". The questions are covered. Pick a file, or
    Cancel: they're back. Press it again and open another tab instead: locked out at once.
14. An iPad and a phone: take a quiz, switch to another app and back: locked out. Turn the device, use its
    keyboard and pull down notifications: note what each does.
15. The same iPad and phone, a file question: choose a file, a photo, and the camera. Note if any of them locks.
16. Let a Mac go to sleep during the quiz (close the lid), then wake it: locked out, and one alert.
17. Open the calculator and press Esc: "Go back to full screen", and no count.
18. Reload the quiz 3 times: it goes on. A 4th time: locked out.
19. Reload the quiz and wait 30 seconds without pressing "Enter full screen": locked out.
20. Reload the quiz, switch to another tab at once and wait 10 seconds: locked out when you come back.
