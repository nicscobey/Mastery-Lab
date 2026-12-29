# Dissection table (pure core)

The dissection labs' facts, questions, scoring and saved state, with no
React or 3D (the table is `app/ui/labs/dissection/`).
`docs/labs/dissection-lab.md` is the design.

- `region.ts`: what a region is. `regions/`: one file each, data only.
- `regions.ts`: the regions and the two bodies. `labs.ts`: their catalog entries.
- `fit.ts`, `placed.ts`: where things sit on each body (`placed.ts` is
  written by `demo/anatomy/regions.mjs`; don't edit it).
- `practical.ts`, `names.ts`: the 10 questions and what counts as right.
- `scoring.ts`: the rubric. `guide.ts`: Salty's script.
- `saved.ts`, `resume.ts`, `progress.ts`, `pending-score.ts`: saved attempts.

```bash
node --import ./lib/labs/titration/test/register.mjs --test lib/labs/dissection/test/*.test.ts
```
