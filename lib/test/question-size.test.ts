import assert from "node:assert/strict";
import test from "node:test";
import { LARGEST, parseSize, pinchSize, sizeWords, SMALLEST, stepSize, wheelSize } from "../question-size";

test("the buttons go in whole steps and stop at both ends", () => {
  assert.equal(stepSize(1, 1), 1.2);
  assert.equal(stepSize(1.2, -1), 1);
  assert.equal(stepSize(1.13, 1), 1.2);
  assert.equal(stepSize(1.13, -1), 1);
  assert.equal(stepSize(LARGEST, 1), LARGEST);
  assert.equal(stepSize(SMALLEST, -1), SMALLEST);
  let size = SMALLEST;
  for (let i = 0; i < 8; i++) size = stepSize(size, 1);
  assert.equal(size, LARGEST);
});

test("spreading two fingers makes it bigger, pinching smaller, never past the ends", () => {
  assert.ok(wheelSize(1, -4) > 1);
  assert.ok(wheelSize(1, 4) < 1);
  assert.equal(wheelSize(LARGEST, -100), LARGEST);
  assert.equal(wheelSize(SMALLEST, 100), SMALLEST);
  assert.ok(wheelSize(1, -120) <= 1.11, "one click of a mouse wheel is about a tenth");
  assert.equal(wheelSize(1, -3, 1), wheelSize(1, -48));
  assert.equal(pinchSize(1.2, 1.5), 1.8);
  assert.equal(pinchSize(1.2, 0), 1.2);
});

test("a stored size that can't be read is the normal size", () => {
  assert.equal(parseSize("1.4"), 1.4);
  assert.equal(parseSize("9"), LARGEST);
  for (const bad of [null, "", "big", "-1", "0"]) assert.equal(parseSize(bad), 1);
  assert.equal(sizeWords(1.4), "140%");
});

test("a slow pinch, many tiny moves, still adds up", () => {
  let size = 1;
  for (let i = 0; i < 100; i++) size = wheelSize(size, -0.1);
  assert.ok(size > 1.09, `${size}`);
});
