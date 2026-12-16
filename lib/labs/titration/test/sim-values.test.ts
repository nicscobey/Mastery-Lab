import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { flaskInnerRadius, flaskLiquidTop, meniscusY } from "../../../../app/ui/labs/titration/geometry";
import { indicatorColor } from "../indicators";
import { flaskPH } from "../ph";

// Titration's numbers through the shared sims (lib/labs/core/sim/) are the
// same, to the last bit, as before they moved there: liquid level, wall
// radius, meniscus, indicator color and pH. golden/sim-values.json was
// recorded from the code before the move.
const pinned = JSON.parse(readFileSync(new URL("./golden/sim-values.json", import.meta.url), "utf8"));

test("liquid level, radius and meniscus are unchanged", () => {
  assert.deepEqual([0, 0.5, 10, 25, 25.05, 49.95, 60, 150, 300, 1000].map(flaskLiquidTop), pinned.top);
  assert.deepEqual([0, 0.003, 0.01, 0.05, 0.112, 0.14, 0.2].map(flaskInnerRadius), pinned.r);
  assert.deepEqual([-5, -1, 0, 12.35, 50, 60].map(meniscusY), pinned.men);
});

test("indicator colors are unchanged", () => {
  const colors = [7, 8.2, 8.9, 9.4, 10, 12]
    .map((p) => indicatorColor("phenolphthalein", p))
    .concat([3, 4, 6, 7, 7.5].map((p) => indicatorColor("bromothymol_blue", p)));
  assert.deepEqual(colors, pinned.col);
});

test("pH is unchanged", () => {
  assert.deepEqual([0, 10, 24.9, 25, 25.05, 26, 40].map((v) => flaskPH({ acidConcentrationM: 0.1, baseVolumeML: v })), pinned.ph);
});
