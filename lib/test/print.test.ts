import assert from "node:assert/strict";
import { test } from "node:test";
import {
  answerLetters,
  copyVersions,
  DEFAULT_PRINT_OPTIONS,
  keyVersions,
  paperNote,
  parsePrintCount,
  pointsLabel,
  printOptionsOf,
  printCount,
  printSummary,
  summaryGrid,
  totalPoints,
  versionsWarning,
  type PrintedQuestion,
} from "../print";

const q = (correct: number | null, points = 1): PrintedQuestion => ({
  questionId: `q${Math.random()}`,
  prompt: "?",
  points,
  choices: [
    { id: "a", body: "A" },
    { id: "b", body: "B" },
    { id: "c", body: "C" },
    { id: "d", body: "D" },
  ],
  correct,
  explanation: null,
});

test("counts: whole numbers from 1 to 200", () => {
  assert.equal(parsePrintCount("25"), 25);
  assert.equal(parsePrintCount(" 1 "), 1);
  assert.equal(parsePrintCount("200"), 200);
  for (const bad of ["0", "201", "2.5", "", "ten", "-3"]) assert.equal(parsePrintCount(bad), null, bad);
});

test("options: stored values win, anything missing or odd is the default", () => {
  assert.deepEqual(printOptionsOf(null), DEFAULT_PRINT_OPTIONS);
  assert.deepEqual(printOptionsOf({ points: false, keys: "one", summary: "yes" }), {
    ...DEFAULT_PRINT_OPTIONS,
    points: false,
    keys: "one",
  });
});

test("the dialog's words, and the warning without random blocks", () => {
  // Same version: one copy; the printer's dialog makes more (an old count is ignored).
  assert.equal(printSummary("same", 1), "1 copy, the same version for everyone");
  assert.equal(printSummary("same", 25), "1 copy, the same version for everyone");
  assert.equal(printSummary("versions", 12), "12 different versions, one per copy");
  assert.equal(versionsWarning("versions", false), "These copies only differ in order.");
  assert.equal(versionsWarning("versions", true), null);
  assert.equal(versionsWarning("same", false), null);
});

test("which versions print and which get keys", () => {
  assert.deepEqual(copyVersions("same", 1), [1]);
  assert.deepEqual(copyVersions("same", 3), [1], "an old count is ignored");
  assert.equal(printCount("same", 30), 1);
  assert.equal(printCount("same", null), 1, "no versions box to get wrong");
  assert.equal(printCount("versions", 4), 4);
  assert.equal(printCount("versions", null), null);
  assert.deepEqual(copyVersions("versions", 3), [1, 2, 3]);
  assert.deepEqual(keyVersions("same", 1, "per_version"), [1]);
  assert.deepEqual(keyVersions("versions", 3, "per_version"), [1, 2, 3]);
  assert.deepEqual(keyVersions("versions", 3, "one"), [1]);
});

test("answer letters and the summary grid", () => {
  assert.deepEqual(answerLetters([q(0), q(3), q(null)]), ["A", "D", "?"]);
  // All that apply: every right letter (K2).
  assert.deepEqual(answerLetters([{ ...q(null), rightSet: [0, 2] }, { ...q(null), rightSet: [] }]), ["A, C", "?"]);
  const grid = summaryGrid([
    { number: 1, questions: [q(0), q(1)] },
    { number: 2, questions: [q(2), q(3), q(0)] },
  ]);
  assert.equal(grid.columns, 3);
  assert.deepEqual(grid.rows, [
    { version: 1, answers: ["A", "B"] },
    { version: 2, answers: ["C", "D", "A"] },
  ]);
  assert.equal(totalPoints([q(0, 2), q(1, 1.5)]), 3.5);
  assert.equal(pointsLabel(1), "1 point");
  assert.equal(pointsLabel(2.5), "2.5 points");
  assert.equal(paperNote(7), "Paper, version 7");
  assert.equal(paperNote(null), "Paper");
});

test("a number question's answer in the key and the grid is the answer as written", () => {
  const n = { ...q(null), number: { asksUnit: true, short: "0.250 M", full: "Answer: 0.250 (accepts 0.2475 to 0.2525) · units: M" } };
  assert.deepEqual(answerLetters([q(1), n]), ["B", "0.250 M"]);
});
