# Labs with real glass: a little faster, same graphics (Dec 29, 2026)

**Live since Dec 30, 2026 (releases 10 and 11, `c038dda5`).** Branch `claude/project-thread-l0fwt2`, on `main` with release 9.
No migration; nothing saved or scored changes. The app can go live by itself.

## What's built

Two steps of drawing a lab on Medium and High do the same job with less work:

- **The picture behind the glass** (what a flask or beaker shows, bent) is made with 2 samples for each
  dot instead of 4 (`shell/stage/glass-limit.ts`). The lab is copied into it with its edges already smooth.
- **Finding the see-through things**, so the corner shading leaves them alone, copies the lab's depth once
  a frame instead of twice, and doesn't work out again where everything is (`shell/stage/lean-shading.ts`).

They're in the shared stage, so every lab gets them. Only titration and density were timed.

## How much faster

Time for one frame on a MacBook Pro with Intel graphics, old and new by turns, at two moments of each lab:

| Lab and graphics | Chrome | Safari's engine |
| --- | --- | --- |
| Titration, Medium | 9% less (67 to 61 ms) | 10 to 11% less |
| Titration, High | 5% less | 8 to 9% less |
| Density, Medium | 3 to 4% less | not clear (2% more, 3% less) |
| Density, High | 4% less | 4 to 5% less |

Safari's rounds were noisier. This is about one or two more frames a second, not a big jump.

## Is the picture the same?

- **See-through things:** the same, dot for dot, in 26 views on GitHub's computers: five steps of each lab
  on Medium and High, and titration with pink, blue and yellow or orange liquid.
- **Glass:** on the Mac, under 0.04% of the dots change by more than 2 steps out of 255. GitHub's computers
  can't show this one. Checked on Medium and High, in Chrome and Safari's engine: two views of density, and
  titration with clear, pink, blue, yellow and red liquid.

## Tried, and left out

- **No gain, or almost none:** skipping the window's light on surfaces facing away from it, drawing the
  room's parts in another order, a kept picture of the still room (2 to 6% less), Salty with half the detail (0 to 3% less).
- **Changes the picture:** smaller color numbers (1 to 3% less).
- **A quarter fewer dots each way** is 25 to 32% less time, but softer everywhere. That's Nic's choice; it isn't built.

## Checks

- All 1,545 unit tests pass. New: `lean-see-through.test.ts` draws with n8ao's own code and with the leaner
  one, and expects the same things in the same pictures.
- Types are clean in the app's code; lint is clean on the changed folders.
- **On `109469a1`, Dec 29:** GitHub's full checks passed (1,384), and the Mac-only set passed (171).

## Hand test

1. Open Titration on Medium. Look at the flask, the beaker and the bottles: the glass should look as it always has.
2. Add the indicator and titrate to pink. The liquid should be as clear and bright as before, with no gray edge.
3. Look at Salty's goggles and eyes close up. They should look the same.
4. Change the graphics to High, then back to Medium. The glass should be right each time.
5. Open Density and put a metal in the water. The cylinder and the water should look the same.
