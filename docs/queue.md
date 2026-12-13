# Work queue

Batches for Claude Code, top to bottom (rules: `docs/how-we-work.md`,
"The work queue"). Claude (PM) keeps this list; Claude Code marks items done.

## To do

1. **Reference sheets: click a value to insert it** (roadmap item 5 of the
   built-in calculator section). Clicking an atomic mass on the periodic
   table, or a value on another sheet, inserts it at the cursor in the
   calculator (the last-used box, once typed answers exist). A short
   "Inserted 22.99" note. Insert only, never calculate. Keyboard and
   screen reader friendly. Works inside full-screen practice and tests.

2. **Labs phase 0a: the lab model** (`docs/labs/lab-framework.md` §6, §7,
   §11–13). Move what each titration action does out of `prototype.tsx`
   into a pure model (`apply` / `tick`); scoring blocks out of
   `scoring.ts`; titration's event names registered as aliases (stored
   logs untouched); the golden-run runner with titration's perfect,
   typical and free-play runs. **No behavior change**: titration's tests
   and a guided run's score must be unchanged.

3. **Labs phase 0b: equipment, grips, verbs, controls** (§8, §9, §9a).
   One model per tool drawn at rest and in hand; grip families with
   per-tool fitted grips (the dropper fix moves in; `DROPPER_OVER` comes
   from the flask's `mouth` port); the shared verbs titration uses,
   including `fill-to-mark` / `deliver`; stopcock and swirl as controls;
   the measured hand-fit test for every tool × grip, and one screenshot
   spec. No behavior change.

4. **Labs phase 0c: sims and notebook widgets** (§10, §12). `liquid`,
   `mix`, `instrument`; DataTable, AnswerBox, ChoiceQuestion showing
   inside titration's in-room computer screen. Then a full guided run
   checked against the same score. No behavior change.

5. **Density lab** (`docs/labs/density-lab.md`), after phase 0: its
   equipment, definition, model, Salty script, golden runs, the notebook
   side panel, and the `tare` / `wait-until-steady` verbs. Before
   building, list any chemistry or rubric question in "Waiting for you"
   rather than guessing.

## Done

(none yet)
