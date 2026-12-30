import assert from "node:assert/strict";
import test from "node:test";
import {
  commentsInOrder,
  fileSize,
  firstToGrade,
  markLabel,
  nextPinNumber,
  parseScore,
  pointChoices,
  rectFrom,
  rosterLine,
  rubricTotal,
  shownName,
  stepStudent,
  tidyStroke,
  type Mark,
  type RosterStudent,
} from "@/lib/grader";
import { cellText, handInHandedIn, type GradeCell } from "@/lib/grades";

const mark = (extra: Partial<Mark>): Mark => ({ id: "m", page: 1, kind: "comment", color: "red", shape: { x: 0.5, y: 0.5 }, body: "", number: null, ...extra });

test("comment pins number on from the highest, and list in number order", () => {
  assert.equal(nextPinNumber([]), 1);
  const marks = [mark({ id: "a", number: 2 }), mark({ id: "b", kind: "box", shape: { x: 0, y: 0, w: 0.1, h: 0.1 } }), mark({ id: "c", number: 5 })];
  assert.equal(nextPinNumber(marks), 6);
  assert.deepEqual(commentsInOrder([marks[2], marks[0], marks[1]]).map((m) => m.id), ["a", "c"]);
  assert.equal(markLabel(mark({ number: 3, page: 2, body: "Units?" })), "Comment 3, page 2: Units?");
  assert.equal(markLabel(mark({ kind: "check" })), "✓, page 1");
});

test("rectangles and strokes stay on the page and small", () => {
  assert.deepEqual(rectFrom({ x: 0.6, y: 0.5 }, { x: 0.2, y: 0.9 }), { x: 0.2, y: 0.5, w: 0.39999999999999997, h: 0.4 });
  assert.deepEqual(rectFrom({ x: -0.2, y: 0.5 }, { x: 0.2, y: 1.4 }), { x: 0, y: 0.5, w: 0.2, h: 0.5 });
  const long = Array.from({ length: 2000 }, (_, i) => [i / 2000, 0.123456789] as [number, number]);
  const t = tidyStroke(long);
  assert.ok(t.length <= 401);
  assert.deepEqual(t[t.length - 1], [0.9995, 0.1235]);
  assert.ok(JSON.stringify({ points: t }).length < 40000);
});

test("scores: rubric totals, point buttons, typed scores", () => {
  assert.equal(rubricTotal([null, null]), null);
  assert.equal(rubricTotal([3, null, 2.5]), 5.5);
  assert.deepEqual(pointChoices(4), [0, 1, 2, 3, 4]);
  assert.deepEqual(pointChoices(2.5), [0, 1, 2, 2.5]);
  assert.equal(pointChoices(12), null);
  assert.deepEqual(parseScore("", 10), { ok: true, value: null });
  assert.deepEqual(parseScore(" 7.5 ", 10), { ok: true, value: 7.5 });
  assert.deepEqual(parseScore("11", 10), { ok: false, message: "Type a score from 0 to 10." });
  assert.deepEqual(parseScore("-1", 10), { ok: false, message: "Type a score from 0 to 10." });
  assert.deepEqual(parseScore("abc", 10), { ok: false, message: "Type a score from 0 to 10." });
  assert.deepEqual(parseScore("1.234", 10), { ok: false, message: "Use at most 2 decimals." });
});

const roster: RosterStudent[] = [
  { studentId: "a", name: "Ada", versionId: "v1", graded: true, late: false },
  { studentId: "b", name: "Ben", versionId: null, graded: false, late: false },
  { studentId: "c", name: "Cy", versionId: "v3", graded: false, late: true },
  { studentId: "d", name: "Dee", versionId: "v4", graded: false, late: false },
];

test("the switcher steps through those who handed in, wrapping round; says how many are left", () => {
  assert.equal(rosterLine(roster, "c"), "2 of 3 · 2 left to grade");
  assert.equal(stepStudent(roster, "a", 1)?.studentId, "c");
  assert.equal(stepStudent(roster, "d", 1)?.studentId, "a");
  assert.equal(stepStudent(roster, "a", -1)?.studentId, "d");
  assert.equal(stepStudent(roster.slice(0, 2), "a", 1), null);
  assert.equal(firstToGrade(roster)?.studentId, "c");
  assert.equal(firstToGrade(roster.map((s) => ({ ...s, graded: true })))?.studentId, "a");
  assert.equal(firstToGrade([roster[1]]), null);
  assert.equal(rosterLine(roster.map((s) => ({ ...s, graded: true })), "a"), "1 of 3 · all graded");
});

test("Hide names shows the place in the roster, never the name", () => {
  assert.equal(shownName(roster, "c", false), "Cy");
  assert.equal(shownName(roster, "c", true), "Student 3");
  assert.equal(fileSize(2_140_000), "2.1 MB");
  assert.equal(fileSize(480_400), "480 KB");
  assert.equal(fileSize(null), "—");
});

test("hand-in cells in Grades: To grade, the score, a newer version waiting", () => {
  const cell = (extra: Partial<GradeCell>): GradeCell => ({
    kind: "handin", assignmentId: "x", periodId: "p", reviewId: null, reportAttemptId: null, mode: "graded", status: "score_pending",
    gradePct: null, currentPct: 0, latePct: null, skillsProficient: 0, skillsTotal: 0, opensAt: "", ...extra,
  }) as GradeCell;
  assert.deepEqual(cellText(cell({})), { main: "To grade", late: null });
  assert.deepEqual(cellText(cell({ status: "late_score_pending" })), { main: "To grade · late", late: null });
  assert.deepEqual(cellText(cell({ status: "graded", gradePct: 75 })), { main: "75%", late: null });
  assert.deepEqual(cellText(cell({ status: "late", gradePct: 80, policyOn: true, lateDeduction: 20 })), { main: "80%", late: "Late −20%" });
  assert.equal(handInHandedIn(cell({ status: "graded" })), true);
  assert.equal(handInHandedIn(cell({ status: "missing" })), false);
});

test("excused students are never left to grade, and never where the grader opens", () => {
  const excused = roster.map((s) => (s.studentId === "c" ? { ...s, excused: true } : s));
  assert.equal(rosterLine(excused, "c"), "2 of 3 · 1 left to grade");
  assert.equal(firstToGrade(excused)?.studentId, "d");
});

test("the Test student is last, in no count, and never where the grader opens", () => {
  const withTest = [...roster, { ...roster[0], studentId: "t", name: "Test student", versionId: "vt", graded: false, excused: false, isTest: true }];
  assert.equal(rosterLine(withTest, "c"), "2 of 3 · 2 left to grade");
  assert.equal(rosterLine(withTest, "t"), "Test student · doesn't count");
  assert.equal(firstToGrade(withTest)?.studentId, "c");
  assert.equal(firstToGrade(withTest.map((s) => ({ ...s, graded: !s.isTest })))?.studentId, "a");
  assert.equal(stepStudent(withTest, "d", 1)?.studentId, "t");
  assert.equal(shownName(withTest, "t", true), "Test student");
});
