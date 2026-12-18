import assert from "node:assert/strict";
import { test } from "node:test";
import { createGuideStore } from "@/app/ui/labs/shell/guide/guide-store";
import { currentTask, openingSaid, resolve } from "@/lib/labs/core/guide";
import { DENSITY_GUIDE, asLine, type DensitySnapshot } from "../guide";
import { benchAtStep } from "../jump";
import type { Bench } from "../model";
import { randomize } from "../randomize";
import { densityModel } from "../model";
import { isRefused } from "@/lib/labs/core/model";
import { BRIEFING, CALCULATIONS_LINE, DONE_LINE, DROPPED_LINE, QUESTIONS_LINE } from "../script";
import { STEPS, STEP_TASKS } from "../steps";

// Density on the shared guide: Salty follows the bench.

const r = randomize(75);
const setup = { samples: r.samples, startWaterML: r.startWaterML };
const snap = (b: Bench, calcsDone = false, questionsDone = false): DensitySnapshot => ({ ...b, calcsDone, questionsDone });
const at = (i: number) => snap(benchAtStep(setup, i));
const reply = asLine({ text: "Goggles first, please.", mood: "worried" });

function salty(start: DensitySnapshot) {
  const store = createGuideStore(DENSITY_GUIDE, start);
  return {
    store,
    said: () => store.getState().said?.text,
    seq: () => store.getState().said?.seq,
    task: () => {
      const t = currentTask(DENSITY_GUIDE, store.getState().guide);
      return t ? resolve(t.label, start) : null;
    },
    opening: () => openingSaid(DENSITY_GUIDE, store.getState().guide),
    reply: () => store.say([reply], [store.getState().guide.interjecting].filter((l) => l !== null)),
  };
}

test("the opening, then each step's line and task together, then the notebook", () => {
  const s = salty(at(0));
  for (const line of BRIEFING) {
    assert.equal(s.said(), line.text);
    assert.equal(s.task(), null);
    s.store.next();
  }
  STEPS.forEach((step, i) => {
    s.store.observe(at(i));
    assert.equal(s.said(), resolve(step.task!.line!.text, at(i)));
    assert.equal(s.task(), STEP_TASKS[i]);
    // Next does nothing while a step waits to be done.
    const seq = s.seq();
    s.store.next();
    assert.equal(s.seq(), seq);
  });
  const end = benchAtStep(setup, STEPS.length);
  const notebook: [boolean, boolean, string, string][] = [
    [false, false, CALCULATIONS_LINE.text, "Do the calculations in the notebook"],
    [true, false, QUESTIONS_LINE.text, "Answer the questions in the notebook"],
    [true, true, DONE_LINE.text, "Hand in"],
    [false, true, CALCULATIONS_LINE.text, "Do the calculations in the notebook"],
  ];
  for (const [calcs, questions, line, task] of notebook) {
    s.store.observe(snap(end, calcs, questions));
    assert.equal(s.said(), line);
    assert.equal(s.task(), task);
  }
});

test("a step done early during the opening: he finishes it, then goes to the step the bench is on", () => {
  const s = salty(at(0));
  s.reply();
  assert.equal(s.said(), reply.text);
  s.store.observe(at(1));
  assert.equal(s.said(), BRIEFING[0].text, "the reply goes with the step, and the opening comes back");
  s.store.next();
  s.store.next();
  assert.equal(s.task(), STEP_TASKS[1]);
});

test("a step undone: back to it", () => {
  const s = salty(at(0));
  s.store.resume(at(2), BRIEFING.length);
  assert.equal(s.task(), STEP_TASKS[2]);
  s.store.observe(at(1));
  assert.equal(s.task(), STEP_TASKS[1]);
});

test("a reply shows at once, replaces the one before, and goes with Next or when the step is done", () => {
  const s = salty(at(0));
  s.store.resume(at(2), BRIEFING.length);
  const line = s.said();
  s.reply();
  const first = s.seq()!;
  s.reply();
  assert.equal(s.seq(), first + 1, "said again");
  assert.equal(s.task(), STEP_TASKS[2], "the task stays");
  s.store.next();
  assert.equal(s.said(), line, "one Next clears both");
  s.reply();
  s.store.observe(at(3));
  assert.equal(s.said(), resolve(STEPS[3].task!.line!.text, at(3)));
  // In the notebook, filling it in doesn't take a reply away.
  const end = benchAtStep(setup, STEPS.length);
  s.store.observe(snap(end));
  s.reply();
  s.store.observe(snap(end, true));
  assert.equal(s.said(), reply.text);
  assert.equal(s.task(), "Answer the questions in the notebook");
});

test("a saved run comes back where the opening was left, or at the bench's step", () => {
  const s = salty(at(0));
  s.store.resume(at(1), 1);
  assert.equal(s.said(), BRIEFING[1].text);
  assert.equal(s.opening(), 1);
  s.store.resume(at(6), BRIEFING.length);
  assert.equal(s.task(), STEP_TASKS[6]);
  assert.equal(s.opening(), BRIEFING.length);
});

test("a sample dropped in: Salty says so first, then the next step's line (not the other way round)", () => {
  const i = STEPS.findIndex((st) => st.id === "slide-1");
  const s = salty(at(0));
  s.store.resume(at(i), BRIEFING.length);
  const bench = benchAtStep(setup, i);
  for (const tilted of [false, true]) {
    const res = densityModel.apply(bench, { type: "slide", sample: 0, tilted });
    assert.ok(!isRefused(res));
    const t = salty(at(0));
    t.store.resume(at(i), BRIEFING.length);
    t.store.observe(snap(res.state));
    if (tilted) {
      assert.equal(t.said(), resolve(STEPS[i + 1].task!.line!.text, snap(res.state)), "slid in: straight to the next step");
    } else {
      assert.equal(t.said(), DROPPED_LINE.text, "dropped: the warning, not the next step's line");
      t.store.next();
      assert.equal(t.said(), resolve(STEPS[i + 1].task!.line!.text, snap(res.state)), "then the next step");
    }
  }
  assert.equal(s.task(), STEP_TASKS[i]);
});
