import { firstNotDone, type Step } from "@/lib/labs/core/guide";
import { BOAT_G, START_WATER } from "./constants";
import { levelML, type Bench } from "./model";

// The guided steps (docs/labs/density-lab.md §5, §13), as data: the task the
// tracker shows, Salty's first line, and when it's done. A step is done for
// good once a later reading is in, so going back over the bench (say,
// lifting the boat) doesn't undo earlier steps.

/** A step here: the tracker's task, Salty's line for it, and when it's done. */
type BenchStep = { id: string; task: string; line: string; done: (b: Bench) => boolean };

const EPS = 1e-9;
const name = (n: number) => `sample ${n + 1}`;

function sampleSteps(n: number): BenchStep[] {
  const massIn = (b: Bench) => b.rows[n].massG !== null;
  const initialIn = (b: Bench) => b.rows[n].initialML !== null;
  const cylinderClear = (b: Bench) => b.samples.every((s) => s.at !== "cylinder");
  const refill: BenchStep[] =
    n === 0
      ? []
      : [
          {
            id: `empty-${n + 1}`,
            task: `Pour the cylinder out into the sink and dry ${name(n - 1)}`,
            line: "Pour it out into the sink, and dry the sample on the paper towel.",
            done: (b) => initialIn(b) || (cylinderClear(b) && b.samples[n - 1].wet === false),
          },
          {
            id: `fill-${n + 1}`,
            task: "Refill the cylinder to 40–50 mL",
            line: "Pour from the beaker; the wash bottle can bring it to a line.",
            done: (b) => initialIn(b) || (cylinderClear(b) && levelML(b) >= START_WATER.min - EPS && levelML(b) <= START_WATER.max + EPS),
          },
        ];
  return [
    {
      id: `tare-${n + 1}`,
      task: "Put the weigh boat on the balance and tare it",
      line: n === 0 ? "Put the weigh boat on the balance, then press Tare. That zeroes it with the boat on, so it shows only the sample." : "Boat back on, and tare it again.",
      done: (b) => massIn(b) || (b.boat && Math.abs(b.tareG - BOAT_G) < EPS),
    },
    {
      id: `mass-${n + 1}`,
      task: `Mass ${name(n)}`,
      line: n === 0 ? "Pick up sample 1 and put it in the boat. Then click the balance to read it once the number settles." : "Into the boat, and read the balance once it settles.",
      done: massIn,
    },
    ...refill,
    {
      id: `read-initial-${n + 1}`,
      task: "Read the water level at eye level",
      line: n === 0 ? "Click the cylinder to read it at eye level: the bottom of the curved surface, the meniscus, to 0.1 mL." : "Read the starting level at eye level.",
      done: initialIn,
    },
    {
      id: `slide-${n + 1}`,
      task: `Slide ${name(n)} into the cylinder`,
      line: n === 0 ? "Now click the sample to put it in the cylinder, and slide it in gently. The level rises by its volume: that's water displacement." : "Into the cylinder with it, gently.",
      done: (b) => b.rows[n].finalML !== null || b.samples[n].at === "cylinder",
    },
    { id: `read-final-${n + 1}`, task: "Read the new level", line: "Read it the same way.", done: (b) => b.rows[n].finalML !== null },
  ];
}

const ALL: BenchStep[] = [
  { id: "goggles", task: "Put on your goggles", line: "Safety first: goggles on.", done: (b) => b.goggles },
  ...[0, 1, 2].flatMap(sampleSteps),
];

/** The same steps for the shared guide (lib/labs/core/guide.ts). */
export const STEPS: Step<Bench>[] = ALL.map((s) => ({ id: s.id, say: [], task: { label: s.task, done: s.done, line: { text: s.line, mood: "focused" } } }));

/** Each step's task, in order. */
export const STEP_TASKS = ALL.map((s) => s.task);

/** The step the bench is on: the first one not done (STEPS.length when everything's measured). */
export const stepOf = (b: Bench): number => firstNotDone(STEPS, b);
