import assert from "node:assert/strict";
import { test } from "node:test";
import { ANSWER_IDS, checkAnswer, judge, ownResults, parseAnswer, scoreAttempt, sigFigs } from "../scoring";
import type { Rows } from "../model";

const rows: Rows = { dishG: 40.0, dishCarbonateG: 42.1, dryG: [41.48, 41.47] };

test("own results: from the data table, for a 1 : 1 and a 1 : 2 carbonate", () => {
  const a = ownResults(rows, "bicarbonate");
  assert.ok(Math.abs(a.carbonateG! - 2.1) < 1e-9);
  assert.ok(Math.abs(a.molesCarbonate! - 2.1 / 84.01) < 1e-12);
  assert.ok(Math.abs(a.theoreticalG! - (2.1 / 84.01) * 58.44) < 1e-9);
  assert.ok(Math.abs(a.saltG! - 1.47) < 1e-9);
  const b = ownResults(rows, "carbonate");
  assert.ok(Math.abs(b.molesSalt! - (2 * 2.1) / 105.99) < 1e-12);
  assert.equal(ownResults({ dishG: null, dishCarbonateG: 42, dryG: [] }, "bicarbonate").percentYield, null);
});

test("reading answers: numbers, scientific notation, units, significant figures", () => {
  assert.deepEqual(parseAnswer("0.0250 mol"), { value: 0.025, digits: "0.0250", unit: "mol" });
  assert.equal(parseAnswer("2.50 x 10^-2 mol")!.value, 0.025);
  assert.equal(sigFigs("0.0250"), 3);
  assert.equal(sigFigs("1.46"), 3);
  assert.deepEqual(judge("0.0250 mol", 0.02500, "mol"), { number: true, unit: true, precision: true });
  assert.deepEqual(judge("0.025 mol", 0.025, "mol"), { number: true, unit: true, precision: false });
  assert.deepEqual(judge("0.0250", 0.025, "mol"), { number: true, unit: false, precision: true });
  assert.equal(judge("0.0260 mol", 0.025, "mol").number, false);
  assert.equal(judge("97.3 %", 97.31, "percent").number, true);
});

test("check my answers carries a slip forward: a wrong first step isn't marked wrong again later", () => {
  const answers = {
    [ANSWER_IDS.molesCarbonate]: "0.0300 mol", // wrong (should be 0.0250)
    [ANSWER_IDS.ratio]: 0,
    [ANSWER_IDS.molesSalt]: "0.0300 mol", // right from their own moles
    [ANSWER_IDS.theoretical]: "1.75 g", // 0.0300 × 58.44 = 1.753
    [ANSWER_IDS.percentYield]: "83.9 %", // 1.47 ÷ 1.75
  };
  assert.deepEqual(checkAnswer(ANSWER_IDS.molesCarbonate, rows, "bicarbonate", answers), { right: false, off: "number" });
  for (const id of [ANSWER_IDS.ratio, ANSWER_IDS.molesSalt, ANSWER_IDS.theoretical, ANSWER_IDS.percentYield]) {
    assert.deepEqual(checkAnswer(id, rows, "bicarbonate", answers), { right: true, off: null }, id);
  }
  // A 1 : 2 carbonate with 1 : 1 picked: the ratio is wrong, the next step follows their ratio.
  const wrongRatio = { ...answers, [ANSWER_IDS.molesCarbonate]: "0.0198 mol", [ANSWER_IDS.molesSalt]: "0.0198 mol" };
  assert.equal(checkAnswer(ANSWER_IDS.ratio, rows, "carbonate", wrongRatio).right, false);
  assert.equal(checkAnswer(ANSWER_IDS.molesSalt, rows, "carbonate", wrongRatio).right, true);
});

test("scoring: the yield bands, a single weighing, a missing reading, and blank answers", () => {
  const events = [
    { type: "reading_taken", detail: { field: "dish", index: 0 } },
    { type: "reading_taken", detail: { field: "dish_carbonate", index: 0 } },
    { type: "reading_taken", detail: { field: "dry", index: 0 } },
  ];
  const one: Rows = { dishG: 40.0, dishCarbonateG: 42.1, dryG: [41.4] };
  const s = scoreAttempt({ events, rows: one, answers: {} }, { variant: "bicarbonate" });
  const why = s.areas.flatMap((a) => a.lost.map((l) => l.why));
  assert.ok(why.includes("Constant mass: weighed the salt only once"));
  assert.ok(why.includes("Dish and salt, last heating: not recorded"));
  assert.ok(why.includes("Mole ratio: not chosen"));
  assert.equal(s.areas.find((a) => a.id === "calculations")!.points, 0);
  // 1.40 g of salt from 2.10 g NaHCO₃ is 95.8 %: full marks for the result.
  const y = ownResults(one, "bicarbonate").percentYield!;
  assert.ok(y > 95 && y < 96, String(y));
  assert.equal(s.areas.find((a) => a.id === "result")!.points, 20);
});
