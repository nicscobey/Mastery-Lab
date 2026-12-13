import assert from "node:assert/strict";
import { test } from "node:test";
import { check, flowCheck, initialBench, openTrial, perform, readingOf, titrationModel, type Bench } from "../model";

// The titration model's rules (lib/labs/titration/model.ts): each refusal,
// and the events each action logs, exactly as the lab has always logged
// them (scoring.ts reads these names and details).

const EQ = 24;
const guided = (patch: Partial<Bench> = {}): Bench => ({ ...initialBench("guided", EQ, "welcome"), ...patch });
const free = (patch: Partial<Bench> = {}): Bench => ({ ...initialBench("free_play", EQ), ...patch });
const row = (trial: number, initial: number | null, final: number | null) => ({ trial, indicator: null, initialReadingML: initial, finalReadingML: final, rough: trial === 1 });

test("model: indicator: guided takes phenolphthalein only; never before the sample (logged); never twice", () => {
  assert.equal(check(guided({ sampleIn: true }), { type: "indicator", id: "methyl_orange" })?.refused, "wrong_indicator");
  assert.equal(check(free({ sampleIn: true }), { type: "indicator", id: "methyl_orange" }), null, "free play: any indicator");
  assert.deepEqual(check(free(), { type: "indicator", id: "phenolphthalein" }), {
    refused: "indicator_no_sample",
    events: [{ type: "action_refused", detail: { reason: "indicator_no_sample" } }],
  });
  assert.equal(check(free({ sampleIn: true, indicator: "methyl_orange" }), { type: "indicator", id: "phenolphthalein" })?.refused, "indicator_already_in");
  assert.deepEqual(perform(free({ sampleIn: true }), { type: "indicator", id: "phenolphthalein" }), {
    patch: { indicator: "phenolphthalein" },
    events: [{ type: "add_indicator", detail: { indicator: "phenolphthalein", drops: 2 } }],
  });
});

test("model: filling: not mid-trial, not when filled, not with the stopcock open (logged)", () => {
  const fill = { type: "fill", aboveDrops: -10 } as const;
  assert.deepEqual(check(free({ fillDrops: 0, dispensedDrops: 100, sampleIn: true, trials: [row(1, 0, null)] }), fill), { refused: "trial_open", events: [], trial: 1 });
  assert.equal(check(free({ fillDrops: 0 }), fill)?.refused, "already_filled");
  assert.equal(check(free({ fillDrops: 0, dispensedDrops: 1000 }), fill), null, "run dry: filled again");
  assert.deepEqual(check(free({ stopcock: 0.2 }), fill)?.events, [{ type: "action_refused", detail: { reason: "fill_stopcock_open" } }]);
  assert.deepEqual(perform(free(), fill), { patch: { fillDrops: -10, dispensedDrops: 0 }, events: [{ type: "fill_burette", detail: { readingML: -0.5 } }] });
});

test("model: pipetting: once; guided, only after the burette is set and its first reading is in", () => {
  assert.equal(check(free({ sampleIn: true }), { type: "pipette" })?.refused, "sample_already_in");
  assert.equal(check(free(), { type: "pipette" }), null);
  assert.equal(check(guided({ fillDrops: -10 }), { type: "pipette" })?.refused, "acid_too_early", "off the scale");
  assert.equal(check(guided({ fillDrops: -10, dispensedDrops: 18 }), { type: "pipette" })?.refused, "acid_too_early", "no initial reading");
  assert.equal(check(guided({ fillDrops: -10, dispensedDrops: 18, trials: [row(1, 0.4, null)] }), { type: "pipette" }), null);
  assert.deepEqual(perform(free(), { type: "pipette" }).events, [{ type: "pipette_sample", detail: { volumeML: 25 } }]);
});

test("model: New trial and starting over", () => {
  assert.equal(check(guided(), { type: "new_trial" })?.refused, "new_trial_not_yet");
  const mid = guided({ stepId: "titrate-2", sampleIn: true, trials: [row(1, 0.4, 24.4), row(2, 0, null)] });
  assert.equal(openTrial(mid), 2);
  assert.deepEqual(check(mid, { type: "new_trial" }), { refused: "trial_open", events: [], trial: 2 });
  assert.equal(openTrial({ ...mid, stepId: "fresh-2" }), null, "a fresh-flask step has no open trial");
  const done = perform({ ...mid, stopcock: 0.3, swirling: true, calculated: [1, 2], indicator: "phenolphthalein" }, { type: "restart_trial", trial: 2 });
  assert.deepEqual(done.events, [{ type: "trial_restarted", detail: { trial: 2 } }]);
  assert.deepEqual(done.patch.trials, [row(1, 0.4, 24.4), row(2, null, null)]);
  assert.deepEqual(done.patch.calculated, [1]);
  assert.deepEqual(done.patch.selected, { column: 1, field: "initialReadingML" });
  assert.equal(done.patch.stopcock, 0);
  assert.equal(done.patch.swirling, false);
  assert.equal(done.patch.indicator, null);
  assert.deepEqual(perform(free(), { type: "new_trial" }), {
    patch: { stopcock: 0, fillDrops: 0, dispensedDrops: 0, sampleIn: true, landedDrops: 0, indicator: null },
    events: [{ type: "new_trial", detail: {} }],
  });
});

test("model: the stopcock: not with an empty burette; guided, only to drain and titrate (logged)", () => {
  assert.equal(check(free(), { type: "stopcock", open: 0.3 })?.refused, "burette_empty");
  assert.equal(check(free({ fillDrops: 0 }), { type: "stopcock", open: 0.3 }), null);
  assert.deepEqual(check(guided({ fillDrops: 0, stepId: "initial-1" }), { type: "stopcock", open: 0.3 }), {
    refused: "stopcock_not_now",
    events: [{ type: "stopcock_refused", detail: { step: "initial-1" } }],
  });
  assert.equal(check(guided({ fillDrops: 0, stepId: "drain-1" }), { type: "stopcock", open: 0.3 }), null);
  assert.equal(check(guided({ fillDrops: 0, stepId: "titrate-3" }), { type: "stopcock", open: 0.3 }), null);
  assert.equal(check(guided({ fillDrops: 0, stepId: "initial-1", stopcock: 0.2 }), { type: "stopcock", open: 0.3 }), null, "already open: can be changed");
  assert.equal(perform(free(), { type: "stopcock", open: 1.234 }).patch.stopcock, 1);
});

test("model: readings: guided refuses a misread or off the scale (logged); out of order refused everywhere (logged)", () => {
  const b = guided({ fillDrops: 0, dispensedDrops: 8, selected: { column: 0, field: "initialReadingML" } });
  assert.equal(readingOf(b), 0.4);
  const misread = check(b, { type: "record", typedML: 0.5 });
  assert.equal(misread?.refused, "misread");
  assert.deepEqual(misread?.events[0], {
    type: "reading_rejected",
    detail: { trial: 1, field: "initialReadingML", typedML: 0.5, readingML: 0.4, buretteFilled: true, reason: "misread" },
  });
  assert.equal(check(b, { type: "record", typedML: 0.45 }), null, "a drop off is fine");
  assert.equal(check(guided({ fillDrops: -10, selected: b.selected }), { type: "record", typedML: 0 })?.refused, "off_scale");
  assert.equal(check(free({ fillDrops: -10, selected: b.selected }), { type: "record", typedML: 3 }), null, "free play records what's typed");
  const late = free({ fillDrops: 0, dispensedDrops: 8, trials: [row(1, 5, null)], selected: { column: 0, field: "finalReadingML" } });
  assert.equal(check(late, { type: "record", typedML: 4 })?.events[0].type, "reading_refused");
  assert.equal(check(free({ selected: null }), { type: "record", typedML: 1 })?.refused, "no_cell");

  const done = perform({ ...late, landedDrops: 160, trials: [row(1, 0, null)] }, { type: "record", typedML: 8 });
  assert.deepEqual(done.events, [
    {
      type: "record_reading",
      detail: { trial: 1, field: "finalReadingML", typedML: 8, readingML: 0.4, buretteFilled: true, correct: false, flaskML: 8, equivalenceML: EQ },
    },
  ]);
  assert.deepEqual(done.patch.trials, [row(1, 0, 8)]);
  assert.equal(done.patch.selected, undefined, "a final reading leaves the cell where it is");
  assert.deepEqual(perform(b, { type: "record", typedML: 0.4 }).patch.selected, { column: 0, field: "finalReadingML" });
});

test("model: calculating a titre", () => {
  const at = (trials: ReturnType<typeof row>[]) => free({ trials, selected: { column: 0, field: "finalReadingML" } });
  assert.equal(check(at([row(1, 0, null)]), { type: "calculate" })?.refused, "calculate_not_yet");
  assert.equal(check(at([row(1, 5, 5)]), { type: "calculate" })?.refused, "titre_not_positive");
  assert.deepEqual(perform(at([row(1, 0.4, 24.4)]), { type: "calculate" }), {
    patch: { calculated: [1], selected: { column: 1, field: "initialReadingML" } },
    events: [{ type: "calculate_titre", detail: { trial: 1, titreML: 24 } }],
  });
  assert.equal(perform({ ...at([row(4, 0, 24)]), selected: { column: 3, field: "finalReadingML" } }, { type: "calculate" }).patch.selected, undefined, "the last column stays");
});

test("model: flow: running dry closes the stopcock (logged); guided draining past 2.00 mL does too", () => {
  assert.deepEqual(flowCheck(free({ fillDrops: 0, dispensedDrops: 999, stopcock: 1 }), 1), { close: true, why: "ran_out", trial: null, events: [{ type: "burette_ran_out", detail: { trial: null } }] });
  assert.deepEqual(flowCheck(free({ fillDrops: 0, dispensedDrops: 10, stopcock: 0 }), 1), { close: false }, "drops still falling after it closed");
  const drain = guided({ stepId: "drain-1", fillDrops: -10, dispensedDrops: 50, stopcock: 0.3 });
  assert.deepEqual(flowCheck(drain, 1), { close: true, why: "drained_too_far", events: [{ type: "drained_too_far", detail: { readingML: 2.05 } }] });
  assert.deepEqual(flowCheck({ ...drain, mode: "free_play" }, 1), { close: false });
  // Drops land in the flask once the sample is in, otherwise the waste beaker.
  assert.deepEqual(perform(free({ fillDrops: 0, stopcock: 0.2 }), { type: "flow", dispensed: 2, landed: 1 }).patch, { dispensedDrops: 2, wasteDrops: 1 });
  assert.deepEqual(perform(free({ fillDrops: 0, stopcock: 0.2, sampleIn: true }), { type: "flow", dispensed: 2, landed: 1 }).patch, { dispensedDrops: 2, landedDrops: 1 });
});

test("model: tick runs the burette at the stopcock's rate, in whole drops", () => {
  let b = free({ fillDrops: 0, stopcock: 0.05, sampleIn: true });
  // 0.5 drops a second at the slowest: one drop in 2 s.
  for (let i = 0; i < 20; i += 1) b = titrationModel.tick(b, {}, 0.1).state;
  assert.equal(b.landedDrops, 1);
  b = titrationModel.tick({ ...b, stopcock: 1 }, {}, 1).state;
  assert.equal(b.landedDrops, 31, "fully open: 1.5 mL a second");
  assert.equal(titrationModel.tick({ ...b, stopcock: 0 }, {}, 5).state.landedDrops, 31);
});
