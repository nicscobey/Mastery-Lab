# Labs open faster, and Auto is smooth from Start (Dec 26, 2026)

**Live since Dec 26, 2026** (`059cd535`).

Branch `claude/project-thread-l0fwt2`: the second round of
`docs/review/lab-efficiency.md`, joined with the first-person arms in every
lab, the hologram table, and the steadier menu and faster grading view
(`docs/review/steadier-checks.md`), on top of the live lessons. No migration. No scores, attempts or saved work are read
differently.

## What changed

- **The first opening is quicker.** Salty is shaped in half the time, and
  comes out the same (`shell/salty/sdf.ts`). The graphics driver gets
  everything it has to prepare at once, not one piece after another
  (`shell/stage/compile-ahead.tsx`).
- **No more pause after Start.** It was the radio: the first sound in a
  browser holds the page up for nearly a second. That's now done in the
  background as the lab's page opens (`shell/radio/radio.ts`, `warmSound`).
  It asks the browser which speakers there are. No permission is needed, and
  the answer isn't used.
- **Auto picks its level before Start.** It used to begin too high in Safari,
  crawl for about 7 seconds, then freeze while it stepped down. Now it checks
  its speed behind the loading card (`shell/lab-loading.tsx`).
- **Glass is lighter to draw on Medium and High.** Real glass needs the room
  drawn a second time. While the view is still, only the part round the glass
  is drawn again (`shell/stage/glass-limit.ts`).

## Numbers

This Mac (Intel Iris Plus graphics), at its own Retina sharpness, in a window
of 1280×800. "Live" is `main` at d84ecd5e. One or two runs each, so allow
for some variation.

| Chrome, frames a second | Live | Now |
| --- | --- | --- |
| Titration, Medium | 8.5 | 15 |
| Titration, Low | 34 | 50 |
| Density, High | 3.8 | 6 |
| Density, Medium | 11 | 20 |
| Density, Low | 60 | 60 (the screen's limit) |

Titration on High is about 5 now. The live version's run gave no result, so
there's no "before" for it.

| First opening in a fresh Chrome, on Low | Live | Now |
| --- | --- | --- |
| Titration | 4.5–4.6 s | 2.7–2.9 s |
| Ionic equations | 3.9–4.0 s | 1.8–2.1 s |

| Safari's engine, on Auto | Live | Now |
| --- | --- | --- |
| Titration, opening | 8.3 s | 5.6–6.1 s the first time in a day, 2.3–2.4 s when it already knows Low |
| Density, opening | 6.7 s | 5.6 s the first time in a day |
| Longest freeze after Start | 1.4–2.3 s | under 0.1 s |

**The arms in every lab** (`docs/review/first-person-arms.md`) were measured
in all 11 labs, two runs with and two without. Medium is the same. On Low the
averages went from 5% faster to 8% slower, and two runs of the same lab often
differ by as much.

**Correction:** at the hologram table, Medium was a black screen when this was
measured, so its Medium numbers there don't count
(`docs/review/hologram-black-screen.md`).

**High is still slow in titration and density: about 5 frames a second.**
It isn't new. The first round's notes said 15–26, which was for a screen of
ordinary sharpness; a Retina screen has four times the dots. Auto
doesn't choose High on a Retina screen.

## Is the picture the same?

- Salty's shape was compared point by point with the old one, at every level.
  The plush fur Salty wears is identical. In the other fur style, four numbers
  differ in the 14th decimal.
- The glass was photographed with and without the change at the same frozen
  moment: titration and density, High and Medium, four views each. All 16
  pairs match.

## Decisions

- **Auto's level is kept for a day,** in that browser. A computer that was
  only busy gets another try the next day. Choosing Auto again in the Menu
  makes it check again.
- **A level the student chose is never changed,** however slow it is.
- **When Auto steps down before Start, Salty keeps the more detailed shape**
  he already had, so nobody waits for him twice.

## Checks

- Typecheck clean; lint clean on every changed file; 1,346 unit tests pass.
- New browser tests (`e2e/37`): Auto settles before Start, Salty is built once,
  a chosen level stays, and the sound is made ready early.
- Mac-only tests (3D labs, and hand-ins in WebKit), on a95f3926: 107 passed,
  0 failed.
- [Cloud checks](https://github.com/nicscobey/Mastery-Lab/actions/runs/52001101076)
  on a95f3926: every job green. Full suite (without the Mac-only tests): 981
  passed, 0 failed, 24 skipped.
- **The speed check can still trip on titration.** It wants 30 frames a second
  on Low. On an earlier version of this branch it got 29.5, 43 and 27 in three runs; on
  a95f3926 it got 44. Opened on its own, titration held 45 to 50 in 9 runs out of 10. The test
  records the page while it measures, which costs about 15%, and other work on
  the Mac causes short dips. The limit is unchanged.

The database isn't touched, so there's nothing to put live before the code.

## Hand test

1. In Safari, open Titration, guided, with graphics on Auto. After Start the
   lab should move smoothly straight away, with no freeze.
2. Listen as you press Start: the radio should come on without the picture
   stopping.
3. Leave, and open Density. It should be ready sooner than the first lab was.
4. In the Menu, choose Medium. Look at the bottles, the burette and the
   beaker: you should see the room through them, bent, as before.
5. Still on Medium, look around, then stop. The glass shouldn't change or
   flicker when the view settles.
6. Look at Salty from close up. The face, jersey and goggles should look as
   they always have.
