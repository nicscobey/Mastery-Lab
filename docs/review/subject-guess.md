# Review: `subject-guess`

Roadmap, "Guess the subject from the class name" (2026-12-06, #3). Branch
from `main`: no migration, and it doesn't depend on any batch waiting to go
live, so it can go live on its own.

## What's built

- **New class: Subject starts empty**, showing "Choose a subject", instead
  of Chemistry.
- **As the teacher types the class name, the subject is guessed** from its
  words, including short forms and partial words: "AP Bio" → Biology,
  "Honors Chem" → Chemistry, "Pre-Calc" and "AP Stats" → Math, "APES" →
  Earth & environmental science, "AP CSP" or "Comp Sci" → Computer science.
  A short line under it says "Guessed from the name. Change it if it's
  wrong."
- **Only a suggestion:** once the teacher picks a subject, typing in the
  name no longer changes it.
- **No match, no guess:** the subject stays empty, and saving asks the
  teacher to choose one. The browser asks first, and the server already
  refuses with "Choose a subject."
- Editing an existing class is unchanged: no guessing there.

## Decisions

1. **The first word that names a subject decides**: "Chemistry for
   Biology majors" → Chemistry. More particular words are checked first,
   so "Physiology" is Biology, not Physics, and "Geometry" is Math, not
   Earth science.
2. **"Physical Science" → Physics**, the closest of the subjects there are.
   "Science 7" and "Integrated Science" make no guess, since they could be
   any of them.
3. **"Biochemistry" → Biology.**

## Checks

- Typecheck, lint (changed files): pass.
- Unit tests: `lib/test/subject-guess.test.ts`, 3 tests (24 names, 6 that
  make no guess, and the order rule): pass.
- No DB change.
- Browser, spec 04 (new test, nothing saved): **11 of 11 pass** in Chromium and WebKit.
- Full browser suite (Chromium and WebKit), run once on `roadmap-dec20`
  (U6 with all four roadmap branches merged in): 467 passed, 4 failed,
  0 flaky, 18 skipped (the usual ones), in 2,686 s. None of the four is
  about this work:
  - Spec 18 (the live view) and spec 21 after it: the known "spec 18 under
    heavy load" flake. The database saved Lena's return to full screen at
    once, but the message to the teacher's live view came late, so her row
    still said "Away" after 5 seconds (the page's 20-second refresh catches
    up). Spec 21 needs her to have submitted in spec 18.
  - Spec 41 (lab speed), both labs at 20 frames a second instead of 30:
    the computer was busy (load average 35).
  - Rerun once (specs 18, 21 and 41): 40 passed, 0 failed.

## Hand test

1. **Classes → New class.** Subject says "Choose a subject".
2. Type the names you actually use (for example "AP Chem", "Honors Bio",
   "Physics 1"). Does each guess right, and is the "Guessed from the name"
   line clear?
3. Type something with no subject ("Advisory"): Subject goes back to empty.
   Press Create: it asks you to choose a subject.
4. Pick a subject yourself, then change the name: the subject stays.
