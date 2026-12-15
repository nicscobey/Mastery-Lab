import assert from "node:assert/strict";
import { test } from "node:test";
import { scoreAttempt } from "../scoring";
import { freePlayRun, perfectRun, TYPICAL_SEED, typicalRun } from "./golden/runs";

// Golden runs (docs/labs/density-lab.md §14): scripted students replayed
// through the pure model, scored by the module the server will use.

const lostOf = (s: ReturnType<typeof scoreAttempt>) => s.areas.flatMap((a) => a.lost.map((l) => `${a.id} −${l.points}: ${l.why}`));

test("golden: a perfect guided run scores 100 for every metal", () => {
  const metals = new Set<string>();
  for (let seed = 1; seed <= 40; seed += 1) {
    const { b, record } = perfectRun(seed);
    metals.add(b.r.metal);
    const score = scoreAttempt(record, b.r);
    assert.deepEqual(lostOf(score), [], `seed ${seed}`);
    assert.equal(score.total, 100);
    assert.deepEqual(b.run.refusals, [], "nothing refused");
    assert.equal(b.step(), "done", "every guided step done");
  }
  assert.equal(metals.size, 5, "all five metals come up");
});

test("golden: a typical run loses exactly its listed mistakes (91)", () => {
  const { b, record, mistakes } = typicalRun();
  const score = scoreAttempt(record, b.r);
  assert.equal(TYPICAL_SEED, 75);
  assert.deepEqual(mistakes, ["no goggles", "read from above", "not tared, sample 2", "misread", "misread", "not tared, sample 3"]);
  const lost = lostOf(score);
  assert.equal(lost.length, 3, lost.join("\n"));
  assert.match(lost[0], /^technique −5: Tare: /);
  assert.match(lost[1], /^data −2: Sample 2 final volume: 1 more reading not accepted/);
  assert.match(lost[2], /^results −2: Accuracy: your average density is 2\.\d % from the true value/);
  assert.equal(score.total, 91);
  assert.deepEqual(
    b.run.refusals.map((r) => r.reason),
    ["no_goggles", "not_eye_level", "not_tared", "misread", "misread", "not_tared"],
  );
});

test("golden: free play is never refused for technique, and logs what a teacher would want to see", () => {
  const { b } = freePlayRun(4);
  assert.deepEqual(b.run.refusals, []);
  const kinds = b.run.events.map((e) => e.type);
  assert.ok(kinds.includes("parallax_reading"), "read from above, logged");
  assert.ok(!kinds.includes("not_tared"), "straight on the pan, no boat: nothing to tare");
  assert.equal(b.run.state.rows[2].finalML! > b.run.state.rows[2].initialML!, true);
  assert.notEqual(b.run.state.rows[0].massG, null);
});
