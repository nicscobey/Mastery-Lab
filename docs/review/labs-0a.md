# labs-0a: the lab model (labs phase 0a)

Queue batch 2 (`docs/queue.md`); `docs/labs/lab-framework.md` §6 (0a), §7,
§11–13. Branch `labs-0a`, from `sheet-insert` (not live yet), only so the queue and review docs stack; the code doesn't depend on it.
Not pushed, not deployed.

**No behavior change, by design:** the lab looks and works the same, and
logs the same events with the same details. Scores are unchanged:
`SCORING_VERSION` stays 2.0.0 and every scoring test passes untouched.

## Migrations

None. **Can the database go first?** There's nothing to push.

## What's built

- **`lib/labs/core/`** (new, shared by every lab):
  - `model.ts`: the `LabModel` contract, `apply(state, action)` (it
    happens, or it's refused with a reason) and `tick(state, controls, dt)`;
  - `events.ts`: the standard event names (§11), and aliases so a lab's
    older names read as standard ones without rewriting stored logs;
  - `scoring/blocks.ts`: the shared scoring rules (§12): `area`,
    `techniqueCheck` (the corrections rule), `band`, `percentError`,
    `spread` and `questionsScore`;
  - `golden.ts`: the golden-run runner (§13). It replays a scripted run
    through any lab's model, with a hook for the lab's guide;
  - `test/core.test.ts`: unit tests for all of the above.
- **`lib/labs/titration/model.ts`** (new): titration's pure model.
  - Every bench action now has its rules here, with the same refusal
    order and the same logged events and details: goggles, indicator,
    filling, pipetting, New trial, starting a trial over, the stopcock,
    swirling, recording a reading, calculating, liquid running out (dry
    burette, draining too far) and Check my answers.
  - The 3D page (`app/ui/labs/3d/prototype.tsx`) now asks the model and
    turns its refusal into Salty's reply or a note. It still owns timing,
    camera views and wording.
- **`lib/labs/titration/events.ts`**: titration's aliases
  (`put_on_goggles` → `goggles_on`, `record_reading` → `reading_taken`,
  `new_trial` → `trial_started`, `hand_in` → `handed_in`).
- **`lib/labs/titration/scoring.ts`** now uses the shared blocks. Its
  numbers and wording are unchanged.
- **`lib/labs/titration/flow.ts`**: the stopcock's flow rate moved out of
  the 3D file, so the model and the page share it.
- **Golden runs** (`lib/labs/titration/test/golden/`, checked by
  `test/golden.test.ts`). Each replays a student through the model and
  the real Salty guide, then scores the run with the same module the
  server uses:
  - **perfect** (100, also for three other unknowns);
  - **typical** (87.5), with five listed mistakes, each with its exact
    reason and cost: the stopcock tried twice too early (−5), a misread
    repeated (−2), an overshoot of 0.30 mL (−2), 4 significant figures
    (−1) and one question wrong (−2.5);
  - **free play** (no score; its report has every trial);
  - a replay check: the same run scores the same twice.

## Decisions

1. **`check` / `perform` split inside `apply`.** The page asks `check`
   when the student clicks, so a refusal shows before any motion. It
   commits `perform`'s result at the hand's commit mark, as §7 describes.
   `apply` is the two together; golden runs use it.
2. **A refusal can log events.** Some refusals count for scoring (filling
   with the stopcock open, indicator before the sample, a misread). The
   framework's `{ refused }` gains `events`.
3. **In titration, the stopcock and swirling are model state set by
   actions,** because they can be refused. `tick` runs the burette at the
   stopcock's rate and ignores its `controls` argument. The page still
   counts its own falling drops, so drops in flight land a moment later,
   as before.
4. **The page keeps what's about the screen:**
   - the camera view (the first click on a far bottle takes a closer
     look);
   - "one thing at a time" while the hand is busy;
   - the 1.5 s merge of a slider drag into one stopcock refusal;
   - which of Salty's lines to say, and the free-play notes.
5. **Golden runs log Salty's reactions** as the page does: after the
   change that set them off. They don't replay Salty's replies to
   refusals, which aren't logged.
6. **Aliases are read-only.** Scoring reads readings through the alias,
   and no stored log is changed.
7. **The unit-test command now includes `lib/labs/core/test/*.test.ts`.**

## Checks

- Typecheck and lint: clean. Build: OK.
- Unit: 358/358 (golden runs and the model tests included).
- DB suite: 311/311.
- Browser, Chromium full run: 237 passed, 1 failed: spec 04 #26 (an old
  "+ New" link makes a draft practice). It failed again when rerun once.
  This branch doesn't touch that page; the test misses its URL when the
  page has already moved on (the same test failed once on `sheet-insert`
  and passed on its rerun). It's a timing problem in the test itself,
  noted for a fix outside this batch.
- Browser, WebKit: 15/15.
- `main` unchanged since `sheet-insert` branched, so no merge was needed.

## Hand test

Only what tests can't judge: does the lab still feel the same?

1. Open the titration lab, **Guided**. Put on the goggles, fill the
   burette and drain it onto the scale. Salty and the hand do what they
   did before.
2. Try the stopcock at a step where it isn't time. Salty says "not yet"
   once per try. Dragging the slider gives one reply, not many.
3. Click the HCl bottle too early. Salty explains, and nothing moves.
4. Record a reading wrong, then right. Salty asks you to look again,
   then accepts it.
5. Titrate to the pink, record the final reading, and calculate. The
   results table fills as before.
6. Click **New trial** in the middle of a trial. It asks whether to
   start the trial over; say yes. The flask is fresh, the burette reads
   0.00, and Salty goes back to the initial reading.
7. In **Free play**, run the burette dry with the stopcock open. It
   closes, and a note says to click New trial.
