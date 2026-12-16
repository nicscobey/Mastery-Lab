import { currentStep } from "@/lib/labs/core/steps";
import { START_WATER } from "./constants";
import { balanceShows, densityModel, initialBench, levelML, type Action, type Bench } from "./model";
import type { BenchSetup } from "./randomize";
import { STEPS } from "./steps";

// The test panel's jump (docs/labs/unified-lab-ux.md: "Preview and the test
// panel (jump to any step) work the same way in every lab"): the bench as it
// would be at the start of guided step `index`, every step before it done
// the right way, through the model itself (so the bench is one a student
// could have). A teacher's test only: never saved.

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** The right way to do the step the bench is on (one action at a time). */
function nextAction(b: Bench): Action | null {
  const id = STEPS[currentStep(STEPS, b)]?.id;
  if (!id) return null;
  const n = Number(id.split("-").at(-1)) - 1;
  const kind = id.replace(/-\d+$/, "");
  switch (kind) {
    case "goggles":
      return { type: "goggles" };
    case "tare":
      // The boat on (a sample still on the pan comes off first), then Tare once it's steady.
      if (!b.boat) return { type: "boat", on: true };
      return { type: "tare" };
    case "mass":
      if (b.samples[n].at !== "balance") return { type: "to_balance", sample: n };
      return { type: "record_mass", sample: n, typedG: balanceShows(b).showing };
    case "empty":
      if (b.samples.some((s) => s.at === "cylinder")) return { type: "empty" };
      return { type: "dry", sample: n - 1 };
    case "fill":
      return { type: "pour", mL: round((START_WATER.min + START_WATER.max) / 2 - levelML(b), 1) };
    case "read-initial":
    case "read-final":
      if (!b.eyeLevel) return { type: "view", eyeLevel: true };
      return { type: "record_volume", sample: n, field: kind === "read-initial" ? "initialML" : "finalML", typedML: round(levelML(b), 1) };
    case "slide":
      // Lifted off the balance in its boat (the tare goes with it), then slid in.
      if (b.samples[n].at === "balance") return { type: "lift" };
      return { type: "slide", sample: n, tilted: true };
    default:
      return null;
  }
}

/** The guided bench at the start of step `index` (STEPS.length: everything measured). */
export function benchAtStep(setup: BenchSetup, index: number): Bench {
  let b = initialBench(setup, "guided");
  // Every step takes a few actions; this is far more than enough, and stops a mistake looping.
  for (let guard = 0; guard < 200 && currentStep(STEPS, b) < Math.min(index, STEPS.length); guard += 1) {
    // Let the balance settle before anything that reads it.
    b = densityModel.tick(b, null, 2).state;
    const a = nextAction(b);
    if (!a) break;
    const res = densityModel.apply(b, a);
    if ("refused" in res) throw new Error(`benchAtStep: ${a.type} refused (${res.refused}) at ${STEPS[currentStep(STEPS, b)].id}`);
    b = res.state;
    // Back from eye level once a reading's in (as the page does).
    if (a.type === "record_volume") b = { ...b, eyeLevel: false };
  }
  return densityModel.tick(b, null, 2).state;
}
