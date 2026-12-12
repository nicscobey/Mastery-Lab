# Lab framework: building labs faster (draft 2026-12-11, for review)

Goal: the next labs take a fraction of the titration lab's time. Today the
titration lab is all custom (`lib/labs/titration/`, ~2,500 lines, plus its
3D pieces in `app/ui/labs/3d/`). Before the second lab, pull out what
every lab shares, so a new lab is mostly **a filled-in lab spec + its new
equipment + its chemistry model**.

Labs planned next (specs in this folder): `density-lab.md`,
`gas-laws-lab.md`, `reaction-types-lab.md`. All 3D, like titration.

## 1. What every lab shares (`lib/labs/core/`, `app/ui/labs/shell/`)

| Piece | From titration today | Made general |
|---|---|---|
| Attempt record | `attempt.ts`: header, timestamped event log, trials, answers | Generic header (lab id, version, seed, randomized values), event log, a **data table** (rows/columns per lab), answers |
| Seeded randomness | `random.ts`, `unknown.ts` | `seededRandom(seed)`; each lab declares its randomized values and ranges |
| Guide (Salty) | `guide.ts`: briefing, steps, tasks, lines, interjections, moods, gestures | Same engine; `Target`, `View`, `Highlight` become per-lab string types; the script is data |
| Scoring engine | `scoring.ts` | Areas with points; **corrections rule** (first correction free, repeats cost); technique checks from events; readings with tolerances; results bands; calculations with **Check my answers** (3 checks), units, sig figs (`parseQuantity` with a unit registry: g, mL, cm³, g/mL, kPa, atm, K, °C, mol, M) |
| Report | `report.ts` | Score by area with plain-language reasons; free play's no-points report |
| Saving, resume, progress | `saved.ts`, `progress.ts`, `pending-score.ts`, `lib/labs/signing.ts` | Unchanged API, keyed by lab id; one `lab_attempts` table for all labs (no new tables per lab) |
| Registry | `lib/labs/registry.ts` | Add each lab; status Coming soon → Available |
| 3D shell | `room.tsx`, `bench-props.tsx`, `salty/`, `salty-panel.tsx`, `objective-tracker.tsx`, `monitor.tsx`, `hands.tsx`, `pick.tsx`, `lab-canvas.tsx`, `test-panel.tsx` | The same room, bench, Salty, step tracker, camera views and teacher test panel for every lab |
| Lab notebook (new) | parts of `monitor.tsx`, `lab-report.tsx` | One panel for the data table, a **graph** (new, needed by gas laws, useful later), calculations and questions |

**Phase 0 (do first):** move these out of titration with **no behavior
change**: every titration test still passes and a guided run scores the
same. Then build the density lab on top as the first new user of the core.

## 2. Shared equipment library (`app/ui/labs/3d/equipment/`)

Each piece is built once (model, interactions, how it's read, the mistakes
it can produce) and reused.

| Equipment | Readable value | Mistakes it can log | Used by |
|---|---|---|---|
| Electronic balance (+ weigh boat) | mass to 0.01 g | not tared, sample wet, reading before it settles | density, (hydrate, stoich later) |
| Graduated cylinders (10, 50, 100 mL) | meniscus to 1/10 of the smallest marking | reading not at eye level (parallax), reading the top of the meniscus | density |
| Burette, pipette, flask, ring stand | (exist) | (exist) | titration |
| Thermometer / temperature probe | °C to 0.1 | reading before it's stable | gas laws, (calorimetry later) |
| Gas syringe + pressure sensor | volume to 0.1 mL (or 0.5), pressure to 0.1 kPa | not sealed, beyond range, reading while moving | gas laws |
| Water baths (ice, room, warm, hot) + hot plate | bath temperature | not fully submerged, hot handling without tongs | gas laws |
| Test tubes, rack, holder, droppers, reagent bottles | — | wrong reagent, too much, tube pointed at someone when heating | reaction types |
| Bunsen burner, tongs, splints (glowing/burning), limewater | flame on/off | open flame without goggles, holding hot items by hand | reaction types |
| Waste containers (sink vs heavy-metal waste) | — | wrong disposal | reaction types |

## 3. The shared lab layout (wireframes: design canvas, page "Labs: shared layout")

- **Lab page** (exists): story, what you'll do, Guided / Free play, resume.
- **Bench (3D):** Salty's panel on the left (lines, Next, mood), the step
  tracker on the right ("Step 4 of 9: Read the volume at eye level"),
  camera views as buttons along the bottom (Overview, Balance, Cylinder…),
  and the **Lab notebook** button with a count of rows filled.
- **Lab notebook** (a side panel over the bench, never a new page): tabs
  **Data**, **Graph** (when the lab has one), **Calculations**,
  **Questions**. Readings land in the data table only when the student
  takes them (they type the value they read; the lab checks it against
  the true reading within the equipment's tolerance).
- **Hand in** → the report (score by area, what lost points, the true
  unknown) as in titration.

User flow (every lab):
```
Lab page → Start (Guided/Free) → Goggles/safety step → steps with Salty
   ↘ readings → notebook Data
   ↘ (graph) → notebook Graph
→ Calculations (Check my answers ×3) → Questions → Hand in → Report
```

## 4. The lab spec template (one per lab)

1. Story and learning goals (standards)
2. Chemistry model (what's simulated, equations, realistic noise)
3. Randomized per attempt (ranges)
4. Equipment (from the library; anything new)
5. Guided steps (with Salty's tasks), and what free play allows
6. Data table (columns, units, precision)
7. Mistakes to detect (event names) and Salty's reactions
8. Scoring rubric (areas, points, tolerances), following the corrections rule
9. Calculations and questions (with expected answers from the student's own data)
10. Report contents; teacher summary for the registry
11. Tests to write

## 5. Default rubric shape

Technique 30 · Data (readings) 30 · Results 15 · Calculations and
questions 25 — the titration 2.0.0 shape, adjusted per lab where it doesn't
fit (reaction types replaces Readings/Results with Observations,
Classification and Equations).

## 6. Build order

1. Phase 0: extract the core and shell from titration (no behavior change): the lab definition (§7), the equipment contract (§8) for titration's pieces, verbs and the **grip system** (§9, which also fixes the dropper), the liquid/mix/instrument sims (§10), standard events and common Salty lines (§11), DataTable/AnswerBox/ChoiceQuestion and the scoring blocks (§12), and golden runs for titration (§13). Titration's tests and a guided run's score must be unchanged.
2. Density lab (balance, graduated cylinder, notebook): the simplest, and it
   proves the core.
3. Gas laws (syringe, pressure sensor, baths, thermometer, **graph**).
4. Reaction types (test tubes, burner, splints, waste; qualitative
   observations; equations: uses the balancing-equations question input
   if it's built by then, otherwise choose-the-balanced-equation).


## 7. A lab is data: the lab definition

Every lab exports one typed definition from `lib/labs/<lab>/definition.ts`.
The shell, guide, notebook, scoring engine and report read it; nothing in
the shell knows which lab it is running.

```ts
type LabDefinition = {
  id: string; version: string;                  // "density", "1.0.0"
  registry: LabInfo;                            // the catalog entry (exists today)
  randomize(seed: number): Randomized;          // every random value, from the seed only
  equipment: EquipmentPlacement[];              // which library pieces, where on the bench
  views: CameraView[];                          // named camera views (bottom bar)
  model: LabModel;                              // the lab's own simulation (§10): the only lab-specific logic
  steps: GuidedStep[];                          // ordered; each has a task and a done-check on the snapshot
  script: SaltyScript;                          // briefing, lines per step, interjections (data)
  notebook: { tables: DataTableSpec[]; graphs?: GraphSpec[];
              calculations: CalculationSpec[]; questions: QuestionSpec[];
              observations?: ObservationSpec[] };
  rubric: RubricSpec;                           // areas built from scoring blocks (§12)
  freePlay: FreePlaySpec;                       // what's allowed unscored
  report: ReportSpec;                           // extra rows for the report (true unknown etc.)
};
```

Rules:
- **No lab imports another lab.** Shared code lives in `lib/labs/core/`
  and `app/ui/labs/` only. A second lab needing something the first has
  means moving it to core, never copying it.
- **Everything random comes from `randomize(seed)`**, so a run can be
  replayed exactly (tests, teacher review, resume).
- **The screens never compute points** (as today): only the scoring engine
  reads the attempt record.

## 8. The equipment contract (`app/ui/labs/3d/equipment/`, `lib/labs/core/equipment/`)

Each piece is one folder: `model.tsx` (3D), `logic.ts` (state, actions,
readings, events), `README.md`. Every piece declares:

| Part | What it is | Example (graduated cylinder) |
|---|---|---|
| **Grips** | named hand poses and anchor points, from the shared grip set (§9) | `body` (power grip), `rim` (pinch, for pouring) |
| **Ports** | where things go in or out | `mouth` (in), `pour-lip` (out) |
| **State** | serializable state saved with the attempt | `{ liquidML, contents, solidsVolume }` |
| **Actions** | verbs it supports (§9), each with a precondition and a refusal reason | `pour-in`, `pour-out`, `slide-in-solid`, `read-level` |
| **Readings** | what can be read, its resolution and the accepted tolerance | `level`: 1 mL marks, read to 0.1, ±0.2 mL |
| **Events** | the mistakes and milestones it can emit (standard names, §11) | `parallax_reading`, `dropped_sample` |
| **Views** | camera views it adds | `cylinder-eye-level` |
| **Keyboard** | its action menu for keyboard and screen readers | "Graduated cylinder: Read level · Pour out · Slide sample in" |

## 9. Shared verbs and the grip system (`lib/labs/core/verbs/`, `app/ui/labs/3d/hands/`)

A verb is split in two:

- **Shared (`lib/labs/core/verbs/`): what the action means.** Its
  preconditions and refusal reasons, the state change (e.g. volume moves
  from A to B), timing, the events it logs, Salty's reactions, scoring
  hooks and the keyboard action. Written once; every tool uses it.
- **Per equipment (`app/ui/labs/3d/equipment/<tool>/`): how it moves.**
  Each tool supplies the shape-specific parameters the verb needs: grip
  anchors, its pour lip or tip, a tilt curve (angle over time), flow rate
  by angle, the liquid's shape (for level and meniscus), and the
  animation keyframes. A tool whose motion can't be described by those
  parameters provides its **own animation override** for that verb, still
  calling the shared logic, so how it looks can differ but what it does,
  logs and scores can't.

Example: `pour` is one function for beaker → cylinder, cylinder → sink and
bottle → test tube. The beaker, cylinder and reagent bottle each declare
their own lip point, tilt curve and flow-by-angle; the test tube adds a
"held in holder" grip. The volume bookkeeping, spill check, `spill` event
and Salty's "slow down near the line" are the same for all of them.

Each tool's README lists the verbs it supports and its parameters for
each, so adding a tool never means touching a verb.

| Verb | Parameters | Used by |
|---|---|---|
| `pick-up` / `put-down` | grip name, target slot | all |
| `pour` | from, to, rate, tilt | density, titration, reactions |
| `drip` / `squeeze-dropper` | drops, drop size | titration (indicator), reactions |
| `tare` | balance | density |
| `read` | instrument, at eye level? | all measuring labs |
| `wait-until-steady` | instrument, settle rule | gas laws, density (balance) |
| `heat` | heat source, target, aimed-at check | reactions, gas laws (hot bath) |
| `place-in` / `remove-from` | container/bath, submerged check | gas laws, density |
| `light` / `extinguish` | burner, splint | reactions |
| `test-gas` | glowing / burning splint, limewater | reactions |
| `swirl` / `stir` | vessel | titration, reactions |
| `dispose` | item, sink / waste container / glass | reactions, all cleanup |
| `put-on-goggles` | — | all |

**Grip set** (the dropper fix, made general): `pinch` (dropper, splint,
pipette bulb), `power` (beaker, cylinder, syringe barrel), `tongs`
(crucible tongs, holder), `plunger` (syringe, burette stopcock uses
`twist`). Each grip is a hand pose plus an anchor on the tool; a tool
declares which grips it supports and where. A visual check renders every
tool × grip × camera view (screenshot test), so a bad pose is caught in
tests, not by a teacher.

## 10. Shared simulations (`lib/labs/core/sim/`)

Pure functions with unit tests, no 3D:

| Sim | What it does | Used by |
|---|---|---|
| `liquid` | volume ↔ level for a container's shape; meniscus height | titration, density, reactions |
| `mix` | color and concentration of mixed solutions | titration (indicator), reactions |
| `thermal` | exponential approach to a surrounding temperature (time constant) | gas laws, future calorimetry |
| `gas` | PV = nRT with a dead volume and sensor noise | gas laws |
| `reaction` | reagents → products and visible effects (bubbles, precipitate color, color change, light, heat) from a reaction table | reactions, future labs |
| `instrument` | resolution, settling, noise, and "is this typed reading acceptable?" | all measuring labs |
| `random` | seeded random (exists) | all |

A lab's own `model` only combines these with its numbers (the density
table, the bath temperatures, the reaction list).

## 11. Standard events (`lib/labs/core/events.ts`)

One list of event names and payloads shared by all labs, so scoring
blocks and Salty's common lines work everywhere:
`goggles_on`, `no_goggles`, `action_refused` (reason), `reading_taken`
(instrument, value, accepted), `reading_rejected` (reason),
`parallax_reading`, `reading_unsettled`, `not_tared`, `hot_by_hand`,
`aimed_at_person`, `wrong_waste`, `spill`, `step_done`, `trial_started`,
`trial_restarted`, `answer_checked`, `handed_in`. Labs add their own
(`dropped_sample`, `not_equilibrated`, `not_submerged`…) in the same
format, registered next to the definition.

**Common Salty lines** (goggles, eye level, wait until it settles, use
tongs, aim it away, wrong waste) live once in `lib/labs/core/salty-lines.ts`
and are reused; a lab only writes its own story and specific lines.

## 12. Notebook widgets and scoring blocks

Notebook widgets (`app/ui/labs/notebook/`), all configured by the
definition:
- `DataTable` (columns with units and precision; rows fill from
  `reading_taken`; computed columns like 1/V or V/T),
- `Graph` (scatter, axis choice, best-fit line with equation and R²,
  extend-to-intercept),
- `AnswerBox` (units, sig figs, Check my answers ×3),
- `ChoiceQuestion`, `ObservationChips` (reactions),
- `EquationInput` (reactions; the balancing-equations input when built).

Scoring blocks (`lib/labs/core/scoring/`), each a pure function returning
points and plain-language reasons:
`techniqueCheck(eventKind, points)` (with the corrections rule),
`readingScore(readings, perReading, firstFree, penalty)`,
`band(value, [[limit, points]…])`, `percentError`, `spread` (precision),
`calculationScore(spec, studentData)` (own-data marking, checks),
`observationMatch`, `equationScore`, `questionsScore`.
A lab's rubric is a list of these with its numbers.

## 13. Testing every lab the same way

- **Golden runs** (`lib/labs/<lab>/test/golden/`): a scripted list of
  actions replayed through the model and the attempt record, ending in an
  expected score. Each lab has at least: a perfect run (100), a typical
  run with listed mistakes (expected score and reasons), and a free-play
  run (no score). The same runner works for every lab.
- **Sim and scoring blocks:** unit tests in core.
- **Equipment:** each piece's actions, refusals and readings; the grip
  screenshot check (§9).
- **Browser:** one guided run per lab end to end, plus resume after reload.

## 14. 3D assets and performance

- glTF/GLB, real-world scale (1 unit = 1 m), origin at the base, named
  grip anchors as empty nodes; CC0 or self-made, credited in `CREDITS.md`.
- Shared materials (glass, metal, liquid, wood) in one module; models
  loaded per lab only (lazy); a performance budget per lab so it runs on
  a mid-range Chromebook (students' devices are a real mix): draw calls,
  triangles, texture size, target 30+ fps at 1280×800.

## 15. A lab is done when

1. Its definition passes the type checks and no lab-specific code lives
   outside `lib/labs/<lab>/` and `app/ui/labs/3d/equipment/<new pieces>`.
2. Golden runs pass; every rubric line has a test.
3. Every action works by keyboard; the grip check passes in every view.
4. It meets the performance budget on the slow-device profile.
5. The teacher test panel can jump to every step.
6. The registry entry is complete (teacher summary, standards, steps).
7. The teacher (you) has done a full guided run by hand.

## 16. Reuse map (✓ shared, ★ new shared piece first needed here, • lab-only)

| | Titration | Density | Gas laws | Reactions |
|---|---|---|---|---|
| Shell, Salty, steps, views, save/resume, report | ✓ | ✓ | ✓ | ✓ |
| Notebook: DataTable / AnswerBox / ChoiceQuestion | ★ | ✓ | ✓ | ✓ |
| Notebook: Graph | | | ★ | |
| Notebook: ObservationChips / EquationInput | | | | ★ |
| Grip system | ★ (fixes dropper) | ✓ | ✓ | ✓ |
| Verbs: pick-up, pour, read, goggles, dispose | ★ | ✓ | ✓ | ✓ |
| Verbs: drip/squeeze | ★ | | | ✓ |
| Verbs: tare, wait-until-steady | | ★ | ✓ | |
| Verbs: heat, place-in, light, test-gas | | | ★ (place-in) | ★ |
| Sims: liquid, mix, instrument | ★ | ✓ | ✓ | ✓ |
| Sims: thermal, gas | | | ★ | |
| Sim: reaction table | | | | ★ |
| Equipment: burette, pipette, flask, ring stand | ★ | | | |
| Equipment: balance, graduated cylinder, wash bottle | | ★ | | ✓ (cylinder) |
| Equipment: syringe + sensor, baths, thermometer, tongs | | | ★ | ✓ (tongs) |
| Equipment: test tubes, rack, holder, droppers, burner, splints, limewater, waste | | | | ★ |
| Lab model (numbers + rules) | • | • | • | • |

So after phase 0, each new lab's **lab-only** code is its definition
file and its model; everything else is either reused or added to the
shared library the first time it's needed.
