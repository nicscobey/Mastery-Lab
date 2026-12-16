# density-lab: the density lab, first build (queue item 5)

Queue item 5 (`docs/queue.md`), built from `docs/labs/density-lab.md`.
Branch `density-lab`, from `hand-fit` (not live yet; it needs hand-fit's
shared pieces). Not pushed, not deployed.

**What's in it:** the lab's whole pure core (model, randomness, guided
steps, Salty's script, scoring, golden runs), the five new shared
equipment pieces, the `tare` / `wait-until-steady` / `slide-in-solid`
verbs, a playable 3D bench with the first **notebook side panel**, and
(added 2026-12-13, after your go-ahead) **saved attempts**: the server
chooses the metal and keeps it, scores the attempt, and says what the
metal was only at hand-in. The lab goes live as **Coming soon**
(2026-12-15): teachers see it and can preview it; students don't see it,
and it can't be added to units yet (decision 1).

## Migrations

One: `20261229120000_mastery_lab_density_attempts.sql`, applied to the
local database only (in one transaction, by psql). **You said you'll
review it before it goes anywhere else.**

- `private.density_secrets` (new table, private schema): each density
  attempt's metal, its three samples (mass and the water each pushes up)
  and the starting water. Written once, by `start_lab_attempt`. RLS on,
  no policies, every privilege revoked: no API role can read it, not even
  after hand-in.
- `private.density_draw()`: the draw, as `lib/labs/density/randomize.ts`
  (a unit test checks the metals, densities and ranges match). Nobody but
  the RPCs can call it.
- `private.lab_is_available`: **not changed** (2026-12-16): still titration
  only, so the database refuses to start a density attempt or add the lab
  to a unit while it's Coming soon (decision 1).
- `private.lab_attempt_payload`: for a density attempt, `sim` is the
  bench only (masses, volumes, starting water) and `unknown` is the metal.
  Titration's output is unchanged, key for key (DB test).
- `public.start_lab_attempt`: draws the density secret for a density
  attempt, titration's unknown otherwise. Everything else (who can start,
  assignments, one attempt in progress) is the same text as before.

Nothing existing changes shape, and no stored attempt, score or log is
read differently. **Can the database go first?** Yes: the live code never
starts a density attempt, and titration's payload is the same.

## How the metal stays hidden (security reasoning)

The pattern is titration's: the database chooses the secret, the page
gets only what the student could see on the bench, and the server scores.

1. **Chosen by the database.** `start_lab_attempt` (security definer,
   student role required, `search_path = ''`) draws the metal and samples
   with Postgres's `random()` and stores them in `private.density_secrets`.
   The browser never sends a seed or a metal; `?seed=` works only for a
   Preview.
2. **Stored where students can't read it.** The table is in the private
   schema with RLS on, no policies, and no grants to `anon`,
   `authenticated` or `service_role`. A DB test, run as the student and
   as their teacher, gets "permission denied" before and after hand-in.
   (Titration's `lab_attempt_secrets` lets a student read their own row
   after hand-in; this one is stricter: the metal reaches anyone only
   through the RPCs.)
3. **The page gets the bench, not the answer.** While the attempt is in
   progress, `start_lab_attempt` returns `sim` = the three samples' masses
   (what the balance shows) and volumes (how far the water rises), and the
   starting water. No metal name, no table density, `unknown` is null
   (DB test checks the payload has no metal name or `metal` key; the
   browser test checks the page's state has none either).
   `get_lab_attempt` never returns `sim` at all.
4. **The metal at hand-in only.** `hand_in_lab_attempt` returns `unknown`
   = the metal; `get_lab_attempt` returns it to the student only once
   handed in, and to a teacher of an active enrollment (or the
   assignment's teacher) at any time, as titration's unknown.
5. **Scored on the server.** At hand-in, `lib/density-attempt-actions.ts`
   (a server action) reads the frozen record and the metal from the
   database, scores it with `lib/labs/density/scoring.ts`, signs it with
   `LAB_SCORE_SIGNING_KEY` and stores it through `record_lab_score`, which
   accepts it only with a valid signature, once, for a handed-in guided
   attempt (DB test). The browser never sends a score.
6. **What this can't stop** (the same as titration): the masses and
   volumes are on the page, because the bench draws from them, so a
   student who opened the browser's developer tools could divide them.
   That is the measurement the lab asks for, with exact numbers instead
   of readings. The readings and answers are also the student's own
   (the server can't re-measure them), as titration's are. The test hooks
   (`?dev=1`) exist only in development builds and a teacher's Preview.

## What a teacher and a student see

(Once the lab is available. While it's Coming soon, a teacher sees only
the Preview buttons and a student sees nothing: decision 1.)

- **Labs → Density of an unknown metal**: like titration's page. Choose
  Guided or Free play; a teacher's button is **Preview the lab** (never
  saved); a student's is **Enter the lab**, or **Resume attempt 1 ·
  Sample 2 of 3** with "Start a new attempt instead". Teachers
  can add it to a unit and assign it.
- **Saved state, always shown** (top right): "All changes saved",
  "Saving…", "Not saved yet: trying again…", "This lab is open in another
  tab…", or in a Preview "Preview: nothing is saved.". Saves go every 10
  seconds when something changed, at once when a step is done, and when
  the page is hidden or closed.
- **Coming back:** "Welcome back. Your bench, notebook and answers are as
  you left them." (the samples where they were, the water level, the
  readings, the answers, Salty's briefing and the checks used).
- **The bench:** balance with weigh boat, a dish of three metal samples,
  a 100 mL graduated cylinder with its starting water, a beaker of
  water, a wash bottle, a paper towel and the goggles. Click anything
  (or Tab to it and press Enter) for what it can do. Views along the
  bottom: Overview (1), Balance (2), Cylinder, eye level (3).
- **Salty** (guided) briefs first (goal, why, key ideas, plan), then
  gives each step; the step tracker shows the task and a dot per sample.
  When the bench refuses something (no goggles, not tared, a misread, a
  reading from above, a splash…), he says why in plain words.
- **Lab notebook** (N, or the button with its count of readings, 0/9 to
  9/9): tabs **Data** (choose a cell, type what you read), **Calculations**
  (Check my answers, 3 checks each, never costs points) and **Questions**.
- **Hand in** (guided) shows the score by area with every point lost and
  the true metal; **Finish** (free play) shows the densities and the
  metal. A student's report has "Back to the lab page", and it's also at
  the attempt's report page, for them and their teacher.

## The rubric, as built (`lib/labs/density/scoring.ts`)

As the spec (§8): technique 30 (six checks, first slip of each kind
free), data 30 (9 readings; first rejected reading free, then −2 from that
reading), results 15 (identification 5; accuracy 2 % / 5 %; precision
3 % / 6 %), calculations and questions 25. Golden runs: perfect = 100 on
every metal; typical = 91; free play unscored.

## Decisions

1. **The lab goes live as Coming soon** (changed 2026-12-15; it was
   available before that), so you can hand-test it before students see it.
   - Teachers see it in a class's lab picker (Units → + Add to unit → Lab
     here) with a Coming soon badge and a **Preview** button. A Coming soon
     card had no buttons before, so the preview could only be reached by
     typing its address. It can't be added to a unit.
   - Students don't see it in Labs, and its pages say "not found".
   - **The database holds it back too** (changed 2026-12-16, before the
     deploy). The migration first let anyone with a student account start a
     density attempt by calling the server by hand. It no longer opens the
     lab: `start_lab_attempt` and `add_lab_activity` refuse it. A teacher's
     Preview never calls the database, so it's unaffected. Tested as a
     student in `supabase/tests/density-gate.test.mjs`.
   - To open it to students takes **two** changes, deployed database first:
     a new migration that replaces `private.lab_is_available` with
     `select p_lab_id in ('titration', 'density');`, and, in
     `lib/labs/registry.ts`, the density lab's `status` set to
     `"available"` with `preview: true` removed. A test in
     `registry.test.ts` fails if only one is done. Then update the Coming
     soon checks in `e2e/36-density-lab.spec.ts` and `registry.test.ts`,
     and remove `density-gate.test.mjs` and `e2e/lab-gate.mjs`.
2. **The typical run lands 2.3 % off, not 3.5 %.** The spec's typical
   student is 3.5 % off, but readings within the cylinder's ±0.2 mL can
   only move the average about 2.3 % (samples are 15–25 cm³). The golden
   run uses a seed where the average lands 2.3 % off: still accuracy 3 of
   5, still 91 in all.
3. **A blank or unreadable answer also loses its sig-figs-and-units
   point** (the 4 points are earned by answers that have them). Before
   this, an empty attempt kept those 4 points.
4. **Questions are 1.25 points each** (5 ÷ 4). The shared block rounds to
   0.1 (1.3 × 4 would lose 5.2 of 5), so the density lab sets 1.25
   itself; titration's 2 × 2.5 is untouched.
5. **A too-rounded answer is a sig-figs slip, not a wrong number:** 7.1
   for 7.14 g/cm³ checks as "significant figures", and costs the
   style point, not the density's 2 points.
6. **Every metal looks the same** (a plated grey), so the color doesn't
   give the answer away. Samples are rods 18 mm across, 6–10 cm long, so
   they fit the cylinder's 26.6 mm bore.
7. **Pouring by hand isn't exact:** "Pour about 10 mL" pours 9.5–10.5 mL
   (decided when poured, and logged); the wash bottle adds 0.3–0.7 mL.
8. **No hands yet.** Things glide to where the model puts them (onto the
   pan, into the boat, standing in the cylinder, onto the towel). The new
   equipment declares no grips; fitted grips and hand motions are a later
   batch, with the hand-fit test.
9. **The sink:** "Pour it out into the sink" empties the cylinder where
   it stands (the room's sinks are on the back counter); the samples come
   out wet onto the paper towel.
10. **Taking the boat off clears the tare** (the balance reads 0.00 empty
    again), as on a real balance.
11. **Guided refuses, free play records.** Guided refuses what Salty
    would stop (a misread, an untared or wet mass, a reading from above,
    a second sample in, a final reading after a splash); free play records
    what's typed and logs the same mistake events.
12. **The shared seeded random moved to the core** (`lib/labs/core/sim/random.ts`);
    titration re-exports it, unchanged.
13. **Its own secrets table, not titration's.** `lab_attempt_secrets`
    has a required concentration column and lets students read it after
    hand-in; a separate private table keeps titration untouched and is
    stricter.
14. **The bench is saved as itself** (where each sample is, the water,
    the boat and tare, the beaker, Salty's briefing line, the checks
    used); the data table goes in `trials`. On resume the balance is
    already steady and the view is back at the overview.
15. **A student whose attempt can't be started** (the server is down) can
    still use the lab, with "This run isn't being saved… Reload the page
    to try again." It's drawn in the browser and never saved or scored on
    the server, as titration does.
16. **Progress in "Your attempts"** reads the data table: "Sample 2 of 3",
    "Calculations"; free play, "1 sample measured".

## Next (not in this batch)

- Hands and fitted grips for the cylinder, beaker and wash bottle.
- The teacher test panel's "jump to a step" for density.

## Checks

All run on this branch with `main` and `hand-fit` merged in.

- Typecheck: clean. Lint (`eslint .`): clean. Build: passes.
- Unit tests: 410/410.
- DB suite: 320/320 (the new `density-attempts` file is 9 tests: no
  metal in the payload, the secret unreadable as student and as teacher,
  the metal only after hand-in, a signed score, titration unchanged).
- Browser, Chromium: 246/246. The first run of spec 36 (taken while
  the machine was heavily loaded) failed 2 tests: a text matcher
  that found Salty's line twice (fixed: it now reads his speech bubble),
  and a student's first save that timed out while the dev server was
  still compiling its route (the timeout was raised). Spec 36 then passed
  9/9 on its own, and the full run was clean.
- Browser, WebKit: 15/15.

Rerun 2026-12-15, after the change to Coming soon:

- Typecheck, lint and build clean; unit 410/410; DB suite 320/320. (A first
  DB run failed one school-year test only because the shell had no UTF-8
  language set.)
- Browser, full run (Chromium and WebKit): 226 passed, 5 failed, 16 not run
  because they follow a failure. Every one of those then passed:
  - spec 36: the new test looked for the Preview on `/labs`, which teachers
    don't see. The Preview button moved to the lab picker.
  - spec 31 test 4: the test's Grade locks date (10 days out) fell before
    "Due in 2 classes", which is January 6 because of winter break. Test
    fixed. A second failure was a database timeout under load.
  - specs 12, 18 and 21: timing; passed on a rerun.

## Spot check (after the database update)

Read-only: `npx supabase db query --remote --read-only -f <file>`.
Expect: RLS on, 0 policies, not readable, the draw not callable,
`density_still_closed` true, `start_is_safe` true.

```sql
with t as (
  select c.oid, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'private' and c.relname = 'density_secrets'
), f as (
  select n.nspname, p.oid, p.proname, p.prosecdef, p.proconfig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
)
select
  (select relrowsecurity from t) as secrets_rls_on,
  (select count(*) from pg_policy where polrelid = (select oid from t)) as secrets_policies,
  (select bool_or(has_table_privilege(r, t.oid, 'select'))
     from t, unnest(array['anon', 'authenticated', 'service_role']) r) as secrets_readable,
  (select has_function_privilege('authenticated', oid, 'execute') from f
    where nspname = 'private' and proname = 'density_draw') as draw_callable,
  (select prosrc like '%''titration''%' and prosrc not like '%density%' from f
    where nspname = 'private' and proname = 'lab_is_available') as density_still_closed,
  (select prosecdef and proconfig @> array['search_path=""'] and prosrc like '%private.density_draw()%' from f
    where nspname = 'public' and proname = 'start_lab_attempt') as start_is_safe;
```

## Hand test

Only what tests can't judge: does it look right, and is it clear? First
as a teacher: open a chemistry class → **Units** → **+ Add to unit** →
**Lab here**, find **Density of an unknown metal** (Coming soon), and
press **Preview**.

1. Wait for "The bench is ready", then **Start**. You should see the
   balance (left), the dish of three grey rods in front of it, the
   cylinder with water (middle), the beaker and wash bottle (right), the
   paper towel and the goggles, and "Preview: nothing is saved." at the
   top right. Nothing floats or sinks into the bench.
2. Read Salty's four briefing lines (Enter or ↵). Are they clear for your
   students?
3. Click the dish's first rod before the goggles. Salty says goggles
   first. Click the goggles → Put them on.
4. Click the balance → Put the weigh boat on, wait for the small dot on
   the display, then Press Tare: it reads 0.00. Put sample 1 on the
   balance; the number settles in about a second. Press **2** for the
   Balance view: can you read the display easily?
5. Press **N** and choose the Sample 1 mass cell. First type a wrong
   value and Record: Salty says it's not what he reads, and the cell
   stays empty. Then type what the balance shows: it goes in.
6. Click the balance → Lift sample 1 off; click the cylinder → Read the
   level at eye level (view 3). Can you read the meniscus against the
   scale to 0.1 mL? Record the initial volume, then click the cylinder →
   Tilt the cylinder and slide sample 1 in, and record the final volume.
7. Try **Drop it straight in** on a later sample: Salty explains the
   splash, and the final reading is refused until you pour out, dry and
   refill.
8. Finish the readings, do a calculation or two in the notebook and
   press **Check my answers**, then **Hand in**. The report shows the
   score by area, every point lost in plain words, and the metal.

Then as a student (the seeded student account), **once the lab is
available** (these can't be done while it's Coming soon):

9. **Labs → Density of an unknown metal → Enter the lab** (Guided). The
   top right says "All changes saved". Do the goggles and mass sample 1,
   wait a few seconds, then close the tab. Open the lab page again: the
   button reads "Resume attempt 1 · Sample 1 of 3". Resume: "Welcome
   back", and the sample, the boat and your reading are where you left
   them. Is that clear?
10. Hand in: the report names the metal, and "Back to the lab page" lists
    the attempt with its score. As the teacher, open that attempt from
    the class: the same report, headed with the student's name.
