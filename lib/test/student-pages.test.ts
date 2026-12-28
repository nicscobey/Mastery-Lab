import { practiceScore, skillCredit } from "@/lib/mastery-rule";
import assert from "node:assert/strict";
import test from "node:test";
import {
  assignmentState,
  bySoonestDue,
  byMostNeeded,
  closest,
  goalText,
  hasFullCredit,
  howCloseText,
  improving,
  meetsRule,
  moreRightNeeded,
  openUnitId,
  rightOfText,
  unitOrder,
} from "../student-pages";

// Newest first. "1" = right, "0" = wrong.
const m = (s: string) => [...s].map((c) => c === "1");

test("the rule: 10 different questions, 9 of the newest 10 and 4 of the newest 5", () => {
  assert.equal(meetsRule(m("1111111110"), 10), true);
  assert.equal(meetsRule(m("1111111110"), 9), false); // too few different questions
  assert.equal(meetsRule(m("1111011110"), 10), false); // 8 of 10
  assert.equal(meetsRule(m("0111111111"), 10), true); // 9 of 10, 4 of 5
  assert.equal(meetsRule(m("0011111111"), 10), false); // 3 of the newest 5
});

test("more right needed: nothing yet means 10", () => {
  assert.equal(moreRightNeeded([], 0), 10);
});

test("more right needed: already proficient means 0", () => {
  assert.equal(moreRightNeeded(m("1111111111"), 12), 0);
});

test("more right needed: different questions can be what's missing", () => {
  // 6 answered, all right: 4 more to reach 10 different questions.
  assert.equal(moreRightNeeded(m("111111"), 6), 4);
});

test("more right needed: the wrong answers have to leave the newest 10", () => {
  // 5 of 10 right, wrong ones spread out: 7 more right leaves "1010…" → 9 of 10.
  assert.equal(moreRightNeeded(m("1010101100"), 10), 7);
  // One wrong answer at the very end of the 10: still 9 of 10, needs no more.
  assert.equal(moreRightNeeded(m("1111111110"), 10), 0);
  // Two wrong at the end: one more right pushes one out.
  assert.equal(moreRightNeeded(m("1111111100"), 10), 1);
});

test("more right needed: the newest 5 part", () => {
  // Two wrong among the newest 5: they stay in the newest 10 until pushed out,
  // so it takes 9 more right (9 of 10 with one wrong left at the end).
  assert.equal(moreRightNeeded(m("0011111111"), 10), 9);
});

test("how close in words", () => {
  assert.equal(howCloseText(1), "almost there");
  assert.equal(howCloseText(2), "almost there");
  assert.equal(howCloseText(5), "5 more right to go");
});

test("the goal beside a practice question", () => {
  assert.equal(goalText(moreRightNeeded([], 0)), "10 more right puts you at Proficient");
  assert.equal(goalText(1), "1 more right puts you at Proficient");
  assert.equal(goalText(0), "You’re at Proficient");
});

test("the newest 10 answers alone give the same goal as the full count of questions", () => {
  // The meter only has the newest 10, so it passes their count as "different questions".
  for (const s of ["", "1", "0110", "111111111", "1111111100", "0011111111", "1111111110"]) {
    const marks = m(s);
    const distinct = s.length === 10 ? 14 : s.length;
    assert.equal(moreRightNeeded(marks, marks.length), moreRightNeeded(marks, distinct), s);
  }
});

test("improving only when the newest 5 beat the 5 before", () => {
  assert.equal(improving(m("1111000000")), 4);
  assert.equal(improving(m("1100011000")), null); // 2 vs 2: no label
  assert.equal(improving(m("0000011111")), null); // getting worse: no label
  assert.equal(improving(m("11110")), null); // fewer than 10 answers
});

test("closest picks the assignment needing the fewest more right", () => {
  const best = closest([
    { assignmentId: "a", distinct: 4, marks: m("1111") },
    { assignmentId: "b", distinct: 10, marks: m("1111111100") },
  ]);
  assert.equal(best?.assignmentId, "b");
  assert.equal(best?.needed, 1);
  assert.equal(closest([]), null);
});

test("assignment state: done, past due or open", () => {
  const now = new Date("2026-12-08T12:00:00Z");
  const base = { title: "x", skillsTotal: 3, skillsProficient: 1, finalized: false, dueAt: null };
  assert.equal(assignmentState({ ...base, mode: "formative" }, now), "open");
  assert.equal(assignmentState({ ...base, mode: "formative", skillsProficient: 3 }, now), "done");
  assert.equal(assignmentState({ ...base, mode: "formative", dueAt: "2026-12-01T00:00:00Z" }, now), "open");
  assert.equal(assignmentState({ ...base, mode: "graded", dueAt: "2026-12-01T00:00:00Z" }, now), "past_due");
  assert.equal(assignmentState({ ...base, mode: "graded", dueAt: "2026-12-10T00:00:00Z" }, now), "open");
  assert.equal(assignmentState({ ...base, mode: "graded", finalized: true }, now), "done");
  // 100% by the deadline is the grade: done once it's past, and still open until then.
  assert.equal(assignmentState({ ...base, mode: "graded", fullCredit: true, dueAt: "2026-12-01T00:00:00Z" }, now), "done");
  assert.equal(assignmentState({ ...base, mode: "graded", fullCredit: true, dueAt: "2026-12-10T00:00:00Z" }, now), "open");
  assert.deepEqual([hasFullCredit("graded", "100.00"), hasFullCredit("graded", 99.5), hasFullCredit("graded", null), hasFullCredit("formative", 100)], [true, false, false, false]);
  // Graded and all proficient but no grade yet: still open until it's due.
  assert.equal(assignmentState({ ...base, mode: "graded", skillsProficient: 3, dueAt: "2026-12-10T00:00:00Z" }, now), "open");
});

test("soonest due first, no due date last, then title", () => {
  const list = [
    { title: "C", dueAt: null },
    { title: "B", dueAt: "2026-12-10T00:00:00Z" },
    { title: "A", dueAt: null },
    { title: "D", dueAt: "2026-12-09T00:00:00Z" },
  ].sort(bySoonestDue);
  assert.deepEqual(list.map((x) => x.title), ["D", "B", "A", "C"]);
});

test("part credit: 10% for each right answer in the last 10, up to 90%; Proficient is 100%", () => {
  assert.deepEqual([0, 3, 8, 9, 10].map((n) => skillCredit(false, n)), [0, 30, 80, 90, 90]);
  assert.equal(skillCredit(true, 9), 100);
  assert.equal(practiceScore([100, 80, 0]), 60);
  assert.equal(practiceScore([]), 0);
});

test("units: current first, then newest first", () => {
  const units = [
    { id: "u1", position: 1 },
    { id: "u2", position: 2 },
    { id: "u3", position: 3 },
    { id: "u4", position: 4 },
  ];
  assert.deepEqual(unitOrder(units, "u2").map((u) => u.id), ["u2", "u4", "u3", "u1"]);
  assert.deepEqual(unitOrder(units, null).map((u) => u.id), ["u4", "u3", "u2", "u1"]);
});

test("the open unit: current if it has work, else the soonest due", () => {
  const units = [
    { id: "u1", open: [{ title: "a", dueAt: "2026-12-20T00:00:00Z" }] },
    { id: "u2", open: [{ title: "b", dueAt: "2026-12-10T00:00:00Z" }] },
    { id: "u3", open: [] },
  ];
  assert.equal(openUnitId(units, "u1"), "u1");
  assert.equal(openUnitId(units, "gone"), "u2");
  assert.equal(openUnitId(units, null), "u2");
  assert.equal(openUnitId([{ id: "u3", open: [] }], null), null);
});

test("practice next: most work needed first", () => {
  const list = [
    { title: "B", needed: 2 },
    { title: "A", needed: 5 },
    { title: "C", needed: 5 },
  ].sort(byMostNeeded);
  assert.deepEqual(list.map((x) => x.title), ["A", "C", "B"]);
});

test("right out of the answers counted, at most the newest 10", () => {
  assert.equal(rightOfText([]), "No answers yet");
  assert.equal(rightOfText(m("0")), "0 of 1 right");
  assert.equal(rightOfText(m("01")), "1 of 2 right");
  assert.equal(rightOfText(m("1111100000")), "5 of 10 right");
  assert.equal(rightOfText(m("11111000001111")), "5 of 10 right"); // only the newest 10
});
