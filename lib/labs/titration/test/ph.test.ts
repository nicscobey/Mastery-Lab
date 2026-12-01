import assert from "node:assert/strict";
import { test } from "node:test";
import { flaskPH } from "../ph";

const close = (actual: number, expected: number, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected pH ${expected} ± ${tolerance}, got ${actual.toFixed(4)}`);

const cases: [number, number][] = [
  [0, 1.0],
  [10.0, 1.37],
  [24.9, 3.7],
  [25.0, 7.0],
  [25.1, 10.3],
  [30.0, 11.96],
];
for (const [volume, expected] of cases) {
  test(`pH: 0.100 M HCl + ${volume.toFixed(2)} mL NaOH gives ${expected.toFixed(2)}`, () => {
    close(flaskPH({ acidConcentrationM: 0.1, baseVolumeML: volume }), expected);
  });
}

test("pH: the curve rises steadily and smoothly through the endpoint", () => {
  let previous = -Infinity;
  for (let hundredths = 2400; hundredths <= 2600; hundredths += 1) {
    const pH = flaskPH({ acidConcentrationM: 0.1, baseVolumeML: hundredths / 100 });
    assert.ok(Number.isFinite(pH) && pH > previous, `pH must increase at ${hundredths / 100} mL`);
    previous = pH;
  }
});

test("pH: the endpoint for another concentration is at its own equivalence volume", () => {
  // 0.088 M × 25.00 mL = 2.200 mmol = 22.00 mL of 0.100 M NaOH.
  close(flaskPH({ acidConcentrationM: 0.088, baseVolumeML: 22.0 }), 7.0);
});

test("pH: rejects negative or missing volumes", () => {
  assert.throws(() => flaskPH({ acidConcentrationM: 0.1, baseVolumeML: -1 }), RangeError);
  assert.throws(() => flaskPH({ acidConcentrationM: 0.1, baseVolumeML: Number.NaN }), RangeError);
});
