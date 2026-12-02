import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrialData } from "../attempt";
import { advance, currentLine, currentTask, enqueue, observe, resolve, startGuide, type GuideState, type LabSnapshot, type Script } from "../guide";
import { SALTY_SCRIPT } from "../salty-script";

const base: LabSnapshot = {
  view: "overview",
  goggles: false,
  indicator: null,
  stopcockOpen: false,
  landedML: 0,
  equivalenceML: 24,
  readingML: 0,
  trials: [],
  calculated: [],
};

const tiny: Script = {
  steps: [
    { id: "a", say: [{ text: "one", mood: "happy" }, { text: "two", mood: "happy" }] },
    { id: "b", say: [{ text: "do it", mood: "focused" }], task: { label: "goggles", done: (s) => s.goggles }, then: [{ text: "done", mood: "happy" }] },
    { id: "c", say: [{ text: "bye", mood: "happy" }] },
  ],
  interjections: [{ id: "x", when: (s) => s.stopcockOpen, say: [{ text: "careful", mood: "worried" }] }],
};

const text = (script: Script, g: GuideState, s = base) => {
  const line = currentLine(script, g);
  return line ? resolve(line.text, s) : null;
};

test("guide: lines advance with Next, then wait for the task", () => {
  let g = startGuide();
  assert.equal(text(tiny, g), "one");
  g = advance(tiny, g, base);
  assert.equal(text(tiny, g), "two");
  g = advance(tiny, g, base);
  assert.equal(text(tiny, g), "do it");
  g = advance(tiny, g, base);
  assert.equal(g.phase, "task");
  assert.equal(currentLine(tiny, g), null);
  assert.equal(currentTask(tiny, g)?.label, "goggles");
});

test("guide: doing the task moves on to the closing lines, then the next step", () => {
  let g: GuideState = { ...startGuide(), step: 1, phase: "task" };
  const on = { ...base, goggles: true };
  g = observe(tiny, g, on, base);
  assert.equal(text(tiny, g), "done");
  g = advance(tiny, g, on);
  assert.equal(text(tiny, g), "bye");
  g = advance(tiny, g, on);
  assert.equal(g.phase, "end");
});

test("guide: a task already done is skipped", () => {
  let g: GuideState = { ...startGuide(), step: 1, phase: "say" };
  g = advance(tiny, g, { ...base, goggles: true });
  assert.equal(text(tiny, g), "done");
});

test("guide: reactions wait until Salty isn't mid-line, and fire once", () => {
  const open = { ...base, stopcockOpen: true };
  let g = startGuide();
  g = observe(tiny, g, open, base);
  assert.equal(text(tiny, g), "one", "doesn't interrupt a scripted line");
  assert.equal(g.queue.length, 1);
  g = { ...g, step: 1, phase: "task", line: 0 };
  g = observe(tiny, g, open, open);
  assert.equal(text(tiny, g), "careful");
  g = advance(tiny, g, open);
  assert.equal(currentLine(tiny, g), null);
  g = observe(tiny, g, open, base);
  assert.equal(g.queue.length, 0, "once only");
});

test("guide: lines from outside the script wait their turn too", () => {
  const extra = [{ text: "not that one", mood: "thinking" as const }];
  let g = enqueue(startGuide(), extra);
  assert.equal(text(tiny, g), "one", "queued behind the scripted line");
  g = { ...g, step: 1, phase: "task", line: 0 };
  g = enqueue({ ...g, queue: [] }, extra);
  assert.equal(text(tiny, g), "not that one", "said at once while waiting");
});

// Plays the real script start to finish with a student who does each task.
test("salty script: a student who follows along reaches the end", () => {
  let s: LabSnapshot = { ...base };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  const row = (trial: number) => s.trials.find((t) => t.trial === trial) ?? { trial, indicator: null, initialReadingML: null, finalReadingML: null, rough: trial === 1 };
  const setRow = (trial: number, patch: Partial<TrialData>) =>
    set({ trials: [...s.trials.filter((t) => t.trial !== trial), { ...row(trial), ...patch }] });

  const doTask = (id: string) => {
    const trial = Number(id.split("-")[1]);
    if (id === "goggles") set({ goggles: true });
    else if (id === "tour") set({ view: "burette" });
    else if (id.startsWith("fresh")) set({ landedML: 0, indicator: null, readingML: 0 });
    else if (id.startsWith("initial")) setRow(trial, { initialReadingML: s.readingML });
    else if (id.startsWith("indicator")) set({ indicator: "phenolphthalein" });
    else if (id.startsWith("titrate")) {
      set({ stopcockOpen: true, landedML: 23 });
      set({ landedML: 24, readingML: 24 });
      set({ stopcockOpen: false });
    } else if (id.startsWith("final")) setRow(trial, { finalReadingML: s.readingML });
    else if (id.startsWith("calculate")) set({ calculated: [...s.calculated, trial] });
    else assert.fail(`no action for ${id}`);
  };

  const said: string[] = [];
  for (let i = 0; i < 500 && g.phase !== "end"; i += 1) {
    const line = currentLine(SALTY_SCRIPT, g);
    if (line) {
      said.push(resolve(line.text, s));
      g = advance(SALTY_SCRIPT, g, s);
    } else {
      doTask(SALTY_SCRIPT.steps[g.step].id);
    }
  }
  assert.equal(g.phase, "end");
  assert.ok(said.some((t) => t.includes("rough titre is 24.00 mL")));
  assert.ok(said.some((t) => t.includes("Spot on")));
  assert.ok(said.some((t) => t.includes("24.00, 24.00, 24.00 mL")));
  assert.ok(said.every((t) => !/colour|behaviour|centre|metre|litre/i.test(t)), "US spelling");
});
