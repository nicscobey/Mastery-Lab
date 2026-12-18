# Review: density-balance

Fixes from Nic's hand test of the density lab (Dec 18, 2026). Starts from
`main` (Line 1 live). Code only: **no database changes**, so it can go live
on its own at any time. Density is still Coming soon, so students can't see
it yet either way.

## What was wrong, and what changed

1. **Nowhere to read the mass.** The balance's display was tilted *away*
   from the student and half sunk into the balance, and the Record box sat
   on top of it. Now the display and Tare key sit on a raised, sloped
   console facing the student, readable from the bench and close up. The
   Record box also shows a large copy of the display ("The balance shows
   110.28 g", with Steady or Settling…). The box now opens past the
   balance's right edge, so it no longer covers the display or Tare.
2. **Tare too small and unlabeled.** It's now a big blue key with **TARE**
   printed on it, and a larger click area round it.
3. **Too picky where you click.** Anywhere on the balance now counts: its
   body, the console, the pan, and the weigh boat and sample sitting on it
   (while that sample still needs weighing). Before, a click on the boat or
   the sample did something else (or nothing useful). Close up, clicking the
   balance puts the cursor in the Record box.
4. **No pulsing halo.** Titration's pulsing amber ring is back, now shared
   by every lab: it circles the next thing to click (the goggles, the boat's
   spot, the pan, the dish, the beaker, the cylinder). When Tare is next,
   the Tare key itself pulses, since it's on the slope.
5. **Salty's splash warning on "Drop it in":** checked. It shows and stays
   until Next, now tested by clicking the real "Drop it in" button.

## Decisions

- **The reading is copied into the Record box** for the balance only. A
  digital display is read, not judged, so a large copy doesn't give
  anything away; the student still types it in, and a misread is still
  caught. The cylinder is still read off the glass at eye level (that's the
  skill).
- **Clicking the sample on the balance reads the balance** until its mass is
  recorded; after that it goes on to the cylinder, as before. Close up, the
  sample still goes to the cylinder (so free play can skip a mass).
- **The pulsing ring moved into the shared shell** (`PulseRing` in
  `shell/stage/pointer-arrow.tsx`); titration uses the same one, unchanged
  in look.
- **The close-up camera is a little higher**, so the pan and what's on it
  show above the console.

## Checks (Dec 18, 2026)

- Typecheck clean (only stale generated files from other branches complain);
  lint clean on every changed file.
- Lab unit tests (density, titration, shared): 210 passed.
- Browser, Chromium: density spec 36, 13 of 13 (a new test: Tare is offered,
  the boat reads the balance, the box shows the display and Steady, clicking
  the balance close up focuses the box; and the splash test now uses the
  real "Drop it in" button). Shared lab specs 33, 38, 39, 40: 21 of 21.
- Checked by real mouse clicks in a scratch run: the balance's front, its
  display, the boat and the sample on it all open the balance close up.
- Full checks before deploy, Dec 18, 2026: unit tests 472 passed. Browser,
  Chromium and WebKit: 318 passed, 2 failed (the lab speed test, spec 41,
  while the computer was busy); rerun once, 7 of 7 passed. Build compiled;
  its type check only tripped on stale generated files left by a dev server
  on another branch (typecheck of the code itself is clean). Lint clean
  outside generated folders. Database suite: one failure that isn't from
  this branch (no database changes here): `courses.test.mjs`, a school year
  typed with an en dash ("2026–27") isn't accepted.
- **Live Dec 18, 2026** (code only; the hosted database was already up to date).

## Hand test

Labs → Density → Preview, Guided.

1. On the bench, look at the balance. You should read its number and see a
   blue key labeled **TARE**.
2. After Salty's intro, put on the goggles. The next step should show a
   pulsing amber ring where the boat goes.
3. Put the boat on. The **TARE** key should pulse. Press it; the number
   should go to 0.00.
4. Put sample 1 on the balance. Click the boat or the sample (not the pan).
   You should go close up on the balance.
5. Close up, the Record box should sit to the right of the balance, not on
   it, and show "The balance shows" with the number large and **Steady**.
   Type it and press Enter.
6. Carry on to the cylinder and choose **Drop it in**. Salty should say
   "Whoa, a splash!" and keep saying it until you press Next.
7. Is anything about the new balance confusing, too big or too small?
