import assert from "node:assert/strict";
import { test } from "node:test";
import { ownResults, scoreAttempt } from "../scoring";
import { trueSaltG } from "../model";
import { freePlayRun, perfectRun, TYPICAL_SEED, typicalRun } from "./golden/runs";

// Golden runs (docs/labs/stoichiometry-lab.md §12): scripted students
// replayed through the pure model, scored by the module the server will use.

const lostOf = (s: ReturnType<typeof scoreAttempt>) => s.areas.flatMap((a) => a.lost.map((l) => `${a.id} −${l.points}: ${l.why}`));

test("golden: a perfect guided run scores 100 for both carbonates, with a 96–99 % yield", () => {
  const variants = new Set<string>();
  for (let seed = 1; seed <= 40; seed += 1) {
    const { b, record } = perfectRun(seed);
    variants.add(b.r.variant);
    const score = scoreAttempt(record, b.r);
    assert.deepEqual(lostOf(score), [], `seed ${seed}`);
    assert.equal(score.total, 100);
    assert.deepEqual(b.run.refusals, [], "nothing refused");
    assert.equal(b.step(), "done", "every guided step done");
    const y = ownResults(record.rows, b.r.variant).percentYield!;
    assert.ok(y >= 95.5 && y <= 99.5, `seed ${seed}: yield ${y.toFixed(2)} %`);
    // The last weighing is the true salt (to the balance's 0.01 g).
    const salt = ownResults(record.rows, b.r.variant).saltG!;
    assert.ok(Math.abs(salt - trueSaltG(b.run.state)) < 0.011, `seed ${seed}: ${salt} vs ${trueSaltG(b.run.state)}`);
  }
  assert.equal(variants.size, 2, "both carbonates come up");
});

test("golden: a typical run is corrected for free the first time, and loses only its repeat misread (98)", () => {
  const { b, record, mistakes } = typicalRun();
  assert.equal(TYPICAL_SEED, 7);
  assert.deepEqual(mistakes, ["no goggles", "misread", "still fizzing", "high", "hot by hand", "weighed hot", "misread"]);
  assert.deepEqual(
    b.run.refusals.map((r) => r.reason),
    ["no_goggles", "misread", "still_fizzing", "high_spatters", "hot_by_hand", "weighed_hot", "misread"],
  );
  const score = scoreAttempt(record, b.r);
  assert.deepEqual(lostOf(score), ["readings −2: Dish and salt, first heating: 1 more reading not accepted"]);
  assert.equal(score.total, 98);
});

test("golden: free play is never refused for technique, and High heat and one weighing show in the yield", () => {
  const { b, record } = freePlayRun(4);
  assert.deepEqual(b.run.refusals, []);
  const kinds = b.run.events.map((e) => e.type);
  assert.ok(kinds.includes("heated_on_high"), "High with liquid, logged");
  assert.ok(kinds.includes("hot_by_hand"), "the hot dish by hand, logged");
  assert.ok(kinds.includes("weighed_hot"), "weighed hot, logged");
  assert.ok(b.run.state.spatteredG > 0.01, `spattered ${b.run.state.spatteredG}`);
  const y = ownResults(record.rows, b.r.variant).percentYield!;
  const careful = ownResults(perfectRun(4).record.rows, b.r.variant).percentYield!;
  assert.ok(y < careful - 1, `free play ${y.toFixed(1)} % vs careful ${careful.toFixed(1)} %`);
});
