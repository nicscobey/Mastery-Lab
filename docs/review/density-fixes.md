# Review: density lab, two fixes from the hand test (Dec 21, 2026)

Branch `density-fixes`, from `ui-polish` (it includes it). Not pushed.
From the roadmap's "Density lab: fix before it opens" items 1 and 2. **No
migration.** Density stays Coming soon; item 3 ("other errors Nic saw")
still needs your list.

## What changed

1. **Only the right place glows (guided).** Picking up a sample before
   it's weighed now offers only the balance; the cylinder no longer glows
   at that step. (Once weighed, the sample goes on to the cylinder with
   one click, as before.) Free play still offers both, so a student can
   make the mistake and see what it does.
   `app/ui/labs/density/density-lab.tsx`.
2. **A curved meniscus.** The water's surface curves up about 2 mm at the
   glass, with a dark band and a thin bright rim, drawn like titration's
   burette. The lowest point of the curve is the true level, so reading
   the bottom of the meniscus at eye level gives the right answer.
   `app/ui/labs/equipment/graduated-cylinder/model.tsx`. Close up at eye
   level: `docs/review/density-fixes-meniscus.png`.

## Decisions

- **Weighed first, then volume** is the guided order the steps already
  use, so only the balance glows for an unweighed sample. Alternative:
  let both glow and have Salty refuse the cylinder (more clicks wasted).
- **2 mm rise:** about what water does in a 100 mL cylinder; enough to
  see at eye level without hiding the marks.

## Checks

- Typecheck, lint: pass. New browser test in `36-density-lab` (guided:
  only the balance; free play: both); the density spec passes.
- Build: pass. Unit tests: 750 pass. DB suite: not affected (no
  migration).
- **Full browser suite:** 501 passed, 7 failed, 24 didn't run (the
  quiz-and-test chain 15–21 stops after one failure, plus 28 and 53), at
  high load while another run's build overlapped. **Rerun once** of 15,
  16, 17, 18, 21, 28 and 53: **49 passed, 0 failed.** None of them touch
  the density lab.

## Hand test

1. Preview density (guided), put on goggles, click sample 1: only the
   balance glows.
2. Weigh it, then click it: it goes to the cylinder.
3. Look at the cylinder at eye level (key 3): the water's top curves up
   at the glass, and the bottom of the curve sits on a mark you can read.
4. Free play: picking up a sample makes both the balance and the cylinder
   glow.
