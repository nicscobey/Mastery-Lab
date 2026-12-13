import type { DensityRecord } from "../../scoring";
import { densityBench, rightAnswers } from "./harness";

// Golden runs (docs/labs/density-lab.md §14): a student replayed through the
// model, the steps as Salty gives them, then scored as the server would.

const recordOf = (b: ReturnType<typeof densityBench>, answers: DensityRecord["answers"]): DensityRecord => ({
  events: [...b.run.events],
  rows: b.run.state.rows,
  answers,
});

/** Perfect: goggles, tare, three samples each massed dry, slid in, read at eye level, everything right. */
export function perfectRun(seed: number) {
  const b = densityBench(seed);
  const { run } = b;
  run.must({ type: "goggles" });
  for (let n = 0; n < 3; n += 1) {
    const g = b.massSample(n);
    run.must({ type: "record_mass", sample: n, typedG: g });
    run.must({ type: "lift" });
    if (n > 0) b.refill(n - 1);
    run.must({ type: "view", eyeLevel: true });
    run.must({ type: "record_volume", sample: n, field: "initialML", typedML: b.level() });
    run.must({ type: "slide", sample: n, tilted: true });
    run.must({ type: "record_volume", sample: n, field: "finalML", typedML: b.level() });
    run.must({ type: "view", eyeLevel: false });
  }
  return { b, record: recordOf(b, rightAnswers(run.state, b.r.metal)) };
}

/** A seed whose typical run lands 2.3 % off (zinc): inside the reading tolerance the average can be at most about 2.3 % off. */
export const TYPICAL_SEED = 75;

/**
 * Typical (91): no goggles once (corrected, free); forgets to tare on
 * samples 2 and 3 (the repeat costs 5); reads once from above (corrected,
 * free); one reading rejected twice (the second costs 2); every volume read
 * 0.1–0.2 mL wide on both ends (accepted, but the average lands 2–5 % off: 3 of
 * 5 for accuracy); one calculation right on its second check (full points).
 */
export function typicalRun(seed = TYPICAL_SEED) {
  const b = densityBench(seed);
  const { run } = b;
  const mistakes: string[] = [];
  if (run.act({ type: "to_balance", sample: 0 }) === "no_goggles") mistakes.push("no goggles");
  run.must({ type: "goggles" });
  for (let n = 0; n < 3; n += 1) {
    const g = b.massSample(n, { tare: n === 0 });
    if (n > 0) {
      if (run.act({ type: "record_mass", sample: n, typedG: g }) === "not_tared") mistakes.push(`not tared, sample ${n + 1}`);
      run.must({ type: "lift" });
      run.must({ type: "boat", on: true });
      b.settle();
      run.must({ type: "tare" });
      run.must({ type: "to_balance", sample: n });
    }
    run.must({ type: "record_mass", sample: n, typedG: b.mass() });
    run.must({ type: "lift" });
    if (n > 0) b.refill(n - 1);
    if (n === 0 && run.act({ type: "record_volume", sample: n, field: "initialML", typedML: b.level() }) === "not_eye_level") mistakes.push("read from above");
    run.must({ type: "view", eyeLevel: true });
    run.must({ type: "record_volume", sample: n, field: "initialML", typedML: Math.ceil((b.trueLevel() - 0.2) * 10 - 1e-9) / 10 });
    run.must({ type: "slide", sample: n, tilted: true });
    if (n === 1) {
      for (const off of [1, -1]) if (run.act({ type: "record_volume", sample: n, field: "finalML", typedML: b.level() + off }) === "misread") mistakes.push("misread");
    }
    run.must({ type: "record_volume", sample: n, field: "finalML", typedML: Math.floor((b.trueLevel() + 0.2) * 10 + 1e-9) / 10 });
    run.must({ type: "view", eyeLevel: false });
  }
  const answers = rightAnswers(run.state, b.r.metal);
  // The average was typed wrong at first: checked, then fixed (checks don't cost).
  const events = [...run.events, { type: "answer_checked", detail: { id: "average_density", right: false } }, { type: "answer_checked", detail: { id: "average_density", right: true } }];
  return { b, mistakes, record: { ...recordOf(b, answers), events } };
}

/** Free play: two samples, out of order, the second straight on the pan (no boat), read from above; no score. */
export function freePlayRun(seed: number) {
  const b = densityBench(seed, "free_play");
  const { run } = b;
  run.must({ type: "goggles" });
  run.must({ type: "to_balance", sample: 2 });
  run.must({ type: "record_mass", sample: 2, typedG: b.mass() });
  run.must({ type: "lift" });
  run.must({ type: "record_volume", sample: 2, field: "initialML", typedML: b.level() });
  run.must({ type: "slide", sample: 2, tilted: false });
  run.must({ type: "record_volume", sample: 2, field: "finalML", typedML: b.level() });
  run.must({ type: "to_balance", sample: 0 });
  run.must({ type: "record_mass", sample: 0, typedG: b.mass() });
  return { b };
}
