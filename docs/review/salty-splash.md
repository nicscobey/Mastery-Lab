# salty-splash: Salty's warning when a sample is dropped in

Branch `salty-splash`, from `plain-errors` (where the density lab's newest
code is). Not deployed. No database change. Nic said yes to this fix on
2026-12-17 (it was found in `docs/review/lab-steps.md`).

**What's new:** in guided mode, when a student **drops** a sample into the
cylinder instead of sliding it in, Salty now says "Whoa, a splash! Dropping
it in throws water out of the cylinder, and can crack the glass. Tilt and
slide next time." The next step's line comes after the student presses
Next. Before, the next step's line replaced the warning at once, so it
never showed. Free play is unchanged: a short note says the same thing.

## Why it never showed

Dropping the sample also finishes the "into the cylinder" step. Moving to
the next step clears whatever Salty was saying, and the warning had been
said a moment before that, from the page. Now the warning is one of the
density script's own reactions (`lib/labs/density/guide.ts`). The guide
works those out after it moves to the next step, so the warning comes
first.

## Decisions

1. **Said at once, like other mistakes** ("urgent"). The next step's line
   waits for Next.
2. **Every time a sample is dropped,** not only the first time: each drop
   spoils that sample's reading.
3. **Nothing else about drops changed.** The water lost, the reading
   refused until the cylinder is emptied, and the technique score are the
   same as before.

## Checks

- Unit tests: a new one in `lib/labs/density/test/guide.test.ts`. A drop
  gives the warning, then the next step after Next. A slide goes straight
  to the next step.
- Browser: a new test in `e2e/36-density-lab.spec.ts` drops a sample in
  guided mode, checks the warning shows, and checks it's still there 1.5
  seconds later. **Without the fix it failed** (the bug, reproduced). With
  the fix, spec 36 passes, 5 of 5.
- Full checks, Dec 17, 2026: typecheck, lint and build clean. Unit tests
  472 passed; database tests 356 passed. Browser tests, Chromium and WebKit:
  307 passed and 7 failed in the full run, none of them in the density lab;
  the computer was very busy (load 20 to 48). Rerun once: all 7 passed.
  These were one-off timeouts: a shared skill edited from its second class
  (spec 07), the wait before the next attempt (29), titration and density
  speed (41), the calculator in WebKit (20, rerun as the whole file), a
  page that never wakes up (42), and a wrong Canvas file (45).

## Hand test

1. Labs → Density of an unknown metal → Preview, Guided. Goggles, weigh the
   first sample, read the cylinder. Then click the sample and choose **Drop
   it in**. Does Salty's warning show, look worried, and read clearly?
   Press Next: does the next step's line follow?
2. Do the same with **Slide it in**: no warning, straight to the next step.
