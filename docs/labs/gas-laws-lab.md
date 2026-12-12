# Gas laws: Boyle's and Charles's (lab spec, draft 2026-12-11)

Framework: `lab-framework.md`. 3D, Guided and Free play. Two parts in one
lab (Part A Boyle's, Part B Charles's), ~40 minutes; the teacher can assign
both or one (a lab option, like Score/Completion).

## 1. Story and goals
"Salty's balloon shrank in the cold car and popped in the hot one. Find
out exactly how a gas's pressure, volume and temperature are related."
Goals: collect data while holding one variable constant; graph it; find
the relationship (P ∝ 1/V; V ∝ T in kelvins); estimate absolute zero.
Standards: HS-PS3-2 (energy as particle motion), AP Chemistry 3.4 (ideal gas law).

## 2. Model
Ideal gas, PV = nRT, with n fixed per attempt.
- **Part A (Boyle's), T constant at room temperature (20–24 °C,
  randomized).** A sealed 60 mL syringe on a pressure sensor. The student
  sets the plunger to volumes they choose (at least 5, between 20 and
  60 mL). Pressure = nRT/V (kPa), plus sensor noise ±0.3 kPa, shown to
  0.1 kPa. The syringe's tip adds a small dead volume (randomized
  0.5–1.5 mL), so P × V isn't perfectly constant unless the student
  notices it: an extension question, not scored.
- **Part B (Charles's), P constant at room pressure.** A syringe whose
  plunger moves freely, held in baths: ice water (~0 °C), cold tap
  (~10 °C), room (~22 °C), warm (~45 °C), hot (~75 °C) — each bath's true
  temperature randomized ±2 °C. The gas reaches the bath's temperature
  with a time constant of ~20 s (the thermometer and the plunger both
  drift there). Volume = nRT/P, read to 0.5 mL.
- Absolute zero from the student's own V–T line (x-intercept); true value
  −273.15 °C.

## 3. Randomized per attempt
n (so starting volume and pressures differ), room temperature, bath
temperatures, dead volume, sensor noise seed.

## 4. Equipment
New: **gas syringe with pressure sensor**, **water baths** on a hot plate
and an ice tub, **thermometer**, **tongs**; the notebook's **graph**.

## 5. Guided steps
Part A: goggles → check the seal (push the plunger in and let go: it
springs back) → set a volume, wait for the reading to settle, record P and
V → at least 5 volumes → graph P vs V, then P vs 1/V → calculate P×V for
each → conclusion.
Part B: put the syringe in a bath, fully under water → wait until the
thermometer is steady (Salty points at it) → record T and V → all 5 baths
→ graph V vs T (°C) → extend the line to V = 0 → absolute zero estimate →
convert to kelvins and check V/T.
Free play: any volumes, temperatures, one part or both, no score.

## 6. Data tables
A: | Volume (mL) | Pressure (kPa) | 1/V (mL⁻¹) | P×V (kPa·mL) |
B: | Bath | Temperature (°C) | Volume (mL) | Temperature (K) | V/T (mL/K) |

## 7. Mistakes (events) and Salty
`seal_not_checked` (Part A, recorded before checking); `reading_unsettled`
(recorded while the value is still changing); `not_submerged` (Part B,
syringe partly out of the bath); `not_equilibrated` (recorded before the
thermometer is steady, more than 1 °C from the bath); `hot_bath_no_tongs`;
`volume_out_of_range` (forcing the plunger past 60 mL or under 15 mL);
`reading_rejected` (outside the instrument's tolerance; first free).

## 8. Scoring (guided, out of 100; if only one part is assigned, the
parts' points scale to 100)
- **Technique 30:** goggles 5; seal checked 5; wait for steady readings
  (A) 5; fully submerged 5; wait for equilibrium (B) 5; tongs for the hot
  bath 5.
- **Data 30:** A: 5+ (P, V) pairs; B: 5 (T, V) pairs; within tolerance;
  first rejection free, then −2 each.
- **Results 15:** A: P×V values within 5 % of each other = 5, 10 % = 3;
  B: absolute zero estimate within 15 °C of −273 = 5, within 30 °C = 3;
  graphs have the right shape (P vs 1/V straight through the origin, V vs T
  straight) = 5.
- **Calculations and questions 25:** 1/V and P×V (A), kelvins and V/T (B),
  slope or intercept, absolute zero, a prediction ("What volume at 300 kPa?"
  from their own k); Check my answers ×3; units/sig figs; questions.

## 9. Questions
1. When volume is halved at constant temperature, pressure… (doubles)
2. Why must temperatures be in kelvins for V/T to stay constant? (kelvin
   starts at absolute zero)
3. Why wait for the thermometer to be steady? (the gas hasn't reached the
   bath's temperature yet)
4. What do particles do differently in the hot bath? (move faster, hit the
   walls harder and more often)

## 10. Graph (shared notebook component, new)
Scatter of the student's points; choose axes from the data columns; a
best-fit line with its equation and R²; drag to extend the line (for the
intercept); keyboard-accessible; values in a table too (screen readers).

## 11. Tests
Model (PV = nRT, dead volume, equilibration time), tolerances, every
event, the graph fit and intercept math, scoring bands, one-part scaling.

## 12. Building it from the framework (see lab-framework.md §7–16)
**Reuses:** everything in the density lab's reuse list, plus `tongs` (if
built for reactions first) and the `wait-until-steady` verb.
**New shared pieces:** equipment `gas-syringe` (sealed and free-plunger
modes), `pressure-sensor` readout, `water-bath` (ice, cold, room, warm,
hot), `hot-plate`, `thermometer`; verb `place-in`/`remove-from` with a
submerged check; sims `thermal` and `gas`; the notebook `Graph` (axis
choice, best fit, R², extend to intercept).
**Lab-only code:** `lib/labs/gas-laws/definition.ts` and `model.ts`
(n, room temperature, bath temperatures, dead volume) and events
`seal_not_checked`, `not_submerged`, `not_equilibrated`,
`volume_out_of_range`. A lab option "Parts: A, B, or both" in the
definition, read by the assign form.

## 13. Steps as data
| id | Task | Done when | Salty |
|---|---|---|---|
| goggles | Goggles on | `goggles_on` | Goggles on: there's hot water later. |
| seal | Check the seal | plunger pushed and released, springs back | Push it in and let go. Does it spring back? |
| set-v-n | Set the volume to about N mL | plunger within ±1 mL | Any volume from 20 to 60 mL. |
| read-p-n | Read the pressure once it's steady | `reading_taken` sensor, steady | Wait for it to stop changing. |
| graph-a | Graph P vs V, then P vs 1/V | both graphs made | Which one is a straight line? |
| bath-n | Put the syringe in bath n | `place-in`, submerged | All the way under. |
| read-t-v-n | Read T and V when the thermometer is steady | both readings, equilibrated | Watch the thermometer settle first. |
| graph-b | Graph V vs T and extend the line to V = 0 | intercept read | Where does the line hit zero volume? |
| calc, questions | as in the framework | | |

## 14. Golden runs
- **Perfect (both parts):** → 100.
- **Typical:** skips the seal check (−0, first), reads P twice while
  unsettled (repeat: −5), records one bath before equilibrium (first:
  free), absolute zero −291 °C (within 30: 3/5), one wrong question →
  about 92 (technique 25, data 30, results 13, calculations and questions about 24; exact numbers in the test).
- **Part A only:** scores scale to 100.
- **Free play:** any volumes and baths, no score.
