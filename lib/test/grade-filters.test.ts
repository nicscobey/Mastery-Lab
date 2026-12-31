import assert from "node:assert/strict";
import test from "node:test";
import { applyFilters, filterCount, filtersQuery, hasStatus, NO_FILTERS, oneList, readGradeFilters, sortRows, type GradeFilters } from "../grade-filters";
import type { GradeCell } from "../grades";
import type { ClassGrades, GradesColumn, GradesRow } from "../grades-data";

const cell = (over: Partial<GradeCell>): GradeCell => ({
  kind: "practice", assignmentId: "a", periodId: "p1", reviewId: "r", reportAttemptId: null, mode: "graded", status: "not_started",
  gradePct: null, currentPct: 0, latePct: null, skillsProficient: 0, skillsTotal: 1, opensAt: "2026-12-01T00:00:00Z", ...over,
});
const column = (id: string, over: Partial<GradesColumn>): GradesColumn => ({
  activityId: id, kind: "practice", reviewId: id, labId: null, title: id, dates: [], dueDates: [], graded: true, categoryId: null,
  view: "percent", worth: 10, toGradeIn: null, notShared: 0, notSharedIn: null, anyScores: false, sharedIn: [], filled: 0, curved: 0, notCurved: 0, firstPeriod: "p1", givenTo: null, ...over,
});
const student = (id: string, periodId: string, cells: (GradeCell | null)[]): GradesRow => ({
  studentId: id, name: id, periodId, periodLabel: periodId, cells, notGiven: cells.map(() => null), groups: [], average: 50, classGrade: 50, letter: "F", notShared: 0, beside: null, extra: [1],
});
const period = (id: string) => ({ id, label: id }) as ClassGrades["groups"][number]["period"];
const average = (label: string) => ({
  label, average: 50, classGrade: 50,
  columns: [1, 2, 3].map((n) => ({ average: n, proficient: 0, handedIn: 0, submitted: 0, finished: 0, of: 1 })),
});
const missing = cell({ status: "missing", gradePct: 0 });
const grades = {
  columns: [
    column("prac", { categoryId: "c1", dueDates: ["2026-12-05T08:00:00Z", "2026-12-07T08:00:00Z"] }),
    column("quiz", { kind: "test", testKind: "quiz", categoryId: "c2", dueDates: ["2026-12-20T08:00:00Z"] }),
    column("lab", { kind: "lab" }),
  ],
  extraCredit: [{ id: "x", title: "Stars", categoryId: "c1", categoryName: "Practice", possible: 5 }],
  groups: [
    { period: period("p1"), rows: [student("ana", "p1", [missing, cell({ status: "submitted" }), null]), student("ben", "p1", [cell({}), missing, cell({ status: "late" })])] },
    { period: period("p2"), rows: [student("cy", "p2", [cell({ status: "graded" }), cell({}), cell({})])] },
  ],
  averages: [average("p1"), average("p2"), average("All periods")],
};
const run = (f: Partial<GradeFilters>) => {
  const { grades: g } = applyFilters(grades, { ...NO_FILTERS, ...f });
  return {
    items: g.columns.map((c) => c.activityId),
    students: g.groups.flatMap((x) => x.rows.map((r) => r.studentId)),
    averages: g.averages.map((a) => a.label),
    extra: g.extraCredit.length,
    grades: g,
  };
};

test("Group by period off: one list by name, each row with its period and the same numbers", () => {
  const list = oneList(grades);
  assert.deepEqual(list.groups.map((g) => [g.period, g.rows.map((r) => `${r.name} ${r.periodId}`)]), [[null, ["ana p1", "ben p1", "cy p2"]]]);
  assert.deepEqual(list.averages.map((a) => a.label), ["All periods"]);
  assert.equal(list.groups[0].rows[0], grades.groups[0].rows[0]);
  // Only one period has students, so there's no all-periods row: its own average stays.
  assert.deepEqual(oneList({ groups: [grades.groups[0]], averages: [grades.averages[0]] }).averages.map((a) => a.label), ["p1"]);
  // A filter that hides everyone in one period keeps the all-periods average.
  assert.deepEqual(oneList(applyFilters(grades, { ...NO_FILTERS, students: ["cy"] }).grades).averages.map((a) => a.label), ["All periods"]);
  // Nobody left: still nothing.
  assert.deepEqual(oneList(applyFilters(grades, { ...NO_FILTERS, status: ["excused"] }).grades).groups, []);
});

test("no filters: nothing changes", () => {
  assert.equal(applyFilters(grades, NO_FILTERS).grades, grades);
});

test("choices in one filter add up; different filters narrow", () => {
  assert.deepEqual(run({ students: ["ana", "cy"] }).students, ["ana", "cy"]);
  const one = run({ students: ["cy"], kind: ["quiz", "lab"] });
  assert.deepEqual([one.students, one.items, one.averages, one.extra], [["cy"], ["quiz", "lab"], ["p2", "All periods"], 0]);
  assert.deepEqual(run({ category: ["c1"] }).items, ["prac"]);
  assert.equal(run({ category: ["c1"] }).extra, 1);
  assert.deepEqual(run({ items: ["lab", "prac"] }).items, ["prac", "lab"], "the table's order, not the order picked");
});

test("status keeps the students and items with a match among what's left", () => {
  const m = run({ status: ["missing"] });
  assert.deepEqual([m.students, m.items], [["ana", "ben"], ["prac", "quiz"]]);
  assert.deepEqual(run({ status: ["missing"], kind: ["quiz"] }).students, ["ben"]);
  const none = run({ status: ["excused"] });
  assert.deepEqual([none.students, none.items, none.averages], [[], [], ["All periods"]]);
});

test("cells and averages stay with their columns, and no number changes", () => {
  const { grades: g } = run({ items: ["quiz"], students: ["ben"] });
  assert.equal(g.groups[0].rows[0].cells[0], missing);
  assert.deepEqual(g.averages[0].columns.map((c) => c.average), [2]);
  assert.deepEqual([g.averages[0].average, g.groups[0].rows[0].average, g.groups[0].rows[0].classGrade], [50, 50, 50]);
});

test("due dates: any of an item's dates in the range; no due date is hidden", () => {
  assert.deepEqual(run({ dueFrom: "2026-12-06T00:00:00Z", dueTo: "2026-12-08T00:00:00Z" }).items, ["prac"]);
  assert.deepEqual(run({ dueFrom: "2026-12-06T00:00:00Z" }).items, ["prac", "quiz"]);
  assert.deepEqual(run({ dueTo: "2026-12-01T00:00:00Z" }).items, []);
});

test("statuses: a cell can be in more than one", () => {
  const late = cell({ kind: "handin", status: "late_score_pending" });
  assert.deepEqual([hasStatus(late, "late"), hasStatus(late, "to_grade"), hasStatus(late, "graded"), hasStatus(null, "missing")], [true, true, false, false]);
  assert.equal(hasStatus(cell({ status: "graded", toGrade: true }), "to_grade"), true, "a newer version waits");
  // A paper that's in waits until its score is typed. Files wait for the grader's.
  const paper = { kind: "handin", status: "score_pending", toGrade: false } as const;
  const typed = { filled: null, curve: null, set: 0 };
  assert.deepEqual([hasStatus(cell(paper), "to_grade"), hasStatus(cell({ ...paper, change: typed }), "to_grade"), hasStatus(cell({ ...paper, toGrade: true, change: typed }), "to_grade")], [true, false, true]);
  const filled = { filled: 80, curve: null };
  assert.deepEqual([hasStatus(cell({ ...paper, change: filled }), "to_grade"), hasStatus(cell({ ...paper, change: { ...filled, byHand: true } }), "to_grade")], [true, false], "typed, not filled in");
  assert.equal(hasStatus(cell({ status: "submitted", unshared: true }), "not_shared"), true);
  assert.equal(hasStatus(cell({ status: "submitted", lateDeduction: 5 }), "late"), true);
});

test("the address: written, read back, and anything unknown ignored", () => {
  const f: GradeFilters = { ...NO_FILTERS, students: ["ana", "ben"], status: ["missing", "late"], dueFrom: "2026-12-06T08:00:00.000Z" };
  const q = Object.fromEntries(Object.entries(filtersQuery(f)).filter(([, v]) => v !== null)) as Record<string, string>;
  assert.deepEqual(readGradeFilters(q), f);
  assert.equal(filterCount(f), 5);
  assert.deepEqual(readGradeFilters({ status: "nope,missing", dueTo: "soon", students: ["a", "b"] }), { ...NO_FILTERS, status: ["missing"] });
  const { filters, grades: g } = applyFilters(grades, { ...NO_FILTERS, students: ["someone-else"] });
  assert.deepEqual([filterCount(filters), g.groups.length], [0, 2], "a student who isn't in this view");
});

test("sorting by an item: in each group, no score last, ties by name; no number changes", () => {
  const row = (id: string, c: GradeCell | null) => student(id, "p1", [c]);
  const scored = (gradePct: number, over: Partial<GradeCell> = {}) => cell({ status: "graded", gradePct, ...over });
  const one = {
    columns: [column("prac", {})],
    groups: [
      { period: period("p1"), rows: [row("ana", scored(70)), row("ben", null), row("cy", scored(90, { unshared: true })), row("dee", missing), row("eli", scored(70, { latePct: 80 }))] },
      { period: period("p2"), rows: [row("fay", scored(50)), row("gus", scored(40))] },
    ],
  };
  const order = (by: "low" | "high" | "missing" | "late" | "excused" | "not_shared") =>
    sortRows(one, { item: "prac", by }).groups.map((g) => g.rows.map((r) => r.name).join(" "));
  assert.deepEqual(order("low"), ["dee ana eli cy ben", "gus fay"]);
  assert.deepEqual(order("high"), ["cy ana eli dee ben", "fay gus"]);
  assert.deepEqual(order("missing"), ["dee ana ben cy eli", "fay gus"]);
  assert.deepEqual(order("late"), ["eli ana ben cy dee", "fay gus"]);
  assert.deepEqual(order("excused"), ["ana ben cy dee eli", "fay gus"]);
  assert.deepEqual(order("not_shared"), ["cy ana ben dee eli", "fay gus"]);
  assert.equal(sortRows(one, { item: "gone", by: "low" }), one);
  assert.equal(sortRows(one, null), one);
});

test("the sort lives in the address too, and isn't a filter", () => {
  const f: GradeFilters = { ...NO_FILTERS, sort: { item: "prac", by: "not_shared" } };
  assert.equal(filtersQuery(f).sort, "prac.not_shared");
  assert.deepEqual(readGradeFilters({ sort: "prac.not_shared" }), f);
  assert.equal(filterCount(f), 0);
  assert.equal(readGradeFilters({ sort: "prac.nope" }).sort, null);
  assert.equal(readGradeFilters({ sort: "low" }).sort, null);
});

test("excused work is only that, whatever its kept score", () => {
  const c = cell({ status: "excused", keptPct: 62, unshared: true, toGrade: true, lateDeduction: 10, latePct: 62 });
  assert.equal(hasStatus(c, "excused"), true);
  for (const s of ["late", "missing", "to_grade", "graded", "not_shared"] as const) assert.equal(hasStatus(c, s), false, s);
});

test("the Test student stays after everyone in the one list", () => {
  const groups = [
    { period: period("p1"), rows: [student("zed", "p1", []), { ...student("aa test", "p1", []), isTest: true }] },
    { period: period("p2"), rows: [student("ben", "p2", [])] },
  ] as ClassGrades["groups"];
  assert.deepEqual(oneList({ groups, averages: [] }).groups[0].rows.map((r) => r.studentId), ["ben", "zed", "aa test"]);
});

test("sorting by an item keeps the Test student last", () => {
  const rows = [
    student("ana", "p1", [cell({ status: "graded", gradePct: 90 })]),
    { ...student("test", "p1", [cell({ status: "graded", gradePct: 10 })]), isTest: true },
    student("ben", "p1", [cell({ status: "graded", gradePct: 40 })]),
  ];
  const sorted = sortRows({ columns: [column("prac", {})], groups: [{ period: period("p1"), rows }] as ClassGrades["groups"] }, { item: "prac", by: "low" });
  assert.deepEqual(sorted.groups[0].rows.map((r) => r.studentId), ["ben", "ana", "test"]);
});

test("a list or group: its students, wherever they sit", () => {
  const inList = { ...grades, groups: grades.groups.map((g) => ({ ...g, rows: g.rows.map((r) => (r.studentId === "ben" || r.studentId === "cy" ? { ...r, groups: ["reteach"] } : r)) })) };
  const { grades: g } = applyFilters(inList, { ...NO_FILTERS, groups: ["reteach"] });
  assert.deepEqual(g.groups.flatMap((x) => x.rows.map((r) => r.studentId)), ["ben", "cy"]);
});
