# Density lab (pure core)

The density lab's rules, randomness and scoring, with no React or 3D:
`docs/labs/density-lab.md` is the design.

- `constants.ts`: metals, sample sizes, the balance and the cylinder.
- `randomize.ts`: everything random in an attempt, from its seed.
- `model.ts`: the bench and what each action does (guided refuses what
  Salty would stop; free play records what's typed and logs the mistake).
- `steps.ts`: the guided steps, in order, for the tracker and Salty.
- `scoring.ts`: the rubric (out of 100, guided only).
- `test/golden/`: scripted students (perfect 100, typical 91, free play).

Run the tests:

```bash
node --import ./lib/labs/titration/test/register.mjs --test "lib/labs/density/test/*.test.ts"
```
