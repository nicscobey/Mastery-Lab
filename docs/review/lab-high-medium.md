# Labs: High and Medium are quicker, and Safari opens on Auto sooner (Dec 26, 2026)

**Live since Dec 26, 2026** (`586927c1`).

Branch `claude/project-thread-l0fwt2`, on top of `main` at 6a9d13c4 (the
black-screen fix). No migration. No scores, attempts or saved work are read
differently.

## What changed

- **Solid things are drawn once.** Glass shows what's behind it, and for that
  everything solid was drawn twice in each frame. Now it's drawn once and
  copied (`shell/stage/draw-once.ts`). Titration, density and stoichiometry.
- **The soft shading in corners costs less** (`shell/stage/lean-shading.ts`).
  On a Retina screen, High now works it out at half size, which is an
  ordinary screen's full detail.
- **Auto tests the graphics chip on the start card**
  (`shell/stage/speed-check.ts`) in titration, density and stoichiometry. A
  slow chip starts on Low, so the lab isn't built for Medium first and then
  again for Low.
- **Mole conversions, at the hologram table,** now redraws only the part
  round its glass, as the other labs with glass already did.

## Numbers

This Mac (Intel Iris Plus graphics), at its own Retina sharpness, in a window
of 1280×800. One or two runs each, so allow for some variation.

| Frames a second | Before | Now |
| --- | --- | --- |
| Titration, High, Chrome | 6.8 | 8.3 |
| Density, High, Chrome | 8.3 | 9.8 |
| Titration, Medium, Chrome | 16 | 17.5 |
| Density, Medium, Chrome | 22 | 22 |
| Titration, High, Safari's engine | 4.6 | 6.2 |
| Density, High, Safari's engine | about 5 | 6.6 |
| Titration, Medium, Safari's engine | 12.2 | 12.7–13.7 |
| Density, Medium, Safari's engine | 13.7 | 13.8–15 |
| Mole conversions, High, Safari's engine | 13 | 19.5 |
| Mole conversions, Medium, Safari's engine | 22.5 | 33 |

| First opening on Auto, Safari's engine | Before | Now |
| --- | --- | --- |
| Titration | 5.6–6.1 s | 2.3–2.7 s |
| Density | 5.6 s | 1.9–2.0 s |

The other seven hologram labs run at 47–51 frames a second on Medium and
27–30 on High in Safari's engine. These are the first true numbers for them:
the earlier ones were taken on a black screen.

**High is still slow in titration and density on this Mac,** at 6 to 10 frames
a second. Auto doesn't choose it here.

## Is the picture the same?

The same frozen moment was photographed the old way and the new way, in all
11 labs on Low, Medium and High, at Retina sharpness. None was black.

- Low, and the hologram labs on every level: identical.
- Medium in titration, density and stoichiometry: at most 0.03% of the dots
  differ by more than 8 steps out of 255.
- High in those three: at most 0.08% do, from the half-size corner shading.
  No dot differs by more than 32. I couldn't see it, even zoomed in.

After the view settles on Medium, the glass in titration and density doesn't
flicker. The brief changes the check found were Salty blinking, and one too
small to see.

## Decisions

- **Not done:** keeping a picture of the still parts of the room between
  frames. It could help High most, but it's a complicated change that could
  show old things in the wrong place.
- **A headset's browser** keeps the old way of drawing glass, since it can't
  do the new one.
- **Auto's guess on the start card isn't remembered.** Only a level it settled
  on after really measuring the lab is kept for the day, as before.

## Hand test

1. In Safari, open Titration, guided, on Auto. It should be ready in a few
   seconds and move smoothly after Start.
2. Turn the radio on. The music should start without the picture stopping.
   (The automated check can't hear it.)
3. In the Menu, choose Medium, then High. Look at the bottles, the burette
   and the beaker: you should see the room through them, bent, as before.
4. Look around, then stop. The glass shouldn't change when the view settles.
5. Open Mole conversions on Medium and pour a sample. The jars should look as
   they always have.
