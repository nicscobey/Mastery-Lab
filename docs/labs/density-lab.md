# Density of an unknown metal (lab spec, draft 2026-12-11)

Framework: `lab-framework.md`. 3D, Guided and Free play, ~30 minutes.

## 1. Story and goals
"Salty found a box of shiny metal pieces in the stockroom with no label.
Measure their density and find out what metal they are."
Goals: use a balance and a graduated cylinder correctly; measure volume by
water displacement; density = mass ÷ volume; identify a substance by an
intensive property; sig figs and percent error.
Standards: HS-PS1-3 (structure and properties), measurement and
significant figures.

## 2. Chemistry model
- Unknown metal (one per attempt), true density at 20 °C:
  aluminum 2.70, zinc 7.14, iron 7.87, copper 8.96, lead 11.34 g/cm³
  (chosen so no two are within 0.7 g/cm³).
- Three samples of the same metal, each a different size: true volume
  random from 15 to 25 cm³; mass = volume × density, rounded to 0.01 g
  (about 40–285 g). (Decided 2026-12-13: big enough that a careful
  student's reading error stays near 1 %.)
- Balance: 400 g capacity, shows mass to 0.01 g (+ tare offset if not
  tared), settles after ~1 s.
- Graduated cylinder (100 mL, 1 mL markings): true water level known; the
  student reads to 0.1 mL; accepted within ±0.2 mL of the true level.
- Small realistic noise: the sample's true volume ±0.5 % (real samples
  aren't perfect), so results land near, not exactly on, the table value.

## 3. Randomized per attempt
Metal (of 5); three sample volumes (15–25 cm³, so the masses); starting
water in the cylinder, random 40–50 mL, so the final level stays under
80 mL.

## 4. Equipment
Balance + weigh boat; 100 mL graduated cylinder; a beaker of water (to
refill the cylinder); wash bottle (only to bring the level to a line);
the sink (to pour the cylinder out); metal samples in a dish; paper
towel; goggles; the computer with the readings table (as in titration;
key 4). The sink is a small cup sink set into the bench. Each sample has
its number on it, and its place in the dish has the number too. New in the library: **balance**, **graduated
cylinder**, **beaker**, **wash bottle**.

## 5. Guided steps (Salty)
1. Goggles on.
2. Put the weigh boat on the balance and **tare** it.
3. Mass sample 1 (dry); type the mass into the notebook.
4. The cylinder holds its starting water (40–50 mL); get eye level (camera view
   "Cylinder, eye level"); read and record the initial volume.
5. **Tilt the cylinder and slide** sample 1 in (don't drop it).
6. Read and record the final volume.
7. Repeat 2–6 for samples 2 and 3. Before each one, pour the cylinder
   out into the sink and dry the sample. Then refill the cylinder to
   40–50 mL by pouring from the beaker of water, and use the wash bottle
   only to bring the level to a line if you want. Both pours use the
   shared `pour` verb, not a new one. (Keeping all three samples in one
   cylinder would go past 100 mL with 15–25 cm³ samples.)
8. Calculations: volume of each sample, density of each, average density,
   identify the metal, percent error.
9. Questions, then Hand in.
Free play: any number of samples, any order, no score.

## 6. Data table
| Sample | Mass (g) | Initial volume (mL) | Final volume (mL) | Volume (cm³) | Density (g/cm³) |
Mass to 0.01 g; volumes to 0.1 mL.

## 7. Mistakes (events) and Salty
| Event | When | Salty |
|---|---|---|
| `no_goggles` | touching water or samples without goggles | reminds; refuses until on |
| `not_tared` | massing with the boat's mass included | "Check the balance: it should read 0.00 with just the boat." |
| `wet_sample` | massing a sample after it's been in water without drying | explains why wet mass is wrong |
| `dropped_sample` | dropping instead of sliding (splash: some water lost, reading can't be trusted) | explains; the trial must be redone |
| `parallax_reading` | recording a cylinder reading from the overview angle, not eye level (lab 1.0.0 only: from 1.1.0, clicking the cylinder always reads at eye level) | "Get down to eye level first." |
| `unreadable_level` | starting a sample (its initial reading) with the water under 30 mL or over 70 mL (from 1.1.0) | "Start each sample with the water between 30 and 70 mL." Accepted, not refused |
| `reading_rejected` | a typed reading outside tolerance | first one free, as in titration |

## 8. Scoring (out of 100, guided)
- **Technique 30:** goggles 5; tare 5; dry before massing 5; slide, don't
  drop 5; fill to a readable level (30–70 mL) 5; one sample at a time 5.
  First correction of each kind free; a repeat loses that check's 5.
  (Rubric 1.1.0, 2026-12-15. Before, the fifth check was eye-level
  readings; attempts started on lab version 1.0.0 are still scored that
  way.)
- **Data 30:** 3 masses + 6 volume readings = 9 readings; 30 split
  (masses 3 each, volumes 3.5 each). First rejected reading free; each
  later rejection −2 from that reading.
- **Results 15:** identification correct 5; accuracy of the average
  density: within 2 % = 5, within 5 % = 3; precision: the three densities
  within 3 % of each other = 5, within 6 % = 3.
- **Calculations and questions 25:** volumes 3 (1 each), densities 6
  (2 each), average 3, percent error 4, each checked against the
  student's own data (Check my answers ×3); sig figs and units 4;
  questions 5 (1.25 each). (Decided 2026-12-13.) Percent error takes 2 or
  3 significant figures; under 1 %, one is enough (rubric 1.2.0, decided
  2026-12-25; attempts started before keep rubric 1.1.0).
- **Percent error is marked against the metal the student named.** A
  wrong identification loses only the identification's 5 points.
  (Decided 2026-12-13.)

## 9. Questions (choose one answer)
1. Why slide the sample in instead of dropping it? (splashing loses water
   and can crack the cylinder)
2. If an air bubble stuck to the sample, would your density be too high or
   too low? (too low: volume reads too big)
3. Is density an intensive or extensive property? (intensive)
4. Would a bigger piece of the same metal have a different density? (no)

## 10. Report / registry
Report: each sample's mass, volume and density; the true metal and its
density; percent error. Laid out like titration's report: the score, each
part with what was lost, then the readings; Back to the lab and Leave lab.
Teacher summary: "Each attempt gets one of five
metals; three samples of different sizes. Scored on technique, readings,
results and calculations."

## 11. Tests
Model (densities, noise bounds), reading tolerances, every mistake event,
scoring bands, identification with each metal, sig figs (g/cm³ vs g/mL
both accepted).

## 12. Building it from the framework (see lab-framework.md §7–16)
**Reuses:** shell, Salty, steps, views, save/resume, report; DataTable,
AnswerBox, ChoiceQuestion; verbs pick-up, pour (the cylinder into the
sink, the beaker into the cylinder), read, put-on-goggles,
dispose; grip set; sims liquid, instrument, random; scoring blocks
techniqueCheck, readingScore, band, percentError, spread,
calculationScore, questionsScore; standard events `no_goggles`,
`not_tared`, `parallax_reading`, `reading_rejected`.
**New shared pieces (first needed here):** equipment `balance` (+ weigh
boat), `graduated-cylinder` (10/50/100 mL), `beaker`, `wash-bottle`,
`sample-dish`;
verbs `tare`, `wait-until-steady`, `slide-in-solid`; the cylinder's
`cylinder-eye-level` view.
**Lab-only code:** `lib/labs/density/definition.ts` and `model.ts` (the
metal table, sample sizes, true volumes with ±0.5 % noise) and events
`wet_sample`, `dropped_sample`.

## 13. Steps as data
| id | Task shown | Done when | Salty (first line) |
|---|---|---|---|
| goggles | Put on your goggles | `goggles_on` | Safety first: goggles on. |
| tare | Tare the balance with the weigh boat | balance reads 0.00 with boat | Put the boat on, then press Tare. |
| mass-n | Mass sample n | `reading_taken` balance accepted | Let the number settle before you write it down. |
| empty | Pour the cylinder out into the sink (samples 2 and 3) | cylinder empty, sample out | Pour it out into the sink. |
| fill | Refill the cylinder to 40–50 mL (samples 2 and 3; sample 1's water is already in) | cylinder 40–50 mL | Pour from the beaker; the wash bottle can bring it to a line. |
| read-initial-n | Read the water level at eye level | `reading_taken` level, eye level | Get down to eye level and read the bottom of the meniscus. |
| slide-n | Tilt and slide sample n in | sample in, no splash | Tilt it and let it slide in gently. |
| read-final-n | Read the new level | `reading_taken` level, eye level | Read it the same way. |
| calc | Calculations | all answers checked or filled | Volume first, then density. |
| questions | Questions | answered | A few quick questions. |
(n = 1, 2, 3; the tracker groups them by sample.)

## 14. Golden runs
- **Perfect:** goggles, tare, three samples each massed dry, slid in,
  read at eye level within tolerance, calculations right first check,
  questions right → 100.
- **Typical:** no goggles once (corrected, free), forgets to tare on
  sample 2 then again on sample 3 (repeat: −5 technique), reads once from
  the overview (corrected, free), one reading rejected twice (−2), percent
  error 3.5 % (accuracy 3/5), one calculation right on the second check
  (full points) → 91.
- **Free play:** two samples of any metal, no score; report shows the
  densities and the true metal.
