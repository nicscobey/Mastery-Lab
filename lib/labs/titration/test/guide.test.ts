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
  swirling: false,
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

test("guide: an urgent mistake interrupts, must be fixed, then the line resumes", () => {
  const script: Script = {
    ...tiny,
    interjections: [
      {
        id: "m",
        urgent: true,
        when: (s) => s.stopcockOpen && !s.goggles,
        say: [{ text: "stop!", mood: "worried" }],
        fix: { label: "close it", done: (s) => !s.stopcockOpen },
        fixed: [{ text: "thanks", mood: "happy" }],
      },
    ],
  };
  const open = { ...base, stopcockOpen: true };
  let g = startGuide();
  g = observe(script, g, open, base);
  assert.equal(text(script, g), "stop!", "interrupts the scripted line");
  g = advance(script, g, open);
  assert.equal(currentLine(script, g), null, "waits for the fix");
  assert.equal(currentTask(script, g)?.label, "close it");
  assert.equal(advance(script, g, open), g, "Next does nothing until it's fixed");
  g = observe(script, g, base, open);
  assert.equal(text(script, g), "thanks");
  g = advance(script, g, base);
  assert.equal(text(script, g), "one", "back where he left off");
});

test("salty script: opening the stopcock during the welcome is called out and corrected", () => {
  let s: LabSnapshot = { ...base };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  set({ stopcockOpen: true, landedML: 0.5, readingML: 0.5 });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Goggles first/);
  g = advance(SALTY_SCRIPT, g, s);
  assert.match(resolve(currentTask(SALTY_SCRIPT, g)!.label, s), /Close the stopcock/);
  set({ stopcockOpen: false });
  set({ goggles: true });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Goggles go on before anything else/);
  g = advance(SALTY_SCRIPT, g, s);
  // Goggles on, but NaOH went in before the setup: start over with a fresh flask.
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /not ready for that yet/);
  g = advance(SALTY_SCRIPT, g, s);
  assert.match(resolve(currentTask(SALTY_SCRIPT, g)!.label, s), /New trial/);
  set({ landedML: 0, readingML: 0 });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Fresh start/);
  g = advance(SALTY_SCRIPT, g, s);
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /welcome to the lab/, "then the welcome carries on");
  assert.deepEqual(g.fired, ["no-goggles", "too-early"]);
});

test("salty script: repeating a mistake before fixing it gets a fresh warning, not silence", () => {
  let s: LabSnapshot = { ...base };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  set({ stopcockOpen: true, landedML: 0.5, readingML: 0.5 });
  const first = text(SALTY_SCRIPT, g, s);
  assert.match(first ?? "", /Goggles first/);
  // Closes the stopcock, then opens it again, still without goggles.
  set({ stopcockOpen: false });
  set({ stopcockOpen: true });
  const second = text(SALTY_SCRIPT, g, s);
  assert.ok(second && second !== first, "a different warning");
  assert.match(second, /goggles/i);
  // The first warning isn't queued up to be said again after it.
  g = advance(SALTY_SCRIPT, g, s);
  assert.equal(currentLine(SALTY_SCRIPT, g), null);
  // And again: swirling without goggles.
  set({ swirling: true });
  const third = text(SALTY_SCRIPT, g, s);
  assert.ok(third && third !== second, "another different warning");
});

test("salty script: goggles put on with NaOH already in still needs the fresh start", () => {
  let s: LabSnapshot = { ...base };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  set({ stopcockOpen: true, landedML: 0.5, readingML: 0.5 });
  // Goggles on while the stopcock is still open: now it's "too early" too.
  set({ goggles: true });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /not ready for that yet/);
  g = advance(SALTY_SCRIPT, g, s);
  set({ stopcockOpen: false });
  assert.equal(g.fixing?.id, "too-early", "closing the stopcock isn't enough");
  assert.match(resolve(currentTask(SALTY_SCRIPT, g)?.label ?? "", s), /New trial/);
  set({ landedML: 0, readingML: 0 });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Fresh start/);
  assert.equal(g.fixing, null);
});
