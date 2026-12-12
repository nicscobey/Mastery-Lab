import { test } from "node:test";
import assert from "node:assert/strict";
import { attemptLabel, countedNote, countingIds, type CountedAttempt } from "../attempt-counting";

const online = (n: number, extra: Partial<CountedAttempt> = {}): CountedAttempt => ({
  id: `a${n}`,
  number: n,
  status: "submitted",
  practice: false,
  paper: false,
  paperVersion: null,
  ...extra,
});
const paper = (n: number, version: number | null = null) => online(n, { status: "submitted_by_teacher", paper: true, paperVersion: version });

test("highest and latest: only the counted attempt counts, and the note names it", () => {
  const all = [online(1), online(2), paper(3, 2)];
  assert.deepEqual([...countingIds("highest", all, "a3")], ["a3"]);
  assert.equal(countedNote("highest", all, "a3"), "Attempt 3 (on paper, version 2) counts (the highest)");
  assert.equal(countedNote("latest", all, "a3"), "Attempt 3 (on paper, version 2) counts (the latest)");
  assert.equal(countedNote("highest", all, "a1"), "Attempt 1 counts (the highest)");
});

test("average: every submitted attempt counts, paper included; practice and in progress don't", () => {
  const all = [online(1), paper(2), online(3, { practice: true }), online(4, { status: "in_progress" })];
  assert.deepEqual([...countingIds("average", all, "a2")].sort(), ["a1", "a2"]);
  assert.equal(countedNote("average", all, "a2"), "The average of 2 attempts counts (1 on paper)");
  assert.equal(countedNote("average", [online(1), online(2)], "a2"), "The average of 2 attempts counts");
});

test("no note with one attempt; labels", () => {
  assert.equal(countedNote("highest", [paper(1)], "a1"), null);
  assert.equal(countedNote("average", [online(1), online(2, { status: "in_progress" })], "a1"), null);
  assert.equal(attemptLabel(paper(2)), "Attempt 2 (on paper)");
  assert.equal(attemptLabel(online(2)), "Attempt 2");
});
