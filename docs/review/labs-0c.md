# labs-0c: sims and notebook widgets (labs phase 0c)

Queue batch 4 (`docs/queue.md`); `docs/labs/lab-framework.md` §6 (0c),
§10, §12. Branch `labs-0c`, from `labs-0b` (not live yet), because it
builds on 0a and 0b. Not pushed, not deployed.

**No behavior change, by design.** The lab looks, works, logs and scores
the same.

## Migrations

None. **Can the database go first?** There's nothing to push.

## What's built

- **Shared simulations** (`lib/labs/core/sim/`). These are pure numbers
  with no 3D, so any lab can use them:
  - `liquid`: the liquid level for a volume, in any round container
    described by its inside wall, and the reverse. Also where a
    graduated tube's meniscus sits for a reading (a burette reads
    downward, a cylinder upward).
  - `mix`: dilution and mixing, and a color that blends across a range,
    such as an indicator across its pH range.
  - `instrument`: a reading rounded to what the scale shows, and whether
    a typed reading counts. That is: is it on the scale, and within the
    tolerance?
- **Titration uses them:**
  - the flask's liquid level and the burette's meniscus (`geometry.ts`);
  - the indicator's color;
  - the dilution inside the pH calculation;
  - the guided "look again" check on a typed reading. The burette is an
    instrument read to one drop, and a reading counts within one drop.
- **Notebook widgets** (`app/ui/labs/notebook/`):
  - `DataTable`: a row per quantity and a column per trial. The student
    selects a typed cell before typing; computed cells only show their
    value.
  - `AnswerBox`: a calculation typed with its units, and what the last
    "Check my answers" found.
  - `ChoiceQuestion`: one question with its choices.

  Titration keeps them where they were. The data table is on the in-room
  computer screen (`monitor.tsx`), and the answer boxes and Salty's
  questions are on the results sheet (`lab-report.tsx`). They have the
  same markup, labels and test ids as before.
- **Tests:**
  - `lib/labs/core/test/sim.test.ts` tests the three sims.
  - `lib/labs/titration/test/sim-values.test.ts` checks titration's
    numbers through the sims: flask level, wall radius, meniscus,
    indicator colors and pH. They equal, to the last bit, values recorded
    from the code before the move (`test/golden/sim-values.json`).
  - **The full guided run, checked against the same score:**
    - In unit tests, the golden runs (perfect 100, typical 87.5) still
      pass with the sims in place.
    - In the browser, the new spec `e2e/34-lab-notebook.spec.ts` runs a
      guided lab to the end through the widgets. It types a reading in
      the table, then fills in, checks and hands in the results sheet.
      It then confirms that the page kept what was typed, and that the
      report's score is exactly the scoring module's score for that
      record.

## Decisions

1. **Only the sims titration needs today.** `thermal`, `gas` and
   `reaction` wait for the labs that use them. The instrument's settling
   and noise wait for the density lab's balance (the `wait-until-steady`
   verb).
2. **The burette as an instrument:** resolution one drop (0.05 mL),
   tolerance one drop, scale 0.00–50.00 mL. That is the same rule as
   before.
3. **The widgets take what to show, not titration's types.**
   - `DataTable` gets its rows, a cell's value, and how to label and
     test-id each cell.
   - `AnswerBox` gets the check result in a shape titration's checks
     already have.

   The density lab can then use the same widgets in the side-panel
   notebook.
4. **The guided run in the browser uses the test panel's "Jump to
   step".** A run done by hand from the start takes several minutes of
   motions. The golden runs already replay every step through the model.
   The browser run checks what's new here: the widgets, the record they
   fill in, and the score.

## Checks

This branch holds all of `labs-0b`, so these checks cover both.

- Typecheck and lint: clean. Build: OK.
- Unit: 384/384.
- DB suite: 311/311 (run on `labs-0a`; no database change since).
- Browser, full run, Chromium: 206 passed, 11 failed, 24 didn't run
  (54 min).
  - The first full run is not counted: other programs kept this Mac's
    load at 45–85, and 33+ tests timed out on database reads.
  - **Spec 34 (new) was a real failure:** it typed into the table
    before going to the computer. The live table is only on the page in
    the computer view. Fixed (d2c4fd5) and passes.
  - The other ten were rerun once: five passed, five failed again. Run
    as whole files, the Assessment specs 16, 17, 21 and 26 still fail
    (a later step, or the quiz link "Moles check-in" missing). Specs 17
    and 26 fail the same way on `main` today (Sunday, Dec 13), so they
    depend on the date, not on this branch. Nothing outside the lab
    folders has changed since `labs-0a`, where they passed. Spec 31's
    rerun failed on its own line only, because it needs the earlier
    tests in its file.
- Browser, WebKit: 8 passed, 1 failed (spec 20, full screen, a click
  timeout under load). It passed when rerun once.
- Lab specs 30 and 33 passed. Spec 34 is Chromium only, like them.

## Hand test

Only what tests can't judge.

1. Open the titration lab, **Guided**, and go to the first reading. The
   results screen on the bench computer looks as before: the table, the
   selected cell with its blue ring, the Reading box.
2. Type a reading and press Enter. It appears in the cell, and the next
   cell is selected.
3. Calculate a titre. The Titre row fills in blue, as before.
4. At the end, the results sheet looks as before: four calculation boxes
   with hints, and Salty's two questions.
5. Type an answer and click **Check my answers**. The note under it
   ("Not quite…" or "✓ Right") looks as before.
6. Watch the pink as you reach the endpoint. It deepens the way it did.
