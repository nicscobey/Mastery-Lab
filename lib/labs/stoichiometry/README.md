# Stoichiometry lab (pure core)

The stoichiometry lab's rules, randomness and scoring, with no React or 3D:
`docs/labs/stoichiometry-lab.md` is the design. The 3D bench isn't built yet;
the lab stays off the catalog until it is (and until Nic's hand test).

- `constants.ts`: the two carbonates, the balance, scoops, acid, hot plate.
- `randomize.ts`: everything random in an attempt, from its seed.
- `model.ts`: the bench and what each action does (guided refuses what
  Salty would stop; free play lets it happen and logs it).
- `steps.ts`: the guided steps, in order, for the tracker and Salty.
- `script.ts`: Salty's briefing and replies (a draft to edit).
- `scoring.ts`: the rubric (out of 100, guided only), and `checkAnswer`
  for the notebook's Check my answers.
- `test/golden/`: scripted students (perfect, typical, free play).

Run the tests:

```bash
node --import ./lib/labs/titration/test/register.mjs --test "lib/labs/stoichiometry/test/*.test.ts"
```
