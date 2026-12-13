import type { GuidedStep } from "@/lib/labs/core/steps";
import { BOAT_G, START_WATER } from "./constants";
import { levelML, type Bench } from "./model";

// The guided steps (docs/labs/density-lab.md §5, §13), as data: the task the
// tracker shows, Salty's first line, and when it's done. A step is done for
// good once a later reading is in, so going back over the bench (say,
// lifting the boat) doesn't undo earlier steps.

const EPS = 1e-9;
const name = (n: number) => `sample ${n + 1}`;

function sampleSteps(n: number): GuidedStep<Bench>[] {
  const massIn = (b: Bench) => b.rows[n].massG !== null;
  const initialIn = (b: Bench) => b.rows[n].initialML !== null;
  const cylinderClear = (b: Bench) => b.samples.every((s) => s.at !== "cylinder");
  const refill: GuidedStep<Bench>[] =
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
      line: n === 0 ? "Put the boat on, then press Tare." : "Boat back on, and tare it again.",
      done: (b) => massIn(b) || (b.boat && Math.abs(b.tareG - BOAT_G) < EPS),
    },
    { id: `mass-${n + 1}`, task: `Mass ${name(n)}`, line: "Let the number settle before you write it down.", done: massIn },
    ...refill,
    {
      id: `read-initial-${n + 1}`,
      task: "Read the water level at eye level",
      line: "Get down to eye level and read the bottom of the meniscus.",
      done: initialIn,
    },
    {
      id: `slide-${n + 1}`,
      task: `Tilt the cylinder and slide ${name(n)} in`,
      line: "Tilt it and let it slide in gently.",
      done: (b) => b.rows[n].finalML !== null || b.samples[n].at === "cylinder",
    },
    { id: `read-final-${n + 1}`, task: "Read the new level", line: "Read it the same way.", done: (b) => b.rows[n].finalML !== null },
  ];
}

export const STEPS: GuidedStep<Bench>[] = [
  { id: "goggles", task: "Put on your goggles", line: "Safety first: goggles on.", done: (b) => b.goggles },
  ...[0, 1, 2].flatMap(sampleSteps),
];
