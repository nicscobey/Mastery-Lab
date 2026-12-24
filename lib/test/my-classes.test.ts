import assert from "node:assert/strict";
import test from "node:test";
import type { TeacherCourse } from "../classes";
import { askWho, classLine, finishedOn, groupClasses, matchesClass, toClassYears } from "../my-classes";

const years = toClassYears({
  current: "2026-27", today: "2027-01-20", admins: ["Dr. Whitfield"], empty: ["next"], copied: { a: { name: "Chemistry", school_year: "2025-26" } },
  years: [{ school_year: "2026-27", starts_on: "2026-08-20", s1_ends_on: "2026-12-18", ends_on: "2027-06-11" }],
});
const cls = (id: string, more: Partial<TeacherCourse> = {}): TeacherCourse => ({
  id, name: "Chemistry", subject: "chemistry", schoolYear: "2026-27", color: "blue", runs: "year", quarters: null, closedAt: null, archived: false,
  periods: [{ label: "Period 2" }] as TeacherCourse["periods"], activeStudents: 24, handedOver: false, ...more,
});

test("classes sort themselves by year; a closed one is past even in this year", () => {
  const g = groupClasses([
    cls("a"), cls("next", { schoolYear: "2027-28" }), cls("fall", { runs: "s1" }), cls("old", { schoolYear: "2025-26", closedAt: "2026-07-01T00:00:00Z" }),
    cls("older", { schoolYear: "2024-25" }), cls("early", { closedAt: "2027-01-10T00:00:00Z" }), cls("merged", { archived: true }),
  ], years);
  const ids = (l: TeacherCourse[]) => l.map((c) => c.id);
  assert.deepEqual([ids(g.now), ids(g.finished), ids(g.archived)], [["a"], ["fall"], ["merged"]]);
  assert.deepEqual(g.ahead.map((x) => [x.year, ids(x.classes)]), [["2027-28", ["next"]]]);
  assert.deepEqual(g.past.map((x) => [x.year, x.closedAt?.slice(0, 10) ?? null, ids(x.classes)]), [["2026-27", "2027-01-10", ["early"]], ["2025-26", "2026-07-01", ["old"]], ["2024-25", null, ["older"]]]);
});

test("only a class that doesn't reach spring is finished", () => {
  assert.equal(finishedOn(cls("x", { runs: "s1" }), years), "2026-12-18");
  assert.equal(finishedOn(cls("x", { quarters: [11, 12] }), years), "2026-12-18");
  assert.equal(finishedOn(cls("x", { quarters: [12, 13] }), years), null);
  assert.equal(finishedOn(cls("x", { runs: "s1" }), { ...years, today: "2026-12-18" }), null);
});

test("the line under the name says what's useful there", () => {
  assert.equal(classLine(cls("a"), years, "now", "Period 2"), "Period 2 · 24 students · All year · Copied from 2025–26");
  assert.equal(classLine(cls("next", { activeStudents: 0 }), years, "ahead", "Period 2"), "Period 2 · All year · Empty");
  assert.equal(classLine(cls("old", { schoolYear: "2025-26", activeStudents: 1 }), years, "past", "Period 2"), "Period 2 · 1 student");
});

test("find a class by name, period or year, however the year is typed", () => {
  const c = cls("a", { schoolYear: "2025-26" });
  for (const typed of ["chem", "2025", "2026", "2025-26", "2025–26 CHEM", "period 2 chem", " "]) assert.equal(matchesClass(c, typed), true, typed);
  for (const typed of ["bio", "2024", "chem 2027"]) assert.equal(matchesClass(c, typed), false, typed);
});

test("who to ask", () => {
  assert.deepEqual([askWho([]), askWho(["A"]), askWho(["A", "B"]), askWho(["A", "B", "C"])], [null, "A", "A or B", "A, B or C"]);
});
