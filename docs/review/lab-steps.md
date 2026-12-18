# lab-steps: one step engine for every lab

Branch `lab-steps`, from `carry-progress` (moved there from `grader-design`
on Dec 17, 2026, so it doesn't need the held branches). Not deployed. **No
database change**, and nothing about scores or saved attempts changes.

Titration and density each had their own code for "which step is the student
on, and what does Salty say". Density now uses titration's, and the second one
is gone. A new lab has one guide to learn.

## What a lab does differently (for your OK)

Nothing new. Density keeps the one difference it already had, now a setting of
the shared guide: **the step follows the bench.** Undo something (take the
boat off after taring) and Salty goes back a step. In titration, a finished
step stays finished.

## How I know nothing changed

I recorded everything Salty says, and the task and step shown, in a 40-part
guided run **before** the change: refusals during his opening, a step done
early, a step undone, misreads, a dropped sample, jumps, and the notebook
filled in and cleared. The same run **after** the change matches line for
line. Density's golden runs and jump tests pass with the same results.

Two small differences you're unlikely to see:

- The same refusal twice in a row is always typed out again. Before, it
  sometimes just sat there after a reading was tried again.
- Filling in all the calculations before the measuring is finished no longer
  makes Salty repeat his current line.

## Found, not changed

**Salty's splash warning never shows.** Drop a sample into the cylinder in
guided mode and he should say "Whoa, a splash!…". The next step's line
replaces it at once. This was so before this branch. Recommended: fix it, so
he says it and the next step's line comes after. It's your call because it
changes what students see.

## Decisions

1. **In the notebook, a refusal on screen stays** while the student types
   answers, as before. On the bench, it goes when the step is done.

## Checks

All run on `plain-errors`, which includes this branch, on 2026-12-17:

- Typecheck, lint and build: clean.
- Unit tests: 471 passed, with the golden runs. Database tests: 356 passed.
- Browser tests: 314 passed and 3 failed in the full run, in Chromium and
  WebKit. None of the 3 was a bug in the app. Two looked for the sentence this
  work removed ("Tests are coming in a later update"). The third counted on a
  draft practice not being made by an earlier test. After fixing the tests, all
  three files passed (40 tests), with the one test that had been skipped after
  a failure.

## Hand test

1. Preview the density lab, guided. Click through Salty's opening, put the
   goggles on, then the boat, then Tare. His line and the task at the top
   left should change together.
2. Take the boat off again. He should go back to the boat step.
