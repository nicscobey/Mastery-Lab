import { firstNotDone, type Step } from "@/lib/labs/core/guide";
import { CARBONATE_G, CONSTANT_MASS_G, HEAT_AGAIN_S } from "./constants";
import { feel, looksDry, scoopedG, type Bench } from "./model";

// The guided steps (docs/labs/stoichiometry-lab.md §5), as data: the task the
// tracker shows, Salty's first line, and when it's done. A step is done for
// good once a later reading is in, so moving things around afterwards
// doesn't undo it.

type BenchStep = { id: string; task: string; line: string; done: (b: Bench) => boolean };

const EPS = 1e-9;
const dry = (b: Bench) => b.rows.dryG.length;
const carbonateIn = (b: Bench) => b.rows.dishCarbonateG !== null;

/** Two dry weighings in a row within 0.02 g. */
export function constantMass(b: Bench) {
  const d = b.rows.dryG;
  return d.length >= 2 && Math.abs(d[d.length - 1] - d[d.length - 2]) <= CONSTANT_MASS_G + EPS;
}

/** Steps for dry weighing n (0: the first, after the liquid boils off; 1 on: heat again). */
function heatingSteps(n: number): BenchStep[] {
  const weighed = (b: Bench) => dry(b) > n;
  const label = n === 0 ? "first" : n === 1 ? "second" : "third";
  const heat: BenchStep =
    n === 0
      ? {
          id: "heat-1",
          task: "Heat on Medium until the dish looks dry, then turn the plate off",
          line: "Medium, please. High boils it so hard the salt jumps out. When it looks dry, turn the plate off.",
          done: (b) => weighed(b) || (looksDry(b) && b.plate === "off"),
        }
      : {
          id: `heat-${n + 1}`,
          task: "Heat it again for 2 minutes, then turn the plate off",
          line:
            n === 1
              ? "Looks dry isn't always dry. Back on the plate for 2 minutes, then cool it and weigh again. If the mass doesn't change, it's really dry."
              : "Those two weren't within 0.02 g, so there's still some water. Once more: 2 minutes, cool, weigh.",
          done: (b) => weighed(b) || (b.heatedSinceWeighing >= HEAT_AGAIN_S - EPS && b.plate === "off"),
        };
  return [
    ...(n === 0 ? [] : [{ id: `back-${n + 1}`, task: "Tongs: the dish back onto the hot plate", line: "Tongs, and back on the plate.", done: (b: Bench) => weighed(b) || b.heatedSinceWeighing > 0 || b.dishAt === "hotplate" }]),
    heat,
    {
      id: `cool-${n + 1}`,
      task: "Tongs: the dish onto the mat, and wait until it's cool to the touch",
      line: "It's hot! Tongs, onto the mat, and let it cool. A warm dish reads light on the balance.",
      done: (b) => weighed(b) || (b.dishAt !== "hotplate" && feel(b.tempC) === "cool"),
    },
    {
      id: `weigh-${n + 1}`,
      task: `Weigh the dish and salt (${label} heating)`,
      line: "Onto the balance, and record it once the number settles.",
      done: weighed,
    },
  ];
}

const ALL: BenchStep[] = [
  { id: "goggles", task: "Put on your goggles", line: "Goggles first: we're using acid and a hot plate today.", done: (b) => b.goggles },
  {
    id: "dish",
    task: "Weigh the empty evaporating dish",
    line: "Put the empty dish on the balance and record its mass. We'll subtract it later.",
    done: (b) => b.rows.dishG !== null,
  },
  {
    id: "carbonate",
    task: "Scoop in 1.5–2.5 g of the carbonate, then record the mass",
    line: "Scoop by scoop, until the balance shows 1.5 to 2.5 g more than the empty dish. Then record dish plus carbonate.",
    done: (b) => carbonateIn(b) && scoopedG(b) >= CARBONATE_G.aimMin - EPS,
  },
  {
    id: "to-plate",
    task: "Move the dish onto the hot plate (still off)",
    line: "Now onto the hot plate. Leave it off for now: acid first.",
    done: (b) => b.acidMol > EPS || b.dishAt === "hotplate",
  },
  {
    id: "acid",
    task: "Add acid until the fizzing stops",
    line: "Squeeze the acid in slowly and watch the fizzing. When a squeeze makes no more bubbles, the carbonate is all used up.",
    done: (b) => b.acidMol > EPS && b.carbonateG <= EPS,
  },
  ...heatingSteps(0),
  ...heatingSteps(1),
  {
    id: "constant",
    task: "Constant mass: heat, cool and weigh until two weighings agree within 0.02 g",
    line: "Compare your last two weighings.",
    done: (b) => constantMass(b) || dry(b) >= 4,
  },
];

/** The same steps for the shared guide (lib/labs/core/guide.ts). The constant-mass step repeats heating 3 when needed (the page shows heatingSteps(2)'s tasks). */
export const STEPS: Step<Bench>[] = ALL.map((s) => ({ id: s.id, say: [], task: { label: s.task, done: s.done, line: { text: s.line, mood: "focused" } } }));

/** The extra round when the first two dry weighings disagree. */
export const THIRD_HEATING: Step<Bench>[] = heatingSteps(2).map((s) => ({ id: s.id, say: [], task: { label: s.task, done: s.done, line: { text: s.line, mood: "focused" } } }));

export const STEP_TASKS = ALL.map((s) => s.task);

/** The step the bench is on: the first one not done (STEPS.length when every weighing is in). */
export const stepOf = (b: Bench): number => firstNotDone(STEPS, b);
