import assert from "node:assert/strict";
import { test } from "node:test";
import { currentStep } from "@/lib/labs/core/steps";
import { benchAtStep } from "../jump";
import { randomize } from "../randomize";
import { STEPS } from "../steps";

// The test panel's jump to any step: the bench arrives on exactly that step,
// with every earlier step done right (through the model, so it's a bench a
// student could have), for several draws of the samples.

for (const seed of [1, 7, 42, 2026]) {
  test(`jump (seed ${seed}): every step, and the end`, () => {
    const r = randomize(seed);
    const setup = { samples: r.samples, startWaterML: r.startWaterML };
    for (let i = 0; i <= STEPS.length; i += 1) {
      const b = benchAtStep(setup, i);
      assert.equal(currentStep(STEPS, b), i, `jumped to ${STEPS[i]?.id ?? "the end"}`);
      assert.equal(b.mode, "guided");
      assert.equal(b.eyeLevel, false, "back from eye level");
    }
    const end = benchAtStep(setup, STEPS.length);
    for (const row of end.rows) for (const v of [row.massG, row.initialML, row.finalML]) assert.notEqual(v, null);
  });
}
