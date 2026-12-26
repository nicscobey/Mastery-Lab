# Lab framework: building labs faster (draft 2026-12-12, revised after comparing with the titration code)

Goal: the next labs take a fraction of the titration lab's time. Today the
titration lab is all custom (`lib/labs/titration/`, ~2,500 lines, plus its
3D pieces in `app/ui/labs/shell/` (shared) and `app/ui/labs/titration/`). Before the second lab, pull out what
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

## 2. Shared equipment library (`app/ui/labs/equipment/`)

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

1. Phase 0: extract the core and shell from titration, with **no behavior
   change** (titration's tests and a guided run's score must be unchanged).
   About 2–3 batches, in this order:
   - **0a. The lab model.** Move what each action does out of
     `titration-lab.tsx` into a pure model (§7): `apply(state, action)` and
     `tick(state, controls, dt)`. Scoring blocks out of `scoring.ts` (§12),
     event aliases (§11), and the golden-run runner with titration's golden
     runs (§13). This is the biggest single job.
   - **0b. Equipment, grips, verbs and controls.** One model per tool,
     drawn both in the hand and at rest (§8); grip families with per-tool
     fitted grips, moving the dropper fix in (§9); the shared verbs titration
     uses, including `fill-to-mark`/`deliver` for the pipette; controls for
     the stopcock and swirling (§9a); the measured hand-fit test for every
     tool and grip.
   - **0c. Sims and notebook widgets.** `liquid`, `mix`, `instrument`
     (§10); DataTable, AnswerBox and ChoiceQuestion built so they can show
     inside the in-room computer screen, where titration keeps them (§12).
     Then a full guided run checked against the same score.
2. Density lab (balance, graduated cylinder, notebook): the simplest, and it
   proves the core. About 1.5–2 batches: besides its own equipment, it
   brings the first **notebook side panel** and the `tare` and
   `wait-until-steady` verbs into core.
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
  model: LabModel;                              // pure: see below. The only lab-specific logic
  steps: Step[];                                // the shared guide's (core/guide.ts): each has a task and a done-check
  script: SaltyScript;                          // briefing, lines per step, interjections (data)
  notebook: { tables: DataTableSpec[]; graphs?: GraphSpec[];
              calculations: CalculationSpec[]; questions: QuestionSpec[];
              observations?: ObservationSpec[] };
  rubric: RubricSpec;                           // areas built from scoring blocks (§12)
  freePlay: FreePlaySpec;                       // what's allowed unscored
  report: ReportSpec;                           // extra rows for the report (true unknown etc.)
};
```

The model is pure (no React, no timers, no 3D):

```ts
type LabModel = {
  initial(r: Randomized): LabState;
  // A discrete action (a verb). Either it happens, or it is refused with a reason.
  apply(s: LabState, a: LabAction): { state: LabState; events: LabEvent[] }
                                   | { refused: RefusalReason };
  // Continuous things (§9a): flow through an open stopcock, a bath warming a gas.
  tick(s: LabState, controls: ControlValues, dtSeconds: number): { state: LabState; events: LabEvent[] };
};
```

The 3D page only animates: it asks `apply` first (so a refusal can be
shown before any motion), plays the tool's motion, and commits the new
state at the motion's **commit mark** (§9). Golden runs (§13) call the
same `apply`/`tick` with no 3D at all.

Rules:
- **No lab imports another lab.** Shared code lives in `lib/labs/core/`
  and `app/ui/labs/` only. A second lab needing something the first has
  means moving it to core, never copying it.
- **Everything random comes from `randomize(seed)`**, so a run can be
  replayed exactly (tests, teacher review, resume).
- **The screens never compute points** (as today): only the scoring engine
  reads the attempt record.

## 8. The equipment contract (`app/ui/labs/equipment/`, `lib/labs/core/equipment/`)

Each piece is one folder: `model.tsx` (3D), `logic.ts` (state, actions,
readings, events), `README.md`. Every piece declares:

| Part | What it is | Example (graduated cylinder) |
|---|---|---|
| **Model** | one 3D model, drawn both at rest on the bench and carried in a hand (never two copies) | `model.tsx` |
| **Grips** | its own fitted versions of shared grip families (§9): pose, anchor, hand direction, squeeze curve | `cylinder.power` (body), `cylinder.pinch` (rim, for pouring) |
| **Ports** | where things go in or out, as points other tools aim at | `mouth` (in), `pour-lip` (out); a flask's `mouth` is where the dropper leans in |
| **Controls** | continuous values the student sets (§9a), if any | the burette's stopcock (0–1) |
| **State** | serializable state saved with the attempt | `{ liquidML, contents, solidsVolume }` |
| **Actions** | verbs it supports (§9), each with a precondition and a refusal reason | `pour-in`, `pour-out`, `slide-in-solid`, `read-level` |
| **Readings** | what can be read, its resolution and the accepted tolerance | `level`: 1 mL marks, read to 0.1, ±0.2 mL |
| **Events** | the mistakes and milestones it can emit (standard names, §11) | `parallax_reading`, `dropped_sample` |
| **Views** | camera views it adds, and the camera shots its motions use | `cylinder-eye-level`; a "pour" shot |
| **Keyboard** | its action menu for keyboard and screen readers | "Graduated cylinder: Read level · Pour out · Slide sample in" |

## 9. Shared verbs and the grip system (`lib/labs/core/verbs/`, `app/ui/labs/shell/hands/`)

A verb is split in two:

- **Shared (`lib/labs/core/verbs/`): what the action means.** Its
  preconditions and refusal reasons, the state change (e.g. volume moves
  from A to B), the events it logs, Salty's reactions, scoring hooks and
  the keyboard action. Written once; every tool uses it. It does **not**
  own timing: it changes the state at the motion's commit mark.
- **Per equipment (`app/ui/labs/equipment/<tool>/`): how it moves.**
  Each tool supplies the shape-specific parameters the verb needs: grip
  anchors, its pour lip or tip, a tilt curve (angle over time), flow rate
  by angle, the liquid's shape (for level and meniscus), the animation
  keyframes, the **commit mark** (the moment the change happens, e.g. when
  the tip is over the flask), and the **camera shots** for the action
  (today's `ACTION_SHOTS`). Positions over another tool come from that
  tool's declared ports, never from fixed numbers. A tool whose motion can't be described by those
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
| `fill-to-mark` / `deliver` | pipette, mark, source / target; "filled to the mark?" is a technique check | titration |
| `tare` | balance | density |
| `read` | instrument, at eye level? | all measuring labs |
| `wait-until-steady` | instrument, settle rule | gas laws, density (balance) |
| `heat` | heat source, target, aimed-at check | reactions, gas laws (hot bath) |
| `place-in` / `remove-from` | container/bath, submerged check | gas laws, density |
| `light` / `extinguish` | burner, splint | reactions |
| `test-gas` | glowing / burning splint, limewater | reactions |
| `stir` | vessel, rod | reactions |
| `dispose` | item, sink / waste container / glass | reactions, all cleanup |
| `put-on-goggles` | — | all |

**Hands.** Every action names the hand it uses. Both hands can be busy at
once: in titration the left hand holds the stopcock (a control, §9a) while
the right swirls or reaches.

**Grips** (the dropper fix, made general). Grips are **families** —
`pinch`, `power`, `tongs`, `plunger`, `twist` — and each tool declares its
own fitted version, keyed `tool.family` (`dropper.pinch`,
`beaker.power`). A fitted grip is a hand pose, an anchor on the tool, the
hand's direction, and (for pinch) a squeeze curve. One generic pose per
family doesn't work: the dropper needed its own fitted pose, squeeze curve
and turn about its axis. An action chooses which of the tool's grips it
uses. The dropper's current values (`DROPPER`, `squeezeOf`,
`DROPPER_SEAT`, `DROPPER_LIFT`, `DROPPER_LEAN`) become
its fitted grip and its `squeeze-dropper` parameters; `DROPPER_OVER` is
replaced by the flask's declared `mouth` port.

**Where the arms come from** (Nic, 2026-12-25; every lab): the student is
looking through their own eyes, so the left arm always comes from the lower
left corner of the screen and the right arm from the lower right. Only a short
piece of arm shows: it fades out from the wrist in a simple gradient, the same
in every lab (Nic, 2026-12-26; `FADE_TO` in `first-person.tsx`). A lab never aims an arm
itself: each frame, once the hand is placed, its hands component calls
`reachRound` (`shell/hands/reach.ts`: turns the hand round what it holds, as
far as the grip's `turn` allows) and `pointArm` (`first-person.tsx`: runs the
forearm to the corner). A new grip on a round tool declares
`turn: ALL_ROUND`; one that only fits one way leaves `turn` out and the wrist
bends instead. `lib/labs/titration/test/reach.test.ts` checks it.

**A lab whose things move themselves** (stoichiometry, and any new bench lab)
needs no hands component of its own: it puts `BenchHands`
(`shell/hands/bench-hands.tsx`) in the stage's `afterCamera`, and each thing
that's about to move calls `hold(id, grip, itsGroup)` (`holding.ts`) every
frame until it's back, moving only while that says the hand is there. The hand
reaches, holds on, and goes back to rest by itself.

**Checking grips** (required for every tool):
- **Measured fit test** (the one that reliably caught the bad dropper
  grip): one table test over every tool × grip × key moment, using each
  tool's declared outline and a shared hand-fit module (today's
  `dropper-fit.ts`, made general), with limits on the distance between
  fingers and the tool.
- **Screenshot check** (confirms it): one browser spec renders every tool
  × grip × moment × camera view (today's `__labAction` hook and `e2e/30`,
  made general).

## 9a. Controls (continuous, not verbs)

Some things aren't a timed action but a value the student holds: the
burette stopcock (0 to 1, left hand), swirling (on/off), later a burner's
flame or a syringe plunger. A **control**:

- is declared by its tool (name, range, which hand, keyboard keys);
- is set by the student at any time; the 3D page shows the hand on it;
- is read by the model's `tick` every frame (e.g. flow from the stopcock
  value, today in `flow.tsx` and `burette.ts`);
- logs events at thresholds, not every frame (e.g. `stopcock_opened`,
  `fast_near_endpoint`), so attempt logs stay small and golden runs can
  replay it as "set stopcock to 0.3 for 4 s".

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

**Titration keeps its names.** Saved and signed attempts already hold
them, and renaming would change stored scores. They are registered as
**aliases** of the standard names, and stored logs are never rewritten.
New labs use the standard names.

| Titration (kept) | Standard name |
|---|---|
| `put_on_goggles` | `goggles_on` |
| `record_reading` | `reading_taken` |
| `new_trial` | `trial_started` |
| `hand_in` | `handed_in` |

**Common Salty lines** (goggles, eye level, wait until it settles, use
tongs, aim it away, wrong waste) live once in `lib/labs/core/salty-lines.ts`
and are reused; a lab only writes its own story and specific lines.

## 12. Notebook widgets and scoring blocks

Notebook widgets (`app/ui/labs/notebook/`), all configured by the
definition. Each widget can show in **either host**: the side-panel Lab
notebook (new labs, starting with density) or the in-room computer screen
(titration, where readings are typed with both hands on the keyboard;
today's `monitor.tsx`). A lab's definition says which host it uses.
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
  run (no score). The same runner works for every lab. Runs are
  replayed through the pure model (§7), including control settings
  over time (§9a). Scoring already reads only the event log, so score
  checks work from day one of phase 0.
- **Sim and scoring blocks:** unit tests in core.
- **Equipment:** each piece's actions, refusals and readings; the
  measured hand-fit test and the screenshot check (§9).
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
   outside `lib/labs/<lab>/` and `app/ui/labs/equipment/<new pieces>`.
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
| Grip families + per-tool fitted grips, hand-fit test | ★ (dropper fix moves in) | ✓ | ✓ | ✓ |
| Verbs: pick-up, pour, read, goggles, dispose | ★ | ✓ | ✓ | ✓ |
| Verbs: drip/squeeze | ★ | | | ✓ |
| Verbs: fill-to-mark / deliver (pipette) | ★ | | | |
| Controls (stopcock, swirl; later burner, plunger) | ★ | | ✓ (plunger?) | ✓ (burner) |
| Notebook host: in-room computer screen | ★ | | | |
| Notebook host: side panel | | ★ | ✓ | ✓ |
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
