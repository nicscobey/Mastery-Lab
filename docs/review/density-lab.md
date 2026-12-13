# density-lab: the density lab, first build (queue item 5)

Queue item 5 (`docs/queue.md`), built from `docs/labs/density-lab.md`.
Branch `density-lab`, from `hand-fit` (not live yet; it needs hand-fit's
shared pieces). Not pushed, not deployed.

**What's in it:** the lab's whole pure core (model, randomness, guided
steps, Salty's script, scoring, golden runs), the five new shared
equipment pieces, the `tare` / `wait-until-steady` / `slide-in-solid`
verbs, and a playable 3D bench with the first **notebook side panel**.
Teachers can try it now as a **Preview** (never saved). Students don't
see it yet: it stays "Coming soon" until it can save attempts (below).

## Migrations

None. **Can the database go first?** There's nothing to push.

## What a teacher sees

- **Labs → Density of an unknown metal** (Coming soon): the teacher
  summary, standards and steps, and two new buttons, **Preview Guided**
  and **Preview Free play**. Students still don't see the lab at all.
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
  metal.

## The rubric, as built (`lib/labs/density/scoring.ts`)

As the spec (§8): technique 30 (six checks, first slip of each kind
free), data 30 (9 readings; first rejected reading free, then −2 from that
reading), results 15 (identification 5; accuracy 2 % / 5 %; precision
3 % / 6 %), calculations and questions 25. Golden runs: perfect = 100 on
every metal; typical = 91; free play unscored.

## Decisions

1. **Preview only, for now.** Saving a density attempt needs the
   database to accept the lab (`private.lab_is_available` lists only
   `titration`) and to keep its unknown: today `lab_attempt_secrets`
   holds a titration concentration. That's a migration and a change to
   security-definer functions, so it's its own batch (see "Next" below).
   Until then the lab is Coming soon with a teacher Preview, and the route
   opens it only for a Preview or in development.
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

## Next (not in this batch)

- **Saving and scoring on the server:** a migration so the database knows
  the density lab and keeps its unknown (the metal and sample sizes,
  chosen by the server, as titration's concentration is), the server
  scoring and the attempt pages for a second lab. This needs your go-ahead
  as a security change the design doesn't spell out.
- Hands and fitted grips for the cylinder, beaker and wash bottle.
- The teacher test panel's "jump to a step" for density.

## Checks

(filled in below)

## Hand test

Only what tests can't judge: does it look right, and is it clear? As a
teacher, open **Labs → Density of an unknown metal → Preview Guided**.

1. Wait for "The bench is ready", then **Start**. You should see the
   balance (left), the dish of three grey rods in front of it, the
   cylinder with water (middle), the beaker and wash bottle (right), the
   paper towel and the goggles. Nothing floats or sinks into the bench.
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
9. Back on the lab page, **Preview Free play**: no Salty, nothing is
   refused for technique, and Finish shows the densities and the metal.
