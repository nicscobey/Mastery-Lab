import assert from "node:assert/strict";
import { test } from "node:test";
import { addDrops, dispense, fillBurette, formatReading, isEmpty, readBurette, remainingML } from "../burette";

test("burette: a full burette reads 0.00 mL and holds 50.00 mL", () => {
  const b = fillBurette();
  assert.equal(readBurette(b), 0);
  assert.equal(remainingML(b), 50);
});

test("burette: one drop is 0.05 mL, and 200 drops read exactly 10.00", () => {
  assert.equal(readBurette(addDrops(fillBurette(), 1).state), 0.05);
  assert.equal(formatReading(readBurette(addDrops(fillBurette(), 200).state)), "10.00");
});

test("burette: readings round to the nearest 0.05 mL", () => {
  assert.equal(readBurette(dispense(fillBurette(), 12.37).state), 12.35);
  assert.equal(readBurette(dispense(fillBurette(), 12.38).state), 12.4);
  assert.equal(readBurette(dispense(fillBurette(), 0.02).state), 0);
  assert.equal(readBurette(dispense(fillBurette(), 0.03).state), 0.05);
});

test("burette: can start from a reading other than 0.00", () => {
  const b = fillBurette(1.25);
  assert.equal(readBurette(b), 1.25);
  assert.equal(readBurette(dispense(b, 20).state), 21.25);
});

test("burette: can't go below empty", () => {
  const { state, deliveredML } = dispense(fillBurette(45), 10);
  assert.equal(deliveredML, 5);
  assert.equal(remainingML(state), 0);
  assert.ok(isEmpty(state));
  assert.equal(readBurette(state), 50);
  const again = addDrops(state, 3);
  assert.equal(again.deliveredML, 0);
  assert.equal(remainingML(again.state), 0);
});

test("burette: rejects invalid fills, volumes and drop counts", () => {
  assert.throws(() => fillBurette(-0.05), RangeError);
  assert.throws(() => fillBurette(50.05), RangeError);
  assert.throws(() => dispense(fillBurette(), -1), RangeError);
  assert.throws(() => addDrops(fillBurette(), 1.5), RangeError);
});
