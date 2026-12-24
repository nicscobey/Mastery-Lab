import assert from "node:assert/strict";
import test from "node:test";
import { findTeacher, fromMeetsValue, meetsChoices, meetsText, outside, periodsSaid, periodsText, readMeets, readPasted, readPeriods, rowProblems, termRows, timeline, toSchoolYears, wholeYear, yearAfter, yearLabel, type SchoolYear } from "../school-years";

const teachers = [
  { id: "r", name: "Ms. Rivera", email: "rivera@school.org" },
  { id: "o", name: "Daniel Osei" },
  { id: "l1", name: "Eva Lindqvist" },
  { id: "l2", name: "Karl Lindqvist" },
];
const raw = (over: object = {}) => toSchoolYears({ current: "2026-27", years: [{
  school_year: "2026-27", classes: 3, teachers: 2, students: 60, closed_at: null, closed_by: null, reopened: false, terms: "semesters",
  dates: { starts_on: "2026-08-19", s1_ends_on: "2026-12-18", s2_starts_on: "2027-01-05", ends_on: "2027-06-11", q1_ends_on: null, q3_ends_on: null, current: 2, today: "2027-01-07" },
  left: [{ course_id: "a", name: "Physics", teacher: "T", term: 1, ended: true, ready: false }, { course_id: "a", name: "Physics", teacher: "T", term: 2, ended: false, ready: false }], ...over }] }).years[0];
const cls = (term: 1 | 2, readyAt: string | null, closedAt: string | null) => ({ courseId: "x", name: "X", teacher: "T", term, readyAt, closedAt, toGrade: 0, unshared: 0 });

test("years: before and after, and how each is named", () => {
  assert.equal(yearAfter("2026-27"), "2027-28");
  assert.equal(yearAfter("2099-00", -1), "2098-99");
  assert.equal(yearLabel({ year: "2027-28", closedAt: null }, "2026-27"), "2027–28 (next year)");
  assert.equal(yearLabel({ year: "2025-26", closedAt: "x" }, "2026-27"), "2025–26 (closed)");
  assert.equal(yearLabel({ year: "2025-26", closedAt: null }, "2026-27"), "2025–26");
});

test("the rows for a year: ended and not closed, going on, closed", () => {
  const rows = termRows(raw(), { classes: [cls(1, "x", null), cls(1, null, null), cls(1, "x", "y")], requests: [] });
  assert.deepEqual(rows.map((r) => [r.name, r.days, r.warn, r.says, r.canClose]), [
    ["Semester 1", "Aug 19 to Dec 18", "Ended, not closed.", "1 of 2 classes are ready. 1 already closed.", true],
    ["Semester 2", "Jan 5 to Jun 11", null, "Going on now", false],
  ]);
  const [one] = termRows(raw({ left: [] }), { classes: [cls(1, "x", "y")], requests: [] });
  assert.equal(one.closed, true);
  assert.deepEqual(termRows(raw({ dates: null, left: [] }), { classes: [], requests: [] }), []);
  // No dates for the school, but a class with its own can still be closed.
  const own = termRows(raw({ dates: null, left: [] }), { classes: [cls(1, "x", null)], requests: [] });
  assert.deepEqual(own.map((r) => [r.term, r.canClose, r.says]), [[1, true, "1 of 1 class is ready."]]);
});

test("the whole year closes only when it's over and every semester is closed", () => {
  const can = (y: SchoolYear) => wholeYear(y, "2026-27").canClose;
  assert.equal(can(raw()), false);
  assert.equal(can(raw({ left: [] })), false, "still in January");
  const over = { starts_on: "2026-08-19", s1_ends_on: "2026-12-18", s2_starts_on: "2027-01-05", ends_on: "2027-06-11", current: 2, today: "2027-06-12" };
  assert.equal(can(raw({ left: [], dates: over })), true);
  assert.equal(can(raw({ left: [], dates: null })), true);
  assert.equal(can(raw({ left: [], classes: 0 })), false);
  assert.equal(can(raw({ left: [], school_year: "2027-28", dates: null })), false);
});

test("today's line sits inside the year", () => {
  const t = timeline(raw().dates!);
  assert.equal(t.bars[0].left, 0);
  assert.ok(t.bars[0].over && !t.bars[1].over);
  assert.ok(t.today! > t.bars[1].left && t.today! < 60);
});

test("when a class meets: words, menu values, and what people type", () => {
  assert.equal(meetsText({ runs: "s1", quarters: [12] }), "Quarter 2");
  assert.equal(meetsText({ runs: "year", quarters: [11, 13] }), "Quarters 1 and 3");
  assert.equal(meetsText({ runs: "year", quarters: [11, 12, 13] }), "Quarters 1, 2 and 3");
  assert.deepEqual(fromMeetsValue("q:12,13"), { runs: "year", quarters: [12, 13] });
  assert.equal(meetsChoices(false).length, 3);
  assert.equal(meetsChoices(false, { runs: "s1", quarters: [11] }).at(-1)![1], "Quarter 1 only");
  for (const [typed, want] of [["", "All year"], ["Full Year", "All year"], ["Sem 2", "Semester 2"], ["S1", "Semester 1"], ["Spring", "Semester 2"], ["Semester 1 only", "Semester 1"], ["Q3", "Quarter 3"], ["Quarters 1 and 2", "Quarters 1 and 2"]]) {
    assert.equal(meetsText(readMeets(typed)!), want, typed);
  }
  assert.equal(readMeets("Tuesdays"), null);
});

test("how many things fall outside when it meets: each thing once", () => {
  const due = [{ item: "a", term: 2, part: 13 }, { item: "a", term: 2, part: 14 }, { item: "b", term: 1, part: 11 }];
  assert.equal(outside(due, { runs: "s1", quarters: null }), 1);
  assert.equal(outside(due, { runs: "year", quarters: null }), 0);
  assert.equal(outside(due, { runs: "s1", quarters: [12] }), 2);
});

test("periods: numbers become Period N, names stay, and back", () => {
  assert.deepEqual(readPeriods("2, 3"), ["Period 2", "Period 3"]);
  assert.deepEqual(readPeriods("1 and 4a; Block C, 1"), ["Period 1", "Period 4A", "Block C"]);
  assert.equal(periodsText(["Period 2", "Block C"]), "2, Block C");
  assert.equal(periodsSaid(["Period 2", "Period 3"]), "Periods 2 and 3");
  assert.equal(periodsSaid(["Period 5"]), "Period 5");
  assert.equal(periodsSaid(["Block A", "Period 5"]), "Block A and Period 5");
});

test("a teacher by name, last name or email; two with the same last name match neither", () => {
  assert.equal(findTeacher("RIVERA@school.org", teachers)?.id, "r");
  assert.equal(findTeacher("Osei, Daniel", teachers)?.id, "o");
  assert.equal(findTeacher("Mr. Osei", teachers)?.id, "o");
  assert.equal(findTeacher("Lindqvist", teachers), null);
  assert.equal(findTeacher("Eva Lindqvist", teachers)?.id, "l1");
});

test("a pasted list: from a spreadsheet, from a .csv, with or without headings", () => {
  const a = readPasted("Marine Biology\tMr. Osei\t3\tSemester 2\nAstronomy\t\t6\t\n", teachers);
  assert.deepEqual(a.rows, [{ name: "Marine Biology", teacherId: "o", periods: "3", meets: "s2" }, { name: "Astronomy", teacherId: "", periods: "6", meets: "year" }]);
  const b = readPasted('Teacher,Course,Period\n"Rivera, Ana",Chemistry,"2, 3"\nSmith,Art,1', teachers);
  assert.deepEqual(b.rows[0], { name: "Chemistry", teacherId: "r", periods: "2, 3", meets: "year" });
  assert.deepEqual(b.unknown, ["Smith"]);
  assert.deepEqual(readPasted("Art\tTBD\t1\tmornings", teachers), { rows: [{ name: "Art", teacherId: "", periods: "1", meets: "year" }], unknown: [], unread: ["mornings"] });
});

test("lines that can't be made say why; blank ones don't count", () => {
  const row = (name: string, teacherId: string, periods: string) => ({ name, teacherId, periods, meets: "year" });
  const p = rowProblems([row("Chem", "r", "2"), row("", "", ""), row("", "", "3"), row("Bio", "", ""), row("chem", "r", "1, 2")]);
  assert.deepEqual([...p.keys()], [2, 3, 4]);
  assert.match(p.get(4)!, /already has Period 2/);
});
