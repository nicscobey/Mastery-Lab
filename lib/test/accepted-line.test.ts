import assert from "node:assert/strict";
import test from "node:test";
import { acceptedLine } from "@/lib/accepted-line";

test("says how many scores moved, by how much, and which stay", () => {
  assert.equal(acceptedLine({ students: 9, points: 1, byHand: 0 }, true), "9 scores went up by 1 point.");
  assert.equal(acceptedLine({ students: 1, points: 0.5, byHand: 0 }, false), "1 score went back down by 0.5 points.");
  assert.equal(acceptedLine({ students: 3, points: null, byHand: 2 }, true), "3 scores went up. 2 you set by hand stay the same.");
  assert.equal(acceptedLine({ students: 0, points: null, byHand: 1 }, true), "Accepted. No scores changed. 1 you set by hand stays the same.");
});
