import assert from "node:assert/strict";
import { test } from "node:test";
import { generateUnknown } from "../unknown";

test("unknown: the same seed always gives the same concentration", () => {
  for (const seed of [1, 42, 2026, 123456789]) {
    assert.deepEqual(generateUnknown({ seed }), generateUnknown({ seed }));
  }
});

test("unknown: different seeds give a spread of concentrations", () => {
  const values = new Set(Array.from({ length: 200 }, (_, seed) => generateUnknown({ seed }).concentrationM));
  assert.ok(values.size > 25, `only ${values.size} distinct values`);
});

test("unknown: always between 0.080 and 0.120 M with 3 decimal places", () => {
  let min = Infinity;
  let max = -Infinity;
  for (let seed = 0; seed < 5000; seed += 1) {
    const c = generateUnknown({ seed }).concentrationM;
    assert.ok(c >= 0.08 && c <= 0.12, `out of range: ${c}`);
    assert.equal(Math.round(c * 1000) / 1000, c, `not 3 decimal places: ${c}`);
    min = Math.min(min, c);
    max = Math.max(max, c);
  }
  assert.equal(min, 0.08, "reaches 0.080");
  assert.equal(max, 0.12, "reaches 0.120");
});

test("unknown: without a seed, records the random seed it used", () => {
  const u = generateUnknown();
  assert.deepEqual(generateUnknown({ seed: u.seed }), u);
});
