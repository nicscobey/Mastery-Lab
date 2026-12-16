import assert from "node:assert/strict";
import { test } from "node:test";
import { BRIEFING_STEP, advance, briefingStep, currentLine, currentTask, enqueue, observe, startGuide, type Script } from "../guide";

// The guide engine is shared: any lab brings its own snapshot, targets and
// highlights. A two-step script for a made-up lab (a balance and a cylinder).

type Snap = { massG: number | null; volumeML: number | null; spilled: boolean };
type Target = "student" | "balance" | "cylinder";
type Highlight = "tare";

const S0: Snap = { massG: null, volumeML: null, spilled: false };

const script: Script<Snap, Target, Highlight> = {
  briefing: { goal: { text: "Find the density." }, why: [], ideas: [{ term: "Density", text: "Mass per volume." }], plan: [] },
  steps: [
    briefingStep<Snap, Target, Highlight>({ goal: { text: "Find the density." }, why: [], ideas: [{ term: "Density", text: "Mass per volume." }], plan: [] }),
    { id: "weigh", say: [{ text: "Weigh it.", mood: "focused", at: "balance" }], task: { label: "Weigh the sample", done: (s) => s.massG !== null, highlight: "tare", at: "balance" } },
    { id: "volume", say: [], task: { label: (s) => `Read the volume (mass ${s.massG} g)`, done: (s) => s.volumeML !== null }, then: [{ text: "Done!", mood: "happy" }] },
  ],
  interjections: [{ id: "spill", when: (s) => s.spilled, urgent: true, say: [{ text: "Careful!", mood: "worried" }], fix: { label: "Wipe it up", done: (s) => !s.spilled } }],
};

test("a lab's own script runs on the shared engine, with its own snapshot and targets", () => {
  let g = startGuide<Snap, Target, Highlight>();
  assert.equal(script.steps[0].id, BRIEFING_STEP);
  // The briefing's lines, then the first task.
  assert.equal(currentLine(script, g)?.text, "Find the density.");
  g = advance(script, g, S0);
  g = advance(script, g, S0);
  assert.equal(currentLine(script, g)?.at, "balance");
  g = advance(script, g, S0);
  assert.equal(currentTask(script, g)?.highlight, "tare");

  // An urgent mistake: said at once, and its fix is the task until it's put right.
  const spilled = { ...S0, spilled: true };
  g = observe(script, g, spilled, S0);
  assert.equal(currentLine(script, g)?.text, "Careful!");
  g = advance(script, g, spilled);
  assert.equal(currentTask(script, g)?.label, "Wipe it up");
  g = observe(script, g, S0, spilled);
  assert.equal(currentTask(script, g)?.label, "Weigh the sample");

  // Done: on to the next step, whose task label reads the snapshot.
  const weighed = { ...S0, massG: 12.5 };
  g = observe(script, g, weighed, S0);
  const task = currentTask(script, g);
  assert.equal(typeof task?.label === "function" ? task.label(weighed) : task?.label, "Read the volume (mass 12.5 g)");
  g = observe(script, g, { ...weighed, volumeML: 4.6 }, weighed);
  assert.equal(currentLine(script, g)?.text, "Done!");

  // A reply from outside the script cuts in, and the line it cut into comes back after.
  g = enqueue(g, [{ text: "That's the cylinder.", mood: "thinking", at: "cylinder" }]);
  assert.equal(currentLine(script, g)?.text, "That's the cylinder.");
});
