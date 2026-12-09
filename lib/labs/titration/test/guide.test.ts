import assert from "node:assert/strict";
import { test } from "node:test";
import type { TrialData } from "../attempt";
import { BRIEFING_STEP, advance, currentLine, currentTask, enqueue, observe, resolve, restartAt, startGuide, type GuideState, type LabSnapshot, type Script } from "../guide";
import { LOOK_STEP, RECORD_STEP, SALTY_SCRIPT, STOPCOCK_NOT_YET, STOPCOCK_TRIAL_DONE, restartStep, restarted, stopcockReply } from "../salty-script";

const base: LabSnapshot = {
  view: "overview",
  goggles: false,
  indicator: null,
  stopcockOpen: false,
  // Set up (as after New trial); the full walkthrough starts from the real, empty start.
  buretteFilled: true,
  sampleIn: true,
  swirling: false,
  landedML: 0,
  equivalenceML: 24,
  readingML: 0,
  buretteEmpty: false,
  trials: [],
  calculated: [],
};

const tiny: Script = {
  briefing: { goal: { text: "goal" }, why: [], ideas: [], plan: [] },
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

test("guide: a reply to a click is said at once, then the line it cut into comes back", () => {
  const reply = [{ text: "not that one", mood: "thinking" as const }];
  let g = enqueue(startGuide(), reply);
  assert.equal(text(tiny, g), "not that one", "said at once, even mid-line");
  g = advance(tiny, g, base);
  assert.equal(text(tiny, g), "one", "then the scripted line again");
  // The same click again: the same reply again, not a second copy waiting.
  g = enqueue(g, reply, reply);
  g = enqueue(g, reply, reply);
  assert.equal(text(tiny, g), "not that one");
  assert.equal(g.queue.length, 0);
});

test("guide: a new reply replaces the earlier ones it supersedes", () => {
  const first = { text: "are you sure?", mood: "thinking" as const };
  const second = { text: "not quite", mood: "thinking" as const };
  const other = { text: "unrelated", mood: "happy" as const };
  const replies = [first, second];
  let g: GuideState = { ...startGuide(), step: 1, phase: "task", line: 0 };
  g = enqueue(g, [first], replies);
  assert.equal(text(tiny, g), "are you sure?");
  g = enqueue(g, [other]);
  g = enqueue(g, [second], replies);
  assert.equal(text(tiny, g), "not quite", "said at once, in place of the earlier reply");
  assert.deepEqual(g.queue, [other], "other reactions keep their place");
  g = enqueue(g, [], replies);
  assert.equal(text(tiny, g), "unrelated", "cleared, so the next reaction comes up");
});

// Plays the real script start to finish with a student who does each task.
test("salty script: a student who follows along reaches the end", () => {
  // The lab starts with an empty burette and no sample: the student sets up the rough trial.
  let s: LabSnapshot = { ...base, buretteFilled: false, sampleIn: false, readingML: 0 };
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
    else if (id === "tour" || id.startsWith("look")) set({ view: "burette" });
    else if (id.startsWith("fill")) set({ buretteFilled: true, readingML: -0.6 });
    else if (id.startsWith("drain")) {
      set({ stopcockOpen: true });
      set({ readingML: 0.35 });
      set({ stopcockOpen: false });
    } else if (id.startsWith("sample")) set({ sampleIn: true });
    else if (id.startsWith("fresh")) set({ landedML: 0, indicator: null, readingML: 0, sampleIn: true, buretteFilled: true });
    else if (id.startsWith("initial")) {
      set({ view: "monitor" });
      setRow(trial, { initialReadingML: s.readingML });
    }
    else if (id.startsWith("indicator")) set({ indicator: "phenolphthalein" });
    else if (id.startsWith("titrate")) {
      const start = s.readingML;
      set({ stopcockOpen: true, swirling: true, landedML: 23 });
      set({ landedML: 24, readingML: start + 24 });
      set({ stopcockOpen: false });
    } else if (id.startsWith("final")) {
      set({ view: "monitor" });
      setRow(trial, { finalReadingML: s.readingML });
    }
    else if (id.startsWith("calculate")) set({ calculated: [...s.calculated, trial] });
    else assert.fail(`no action for ${id}`);
  };

  const said: string[] = [];
  for (let i = 0; i < 600 && g.phase !== "end"; i += 1) {
    const line = currentLine(SALTY_SCRIPT, g);
    if (line) {
      said.push(resolve(line.text, s));
      g = advance(SALTY_SCRIPT, g, s);
    } else if (g.fixing) {
      // A reminder's task: here, only ever to stop swirling at the endpoint.
      assert.match(g.fixing.id, /^stop-swirling-/);
      set({ swirling: false });
    } else {
      doTask(SALTY_SCRIPT.steps[g.step].id);
    }
  }
  assert.equal(g.phase, "end");
  assert.ok(said.some((t) => t.includes("rough titre is 24.00 mL")));
  assert.ok(said.some((t) => t.includes("waste beaker")), "the setup is explained");
  assert.ok(!g.fired.includes("too-early"), "draining into the waste beaker isn't a mistake");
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

test("salty script: draining into the waste beaker is fine; into the sample before setup isn't", () => {
  let s: LabSnapshot = { ...base, goggles: true, buretteFilled: true, sampleIn: false, readingML: -0.5 };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  set({ stopcockOpen: true });
  set({ readingML: 0.2, stopcockOpen: false });
  assert.equal(g.fired.length, 0, "no reaction while the beaker catches it");
  set({ sampleIn: true });
  set({ stopcockOpen: true, landedML: 0.1 });
  assert.ok(g.fired.includes("too-early"));
});

test("salty script: using the bottles without goggles is called out", () => {
  let s: LabSnapshot = { ...base, buretteFilled: false, sampleIn: false };
  let g = startGuide();
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  set({ buretteFilled: true, readingML: -0.5 });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Goggles first/);
  g = advance(SALTY_SCRIPT, g, s);
  set({ sampleIn: true });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /goggles/i, "again, with new words");
});

// Two things Salty wants to say at once: the moment that won't wait wins, and stale advice is dropped.
test("salty script: the endpoint cuts in, and a swirl reminder it overtakes is dropped", () => {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === "titrate-1");
  const ready: LabSnapshot = { ...base, goggles: true, indicator: "phenolphthalein", trials: [{ trial: 1, rough: true, initialReadingML: 0, finalReadingML: null } as TrialData] };
  // Still on his opening lines when the student starts, without swirling.
  let g: GuideState = { ...startGuide(), step, phase: "say", line: 0 };
  const opening = text(SALTY_SCRIPT, g, ready);
  let s: LabSnapshot = { ...ready, stopcockOpen: true, landedML: 1 };
  g = observe(SALTY_SCRIPT, g, s, ready);
  let prev = s;
  s = { ...s, landedML: 23 };
  g = observe(SALTY_SCRIPT, g, s, prev);
  assert.equal(text(SALTY_SCRIPT, g, s), opening, "the reminder waits for his line");
  assert.equal(g.queue.length, 1, "keep swirling, queued");
  // Reaches the endpoint, still not swirling.
  prev = s;
  s = { ...s, landedML: 24.05 };
  g = observe(SALTY_SCRIPT, g, s, prev);
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Close the stopcock now/, "said at once, mid-line");
  assert.equal(g.queue.length, 0, "the swirl reminder is past its moment");
  // Closing the stopcock: the endpoint line is done with, and the task completes.
  prev = s;
  s = { ...s, stopcockOpen: false };
  g = observe(SALTY_SCRIPT, g, s, prev);
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /There's the pink/, "done mid-explanation: straight to the step's closing line");
});

test("salty script: the endpoint call is for the rough trial and trial 1 only", () => {
  const ids = SALTY_SCRIPT.interjections.map((i) => i.id).filter((id) => id.startsWith("endpoint-"));
  assert.deepEqual(ids, ["endpoint-1", "endpoint-2"]);
});

// Every lab explains itself before the procedure: the goal, why, the ideas (the endpoint here) and the plan.
test("salty script: the briefing comes right after the welcome, before any task", () => {
  const ids = SALTY_SCRIPT.steps.map((st) => st.id);
  assert.equal(ids.indexOf(BRIEFING_STEP), ids.indexOf("welcome") + 1);
  const firstTask = SALTY_SCRIPT.steps.findIndex((st) => st.task);
  assert.ok(ids.indexOf(BRIEFING_STEP) < firstTask, "before the first thing the student does");
  const said = SALTY_SCRIPT.steps[ids.indexOf(BRIEFING_STEP)].say.map((l) => resolve(l.text, base)).join(" ");
  for (const idea of SALTY_SCRIPT.briefing.ideas) assert.ok(said.includes(idea.text), `says ${idea.term}`);
  assert.ok(SALTY_SCRIPT.briefing.ideas.some((i) => i.term === "Endpoint"));
  assert.match(said, /Why\?/);
});

test("salty script: still swirling at the endpoint, he says to stop (and not if they already have)", () => {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === "titrate-4");
  const ready: LabSnapshot = { ...base, goggles: true, indicator: "phenolphthalein", swirling: true, stopcockOpen: true, landedML: 23.9 };
  const run = (stopFirst: boolean) => {
    let g: GuideState = { ...startGuide(), step, phase: "task", line: 0 };
    let s: LabSnapshot = { ...ready, landedML: 24.05 };
    g = observe(SALTY_SCRIPT, g, s, ready);
    let prev = s;
    s = { ...s, stopcockOpen: false };
    g = observe(SALTY_SCRIPT, g, s, prev);
    if (stopFirst) {
      prev = s;
      s = { ...s, swirling: false };
      g = observe(SALTY_SCRIPT, g, s, prev);
    }
    const said: string[] = [];
    for (let i = 0; i < 6; i++) {
      said.push(text(SALTY_SCRIPT, g, s) ?? "");
      g = advance(SALTY_SCRIPT, g, s);
    }
    return { said, fired: g.fired };
  };
  const still = run(false);
  assert.ok(still.said.some((t) => /stop swirling/.test(t)), "told to stop swirling");
  const stopped = run(true);
  assert.ok(!stopped.said.some((t) => /stop swirling/.test(t)), "not once they've stopped");
});

test("salty script: the endpoint call says to stop swirling too, if they are", () => {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === "titrate-1");
  const ready: LabSnapshot = { ...base, goggles: true, indicator: "phenolphthalein", swirling: true, stopcockOpen: true, landedML: 23.9 };
  let g: GuideState = { ...startGuide(), step, phase: "task", line: 0 };
  const s: LabSnapshot = { ...ready, landedML: 24.05 };
  g = observe(SALTY_SCRIPT, g, s, ready);
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Close the stopcock now, and stop swirling/);
});

// Salty's line and the task box never disagree: a reminder that asks for
// something becomes the task until it's done, then the step's task returns.
test("salty script: no indicator: the task becomes the fix, then the titration again", () => {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === "titrate-2");
  const ready: LabSnapshot = { ...base, goggles: true, indicator: null, swirling: true };
  let g: GuideState = { ...startGuide(), step, phase: "task", line: 0 };
  let s = ready;
  const set = (patch: Partial<LabSnapshot>) => {
    const before = s;
    s = { ...s, ...patch };
    g = observe(SALTY_SCRIPT, g, s, before);
  };
  const label = () => {
    const t = currentTask(SALTY_SCRIPT, g);
    return t ? resolve(t.label, s) : null;
  };
  const titrate = resolve(SALTY_SCRIPT.steps[step].task!.label, s);
  set({ stopcockOpen: true, landedML: 1 });
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /no indicator/);
  g = advance(SALTY_SCRIPT, g, s);
  assert.equal(label(), "Close the stopcock, then add phenolphthalein");
  set({ stopcockOpen: false });
  assert.match(label() ?? "", /click phenolphthalein/);
  set({ indicator: "phenolphthalein" });
  assert.equal(label(), titrate, "back to the titration");
});

test("salty script: stop swirling: the task says so until they stop", () => {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === "titrate-4");
  const ready: LabSnapshot = { ...base, goggles: true, indicator: "phenolphthalein", swirling: true, stopcockOpen: true, landedML: 23.9 };
  let g: GuideState = { ...startGuide(), step, phase: "task", line: 0 };
  let s: LabSnapshot = { ...ready, landedML: 24.05 };
  g = observe(SALTY_SCRIPT, g, s, ready);
  let prev = s;
  s = { ...s, stopcockOpen: false };
  g = observe(SALTY_SCRIPT, g, s, prev);
  // He finishes the titration's lines, then says it; the task matches.
  for (let i = 0; i < 6 && !/stop swirling/.test(text(SALTY_SCRIPT, g, s) ?? ""); i++) g = advance(SALTY_SCRIPT, g, s);
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /stop swirling/);
  g = advance(SALTY_SCRIPT, g, s);
  assert.match(resolve(currentTask(SALTY_SCRIPT, g)!.label, s), /Stop swirling/);
  prev = s;
  s = { ...s, swirling: false };
  g = observe(SALTY_SCRIPT, g, s, prev);
  assert.equal(g.fixing, null);
  // The step's own task comes back: look at the burette for the final reading (then the computer).
  assert.match(resolve(currentTask(SALTY_SCRIPT, g)?.label ?? "", s), /burette to read the final volume/);
});

// Every burette reading (initial and final, rough trial and trials 1–3):
// the arrow is on the burette first, and on the computer only once the
// student has looked.
const READINGS = [1, 2, 3, 4].flatMap((trial) => (["initialReadingML", "finalReadingML"] as const).map((field) => ({ trial, field })));
const stepById = (id: string) => {
  const k = SALTY_SCRIPT.steps.findIndex((st) => st.id === id);
  assert.ok(k >= 0, `step ${id}`);
  return k;
};
const withReading = (s: LabSnapshot, trial: number, field: "initialReadingML" | "finalReadingML", value = 0.4): LabSnapshot => ({
  ...s,
  trials: [{ trial, rough: trial === 1, indicator: null, initialReadingML: null, finalReadingML: null, [field]: value }],
});

test("salty script: every reading has a look at the burette, then the computer, in that order", () => {
  for (const { trial, field } of READINGS) {
    const look = stepById(LOOK_STEP[field](trial));
    const record = stepById(RECORD_STEP[field](trial));
    assert.equal(record, look + 1, `${trial} ${field}: look comes just before recording`);
    assert.equal(SALTY_SCRIPT.steps[look].task?.highlight, "view-burette", `${trial} ${field}: look`);
    assert.equal(SALTY_SCRIPT.steps[record].task?.highlight, "view-monitor", `${trial} ${field}: record`);
    // Salty says what to read while the arrow is on the burette; the record step goes straight to its task.
    assert.ok(SALTY_SCRIPT.steps[look].say.length > 0);
    assert.equal(SALTY_SCRIPT.steps[record].say.length, 0);
  }
  // Nothing else asks for a reading on the computer.
  const computerReadings = SALTY_SCRIPT.steps.filter((st) => st.task?.highlight === "view-monitor" && /reading/.test(String(st.task.label)));
  assert.equal(computerReadings.length, READINGS.length);
});

test("salty script: a look at the burette is done by looking, or by having recorded that reading", () => {
  for (const { trial, field } of READINGS) {
    const task = SALTY_SCRIPT.steps[stepById(LOOK_STEP[field](trial))].task!;
    const s: LabSnapshot = { ...base, view: "overview", readingML: 0.4 };
    assert.equal(task.done(s), false, `${trial} ${field}: not yet`);
    assert.equal(task.done({ ...s, view: "monitor" }), false, `${trial} ${field}: the computer isn't a look`);
    assert.equal(task.done({ ...s, view: "titrate" }), false, `${trial} ${field}: the titration close-up isn't a look`);
    assert.equal(task.done({ ...s, view: "burette" }), true, `${trial} ${field}: looked`);
    assert.equal(task.done(withReading({ ...s, view: "monitor" }, trial, field)), true, `${trial} ${field}: already recorded`);
    // Another trial's reading, or the other field, doesn't count.
    const other = field === "initialReadingML" ? "finalReadingML" : "initialReadingML";
    assert.equal(task.done(withReading(s, trial, other)), false, `${trial} ${field}: the other reading`);
    assert.equal(task.done(withReading(s, trial === 4 ? 1 : trial + 1, field)), false, `${trial} ${field}: another trial`);
  }
});

test("guide: at each reading the task moves from the burette to the computer once the student looks", () => {
  for (const { trial, field } of READINGS) {
    const look = stepById(LOOK_STEP[field](trial));
    // Waiting on the look, from the bench.
    const before: LabSnapshot = { ...base, view: "overview", readingML: 0.4, trials: [] };
    let g: GuideState = { ...startGuide(), step: look, phase: "task" };
    assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "view-burette", `${trial} ${field}: burette first`);
    // Going to the computer without looking: still the burette.
    const atComputer = { ...before, view: "monitor" as const };
    g = observe(SALTY_SCRIPT, g, atComputer, before);
    assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "view-burette", `${trial} ${field}: not yet the computer`);
    // Looks: now the computer.
    const looked = { ...atComputer, view: "burette" as const };
    g = observe(SALTY_SCRIPT, g, looked, atComputer);
    assert.equal(g.step, look + 1, `${trial} ${field}: on to recording`);
    assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "view-monitor", `${trial} ${field}: then the computer`);
  }
});

test("guide: already in the burette close-up when a reading comes up, the arrow goes straight to the computer", () => {
  const look = stepById(LOOK_STEP.finalReadingML(3));
  const s: LabSnapshot = { ...base, view: "burette" };
  // Salty finishes the look step's line with the student already looking.
  let g: GuideState = { ...startGuide(), step: look, phase: "say", line: SALTY_SCRIPT.steps[look].say.length - 1 };
  g = advance(SALTY_SCRIPT, g, s);
  assert.equal(g.step, look + 1);
  assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "view-monitor");
});

test("guide: a step that says to skip itself is passed over when reached", () => {
  const script: Script = { ...tiny, steps: [tiny.steps[0], { ...tiny.steps[1], skip: (s) => s.sampleIn }, tiny.steps[2]] };
  let g = advance(script, startGuide(), base);
  g = advance(script, g, base);
  assert.equal(text(script, g), "bye", "skipped while the flask has its sample");
  g = advance(script, advance(script, startGuide(), base), { ...base, sampleIn: false });
  assert.equal(text(script, g), "do it", "not skipped otherwise");
});

// The bench right after a restart: fresh sample, burette refilled to 0.00, the trial's readings cleared.
const restartedBench = (trial: number, trials: TrialData[] = []): LabSnapshot => ({ ...base, trials: trials.filter((t) => t.trial !== trial) });

test("guide: starting the rough trial over goes back to its initial reading, and skips the sample", () => {
  const steps = SALTY_SCRIPT.steps.map((st) => st.id);
  // Mid-titration of the rough trial, with a reminder being put right.
  const mid: GuideState = { ...startGuide(), step: steps.indexOf("titrate-1"), phase: "task", fixing: { id: "no-indicator", task: { label: "x", done: () => false }, fixed: [] } };
  const s = restartedBench(1, [{ trial: 1, indicator: null, initialReadingML: 0.35, finalReadingML: null, rough: true }]);
  let g = restartAt(SALTY_SCRIPT, mid, restartStep(1), s, restarted(1));
  assert.equal(SALTY_SCRIPT.steps[g.step].id, "look-1");
  assert.equal(g.fixing, null, "the reminder is gone: the restart put it right");
  assert.match(text(SALTY_SCRIPT, g, s) ?? "", /Fresh start for rough trial/);
  // Through the explanation, then look and record: the sample step is passed over (it's already in).
  for (let i = 0; i < 10 && g.phase === "say"; i += 1) g = advance(SALTY_SCRIPT, g, s);
  assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "view-burette");
  const look = { ...s, view: "burette" as const };
  g = observe(SALTY_SCRIPT, g, look, s);
  const typed = { ...look, view: "monitor" as const, trials: [{ trial: 1, indicator: null, initialReadingML: 0, finalReadingML: null, rough: true }] };
  g = observe(SALTY_SCRIPT, g, typed, look);
  for (let i = 0; i < 5 && currentLine(SALTY_SCRIPT, g); i += 1) g = advance(SALTY_SCRIPT, g, typed);
  assert.equal(SALTY_SCRIPT.steps[g.step].id, "indicator-1", "straight on to the indicator");
});

test("guide: starting an accurate trial over goes back to its initial reading", () => {
  const steps = SALTY_SCRIPT.steps.map((st) => st.id);
  const mid: GuideState = { ...startGuide(), step: steps.indexOf("titrate-3"), phase: "task" };
  const g = restartAt(SALTY_SCRIPT, mid, restartStep(3), restartedBench(3), restarted(3));
  assert.equal(SALTY_SCRIPT.steps[g.step].id, LOOK_STEP.initialReadingML(3));
  assert.match(text(SALTY_SCRIPT, g) ?? "", /Fresh start for trial 2/);
  assert.equal(restartAt(SALTY_SCRIPT, mid, "no-such-step", base, []), mid, "an unknown step changes nothing");
});

// ---------------------------------------------------------------- reminders put right (lab MVP item 2)

/** The real script, waiting on step `id`'s task, with the bench `s`. */
function at(id: string): GuideState {
  const step = SALTY_SCRIPT.steps.findIndex((st) => st.id === id);
  assert.ok(step >= 0, id);
  return { ...startGuide(), step, phase: "task" };
}
/** Feeds the guide a run of lab changes; returns the guide and every line said (Next pressed after each). */
function play(g0: GuideState, from: LabSnapshot, changes: Partial<LabSnapshot>[]) {
  let g = g0;
  let s = from;
  const said: string[] = [];
  const sayAll = () => {
    for (let i = 0; i < 10; i += 1) {
      const line = currentLine(SALTY_SCRIPT, g);
      if (!line) return;
      said.push(resolve(line.text, s));
      g = advance(SALTY_SCRIPT, g, s);
    }
  };
  for (const c of changes) {
    const before = s;
    s = { ...s, ...c };
    g = observe(SALTY_SCRIPT, g, s, before);
    sayAll();
  }
  return { g, s, said };
}
const titrating: LabSnapshot = { ...base, goggles: true, indicator: "phenolphthalein", trials: [{ trial: 2, indicator: null, initialReadingML: 0, finalReadingML: null, rough: false }] };

test("reminder put right: no indicator, added with the stopcock still open", () => {
  const { g, s, said } = play(at("titrate-2"), { ...titrating, indicator: null }, [
    { stopcockOpen: true, landedML: 1 },
    { indicator: "phenolphthalein" },
  ]);
  assert.ok(said[0].startsWith("Hold on: there's no indicator"));
  assert.equal(said[1], "That's better: now we'll be able to see the endpoint.");
  assert.equal(said.length, 2, "the reminder isn't said again");
  assert.equal(g.fixing, null);
  assert.equal(resolve(currentTask(SALTY_SCRIPT, g)!.label, s), "Titrate to the endpoint, drop by drop at the end, then close the stopcock");
  assert.equal(currentTask(SALTY_SCRIPT, g)!.highlight, "stopcock", "the step's own highlight is back");
});

test("reminder put right: keep swirling, then stop swirling at the endpoint", () => {
  const near = { stopcockOpen: true, landedML: 23 };
  let r = play(at("titrate-3"), titrating, [near, { swirling: true }]);
  assert.ok(r.said[0].startsWith("Keep the flask swirling"));
  assert.equal(r.said[1], "That's it: keep it swirling as the base goes in.");
  assert.equal(r.said.length, 2);
  assert.equal(currentTask(SALTY_SCRIPT, r.g)?.highlight, "stopcock");
  // Closing the stopcock also puts it right.
  r = play(at("titrate-3"), titrating, [near, { stopcockOpen: false }]);
  assert.equal(r.said[1], "Good. Swirl as the base goes in when you open it again.");

  r = play(r.g, r.s, [{ stopcockOpen: true, swirling: true }, { landedML: 24 }, { stopcockOpen: false }, { swirling: false }]);
  assert.ok(r.said.includes("Good. Now for the final reading."));
  assert.equal(r.said.filter((t) => t.startsWith("The pink's staying")).length, 1, "the stop-swirling reminder is said once");
  assert.equal(r.g.fixing, null);
});

test("reminder put right: goggles, without the warning said again after the thanks", () => {
  // Goggles on before Next: the warning on screen goes, the thanks come.
  let g = at("drain-1");
  const s0 = { ...base, buretteFilled: true, sampleIn: false, readingML: -0.5 };
  const open = { ...s0, stopcockOpen: true };
  g = observe(SALTY_SCRIPT, g, open, s0);
  assert.match(text(SALTY_SCRIPT, g, open) ?? "", /Goggles first/);
  const fixed = { ...s0, goggles: true };
  g = observe(SALTY_SCRIPT, g, fixed, open);
  assert.match(text(SALTY_SCRIPT, g, fixed) ?? "", /That's better/);
  g = advance(SALTY_SCRIPT, g, fixed);
  assert.equal(currentLine(SALTY_SCRIPT, g), null, "not the warning again");
  assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "stopcock");
});

test("running dry mid-trial: Salty asks for the trial to start over, with New trial as the task", () => {
  const { g } = play(at("titrate-2"), titrating, [{ stopcockOpen: true, landedML: 10 }, { stopcockOpen: false, buretteEmpty: true }]);
  assert.ok(g.fired.includes("ran-out"));
  assert.equal(currentTask(SALTY_SCRIPT, g)?.highlight, "new-trial");
});

test("stopcock: opens only to drain the rough trial's burette and to titrate", () => {
  assert.equal(stopcockReply("drain-1", 0), null);
  assert.equal(stopcockReply("titrate-3", 0), null);
  assert.equal(stopcockReply("wrap-up", 0), null);
  assert.equal(stopcockReply("look-2", 0), STOPCOCK_NOT_YET[0]);
  assert.equal(stopcockReply("indicator-1", 1), STOPCOCK_NOT_YET[1], "new words on a repeat");
  assert.equal(stopcockReply("final-2", 0), STOPCOCK_TRIAL_DONE);
  for (const id of SALTY_SCRIPT.steps.map((st) => st.id)) {
    if (id.startsWith("titrate-") || id === "drain-1" || id === "wrap-up") continue;
    assert.notEqual(stopcockReply(id, 0), null, id);
  }
});
