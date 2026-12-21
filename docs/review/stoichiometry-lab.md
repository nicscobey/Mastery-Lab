# Stoichiometry lab: step 1 of 5 (the pure core)

Branch `stoichiometry-lab`, from `ui-polish`. Not pushed. Design:
`docs/labs/stoichiometry-lab.md` (on `ui-polish`). The lab is **not on the
catalog**: students and teachers can't see it yet.

## What's built (build order step 1)

`lib/labs/stoichiometry/`, pure code with no screen yet:

- `constants.ts`, `randomize.ts`: the two variants (NaHCO₃ 1:1, Na₂CO₃
  1:2), the seeded per-attempt starting mass, guided range 1.5–2.5 g,
  free play 1.0–3.0 g.
- `model.ts`: the bench as data: weigh the dish, scoop carbonate, add
  acid drop by drop (fizzing until the carbonate is used up), heat
  (Low / Medium / High; High with liquid spatters and loses salt), cool,
  weigh, reheat to constant mass. Yields come out of what the student
  did, so a careful run lands near 100% and a careless one doesn't.
- `steps.ts`, `script.ts`: Salty's guided tasks and what he says.
- `scoring.ts`: out of 100, same blocks as titration and density
  (technique, 4 readings × 3.75, calculations checked from the
  student's own numbers so one early slip isn't counted twice, questions).
- Tests: golden runs (careful, rushed, spattered, never reheated, both
  variants) plus model and scoring tests: 13 pass.

## Decisions

1. **Core first, bench later.** The 3D bench needs six new shared
   equipment pieces (evaporating dish, hot plate, tongs, dropper bottle,
   scoop and jar, cooling mat). Building them well is more than one night;
   a half-built bench would fall below the titration bar. *Alternative:*
   a rough bench tonight. Rejected for the quality bar.
2. **4 readings × 3.75 points**, carry-forward checking of calculations,
   multiple-choice questions, questions on by default (the
   limiting-reactant question is the point of the lab). From the design
   doc's "Decisions for Nic"; still yours to change.
3. **Guided 1.5–2.5 g, free play 1.0–3.0 g** of carbonate, so guided
   numbers stay friendly.

## Next (build order steps 2–5)

2. The six new equipment pieces in the shared library, each with a small
   test scene (reused later by the reaction types and hydrate labs).
3. The lab on the shared shell, with density as the template: steps,
   reading box, notebook, report, server attempt plumbing.
4. The shared lab browser test and screenshots next to titration's.
5. Speed check against 30 fps. It stays Coming soon until your hand test.

## Checks

- Unit tests: the 13 stoichiometry tests pass, with the rest of the unit
  suite. Typecheck and lint pass. No migration, no screen, so no browser
  or DB tests change.

## Hand test

None yet: nothing is on screen. The hand test comes with step 3.
