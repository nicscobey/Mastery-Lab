# Labs run more efficiently, with the same picture (Dec 26, 2026)

**Live since Dec 26, 2026** (`059cd535`).

Branch `claude/project-thread-l0fwt2`, from `main` at d84ecd5e. No migration.
Nothing stored changes: no scores, attempts or saved work are read
differently. All ten labs get this, because it's all in the parts they share.

## What changed

- **The room is drawn as about 125 pieces instead of 394.** Nothing in it
  moves except the clock's hands, but each cabinet door, handle and shelf was
  handed to the graphics card separately, up to four times a frame. Solid
  pieces that look the same are now joined (`shell/stage/static-merge.ts`).
- **Glass in the room only counts when you can see it.** The shelf over the
  bench was treated as in view when it wasn't, which made High and Medium
  draw the whole lab twice.
- **Shadows are drawn once a frame**, not once for each extra step that
  shows none.
- **Salty's fur** worked out its texture twice, and did so even where it's
  too fine to see. Now once, and only where it shows.
- **Finishing effects (High and Medium)** skip two steps that didn't change
  the picture (`shell/stage/lean-effects.tsx`).
- **Loading:** every rounded box (cabinet doors, the monitor) was built from
  scratch, about 12 ms each, which froze the page for about 1.6 seconds. Each
  size is now built once (`shell/stage/rounded-box.tsx`). The lab is also
  "ready" as soon as it has drawn 8 steady frames, not 24.
- **A bug fixed on the way:** on a phone or tablet, the browser could take
  over a finger drag partway, and the view then stayed stuck to the finger.

## Numbers

This Mac (Intel Iris Plus graphics, 4 cores), 1280×800, with the browser's
60-a-second limit off so gains show. One run of each lab, so allow a few
frames either way. **These are for a screen of ordinary sharpness.** At this
Mac's Retina sharpness High draws four times the dots: about 5 frames a second in
titration and density (`docs/review/lab-first-opening.md`). Auto picks Low
in Chrome on this Mac; in Safari it started at Medium.

| Lab | Low, frames a second | Medium | High | Low, loading, labs opened before (s) |
| --- | --- | --- | --- | --- |
| Titration | 49 → 70 | 9 → 15 | 12 → 16 | 4.8 → 3.0 |
| Density | 53 → 66 | 10 → 15 | 13 → 15 | 4.2 → 2.4 |
| Atomic structure | 48 → 74 | 10 → 21 | 13 → 25 | 3.9 → 2.4 |
| Molecular polarity | 50 → 71 | 10 → 23 | 12 → 25 | 4.0 → 2.4 |
| Mole conversions | 52 → 73 | 10 → 15 | 12 → 17 | 3.9 → 2.2 |
| Balancing equations | 52 → 77 | 10 → 22 | 12 → 24 | 4.1 → 2.4 |
| Ionic equations | 52 → 78 | 10 → 22 | 11 → 25 | 4.5 → 2.0 |
| Activity series | 52 → 77 | 10 → 23 | 11 → 26 | 3.8 → 2.4 |
| Stoichiometry | 53 → 77 | 10 → 23 | 12 → 25 | 4.0 → 2.5 |
| Gas laws | 51 → 75 | 10 → 23 | 12 → 25 | 4.1 → 2.5 |

- **The first time a lab is opened, loading is no faster.** The speed check
  (a fresh browser, as a student's first visit) took 3.5–5.7 s before and
  3.8–6.1 s after. The loading column above is for a browser that has
  already opened labs, where Low and Medium are clearly quicker; High was
  mixed (5.7–8.4 s before, 5.6–7.7 s after).
- **Titration still pauses for about a second just after Start** (0.9–1.0 s
  before, 0.9–1.1 s after). `main` does it too; fixed in
  `docs/review/lab-first-opening.md`.
- **Titration, density and mole conversions gain least on High and Medium.**
  I looked at titration: it has real glass on the bench, and showing what's
  behind glass means drawing the lab a second time.

## Is the picture the same?

Every lab was photographed before and after from the same camera, on High and
Low, guided and free play; titration and gas laws also looking left, right,
up and down. In free play, the six labs with nothing moving match almost
exactly (at most 1 pixel in 5,000 differs visibly). In the other pictures I
looked at, what differs is what moves by itself: the hands, Salty and the gas particles. One
exception: a few pixels on the fume hood's front corner, where two surfaces
already sat in exactly the same place and flickered.

## Decisions

- **Same settings at every graphics level.** I didn't lower any resolution,
  texture, shadow or Salty detail.
- **The near-copies of the guided lab page stay for now** (atomic structure,
  molecules, mole conversions, stoichiometry). Joining them wouldn't make
  labs faster, and the hologram table is changing the same files.
- **New limit in the speed check** (`e2e/41`): at most 500 pieces a frame on
  Low. Titration, the most, was 716 and is now about 380.

## For anyone building a lab

- Nothing inside `StaticGroup` may move, change or be clicked, and lights go
  outside it (it refuses them).
- Use `RoundedBox` from `shell/stage/rounded-box`, not drei's. Every lab does now.
- Props of `LabStage` and `Room` are unchanged.

## Checks

- Typecheck clean; lint clean on every changed file; 1,291 unit tests pass.
- New touch tests (`e2e/38-lab-touch`): fail on the old code, pass now.
- Speed check for all ten labs: passes.
- Mac-only tests (3D labs, and hand-ins in WebKit): 102 passed, 0 failed.
- [Cloud checks](https://github.com/nicscobey/Mastery-Lab/actions/runs/51939411434):
  every job green. Full suite (without the Mac-only tests): 964 passed,
  0 failed, 24 skipped.

The database isn't touched, so there's nothing to put live before the code.

## Hand test

1. Open Titration, guided, and press Enter the lab. Then leave and
   open it again: the second time, Start should come up sooner than it used to.
2. Look around with the mouse: left to the fume hood, right to the cabinet,
   up to the ceiling. The room should look as it always has, with nothing
   missing or flickering.
3. Watch Salty talk. His fur, jersey and goggles should look the same.
4. Look at the shadows under the bottles and the glass on the bench. They
   should look the same, and follow a thing when you pick it up.
5. In the Menu, change the graphics to High, then Low. Each should redraw
   within a few seconds, with the whole room there.
6. On a phone or iPad, drag a finger slowly across the lab, up and down too.
   The view should follow all the way, and stop when you let go.
7. Open one of the new labs (Ionic equations) and check that it feels as
   smooth as titration.
