import assert from "node:assert/strict";
import { test } from "node:test";
import { progressOf } from "../progress";
import { SALTY_SCRIPT } from "../salty-script";
import type { ResumeState } from "../saved";

const at = (stepId: string | null): ResumeState => ({
  v: 1, stepId, fired: [], goggles: true, indicator: null, fillDrops: null, dispensedDrops: 0, landedDrops: 0, wasteDrops: 0,
  sampleIn: false, calculated: [], selected: null, misreads: 0,
});

test("progress: guided, from the saved step", () => {
  assert.equal(progressOf("guided", null, 0).label, "Getting set up");
  assert.equal(progressOf("guided", at("goggles"), 0).label, "Getting set up");
  assert.equal(progressOf("guided", at("fill-1"), 0).label, "Rough trial");
  assert.equal(progressOf("guided", at("titrate-3"), 0).label, "Trial 2 of 3");
  assert.equal(progressOf("guided", at("final-4"), 0).label, "Trial 3 of 3");
  assert.deepEqual(progressOf("guided", at(null), 3), { label: "Results sheet", percent: 100 });
});

test("progress: every guided step id gives a label, and the percent only goes up", () => {
  let last = -1;
  for (const step of SALTY_SCRIPT.steps) {
    const p = progressOf("guided", at(step.id), 0);
    assert.ok(p.label.length > 0);
    assert.ok(p.percent !== null && p.percent >= last, step.id);
    last = p.percent!;
  }
});

test("progress: free play counts finished trials", () => {
  assert.deepEqual(progressOf("free_play", null, 0), { label: "No trials finished yet", percent: null });
  assert.equal(progressOf("free_play", null, 1).label, "1 trial finished");
  assert.equal(progressOf("free_play", null, 2).label, "2 trials finished");
});
