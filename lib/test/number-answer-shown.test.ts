// "The answer: …" for each kind of accepted answer (docs/number-and-picture-questions-design.md).
import test from "node:test";
import assert from "node:assert/strict";
import { shownAnswerText, shownOf } from "../number-answer";

test("the answer shown: the first answer as written, with the unit; a range as between", () => {
  assert.equal(shownAnswerText(shownOf({ kind: "percent", written: "0.250", tolerance: "1" }, "M")), "0.250 M");
  assert.equal(shownAnswerText(shownOf({ kind: "exact", written: "6.02e23" }, null)), "6.02 × 10²³");
  assert.equal(shownAnswerText(shownOf({ kind: "range", low: "2", high: "3" }, "g")), "between 2 and 3 g");
});
