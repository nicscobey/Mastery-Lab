import assert from "node:assert/strict";
import { test } from "node:test";
import { INDICATORS, indicatorColor, toCss } from "../indicators";

test("phenolphthalein: colorless at pH 8.2 and below", () => {
  assert.equal(indicatorColor("phenolphthalein", 8.2).a, 0);
  assert.equal(indicatorColor("phenolphthalein", 3).a, 0);
});

test("phenolphthalein: full pink at pH 10.0 and above", () => {
  assert.deepEqual(indicatorColor("phenolphthalein", 10.0), INDICATORS.phenolphthalein.stops[1]);
  assert.deepEqual(indicatorColor("phenolphthalein", 13), INDICATORS.phenolphthalein.stops[1]);
});

test("phenolphthalein: pale pink halfway through its range (pH 9.1)", () => {
  const mid = indicatorColor("phenolphthalein", 9.1);
  assert.ok(mid.a > 0.4 && mid.a < 0.45, `alpha ${mid.a}`);
  assert.ok(mid.r > mid.g, "pinkish");
});

test("bromothymol blue: yellow at pH 6.0, green at 6.8, blue at 7.6", () => {
  assert.deepEqual(indicatorColor("bromothymol_blue", 6.0), INDICATORS.bromothymol_blue.stops[0]);
  assert.deepEqual(indicatorColor("bromothymol_blue", 6.8), INDICATORS.bromothymol_blue.stops[1]);
  assert.deepEqual(indicatorColor("bromothymol_blue", 7.6), INDICATORS.bromothymol_blue.stops[2]);
  const green = indicatorColor("bromothymol_blue", 6.8);
  assert.ok(green.g > green.r && green.g > green.b, "middle is green");
});

test("methyl orange: red at pH 3.1, orange at 3.75, yellow at 4.4", () => {
  assert.deepEqual(indicatorColor("methyl_orange", 3.1), INDICATORS.methyl_orange.stops[0]);
  assert.deepEqual(indicatorColor("methyl_orange", 3.75), INDICATORS.methyl_orange.stops[1]);
  assert.deepEqual(indicatorColor("methyl_orange", 4.4), INDICATORS.methyl_orange.stops[2]);
});

test("indicators: colors change smoothly (no jumps) across each range", () => {
  for (const indicator of Object.values(INDICATORS)) {
    let previous = indicatorColor(indicator.id, indicator.lowPH);
    for (let i = 1; i <= 100; i += 1) {
      const pH = indicator.lowPH + ((indicator.highPH - indicator.lowPH) * i) / 100;
      const color = indicatorColor(indicator.id, pH);
      const jump = Math.max(
        Math.abs(color.r - previous.r),
        Math.abs(color.g - previous.g),
        Math.abs(color.b - previous.b),
        Math.abs(color.a - previous.a) * 255,
      );
      assert.ok(jump <= 8, `${indicator.name} jumps by ${jump} at pH ${pH.toFixed(3)}`);
      previous = color;
    }
  }
});

test("indicators: CSS color string", () => {
  assert.equal(toCss({ r: 1, g: 2, b: 3, a: 0.5 }), "rgba(1, 2, 3, 0.5)");
});
