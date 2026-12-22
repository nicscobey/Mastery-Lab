import assert from "node:assert/strict";
import test from "node:test";
import {
  allSkillsProficient,
  cellText,
  columnDue,
  countedGrade,
  csvField,
  csvFileName,
  gradesCsv,
  labHandedIn,
  pickCell,
  type GradeCell,
} from "../grades";
import { cellGrade, unitAverage } from "../class-grade";

const cell = (over: Partial<GradeCell>): GradeCell => ({
  kind: "practice",
  assignmentId: "a",
  periodId: "p1",
  reviewId: "r",
  reportAttemptId: null,
  mode: "graded",
  status: "not_started",
  gradePct: null,
  currentPct: 0,
  latePct: null,
  skillsProficient: 0,
  skillsTotal: 3,
  opensAt: "2026-12-01T00:00:00Z",
  ...over,
});

test("cells in words before the deadline, the grade after it", () => {
  assert.deepEqual(cellText(null), { main: "—", late: null });
  assert.deepEqual(cellText(cell({})), { main: "Not started", late: null });
  assert.deepEqual(cellText(cell({ status: "in_progress", skillsProficient: 2 })), { main: "2 of 3 skills", late: null });
  assert.deepEqual(cellText(cell({ status: "in_progress", skillsTotal: 1 })), { main: "0 of 1 skill", late: null });
  assert.deepEqual(cellText(cell({ status: "proficient", skillsProficient: 3 })), { main: "Proficient", late: null });
  assert.deepEqual(cellText(cell({ status: "graded", gradePct: 66.67 })), { main: "67%", late: null });
  assert.deepEqual(cellText(cell({ status: "graded", gradePct: 66.67, latePct: 100 })), { main: "67%", late: "Late: 100%" });
  assert.deepEqual(cellText(cell({ status: "missing", gradePct: 0 })), { main: "Missing", late: null });
  assert.deepEqual(cellText(cell({ status: "missing", gradePct: 0, latePct: 100 })), { main: "Missing", late: "Late: 100%" });
});

test("a settled grade: past-due work only, with Missing as 0", () => {
  assert.equal(countedGrade(cell({ status: "graded", gradePct: 80 })), 80);
  assert.equal(countedGrade(cell({ status: "missing", gradePct: 0 })), 0);
  assert.equal(countedGrade(cell({ status: "in_progress", currentPct: 50 })), null, "started but not due");
  assert.equal(countedGrade(cell({ status: "proficient", currentPct: 100 })), null, "proficient but not due");
  assert.equal(countedGrade(cell({ mode: "formative", status: "proficient" })), null);
  assert.equal(countedGrade(null), null);
});

test("the unit average: handed in, graded and shared, due or not; Missing counts; an unshared score waits", () => {
  const test8 = cell({ kind: "test", status: "submitted", gradePct: null, currentPct: 80 });
  assert.equal(unitAverage([test8, cell({ status: "missing", gradePct: 0 })]), 40, "a test still open counts once it's scored");
  assert.equal(unitAverage([cell({ status: "graded", gradePct: 90 }), { ...test8, unshared: true }]), 90);
  assert.equal(cellGrade({ ...test8, unshared: true }), 80, "it still counts in the item's own average");
  assert.equal(unitAverage([{ ...test8, unshared: true }]), null);
  assert.equal(unitAverage([cell({ status: "proficient", currentPct: 100 }), cell({ status: "in_progress", currentPct: 50 }), null]), 100, "practice under way waits");
  assert.equal(unitAverage([cell({ status: "missing", gradePct: 50, policyOn: true })]), 50, "a class policy's missing grade");
  assert.equal(unitAverage([cell({ status: "excused" }), cell({ mode: "formative", status: "proficient", currentPct: 100 }), cell({ status: "score_pending" })]), null);
});

test("points or percent: the same score, written either way", () => {
  const points = { as: "points" as const, worth: 20 };
  const pct = { as: "percent" as const, worth: 20 };
  const quiz = cell({ kind: "test", status: "submitted", currentPct: 85, points: { earned: 17, possible: 20 } });
  assert.deepEqual([cellText(quiz).main, cellText(quiz, points).main, cellText(quiz, pct).main], ["17 / 20", "17 / 20", "85%"]);
  assert.equal(cellText({ ...quiz, overridden: true, currentPct: 90 }, points).main, "18 / 20 (set by you)");
  assert.equal(cellText(cell({ status: "graded", gradePct: 66.67 }), { as: "points", worth: 10 }).main, "6.67 / 10");
  assert.deepEqual(cellText(cell({ policyOn: true, status: "late", gradePct: 70, latePct: 80, lateDeduction: 10 }), points), { main: "14 / 20", late: "Late −2" });
  assert.equal(cellText(cell({ policyOn: true, status: "missing", gradePct: 50 }), points).main, "Missing · 10 / 20");
  assert.equal(cellText(cell({ status: "graded", gradePct: 80 }), { as: "points", worth: 0 }).main, "80%", "worth nothing: a percent");
  assert.equal(cellText(cell({ status: "in_progress", skillsProficient: 1 }), points).main, "1 of 3 skills", "progress stays in words");
});

test("a moved student's cell comes from their current period, else the latest opened", () => {
  const old = cell({ periodId: "p1", opensAt: "2026-11-01T00:00:00Z" });
  const newer = cell({ periodId: "p3", opensAt: "2026-11-20T00:00:00Z" });
  const now = cell({ periodId: "p2", opensAt: "2026-10-01T00:00:00Z" });
  assert.equal(pickCell([old, now, newer], "p2"), now);
  assert.equal(pickCell([old, newer], "p2"), newer);
  assert.equal(pickCell([], "p2"), null);
});

test("column due line", () => {
  assert.deepEqual(columnDue([{ mode: "formative", dueAt: null }]), { kind: "none" });
  assert.deepEqual(
    columnDue([
      { mode: "graded", dueAt: "2026-12-12T00:00:00Z" },
      { mode: "graded", dueAt: "2026-12-12T00:00:00Z" },
      { mode: "formative", dueAt: null },
    ]),
    { kind: "date", dueAt: "2026-12-12T00:00:00Z" },
  );
  assert.deepEqual(
    columnDue([
      { mode: "graded", dueAt: "2026-12-12T00:00:00Z" },
      { mode: "graded", dueAt: "2026-12-13T00:00:00Z" },
    ]),
    { kind: "vary" },
  );
});

test("CSV: numbers, Missing as 0, empty for —, the average given, counts", () => {
  const csv = gradesCsv({
    averageLabel: "Unit average",
    columns: [{ title: "Moles practice" }, { title: "Molar mass, part 2" }, { title: "Ratios" }],
    rows: [
      {
        name: "Ada Lovelace",
        period: "Period 3",
        average: 66.666,
        cells: [
          cell({ status: "graded", gradePct: 66.666, latePct: 100 }),
          cell({ status: "in_progress", currentPct: 33.33 }),
          null,
        ],
      },
      { name: '=Bob "B"', period: "Period 3", average: 0, cells: [cell({ status: "missing", gradePct: 0 }), cell({}), null] },
    ],
  });
  assert.equal(
    csv,
    [
      'Student,Period,Moles practice,"Molar mass, part 2",Ratios,Unit average,Missing,Late',
      "Ada Lovelace,Period 3,66.67,33.33,,66.67,0,1",
      `"'=Bob ""B""",Period 3,0,0,,0,1,0`,
      "",
    ].join("\r\n"),
  );
});

test("CSV fields and file name", () => {
  assert.equal(csvField("plain"), "plain");
  assert.equal(csvField("-5"), "-5", "negative numbers aren't escaped");
  assert.equal(csvField("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvField("a\nb"), '"a\nb"');
  assert.equal(
    csvFileName(["Chemistry", "Period 3", "Unit 2: Moles"], "2026-12-08"),
    "Chemistry - Period 3 - Unit 2 Moles - grades 2026-12-08.csv",
  );
  assert.equal(csvFileName(["A/B", "", "All units"], "2026-12-08"), "A B - All units - grades 2026-12-08.csv");
});

test("lab cells: best score, In progress, Missing and late; handed in counts, not proficient", () => {
  const lab = (over: Partial<GradeCell>) => cell({ kind: "lab", reviewId: null, skillsTotal: 0, ...over });
  assert.deepEqual(cellText(lab({ status: "handed_in", currentPct: 86 })), { main: "86%", late: null });
  assert.deepEqual(cellText(lab({ status: "in_progress" })), { main: "In progress", late: null });
  assert.deepEqual(cellText(lab({ status: "graded", gradePct: 60, latePct: 95 })), { main: "60%", late: "Late: 95%" });
  assert.deepEqual(cellText(lab({ status: "missing", gradePct: 0 })), { main: "Missing", late: null });
  assert.equal(countedGrade(lab({ status: "handed_in", currentPct: 86 })), null, "not past due: not in the average");
  assert.equal(countedGrade(lab({ status: "graded", gradePct: 60 })), 60);
  assert.equal(countedGrade(lab({ status: "missing", gradePct: 0 })), 0);
  assert.equal(allSkillsProficient(lab({ status: "graded", skillsProficient: 0, skillsTotal: 0 })), false);
  assert.equal(labHandedIn(lab({ status: "graded", gradePct: 60 })), true);
  assert.equal(labHandedIn(lab({ status: "missing" })), false);
  assert.equal(labHandedIn(cell({ status: "proficient" })), false);
});

test("lab cells: handed in, score pending: never Missing, not in averages or the CSV, counts as handed in", () => {
  const lab = (over: Partial<GradeCell>) => cell({ kind: "lab", reviewId: null, skillsTotal: 0, ...over });
  const pending = lab({ status: "score_pending", currentPct: 60 });
  assert.deepEqual(cellText(pending), { main: "Handed in · score pending", late: null });
  assert.equal(countedGrade(pending), null);
  assert.equal(unitAverage([pending, lab({ status: "graded", gradePct: 80 })]), 80);
  assert.equal(labHandedIn(pending), true);
  const csv = gradesCsv({ averageLabel: "Average", columns: [{ title: "Titration" }], rows: [{ name: "Lena", period: "P3", cells: [pending] }] });
  assert.equal(csv.split("\r\n")[1], "Lena,P3,,,0,0");

  const late = lab({ status: "late_score_pending", currentPct: 0 });
  assert.deepEqual(cellText(late), { main: "Handed in late · score pending", late: null });
  assert.equal(countedGrade(late), null, "not Missing: out of the average");
  assert.equal(labHandedIn(late), true, "handed in, if late (lab MVP decision 4)");
  const lateCsv = gradesCsv({ averageLabel: "Average", columns: [{ title: "Titration" }], rows: [{ name: "Mo", period: "P3", cells: [late] }] });
  assert.equal(lateCsv.split("\r\n")[1], "Mo,P3,,,0,1", "not counted as Missing; counted as Late");
});

test("late and complete cells (lab MVP decision 4): Late is 0 until the teacher adjusts it; Complete is 100", () => {
  const lab = (over: Partial<GradeCell>) => cell({ kind: "lab", reviewId: null, skillsTotal: 0, ...over });
  const lateScore = lab({ status: "late", currentPct: 86, gradePct: 0, latePct: 86 });
  assert.deepEqual(cellText(lateScore), { main: "Late: 86%", late: null });
  assert.equal(countedGrade(lateScore), 0);
  assert.equal(labHandedIn(lateScore), true);
  const lateDone = lab({ status: "late", completion: true, currentPct: 0, gradePct: 0 });
  assert.deepEqual(cellText(lateDone), { main: "Late", late: null });
  assert.equal(countedGrade(lateDone), 0);
  const done = lab({ status: "complete", completion: true, currentPct: 72, gradePct: 100 });
  assert.deepEqual(cellText(done), { main: "Complete", late: null });
  assert.equal(countedGrade(done), 100);
  assert.equal(unitAverage([done, lateScore]), 50);
  const csv = gradesCsv({
    averageLabel: "Average",
    columns: [{ title: "A" }, { title: "B" }],
    rows: [{ name: "Ida", period: "P3", average: 50, cells: [done, lateScore] }],
  });
  assert.equal(csv.split("\r\n")[1], "Ida,P3,100,0,50,0,1");

  const latePractice = cell({ status: "late", currentPct: 60, gradePct: 0, latePct: 60 });
  assert.deepEqual(cellText(latePractice), { main: "Late: 60%", late: null });
  assert.equal(countedGrade(latePractice), 0);
});

test("8c: a test score the teacher set reads as a percent, marked", () => {
  const t = (over: Partial<GradeCell>) => cell({ kind: "test", reviewId: null, status: "submitted", currentPct: 80, gradePct: 80, points: { earned: 8, possible: 10 }, ...over });
  assert.deepEqual(cellText(t({})), { main: "8 / 10", late: null });
  assert.deepEqual(cellText(t({ overridden: true })), { main: "80% (set by you)", late: null });
});

test("with a class late policy: late work shows its reduced grade, Missing its grade; the average uses them", () => {
  const on = { policyOn: true, mode: "graded" as const };
  assert.deepEqual(cellText(cell({ ...on, status: "late", gradePct: 77, latePct: 87, lateDeduction: 10 })), { main: "77%", late: "Late −10" });
  assert.deepEqual(cellText(cell({ ...on, status: "graded", gradePct: 96, latePct: 100, lateDeduction: 4 })), { main: "96%", late: "Late −4" });
  assert.deepEqual(cellText(cell({ ...on, status: "graded", gradePct: 100, latePct: 100, lateDeduction: 0 })), { main: "100%", late: "Late" });
  assert.deepEqual(cellText(cell({ ...on, status: "missing", gradePct: 50 })), { main: "Missing · 50%", late: null });
  assert.deepEqual(cellText(cell({ ...on, status: "missing", gradePct: 0 })), { main: "Missing", late: null });
  assert.equal(countedGrade(cell({ ...on, status: "missing", gradePct: 50 })), 50);
  assert.equal(countedGrade(cell({ ...on, status: "late", gradePct: 77 })), 77);
  // Without one, as before.
  assert.deepEqual(cellText(cell({ status: "late", mode: "graded", gradePct: 0, latePct: 87 })), { main: "Late: 87%", late: null });
  assert.equal(countedGrade(cell({ status: "missing", mode: "graded", gradePct: 0 })), 0);
});

test("excused work: the kept score in words, EX in the export, in no average", () => {
  const scored = cell({ kind: "test", status: "excused", keptPct: 62, currentPct: 62 });
  assert.deepEqual(cellText(scored), { main: "Excused (scored 62%)", late: null });
  assert.equal(cellText(scored, { as: "points", worth: 10 }).main, "Excused (scored 6.2 / 10)");
  assert.equal(cellText(cell({ status: "excused" })).main, "Excused");
  assert.equal(cellText(cell({ status: "excused", keptPct: 0 })).main, "Excused (scored 0%)");
  assert.deepEqual([countedGrade(scored), cellGrade(scored)], [null, null]);
  assert.equal(unitAverage([scored, cell({ status: "graded", gradePct: 90 })]), 90);
  const csv = gradesCsv({ averageLabel: "Average", columns: [{ title: "Quiz" }, { title: "Moles" }], rows: [{ name: "Lena", period: "P3", average: null, cells: [scored, cell({ status: "excused" })] }] });
  assert.equal(csv.split("\r\n")[1], "Lena,P3,EX,EX,,0,0", "neither Missing nor Late");
});
