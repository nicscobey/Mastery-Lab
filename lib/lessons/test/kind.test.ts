import { test } from "node:test";
import assert from "node:assert/strict";
import { cellLook } from "@/lib/grade-entry";
import type { GradeCell } from "@/lib/grades";
import { labStatusText, myLabAction, myLabProgressText } from "@/lib/lab-grades";
import { getLab, LABS } from "@/lib/labs/registry";
import { isLesson, labWord, lessonMark, rightOfSix, shownKind, sixText } from "@/lib/lessons/kind";
import { LESSONS } from "@/lib/lessons/catalog";
import { lessonProgress } from "@/lib/lessons/progress";
import { skillResults } from "@/lib/lessons/skill-results";
import { unitSummary } from "@/lib/class-units";
import { KIND_GROUPS, KIND_NAMES } from "@/lib/materials";

test("a lesson is told apart by its id, and every lesson has one", () => {
  for (const l of LESSONS) assert.ok(isLesson(l.id) && getLab(l.id)?.lesson, l.id);
  for (const l of LABS) assert.ok(!isLesson(l.id), l.id);
  assert.deepEqual([labWord("lesson-mole-ratios"), labWord("titration"), labWord(null)], ["Lesson", "Lab", "Lab"]);
  assert.deepEqual([lessonMark("lesson-mole-ratios"), lessonMark("titration"), lessonMark(undefined)], [{ lesson: true }, {}, {}]);
  assert.deepEqual([shownKind({ kind: "lab", lesson: true }), shownKind({ kind: "lab" })], ["lesson", "lab"]);
});

test("a stored percent reads as how many of the six, however the database rounded it", () => {
  for (let n = 0; n <= 6; n++) for (const stored of [Math.round((n / 6) * 1000) / 10, Math.round((n / 6) * 100), (n / 6) * 100]) assert.equal(rightOfSix(stored), n);
  assert.equal(sixText(66.7), "4 of 6");
});

test("a student's words: where they are, then their best of six; labs keep theirs", () => {
  const row = { labId: "lesson-mole-ratios", status: "done" as const, bestPct: 66.7, inProgressLabel: null };
  assert.equal(myLabAction(row).text, "Done · 4 of 6");
  assert.equal(myLabAction({ ...row, completion: true }).text, "Done");
  assert.equal(myLabAction({ ...row, status: "late", completion: true }).text, "Finished late");
  assert.equal(myLabProgressText(row), "Best 4 of 6");
  assert.equal(myLabProgressText({ ...row, labId: "titration" }), "Best score 66.7%");
  assert.equal(labStatusText("graded", true), "Finished");
  assert.deepEqual(lessonProgress("lesson-mole-ratios", { part: "Table" }), { label: "Table, part 5 of 8", percent: 50 });
  assert.equal(lessonProgress("lesson-mole-ratios", null).label, "Kitchen, part 1 of 8");
});

const cell = (over: Partial<GradeCell>): GradeCell => ({
  kind: "lab", lesson: true, assignmentId: "a", periodId: "p", reviewId: null, reportAttemptId: "t", mode: "graded", status: "complete",
  gradePct: 100, currentPct: 66.7, latePct: null, skillsProficient: 0, skillsTotal: 0, opensAt: "2026-12-01T00:00:00Z", completion: true, ...over,
});

test("Grades: full points for finishing, with how many of the six they got under it", () => {
  const ten = { as: "points" as const, worth: 10 };
  const look = cellLook(cell({}), ten);
  assert.deepEqual([look.main, look.pct, look.notes], ["10 / 10", 100, ["Got 4 of 6"]]);
  assert.deepEqual(cellLook(cell({ status: "graded", gradePct: 66.7, completion: false }), ten).main, "6.67 / 10");
  assert.deepEqual(cellLook(cell({ status: "not_started", currentPct: 0, gradePct: null }), ten).notes, [], "nothing until they finish");
  assert.deepEqual(cellLook(cell({ status: "missing", currentPct: 0, gradePct: 0 }), ten).notes, []);
  assert.equal(cellLook(cell({ lesson: undefined }), ten).main, "Complete", "a lab reads as it did");
});

test("results: hardest first, on first tries only, with an answer several gave", () => {
  const r = (skill: string, right: boolean, gave = "") => ({ number: 1, skill, title: "How much?", right, gave, rightAnswer: "9", missed: [], who: null }) as never;
  const one = (number: number, results: never[]) => ({ number, status: "handed_in" as const, results });
  const out = skillResults([one(1, [r("easy", true), r("hard", false, "4")]), one(1, [r("easy", true), r("hard", false, "4")]), one(1, [r("easy", false, "2"), r("hard", true)]), one(2, [r("hard", true), r("easy", false)])]);
  assert.deepEqual(out.map((s) => [s.skill, s.right, s.of, s.common]), [["hard", 1, 3, "2 answered 4 to “How much?”"], ["easy", 2, 3, null]]);
});

test("Units and Materials count and list lessons apart from labs", () => {
  assert.equal(unitSummary({ practice: 1, labs: 1, lessons: 2, skills: 0 }, "current"), "1 practice · 1 lab · 2 lessons");
  assert.equal(KIND_NAMES.lesson, "Lesson");
  assert.deepEqual(KIND_GROUPS.find((g) => g.id === "lessons")?.kinds, ["lesson"]);
});
