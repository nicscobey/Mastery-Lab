import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeScores, takeMerged, type ScoreInput } from "../score-merge";

const s = (points: (number | null)[], note = "", typed: number | null = null, comments = points.map(() => "")): ScoreInput => ({ points, note, typed, comments });

test("a note typed here keeps the score given somewhere else", () => {
  const { merged, clash } = mergeScores(s([null, null]), s([null, null], "Nice."), s([6, 4]));
  assert.deepEqual(merged, s([6, 4], "Nice."));
  assert.deepEqual(clash, []);
});
test("two people scoring different rows: both count", () => {
  const { merged, clash } = mergeScores(s([null, null]), s([6, null]), s([null, 4]));
  assert.deepEqual(merged.points, [6, 4]);
  assert.deepEqual(clash, []);
});
test("the same row, two scores: a clash; the same score: not one", () => {
  assert.deepEqual(mergeScores(s([3]), s([4]), s([5])).clash, ["score"]);
  assert.deepEqual(mergeScores(s([3]), s([5]), s([5])).clash, []);
});
test("two notes: a clash, and mine is the one held", () => {
  const { merged, clash } = mergeScores(s([3], "a"), s([3], "b"), s([5], "c"));
  assert.deepEqual(clash, ["note"]);
  assert.deepEqual(merged, s([5], "b"));
});
test("a total typed over rows someone else changed: a clash", () => {
  assert.deepEqual(mergeScores(s([3, 2]), s([3, 2], "", 8), s([6, 4])).clash, ["score"]);
  assert.deepEqual(mergeScores(s([3, 2]), s([6, 2]), s([3, 2], "", 8)).clash, ["score"]);
  // My own save that got through without this window hearing: the same score, so nothing to ask.
  assert.deepEqual(mergeScores(s([3, 2]), s([6, 2], "", 8), s([6, 2], "", 8)).clash, []);
});
test("a comment the database trimmed isn't a change", () => {
  assert.deepEqual(mergeScores(s([3], "", null, ["ok "]), s([3], "", null, ["ok then"]), s([3], "", null, ["ok"])).clash, []);
});
test("typing since the save was sent stays", () => {
  assert.deepEqual(takeMerged(s([null], "Nice work"), s([null], "Nice"), s([5], "Nice")), s([5], "Nice work"));
});
