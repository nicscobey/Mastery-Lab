# Stoichiometry: percent yield of salt (lab spec, draft 2026-12-21)

Framework: `lab-framework.md`. Screen and controls: `unified-lab-ux.md`
(same room, same shell, same controls as titration). 3D, Guided and Free
play, about 40 minutes. Written before any code, as Nic asked; every choice
I made without Nic is in **Decisions for Nic** at the end, with the
alternatives.

## 1. Story and goals

Salty: "The school store sells 'stomach-ache tablets' that are mostly
baking soda. If we react a weighed amount with acid, the balanced equation
says exactly how much salt we should get. Let's see how close we can get,
and find out where the rest went."

The student weighs a carbonate, reacts it with hydrochloric acid until it
stops fizzing, boils off the water, weighs the salt left behind (heating
again until the mass stops changing), then predicts the salt's mass from
the balanced equation and works out the percent yield.

**Learning goals**

- Use a balanced equation's mole ratio to predict a product's mass
  (grams → moles → mole ratio → moles → grams).
- Tell theoretical yield from actual yield, and work out percent yield.
- Recognise the limiting reactant (the carbonate) and why the acid is put
  in excess ("until the fizzing stops").
- Heating to constant mass as a technique, and how specific mistakes push
  the yield up or down (spattering → low; still wet → high).

Standards: HS-PS1-7 (conservation of mass and mole ratios), with
HS-PS1-2 for the reaction.

**Briefing** (the lab briefing standard: goal, why, key ideas, plan):

- *Goal:* predict and measure how much salt a weighed amount of carbonate
  makes.
- *Why it matters:* every factory, pharmacy and kitchen scales recipes by
  mole ratios; percent yield is how chemists judge a process.
- *Key ideas:* mole ratio, limiting reactant, theoretical yield, actual
  yield, percent yield, constant mass.
- *Plan:* weigh the dish, weigh in the carbonate, add acid until the
  fizzing stops, heat until dry, cool and weigh, heat and weigh again,
  then calculate.

## 2. Chemistry model

Two variants, one chosen per attempt (seeded), so neighbours can't copy
numbers and the mole ratio isn't always 1:1:

| Variant | Equation | Ratio carbonate : NaCl |
|---|---|---|
| A: sodium hydrogen carbonate | NaHCO₃ + HCl → NaCl + H₂O + CO₂ | 1 : 1 |
| B: sodium carbonate | Na₂CO₃ + 2HCl → 2NaCl + H₂O + CO₂ | 1 : 2 |

Molar masses (the reference sheet's values): NaHCO₃ 84.01, Na₂CO₃ 105.99,
NaCl 58.44 g/mol.

**What's simulated**

- *The carbonate:* the student scoops about 1.5–2.5 g (they decide when to
  stop; the balance shows the true mass to 0.01 g, with the normal
  settle wobble from the density lab's balance).
- *Adding acid:* 3 M HCl from a dropper bottle. Each squeeze is about
  0.5 mL. Fizzing strength follows the carbonate left. The reaction is
  done when the acid added reaches the needed amount; the fizzing then
  stops on the next drop. A little extra acid is right (it boils off as
  HCl and water); a lot extra spatters more when heated.
- *Heating:* a hot plate with Low / Medium / High. Water leaves at a rate
  set by the setting. On High with liquid still in the dish, salt spatters
  out (a small, random loss of 1–6 % per spatter burst, shown as specks on
  the hot plate and a crackle). On Low or Medium it's slow but safe.
  Medium is the right choice; Salty says so at that step.
- *Dryness:* the dish holds a hidden "water left" value. The first
  heating, stopped when the dish looks dry, leaves 0–3 % water by mass
  (looks dry, isn't). Weighing while hot reads 0.02–0.05 g low (rising air;
  this is the real effect and a known mistake). Heating again and
  reweighing removes the rest: two cool readings within 0.02 g = constant
  mass.
- *Actual yield* = salt left − losses (spatter) + water left. A careful
  run gets 96–99 %, because of small real losses (some salt sticks to the
  dropper and the dish's rim: 1–4 %, seeded).

## 3. Randomized per attempt

Variant (A or B); the store tablet's purity is not used in version 1 (the
carbonate is pure; see Decisions); the careful-run loss (1–4 %); the
first-heating water left (0–3 %); the balance's settle wobble. The
student chooses the amount of carbonate (1.5–2.5 g, refused outside 1.0–3.0
g with a reason: too little is hard to weigh well, too much takes too long
to dry).

## 4. Equipment

**From the library (exists):** electronic balance (density), goggles,
the bench, Salty, the computer, hands. **New shared pieces:**

| Piece | Readable value | Mistakes it can log | Reused later by |
|---|---|---|---|
| Evaporating dish (porcelain) | — | touched while hot | reaction types, hydrate |
| Scoop (spatula) + reagent jar | — | carbonate spilled on the balance | hydrate, any solid |
| Dropper bottle (3 M HCl) | drops added (the student sees bubbles, not a number) | acid without goggles | reaction types |
| Hot plate (Low / Medium / High) | setting | High with liquid in the dish | gas laws (water baths), hydrate |
| Crucible tongs | — | hot dish by hand | reaction types, hydrate |
| Heat-proof mat (cooling) | dish temperature as "Hot / Warm / Cool to the touch" | weighed while hot | hydrate |

The dish's look changes with the state: white powder → fizzing liquid →
clear liquid → crusty white salt → (if spattered) specks around it.

## 5. Guided steps (Salty's tasks)

| # | Task | Done when | Click budget |
|---|---|---|---|
| 1 | Put on goggles | goggles on | 1 |
| 2 | Weigh the empty dish (tare first? No: record the dish's own mass) | dish mass recorded | 3 (dish to balance, read, Enter) |
| 3 | Scoop carbonate into the dish on the balance, 1.5–2.5 g | dish + carbonate recorded | 2–4 scoops + read + Enter |
| 4 | Move the dish to the hot plate (off). Add acid until the fizzing stops | fizzing stopped | 1 move + one squeeze per click (about 8–20) |
| 5 | Heat on Medium until the dish looks dry | looks dry, hot plate off | 2 (Medium, Off) |
| 6 | Tongs: dish to the mat, wait until cool | "Cool to the touch" | 2 |
| 7 | Weigh: dish + salt (first heating) | recorded | 3 |
| 8 | Heat again (2 minutes, fast-forwarded), cool, weigh | recorded | 5 |
| 9 | Constant mass? If the two masses differ by more than 0.02 g, heat and weigh once more | within 0.02 g | 0–5 |
| 10 | Calculations (notebook) | checked | — |
| 11 | Questions, Hand in | handed in | — |

The squeezes in step 4 are the one place over the 3–4 click budget. They're
the technique being learned (add slowly, watch for the end), like the
burette's stopcock. Holding the dropper squeezes steadily (one press and
hold) so it isn't 20 separate clicks; a click is one squeeze.

**Waiting:** heating and cooling run at 10× speed with a visible timer
("2:00 heating, as in a real lab") so the lab stays near 40 minutes.

**Free play:** any order; the student may skip the acid's end, heat on
High, weigh hot, stop after one weighing, and see what each does to the
yield. No score; the report shows the yield and which choices moved it.

## 6. Data table (notebook › Data)

| Row | Value | Units | Precision |
|---|---|---|---|
| Mass of empty dish | read | g | 0.01 |
| Mass of dish + carbonate | read | g | 0.01 |
| Mass of carbonate | calculated | g | 0.01 |
| Mass of dish + salt, heating 1 | read | g | 0.01 |
| Mass of dish + salt, heating 2 | read | g | 0.01 |
| (heating 3, only if needed) | read | g | 0.01 |
| Mass of salt (actual yield) | calculated | g | 0.01 |

Readings are taken beside the balance in the reading box (the unified
design: record where you read).

## 7. Mistakes (events) and Salty

| Event | When | Salty (short) | Effect |
|---|---|---|---|
| `no_goggles` | acid or heat before goggles | "Goggles first: acid splashes." | refused in guided |
| `acid_stopped_early` | heating while carbonate is left | "Still fizzing a little? Some carbonate hasn't reacted yet." | low yield (unreacted carbonate weighs differently) |
| `heated_on_high` | High with liquid in the dish | "Hear that crackle? Salt is jumping out. Medium is safer." | spatter loss |
| `hot_by_hand` | dish moved without tongs while hot | "Tongs! That dish is over 100 °C." | refused, technique point |
| `weighed_hot` | dish weighed while Hot or Warm | "Warm air rises and lifts the dish a little. Let it cool." | low reading |
| `one_weighing` | calculations started with one dry weighing | "Is it really dry? Heat it again and see if the mass changes." | possibly high yield |
| `too_much_acid` | over twice the needed acid | (only in the report) | more spatter risk |

## 8. Scoring (guided, out of 100)

- **Technique 30:** goggles 5; acid until the fizzing stopped (not far
  past it) 5; heated on Medium (no spatter) 5; tongs for the hot dish 5;
  weighed only when cool 5; heated to constant mass 5. The corrections
  rule as in titration (the first correction is free).
- **Readings 15:** each recorded mass within the balance's tolerance of
  the true reading (0.01 g plus the settle wobble), 3 points each for 5.
- **Result 20:** percent yield 95–101 % full marks; 90–95 % or 101–104 %
  half; else 0. (A result over 100 % means water was left.)
- **Calculations 25:** moles of carbonate 5; mole ratio used 5; moles of
  NaCl 5; theoretical yield 5; percent yield 5. Each checked against the
  student's own numbers (so a weighing mistake isn't counted twice),
  units and sig figs as in titration, **Check my answers** three times.
- **Questions 10** (two, 5 each, below).

## 9. Calculations and questions

**Calculations** (each from the student's own data):

1. Moles of carbonate = mass ÷ molar mass.
2. Mole ratio from the balanced equation (they pick it from the equation:
   1 : 1 or 1 : 2).
3. Moles of NaCl expected.
4. Theoretical yield of NaCl (g).
5. Percent yield = actual ÷ theoretical × 100.

**Questions** (on by default; the teacher can turn them off, and then
Calculations is out of 35):

1. Which reactant was limiting, and how did you know? (the carbonate: the
   acid was added until nothing more happened, so acid was left over)
2. Your yield was __ %. Name one thing in your run that would make it
   lower or higher, and which way. (any true cause from their own events;
   a run with none gets "salt left on the dropper or the rim")

## 10. Report

Score by area with plain reasons (as titration), the variant's equation,
the true salt mass (what a perfect run would leave), the student's yield
and the events that moved it ("Heating on High lost about 0.06 g").
Teacher summary: "One of two carbonates (1:1 or 1:2 ratio); scored on
technique, readings, yield, calculations and two questions."

## 11. Building it from the framework

**Reuses:** the shell (room, Salty, camera, notebook, reading box, Menu,
save/resume, Hand in, teacher test panel), the balance from density, the
scoring blocks (techniqueCheck, readingTolerance, calcChecks with
`parseQuantity`, questionsScore), the corrections rule, seeded random.

**New shared pieces** (built for reuse by the reaction types and hydrate
labs): `evaporating-dish`, `scoop` + `reagent-jar`, `dropper-bottle`,
`hot-plate`, `crucible-tongs`, `cooling-mat`; verbs `scoop`, `squeeze`
(press-and-hold), `heat` (setting), `move-with-tongs`; sim `evaporate`
(water left, rate, spatter) and `heat-state` (Hot / Warm / Cool).

**Lab-only code:** `lib/labs/stoichiometry/` (definition, model, script,
scoring), `app/ui/labs/stoichiometry/` (the bench layout and the dish's
looks), registry entry (Coming soon until Nic's hand test).

## 12. Build order

1. Model + scoring + script as pure code with unit tests (the model's
   yields for careful and careless runs; scoring tables; calculations from
   the student's numbers; both variants).
2. The new equipment pieces in the shared library, each with a small test
   scene.
3. The lab on the shell: steps, reading box rows, notebook, report.
4. The shared lab browser test (start card, look-around, Salty, one click
   acts, a wrong move gives a reason, Back to bench, save and resume, Hand
   in asks first, keyboard, phone width, Leave lab), plus screenshots next
   to titration's.
5. Speed check (load, longest freeze, frame rate) against 30 fps.

It stays **Coming soon** to students until Nic has hand-tested it.

## Decisions for Nic

1. **The reaction:** carbonate + HCl → NaCl, chosen because it's the
   classic high-school percent-yield lab, safe, uses the balance we
   already have, and teaches constant mass. *Alternatives:* copper from
   copper(II) chloride and aluminum foil (prettier, but filtering adds a
   whole new technique); magnesium + HCl collecting hydrogen (overlaps the
   gas laws lab).
2. **Two variants with different mole ratios (1:1 and 1:2)** so the ratio
   step is real thinking and answers can't be shared. *Alternative:* only
   NaHCO₃ (simpler, but the ratio is always 1).
3. **Pure carbonate, no "tablet purity" unknown** in version 1. A purity
   unknown (finding the % baking soda in a tablet) is a natural "part 2"
   later. *Alternative:* add it now, at the cost of a harder story.
4. **Heating and cooling run at 10×** with a timer that says the real time.
   *Alternative:* real time (too slow for one period).
5. **Questions on by default**, unlike reaction types, because the
   limiting-reactant question is the heart of the lab.
6. **Squeezes are over the click budget** on purpose (adding slowly is
   the skill), softened by press-and-hold.

## The playable version (Dec 25, 2026)

Built on the pure core above, in the shared room. It follows Nic's Unit 7
notes (mole tables, limiting reactants, percent yield) and the rules from
Nic's lessons: show it, do it together, then alone; help tells and names the
actual mistake; arrows run from each number to where it's used next. It's
Coming soon in the lab list, for a teacher's Preview only.

| Part | At the bench | On the card |
|---|---|---|
| 1 Weigh | goggles, empty dish, 1.5 to 2.5 g of powder | mass of the powder |
| 2 Predict | | worked example (5.60 g N₂ to 6.81 g NH₃) in a Before, Change, After table, one step at a time, each followed by the same step with the student's own numbers: the theoretical yield; then why the two masses differ |
| 3 React | add acid until the fizzing stops, then two squeezes more | a live mole table; what would more of each one do? |
| 4 Limiting reactant | | worked example (0.200 mol N₂, 0.450 mol H₂); then the student's own, and the HCl left over |
| 5 Dry | heat, cool, weigh, and again until two weighings agree | |
| 6 Percent yield | | actual yield, worked example, percent yield; what damp or spattered salt does to it |
| 7 On your own | | three problems with new reactions, eight answers, one check each; after a miss, another one like it, and the better one counts |

- The powder is NaHCO₃ (1 : 1) or Na₂CO₃ (1 : 2), by seed. The three
  problems at the end also vary by seed.
- **Different from the design above:** the prediction comes before the
  reaction, not after the last weighing. The score is the eight answers in
  part 7, not the rubric out of 100 (`scoring.ts` is unused here). No
  technique points.
- Heating and cooling run at 10 times real speed, and the screen says so.
- The dish is glazed blue inside, so white powder and salt show up.
- Files: `lib/labs/stoichiometry/{chem,lesson,run,lab-guide}.ts` and
  `app/ui/labs/stoichiometry/`. No shared lab file changed.
- Before it goes in the app: Nic's changes, saving to the server, points,
  the lab list, teacher results.
