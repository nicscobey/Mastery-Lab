import test from "node:test";
import assert from "node:assert/strict";
import { answersLine, listLetters, notQuiteLine, partPoints, rightLetters, tickCounts } from "@/lib/choices-answer";

test("letters read as a list", () => {
  assert.equal(listLetters([]), "");
  assert.equal(listLetters(["A"]), "A");
  assert.equal(listLetters(["A", "C"]), "A and C");
  assert.equal(listLetters(["A", "C", "E"]), "A, C and E");
});

test("the right letters follow the order the student saw", () => {
  const choices = [{ id: "x" }, { id: "y" }, { id: "z" }];
  assert.deepEqual(rightLetters(choices, ["z", "x"]), ["A", "C"]);
  assert.equal(answersLine(rightLetters(choices, ["z", "x"])), "The answers: A and C");
  assert.equal(answersLine(["B"]), "The answer: B");
});

test("the not-quite line counts what was found and what was ticked wrongly", () => {
  const c = tickCounts(["a", "c", "b"], ["a", "c", "e"]);
  assert.deepEqual(c, { rightTicked: 2, wrongTicked: 1, rightTotal: 3 });
  assert.equal(notQuiteLine(c), "Not quite. You found 2 of the 3 right answers, and ticked 1 that isn't right.");
  assert.equal(notQuiteLine({ rightTicked: 1, wrongTicked: 0, rightTotal: 2 }), "Not quite. You found 1 of the 2 right answers.");
  assert.equal(notQuiteLine({ rightTicked: 0, wrongTicked: 2, rightTotal: 1 }), "Not quite. You found 0 of the 1 right answer, and ticked 2 that aren't right.");
});

test("part points: never below 0; ticking every box earns nothing when as many are wrong as right", () => {
  assert.equal(partPoints(3, { rightTicked: 3, wrongTicked: 0, rightTotal: 3 }), 3);
  assert.equal(partPoints(3, { rightTicked: 2, wrongTicked: 1, rightTotal: 3 }), 1);
  assert.equal(partPoints(3, { rightTicked: 1, wrongTicked: 2, rightTotal: 3 }), 0);
  assert.equal(partPoints(2, { rightTicked: 2, wrongTicked: 2, rightTotal: 2 }), 0);
  assert.equal(partPoints(1, { rightTicked: 1, wrongTicked: 0, rightTotal: 3 }), 0.33);
  assert.equal(partPoints(5, { rightTicked: 0, wrongTicked: 0, rightTotal: 0 }), 0);
  // 3 right of 5: every box would be (3 - 2) / 3 by the formula, but earns nothing.
  assert.equal(partPoints(3, { rightTicked: 3, wrongTicked: 2, rightTotal: 3 }, 5), 0);
  // Every choice right: ticking them all is simply right.
  assert.equal(partPoints(3, { rightTicked: 4, wrongTicked: 0, rightTotal: 4 }, 4), 3);
});
