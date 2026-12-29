import assert from "node:assert/strict";
import { test } from "node:test";
import { askedTone, drawTone, SKIN_TONES } from "../skin";

test("the body's skin: six tones, from light to dark, each as likely", () => {
  assert.equal(SKIN_TONES.length, 6);
  const light = SKIN_TONES.map(({ color }) => [1, 3, 5].reduce((n, at) => n + parseInt(color.slice(at, at + 2), 16), 0));
  assert.deepEqual(light, [...light].sort((a, b) => b - a));
  const drawn = Array.from({ length: 6 }, () => 0);
  for (let k = 0; k < 6000; k += 1) drawn[drawTone(() => k / 6000)] += 1;
  assert.deepEqual(drawn, [1000, 1000, 1000, 1000, 1000, 1000]);
  assert.equal(drawTone(() => 1), 5);
});
test("a test can ask for a tone, and nothing else is one", () => {
  assert.deepEqual(["1", "6", "0", "7", "2.5", "", "x", null].map(askedTone), [0, 5, null, null, null, null, null, null]);
});
