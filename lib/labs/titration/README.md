# Titration lab logic

Everything that isn't a screen for the virtual acid-base titration lab lives
here: the chemistry (randomized unknown HCl, 0.100 M NaOH, pH and indicator
colors), the guided-mode steps and Salty's scripted dialogue, the attempt
record (header, timestamped event log, recorded data, answers), and the
separate scoring module.

Decisions and scope rules: `docs/titration-lab.md`. Saving attempts:
`docs/lab-attempts-design.md` (the database code is in
`lib/lab-attempt-actions.ts` and `app/api/labs/attempts/`, not here).

## Files

| File | What it does |
|---|---|
| `constants.ts` | Lab ID and version, 25.00 mL sample, 0.100 M NaOH, unknown range, burette size, drop size, Kw |
| `unknown.ts` (+ `random.ts`) | Random unknown HCl, 0.080–0.120 M, 3 decimal places; a seed makes it repeatable |
| `ph.ts` | pH of the flask from the exact charge balance, including water (smooth through the endpoint); ready for a weak acid later |
| `indicators.ts` | Indicator colors that blend across each range: phenolphthalein, bromothymol blue, methyl orange |
| `burette.ts` | 50.00 mL burette, 0.05 mL drops, readings to the nearest 0.05 mL, can't go below empty |
| `attempt.ts` | The attempt record (header, event log, trials, answers) and the functions that add to it |
| `scoring.ts` | The score out of 100 (guided only) from an attempt record, by area, with plain-language reasons for every point lost; reads typed answers with units |
| `report.ts` | Free play's report: each trial's readings, titre and overshoot, how closely the titres agree, the concordant mean, the true unknown (no points) |
| `saved.ts` | A saved attempt from the server, checked before use, and the bench to resume from (`ResumeState`) |
| `pending-score.ts` | A handed-in guided attempt's score: the stored one, or else worked out again and handed back to be signed and stored (the retry) |
| `progress.ts` | Where a saved attempt is ("Trial 2 of 3") for the Labs pages |
| `index.ts` | Exports all of the above |

## Tests

Node's built-in test runner, nothing to install. From the project folder:

```bash
node --import ./lib/labs/titration/test/register.mjs --test "lib/labs/titration/test/*.test.ts"
```

`test/register.mjs` lets Node load this folder's TypeScript (the app's
imports leave out the `.ts` extension, as Next.js expects).
