// K2: Canvas "Multiple answers" → All that apply. Made-up rules only, in the
// shapes Canvas writes.
import test from "node:test";
import assert from "node:assert/strict";
import { canvasRightSet, rightPositions } from "@/lib/canvas-choices";
import type { Cond } from "@/lib/canvas-number";

const eq = (id: string): Cond => ({ op: "varequal", text: id, children: [] });
const not = (c: Cond): Cond => ({ op: "not", text: "", children: [c] });
const and = (...c: Cond[]): Cond => ({ op: "and", text: "", children: c });
const rule = (...c: Cond[]): Cond => ({ op: "conditionvar", text: "", children: c });

test("the right set: <and> of right choices and <not> wrong ones, or the list straight in the rule", () => {
  assert.deepEqual(canvasRightSet([rule(and(eq("a"), not(eq("b")), eq("c"), not(eq("d"))))]), ["a", "c"]);
  assert.deepEqual(canvasRightSet([rule(eq("a"), not(eq("b")), eq(" c "))]), ["a", "c"]);
  // One right answer is still All that apply.
  assert.deepEqual(canvasRightSet([rule(and(eq("b"), not(eq("a"))))]), ["b"]);
});

test("anything else can't be read safely", () => {
  assert.equal(canvasRightSet([]), null);
  // Two full-marks rules, nothing right, another kind of condition, a repeat.
  assert.equal(canvasRightSet([rule(eq("a")), rule(eq("b"))]), null);
  assert.equal(canvasRightSet([rule(and(not(eq("a")), not(eq("b"))))]), null);
  assert.equal(canvasRightSet([rule({ op: "or", text: "", children: [eq("a"), eq("b")] })]), null);
  assert.equal(canvasRightSet([rule(and(eq("a"), eq("a")))]), null);
  assert.equal(canvasRightSet([rule(and(eq("a"), not(and(eq("b"), eq("c")))))]), null);
});

test("right idents become 1-based positions; one that isn't a choice can't be read", () => {
  assert.deepEqual(rightPositions(["x", "y", "z"], ["z", "x"]), [1, 3]);
  assert.equal(rightPositions(["x", "y"], ["q"]), null);
});
