import assert from "node:assert/strict";
import { test } from "node:test";
import { currentTask, startGuide } from "../guide";
import { benchAtStep, snapshotOf } from "../jump";
import { SALTY_SCRIPT } from "../salty-script";

const EQ = 23.4;
const steps = SALTY_SCRIPT.steps;

// The test panel's jump: each step's bench is the one that step expects.
test("jump: at every step, the step before is done and this one isn't yet", () => {
  for (let k = 0; k < steps.length; k += 1) {
    const s = snapshotOf(benchAtStep(SALTY_SCRIPT, k, EQ), EQ);
    const task = steps[k].task;
    if (task) assert.equal(task.done(s), false, `${steps[k].id}: not done yet`);
    const before = steps.slice(0, k).findLast((st) => st.task);
    // The tour's and look steps' tasks are a look at the burette: a jump comes back to the bench view.
    if (before?.task && before.id !== "tour" && !before.id.startsWith("look")) assert.equal(before.task.done(s), true, `${steps[k].id}: ${before.id} is done`);
  }
});

test("jump: the guide's task at a jumped-to step is that step's", () => {
  const k = steps.findIndex((st) => st.id === "titrate-3");
  const g = { ...startGuide(), step: k, phase: "task" as const };
  assert.equal(currentTask(SALTY_SCRIPT, g), steps[k].task);
});

test("jump: readings and titres are as a careful student's would be", () => {
  const end = benchAtStep(SALTY_SCRIPT, steps.length, EQ);
  assert.equal(end.goggles, true);
  assert.deepEqual(end.calculated, [1, 2, 3, 4]);
  for (const t of end.trials) {
    assert.ok(t.initialReadingML !== null && t.finalReadingML !== null);
    const titre = t.finalReadingML - t.initialReadingML;
    assert.ok(titre >= EQ - 1e-9 && titre < EQ + 0.05 + 1e-9, `trial ${t.trial}: ${titre}`);
  }
  assert.equal(end.trials[0].rough, true);
});
