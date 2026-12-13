# Types of chemical reactions (lab spec, draft 2026-12-11)

Framework: `lab-framework.md`. 3D, Guided and Free play, ~45 minutes. A
qualitative lab: five stations, one per reaction type, then a mystery
station.

## 1. Story and goals
"Salty's lab notebook got soaked and only the observations survived. Run
each reaction, see what happens, and work out what kind of reaction it is."
Goals: observe evidence of chemical change (gas, color change,
precipitate, light/heat, new solid); test gases (glowing splint, burning
splint, limewater); classify reactions as synthesis, decomposition, single
replacement, double replacement or combustion; write balanced equations.
Standards: HS-PS1-2, HS-PS1-7.

## 2. Stations and variants (one variant per station is chosen per attempt; station order is shuffled)
| Type | Variants (what happens) | Balanced equation |
|---|---|---|
| Synthesis | Burn magnesium ribbon (held in tongs) → blinding white light, white powder | 2Mg + O₂ → 2MgO |
| | Heat copper foil in the flame → turns black | 2Cu + O₂ → 2CuO |
| Decomposition | Hydrogen peroxide + a pinch of MnO₂ (catalyst) → bubbles; a glowing splint relights | 2H₂O₂ → 2H₂O + O₂ |
| | Heat copper(II) carbonate → green turns black; gas turns limewater milky | CuCO₃ → CuO + CO₂ |
| Single replacement | Zinc in hydrochloric acid → bubbles; a burning splint pops | Zn + 2HCl → ZnCl₂ + H₂ |
| | Iron nail in copper(II) sulfate → red-brown coating, blue fades | Fe + CuSO₄ → FeSO₄ + Cu |
| Double replacement | Copper(II) sulfate + sodium hydroxide → light blue precipitate | CuSO₄ + 2NaOH → Cu(OH)₂ + Na₂SO₄ |
| | Silver nitrate + sodium chloride → white precipitate | AgNO₃ + NaCl → AgCl + NaNO₃ |
| Combustion | Bunsen burner (methane): cold beaker fogs (water); limewater turns milky (CO₂) | CH₄ + 2O₂ → CO₂ + 2H₂O |
| | Candle (paraffin, shown as C₂₅H₅₂) with the same tests | C₂₅H₅₂ + 38O₂ → 25CO₂ + 26H₂O |
**Mystery station:** one more variant from the list (a different one from
the station of the same type), unlabeled; the student identifies the type
from their observations.

## 3. Equipment
New: **test tubes, rack, holder**, **droppers and reagent bottles**,
**Bunsen burner**, **crucible tongs**, **splints** (glowing/burning),
**limewater**, **cold beaker**, **evaporating dish**, **waste: sink vs
heavy-metal (silver/copper) container**.

## 4. Guided flow (per station)
1. Read the station card (reactants only).
2. Do the reaction (Salty shows the safe way first time).
3. Test any gas if there is one (Salty: "What could this gas be? Pick a
   test").
4. **Observations:** tick what you saw from chips (bubbles, color change
   from ▢ to ▢, precipitate (color), light, heat, new solid, coating, gas
   test result: relights / pops / limewater milky / no change) plus an
   optional note.
5. **Type:** choose one of the five.
6. **Equation:** write the products and balance it (uses the
   balancing-equations input if built; until then, choose the balanced
   equation from four options with common mistakes: unbalanced, wrong
   product formula, subscripts changed).
7. Dispose of waste correctly.
Free play: any station, any order, mix any reagents on the list (only real
reactions happen; others "no visible change"), no score.

## 5. Mistakes (events) and Salty
`no_goggles`; `hot_by_hand` (holding hot tube/ribbon without holder or
tongs); `tube_aimed_at_person` (heating a tube pointed at Salty/the
student); `splint_in_liquid`; `wrong_gas_test` (not a mistake, just
feedback); `too_much_reagent` (more than the station needs); `wrong_waste`
(silver or copper down the sink); `looked_at_mg` (staring at burning
magnesium: virtual flash and a reminder).

## 6. Scoring (guided, out of 100)
- **Technique 30:** goggles 5; tongs/holder for hot items 5; tube aimed
  safely 5; gas tests done correctly 5; right amounts 5; waste disposal 5.
  Corrections rule as in titration.
- **Observations 25:** 5 stations × 5: the chips ticked match what
  happened (each missed key observation −1, each wrong one −1, min 0).
- **Classification 20:** 5 stations × 3 (15) + mystery station 5.
- **Equations 25:** 5 stations × 5 (right products 2, balanced 3); Check my
  answers ×3 as in titration.
(No Results/Readings areas: nothing is measured.)

## 7. Optional questions (off by default; when the teacher turns them on,
they're worth 5 points taken from Equations, which becomes 20)
1. Which evidence alone proves a new gas, not just boiling? (it formed at
   room temperature / it passed a gas test)
2. In single replacement, why did iron replace copper and not the other
   way? (iron is more reactive: activity series reference sheet)

## 8. Report / registry
Report: each station's reaction, what the student observed vs what
happened, type, equation, and points. Teacher summary: "Five stations, one
of two reactions each (randomized), plus a mystery station; scored on
technique, observations, classification and equations."

## 9. Tests
Each variant's outcomes and gas tests; the chip scoring; equation
checking (balanced, right products; formulas never altered); shuffle by
seed; waste rules; mystery station never repeats the same variant.

## 10. Dependencies
The equation step is best with the balancing-equations input (tabled
design, `docs/balancing-equations-design.md`); the parser/solver (its
part A) could be built just for this lab first.

## 11. Building it from the framework (see lab-framework.md §7–16)
**Reuses:** shell, Salty, steps, views, save/resume, report; verbs
pick-up, pour, drip/squeeze (titration's dropper, with the fixed grip),
dispose, put-on-goggles; grip set incl. `tongs`; sims mix and random;
scoring blocks techniqueCheck, observationMatch, equationScore,
questionsScore; standard events `no_goggles`, `hot_by_hand`,
`aimed_at_person`, `wrong_waste`.
**New shared pieces:** equipment `test-tube` (+ rack, holder),
`dropper-bottle`, `bunsen-burner`, `crucible-tongs`, `splint` (glowing,
burning), `limewater`, `cold-beaker`, `evaporating-dish`, `waste-station`
(sink, heavy-metal container, broken glass); verbs `heat` (with the aimed-at
check), `light`/`extinguish`, `test-gas`; sim `reaction` (a reaction
table: reagents → products and visible effects, reusable by future labs);
notebook `ObservationChips` and `EquationInput`.
**Lab-only code:** `lib/labs/reaction-types/definition.ts` and the
reaction table rows for the ten variants; station shuffle and the mystery
station rule; events `splint_in_liquid`, `too_much_reagent`,
`looked_at_mg`.

## 12. Steps as data (per station; the tracker groups by station)
| id | Task | Done when | Salty |
|---|---|---|---|
| card-s | Read station s | opened | What do you think will happen? |
| react-s | Do the reaction | reaction ran | (station-specific safe-handling line) |
| gas-s | Test the gas (if any) | a gas test done | What could this gas be? Pick a test. |
| observe-s | Record what you saw | ≥1 chip | Tick everything you noticed. |
| type-s | Choose the reaction type | chosen | |
| equation-s | Write and balance the equation | entered (checks ×3) | Products first, then balance. |
| waste-s | Clean up | waste disposed | Where does this go? |
| mystery | The mystery station | type chosen | No card this time: what kind is it? |

## 13. Golden runs
- **Perfect:** all stations, correct chips, types, equations, safe
  handling, right waste → 100.
- **Typical:** heats a tube aimed at Salty once (free) then again (−5),
  misses one observation at two stations (−2), wrong type at one station
  (−3), one equation right on the third check (full points), silver
  waste down the sink once (free) → 90.
- **Free play:** mix any listed reagents; no-reaction pairs show "no
  visible change"; no score.
