# Review: density-shell (queue L4, density on the shared lab shell)

Branch `density-shell`, from `density-lab` with `lab-controls` (L3) merged
in. Not pushed. **Density stays Coming soon** until your hand test.

## Your decision: density's eye-level points (2026-12-15)

Reading at eye level is now one click, so "read the cylinder from above"
can't happen any more. **You chose option (c):** the 5 points move to a
new technique check, **Fill to a readable level**.

- A sample started (its initial volume recorded) with the water under
  30 mL or over 70 mL is a slip. The reading is still accepted, and Salty
  (or a note, in free play) says to start between 30 and 70 mL.
- The usual rule: the first slip is only Salty's note; a second one loses
  the check's 5 points. All six technique checks stay at 5 points each
  (30 in all).
- **Only new attempts are scored this way.** Density's lab version goes
  to 1.1.0 and its rubric to 1.1.0. Attempts started on 1.0.0 keep the
  eye-level check, even when they're scored later (a score never stored
  is worked out again on load), and their stored version says 1.0.0.
  Stored scores aren't touched. (Density isn't live, so no student has a
  1.0.0 attempt yet outside test databases.)
- To store each attempt's own rubric version, the shared attempt actions
  (`lib/labs/core/attempt-server.ts`) take an optional per-attempt
  version. Titration doesn't use it, and nothing changes for it.
- The starting water (40–50 mL) and Salty's refill step (40–50 mL) are
  both inside the range, so a student who follows him never slips.

## Where density differs from titration (needs your OK)

1. **Slide or drop is a choice the student makes.** When a sample goes
   into the cylinder, a small box beside it asks "Slide it in" or "Drop it
   in". Titration has no choice like this. It's what density grades
   ("Slide, don't drop"), so it can't just happen on its own.
2. **Samples are picked up, then placed.** A sample in the dish could go
   to the balance or the cylinder, so the first click picks it up and the
   places it can go glow (the shell's pick-up-then-place, which titration
   doesn't use yet).
3. **The notebook is a tab on the right edge**, with Data, Calculations
   and Questions inside. Readings are still typed in the box beside the
   instrument, as titration's are; the Data tab only shows them.
4. **Free play finishes from the Menu** ("Finish free play"), because
   free play has no Hand in.
5. **The test tools save a student's attempt.** In titration `?dev=1`
   turns saving off; density was built with saving still on under
   `?dev=1`, and its saved-attempt test relies on that. The queue says
   saving stays as built, so it does.
6. **Density keeps its own step engine** (steps worked out from the bench,
   `lib/labs/core/steps.ts`), not the titration guide's.

## What changed

- **Density's own scene and screen are gone.** It now runs on the shared
  shell: the full room, look-around, the 3D Salty, the radio, the
  goggles' edge glow, the Menu, the start card with the whole briefing,
  saving notes, Leave lab, and the hand-in dialog.
- **Fitted hands for its equipment.** New fitted grips for the beaker,
  wash bottle, graduated cylinder and metal sample, each checked within
  half a millimeter by `hand-fit.test.ts`. The right hand carries each
  thing it uses: goggles on, sample to the balance, slide or drop into the
  cylinder, pour from the beaker, squeeze the wash bottle, pour the
  cylinder out, dry a sample on the towel.
- **Reading at eye level is one click.** Clicking the cylinder takes you
  to eye level at the meniscus, and the reading box opens there, already
  on the right cell.
- **Teacher test panel with jump to step**, the same as titration's
  (`?dev=1`): jump to any step, plus the metal, the balance, the level
  and the frame rate.
- **Shared pieces moved into the shell** so both labs use them: the
  first-person hands and arms, the hand keyframes, the grips, the step
  jump, and the next-thing arrow. Titration's screenshots are unchanged
  (checked image by image against `lab-controls`).
- **The room's own wash bottle can be turned off.** Density has its own
  on the same spot; two would be confusing. Titration keeps the room's.
- **Salty's briefing** is density's full briefing (goal, why, key ideas,
  plan) on the start card, and two short lines from Salty.
- Chemistry, the scoring blocks, saving and the migration are as built.

## Decisions

1. **Samples stand upright everywhere** (in the dish, on the balance, in
   the hand), so one grip fits every move and nothing goes through the
   bench.
2. **From the balance into the cylinder:** the sample is lifted off in its
   weigh boat first, then slid or dropped. That's how the bench model
   works, and it keeps the tare right for the next sample.
3. **The beaker click pours about 45 mL** when the cylinder is under
   30 mL, otherwise about 5 mL. The wash bottle adds about 0.5 mL.
4. **Clicking the cylinder** reads it at eye level, or pours it out once
   its sample has its final reading. **Pour the cylinder out** also shows
   at the bottom then.
5. **Pouring out tips the cylinder toward the back of the bench**, toward
   the sinks.
6. **The tare key and the weigh boat move without a hand** (a press, a
   small move).
7. **Hand in appears when the notebook is complete**, as in titration.
   Before, density had Hand in at any time.
8. **After hand-in, the top still says "All changes saved"**, as in
   titration (before, density said "This attempt has ended").
9. **The beaker refills itself** when it runs under 60 mL as the cylinder
   is poured out, so a student never runs out of water.
10. **After a hand-in the top says "All changes saved"** even if a save
   was still going when Hand in was clicked (the hand-in carries the last
   of it). Before, it could stay on "Saving…". This is in the shared
   saving code, so titration gets it too.

## Checks

All on this branch, with `lab-controls` (and so L1, L2 and `main`) merged
in.

- Typecheck, lint and the production build: clean.
- Unit tests: 424 pass, 0 fail.
- Database suite: 320 pass, 0 fail.
- Browser, Chromium, full suite: 252 passed, 1 failed (26 min). The
  failure was density's own saved-attempt test: after hand-in the top
  still said "Saving…" (decision 10). Fixed, then run again with the
  other saving specs (e2e/34, 35, 36): 12 of 12 pass.
- Browser, WebKit: 15 of 15 pass.
- Titration looks the same: its grip and dropper pictures (e2e/30) match
  `lab-controls`' within the run-to-run noise (2–3.5 out of 255 on
  average, from the trees outside the window).
- Density's hands were photographed in every action and checked by eye
  (and fixed: the pour height, a side-on squeeze, Pour the cylinder out
  only when it's needed, one wash bottle).

## Can the database go first?

No new migration on this branch. Density's migration (from `density-lab`)
is unchanged and can still go first.

## Hand test

As a teacher: **Labs → Density of an unknown metal → Preview**, Guided.

1. The start card shows the whole briefing: goal, why, key ideas, plan.
   **Enter the lab.** The room, Salty and the bench look like titration's,
   with density's things on the bench. There's one wash bottle (green cap).
2. Point at the goggles: the label says what a click will do. Click: the
   right hand puts them on, and the edge of the screen tints.
3. Put the weigh boat on, press Tare, then click a sample in the dish. It
   lifts, and the balance and cylinder glow. Click the balance: the hand
   carries it over.
4. Click the balance: a close-up with a box beside the display. Type the
   mass, press Enter. You're back at the bench. Does that feel quick?
5. Click the cylinder: you're at eye level with the meniscus, and the box
   is beside it. Is the meniscus easy to read?
6. Click the sample on the balance: a box asks "Slide it in" or "Drop it
   in". Slide it: the hand lowers it in, and the water rises.
7. Watch the hand at the beaker (pour), the wash bottle (squeeze), the
   cylinder (pour out) and the towel (dry). Does every hold look natural?
   Anything poking through glass?
8. Open **Menu**: graphics, radio, controls, Leave lab. Open the test
   panel and jump to "Slide sample 3 into the cylinder": the bench is set
   up for it.
9. After sample 1, pour the cylinder out. Squeeze in a little water with
   the wash bottle (not the beaker), then read the starting level. The
   reading goes in, and Salty says to start between 30 and 70 mL. Is that
   clear?
10. Make the window phone-sized: Salty, the notebook tab and the reading
   box still fit.
