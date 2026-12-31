import { test } from "node:test";
import assert from "node:assert/strict";
import { cellChanged, cellGrade, itemGrade, itemWords, realScore, type ClassGradeItem } from "@/lib/class-grade";
import { cellLook } from "@/lib/grade-entry";
import { gradesCsv, type GradeCell } from "@/lib/grades";
import { curveAdd, curved, readScore, toCurve, toFill, toPercent, withChange, type ScoreChange, type ScoreRow } from "@/lib/score-changes";

const fill = (filled: number): ScoreChange => ({ filled, curve: null });
const curve = (add: number, over = false): ScoreChange => ({ filled: null, curve: { add, over } });
const cell = (over: Partial<GradeCell>): GradeCell => {
  const c: GradeCell = {
    kind: "handin", assignmentId: "a", periodId: "p", reviewId: null, reportAttemptId: null, mode: "graded", status: "graded",
    gradePct: null, currentPct: 0, latePct: null, skillsProficient: 0, skillsTotal: 0, opensAt: "2026-12-01T00:00:00Z", ...over,
  };
  return { ...c, changed: cellChanged(c) };
};
const row = (id: string, status: string, score: number | null, now = score, change: ScoreChange | null = null): ScoreRow => ({ id, name: id, status, now, score, change });

test("a filled-in score counts until there's a real one, and then the real one does", () => {
  assert.equal(withChange(0, "missing", fill(50)), 50);
  assert.equal(withChange(null, "not_started", fill(0)), 0);
  assert.equal(withChange(null, "score_pending", fill(50)), 50, "handed in, not graded yet");
  assert.equal(withChange(85, "graded", fill(0)), 85);
  assert.equal(withChange(20, "graded", fill(50)), 20, "even when it's lower");
  assert.equal(withChange(75, "late", fill(0)), 75, "with what the late policy left");
  assert.equal(withChange(null, "excused", fill(0)), null);
  assert.equal(withChange(null, "score_hidden", fill(0)), null);
});

test("late work with no late policy: its own score takes over from a filled-in one", () => {
  const late = { graded: true, status: "late" as const, gradePct: 0, scorePct: 85 };
  assert.equal(itemGrade({ ...late, change: fill(0), policyOn: false }), 85);
  assert.equal(itemGrade({ ...late, gradePct: 75, change: fill(0), policyOn: true }), 75);
  assert.equal(itemGrade({ ...late, change: null, policyOn: false }), 0, "never filled in: as before");
});

test("a curve: never over 100% unless allowed, never lower than it was, and only on real scores", () => {
  assert.deepEqual([curved(72, 5, false), curved(98, 5, false), curved(98, 5, true), curved(104, 5, false)], [77, 100, 103, 104]);
  assert.equal(withChange(0, "missing", curve(5)), 0);
  assert.equal(withChange(null, "in_progress", curve(5)), null);
  assert.equal(withChange(60, "graded", { filled: 0, curve: { add: 5, over: false } }), 65, "filled in, handed in, then curved");
});

test("who a fill changes", () => {
  const rows = [row("ana", "missing", null, 0), row("ben", "not_started", null), row("cy", "score_pending", null), row("dee", "in_progress", null), row("eli", "graded", 70), row("fay", "missing", null, 0, fill(0))];
  assert.deepEqual(toFill(rows, "missing", 0).map((s) => s.id), ["ana"], "already filled in with the same score");
  assert.deepEqual(toFill(rows, "all", 50), [{ id: "ana", name: "ana", from: 0, to: 50 }, { id: "ben", name: "ben", from: null, to: 50 }, { id: "fay", name: "fay", from: 0, to: 50 }]);
  assert.deepEqual(toFill(rows, "all", null), []);
  const typed = (over: Partial<ScoreChange>) => ({ filled: null, curve: null, ...over });
  const kept = [row("gus", "missing", null, 70, typed({ filled: 70, byHand: true })), row("hal", "not_started", null, 0, typed({ filled: 0, byHand: true })), row("ivy", "missing", null, 80, typed({ set: 80 }))];
  for (const who of ["missing", "all"] as const) assert.deepEqual(toFill(kept, who, 50), [], "typed for that student, a zero too");
});

test("who a curve changes; a second curve starts from the real scores", () => {
  const rows = [row("ana", "graded", 90, 95, curve(5)), row("ben", "graded", 60), row("cy", "missing", null, 0)];
  assert.equal(curveAdd(rows, { by: "top" }), 10);
  assert.deepEqual(toCurve(rows, { by: "top" }, false).map((s) => [s.id, s.from, s.to]), [["ana", 95, 100], ["ben", 60, 70]]);
  assert.deepEqual(toCurve(rows, { by: "add", add: 0 }, false), []);
  assert.equal(curveAdd([row("ana", "graded", 100)], { by: "top" }), null);
  assert.equal(curveAdd([], { by: "top" }), null);
});

test("typed scores, in points or percent", () => {
  assert.deepEqual([readScore("5", 20), readScore("21", 20), readScore("", 20), readScore("-1", 20), readScore("x", 20)], [5, null, null, null, null]);
  assert.deepEqual([toPercent(5, "points", 20), toPercent(5, "percent", 20)], [25, 5]);
});

test("Grades and the export show the new score and what it was", () => {
  const missing = cell({ status: "missing", gradePct: 0, change: fill(50) });
  assert.deepEqual(cellLook(missing), { main: "50%", pct: 50, status: "missing", word: "Missing", notes: [], entered: true });
  const c = cell({ gradePct: 72, currentPct: 72, change: curve(5) });
  assert.deepEqual(cellLook(c), { main: "77%", pct: 77, status: null, word: null, notes: ["Curved · was 72%"], entered: false });
  assert.deepEqual([cellGrade(c), realScore(c), realScore(missing)], [77, 72, null]);
  assert.equal(cellLook(cell({ gradePct: 85, change: fill(0) })).main, "85%", "handed in since");
  const csv = gradesCsv({ columns: [{ title: "Lab" }], rows: [{ name: "Ana", period: "P1", cells: [c] }, { name: "Ben", period: "P1", cells: [missing] }], averageLabel: null });
  assert.match(csv, /Ana,P1,77,/);
  assert.match(csv, /Ben,P1,50,/);
});

test("the student's words", () => {
  const item = { graded: true, status: "graded", gradePct: 72, scorePct: 72, lateDeduction: 0, dueAt: null } as ClassGradeItem;
  assert.deepEqual(itemWords({ ...item, change: curve(5) }), { main: "77%", note: "Curved by your teacher (it was 72%)", tone: "grade" });
  assert.deepEqual(itemWords({ ...item, status: "missing", gradePct: 0, scorePct: null, change: fill(50) }), { main: "50%", note: "Filled in by your teacher. Missing.", tone: "missing" });
  assert.deepEqual(itemWords({ ...item, change: fill(0) }), itemWords(item), "a real score says nothing of the old one");
});
