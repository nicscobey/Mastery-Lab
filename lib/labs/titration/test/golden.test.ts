import assert from "node:assert/strict";
import { test } from "node:test";
import { freePlayReport } from "../report";
import { SALTY_QUESTIONS } from "../salty-script";
import { scoreAttempt } from "../scoring";
import { freePlayRun, perfectRun, typicalRun } from "./golden/runs";

// Golden runs (docs/labs/lab-framework.md §13): scripted students replayed
// through the pure model and the real guide, scored by the same module the
// server uses.

const lostOf = (score: NonNullable<ReturnType<typeof scoreAttempt>>) => score.areas.flatMap((a) => a.lost.map((l) => `${a.id} −${l.points}: ${l.why}`));

test("golden: a perfect guided run scores 100", () => {
  const { t, score, record } = perfectRun();
  assert.equal(t.guide.phase, "end");
  assert.deepEqual(lostOf(score!), []);
  assert.equal(score!.total, 100);
  assert.deepEqual(t.run.refusals, [], "nothing refused");
  // What a real run logs, in the order the lab logs it.
  const kinds = new Set(record.events.map((e) => e.type));
  for (const k of ["put_on_goggles", "fill_burette", "pipette_sample", "add_indicator", "record_reading", "calculate_titre", "new_trial", "answer_checked", "hand_in", "salty_reaction"]) {
    assert.ok(kinds.has(k), `logs ${k}`);
  }
  assert.equal(record.events.filter((e) => e.type === "record_reading").length, 8);
  assert.equal(record.trials.length, 4);
  for (const e of record.events.filter((x) => x.type === "answer_checked")) assert.equal(e.detail.ok, true, `${e.detail.answer} checks right`);
});

test("golden: a perfect run scores 100 for other unknowns too", () => {
  for (const m of [0.08, 0.0913, 0.12]) assert.equal(perfectRun(m).score!.total, 100, `unknown ${m} M`);
});

test("golden: a typical run loses exactly its listed mistakes", () => {
  const { t, score } = typicalRun();
  assert.equal(t.guide.phase, "end");
  const lost = lostOf(score!);
  assert.equal(lost.length, 5, lost.join("\n"));
  assert.match(lost[0], /^technique −5: Opened the stopcock again before it was time/);
  assert.match(lost[1], /^readings −2: You wrote .* for the trial 1 initial reading/);
  assert.match(lost[2], /^results −2: Overshot the endpoint in trial 2 by 0\.30 mL/);
  assert.match(lost[3], /^calculations −1: You wrote 0\.09640 M\. Concentration of HCl to 3 significant figures/);
  assert.match(lost[4], /^calculations −2\.5: "If you.d overshot.*": you chose "Too low"/);
  assert.equal(score!.total, 87.5);
  assert.deepEqual(
    t.run.refusals.map((r) => r.reason),
    ["stopcock_not_now", "stopcock_not_now", "misread", "misread"],
  );
});

test("golden: the same run gives the same score every time (replayable)", () => {
  assert.deepEqual(typicalRun().score, typicalRun().score);
});

test("golden: free play has no score, and its report has every trial", () => {
  const { t, record } = freePlayRun();
  assert.equal(scoreAttempt(record, SALTY_QUESTIONS), null);
  assert.ok(!record.events.some((e) => e.type === "salty_reaction"), "no Salty in free play");
  const report = freePlayReport(record);
  assert.deepEqual(report.trials.map((r) => r.trial), [1, 2, 3]);
  assert.ok(report.trials[0].overshootML! >= 1, "the rough trial went well past");
  assert.equal(report.trials[1].overshootML, 0.05, "the first pink drop");
  assert.equal(report.spreadML, 0.05, "one extra drop in the second careful trial");
  assert.equal(Math.abs(report.equivalenceML - t.equivalenceML) < 1e-9, true);
});
