# Density lab (pure core)

The density lab's rules, randomness and scoring, with no React or 3D
(the bench is `app/ui/labs/density/`):
`docs/labs/density-lab.md` is the design.

- `constants.ts`: metals, sample sizes, the balance and the cylinder.
- `randomize.ts`: everything random in an attempt, from its seed.
- `model.ts`: the bench and what each action does (guided refuses what
  Salty would stop; free play records what's typed and logs the mistake).
- `steps.ts`: the guided steps, in order, for the tracker and Salty.
- `script.ts`: Salty's briefing, his replies when the bench refuses
  something, and the lines after the last reading (a draft to edit).
- `scoring.ts`: the rubric (out of 100, guided only), and
  `checkAnswer` for the notebook's Check my answers.
- `test/golden/`: scripted students (perfect 100, typical 91, free play).

Run the tests:

```bash
node --import ./lib/labs/titration/test/register.mjs --test "lib/labs/density/test/*.test.ts"
```
