# Review: the density lab, brought up to titration (Dec 24, 2026)

**Live since Dec 24, 2026** (`94d46eed`), for a teacher's Preview. Students still see it as
not open yet: it stays Coming soon until Nic says otherwise.

Branch `claude/project-thread-lnge41`, from `main`. **No migration**, so
there is no database step. Density stays Coming soon. Its chemistry,
scoring, saving and answer keys are not changed.

## Different from titration (please look)

1. **The camera sits a step closer** than titration's in the opening view,
   because density's things are smaller.
2. **The sink is a small cup sink in the bench.** Titration has no pouring
   out, so there was nothing to match. The room's own sink is too far
   behind to see the water go in.
3. **The computer shows the readings only.** Calculations stay in the
   notebook, as density has always had them.

Pictures: `density-bar-before-after.jpg` and
`density-bar-beside-titration.jpg`, in this folder.

## What was wrong, and what changed

| In the density lab before | Now |
| --- | --- |
| The bench opened close up, without Salty's face, windows or computer | Opens like titration: Salty, the windows, the radio and the computer in view |
| Three gray rods that looked the same, one behind the other | Side by side, with 1, 2 and 3 on the rods and on a sign |
| No computer | The same computer as titration's, with the readings table (key 4) |
| Water jumped from one level to the next | You see it pour, squirt, run into the sink and splash, and the level moves |
| The cylinder was emptied into nothing | A sink on the bench |
| Beaker and bottle without names | Both say DISTILLED WATER |
| In a close-up, nothing said the next step was elsewhere | "Your turn" on Back to bench, and on the notebook when it's next |
| After the last reading you had to find the notebook | It opens at Calculations |
| Hand in was missing with no reason until all was done | The notebook says what's still to fill in; finished tabs have a tick |
| The report was a plain list | Titration's layout: score, each part, what was lost, the readings; Back to the lab and Leave lab |
| Coming back to a saved attempt, Salty started over | He says welcome back and what's next |
| The reading box could cover the cylinder's numbers | It sits beside the cylinder |
| "Put the sample 3 back" | "Put sample 3 back" |

**Both labs, at phone width:** the save note lay over Back to bench, so it
couldn't be pressed. It now sits under the task. The reading box goes
under the water level in density when there's no room beside it.

## Decisions

- **Titration's computer is now a shared piece** (`shell/monitor.tsx`),
  used by both labs. Titration's drawing is meant to be the same as before.
- **After the last guided reading, "Pour the cylinder out" is not
  offered:** nothing is left to measure. Free play keeps it.
- **After Hand in the bench is for looking only**, with a button to open
  the report again.

## Checks

All on the version with release 16 in it (`e44a2c37`):

- **Online:** typecheck, lint, unit tests, build and database pass. Full
  suite: 951 passed, 0 failed
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51727187884).
- **On the Mac** (the 3D labs, and the photo hand-ins in WebKit): 74
  passed, 0 failed. Titration's comparison pictures are unchanged;
  density's bench and notebook pictures were replaced with the new look.
- **Speed**, start view, without the screen's limit, pictures a second at
  low graphics: density 42 (main 40), titration 41 (main 40). High and
  medium are the same as main. The roadmap has a note on the speed test's
  thin margin.
- An earlier online run had one failure, `86-admin-people` test 3 (signing
  out everywhere), which this branch doesn't touch. It passed in the runs
  before and after.
- **The version that went live** (`94d46eed`, which only adds these results): every online job
  green, 951 passed, 0 failed
  (https://github.com/nicscobey/Mastery-Lab/actions/runs/51732269439). The database tests passed
  on their second run. The first had one failure, in `passage-draw`: it draws 8 times at random
  and expects both passages, so about 1 run in 128 fails by chance. It should draw until it has
  seen both, with a limit (next batch).
- New tests: the computer and "Your turn", phone width, where things stand
  on the bench, and the notebook opening at Calculations.

## Hand test

1. Preview the density lab (guided) and look at the first view. **Does
   this feel like the same lab room as titration?**
2. Put on the goggles, tare the boat, weigh sample 1. The number on the
   rod is easy to read, and it's clear which sample is which.
3. After recording the mass, press 4. The computer shows your reading, and
   Back to bench says "Your turn".
4. Read the cylinder, slide the sample in, and read it again. The water
   rises as the sample goes in.
5. Click the cylinder to pour it out. The water runs into the sink, and
   the sample ends up on the paper towel. Is the small sink clear?
6. Finish all three samples. The notebook opens at Calculations. Is it
   clear what's left to do?
7. Hand in. The report reads like titration's. "Back to the lab" shows the
   bench, and "Your report" opens it again.
8. Free play: pour, squirt and drop a sample. Does the water look right?
9. Write down anything still wrong here: it's the list the roadmap is
   waiting for.
