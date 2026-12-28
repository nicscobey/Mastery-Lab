import type { TrialData } from "./attempt";
import { DROP_ML } from "./constants";
import type { LabSnapshot, Script } from "./guide";
import type { IndicatorId } from "./indicators";

// For testing (the ?dev=1 test panel's "Jump to step"): the bench as the
// guided lab would be at the start of any step, as if every step before it
// had been done right, so a later step can be tried without working through
// the lab to get there.

export type BenchAt = {
  goggles: boolean;
  /** The burette's reading just after filling, in drops (negative: above 0.00); null while it's empty. */
  fillDrops: number | null;
  /** Drops run out of the burette since it was filled. */
  dispensedDrops: number;
  sampleIn: boolean;
  /** Drops in the flask (since its sample went in), and in the waste beaker. */
  landedDrops: number;
  wasteDrops: number;
  indicator: IndicatorId | null;
  trials: TrialData[];
  calculated: number[];
  /** The results-table cell to type in next. */
  selected: { column: number; field: "initialReadingML" | "finalReadingML" } | null;
};

/** Where a filled burette starts: a little above the 0.00 line (off the scale), as the student pours it. */
const FILLED_ABOVE = -10;
/** Run out into the waste beaker to bring the meniscus onto the scale (0.40 mL, a reading like a student's). */
const DRAINED = 18;

const empty = (): BenchAt => ({
  goggles: false,
  fillDrops: null,
  dispensedDrops: 0,
  sampleIn: false,
  landedDrops: 0,
  wasteDrops: 0,
  indicator: null,
  trials: [],
  calculated: [],
  selected: { column: 0, field: "initialReadingML" },
});

/** The burette reading, mL (to the drop). */
export const readingOf = (b: BenchAt) => (b.fillDrops === null ? 0 : Math.round((b.fillDrops + b.dispensedDrops) * DROP_ML * 100) / 100);

function record(b: BenchAt, trial: number, field: "initialReadingML" | "finalReadingML"): BenchAt {
  const value = readingOf(b);
  const existing = b.trials.find((t) => t.trial === trial);
  const row: TrialData = { ...(existing ?? { trial, indicator: null, initialReadingML: null, finalReadingML: null, rough: trial === 1 }), [field]: value };
  const trials = existing ? b.trials.map((t) => (t.trial === trial ? row : t)) : [...b.trials, row].sort((x, y) => x.trial - y.trial);
  const selected = field === "initialReadingML" ? { column: trial - 1, field: "finalReadingML" as const } : b.selected;
  return { ...b, trials, selected };
}

/** What doing a step leaves on the bench (the step ids of the titration script). */
function complete(b: BenchAt, stepId: string, equivalenceML: number): BenchAt {
  const [kind, n] = stepId.split("-");
  const trial = Number(n);
  switch (kind) {
    case "goggles":
      return { ...b, goggles: true };
    case "fill":
      return { ...b, fillDrops: FILLED_ABOVE, dispensedDrops: 0 };
    case "drain":
      return { ...b, dispensedDrops: b.dispensedDrops + DRAINED, wasteDrops: b.wasteDrops + DRAINED };
    case "fresh":
      // New trial: a fresh sample, the burette refilled to 0.00 mL.
      return { ...b, fillDrops: 0, dispensedDrops: 0, sampleIn: true, landedDrops: 0, indicator: null };
    case "initial":
      return record(b, trial, "initialReadingML");
    case "sample":
      return { ...b, sampleIn: true, landedDrops: 0 };
    case "indicator":
      return { ...b, indicator: "phenolphthalein" };
    case "titrate": {
      // To the endpoint: the first drop that turns it lasting pink.
      const drops = Math.floor(equivalenceML / DROP_ML + 1e-9) + 1;
      return { ...b, dispensedDrops: b.dispensedDrops + drops, landedDrops: b.landedDrops + drops };
    }
    case "final":
      return record(b, trial, "finalReadingML");
    case "calculate":
      return { ...b, calculated: [...b.calculated, trial], selected: trial < 4 ? { column: trial, field: "initialReadingML" } : null };
    default:
      // welcome, briefing, tour, wrap-up: nothing on the bench changes.
      return b;
  }
}

/** The bench at the start of step `index` of the script, every earlier step done right. */
export function benchAtStep(script: Script, index: number, equivalenceML: number): BenchAt {
  let b = empty();
  for (const step of script.steps.slice(0, index)) b = complete(b, step.id, equivalenceML);
  return b;
}

/** What the guide sees of that bench (nothing running, looking at the bench). */
export function snapshotOf(b: BenchAt, equivalenceML: number): LabSnapshot {
  return {
    view: "overview",
    goggles: b.goggles,
    indicator: b.indicator,
    stopcockOpen: false,
    buretteFilled: b.fillDrops !== null,
    sampleIn: b.sampleIn,
    swirling: false,
    landedML: b.landedDrops * DROP_ML,
    equivalenceML,
    readingML: readingOf(b),
    buretteEmpty: false,
    trials: b.trials,
    calculated: b.calculated,
  };
}
