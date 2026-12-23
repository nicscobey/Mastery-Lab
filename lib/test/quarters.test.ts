import assert from "node:assert/strict";
import test from "node:test";
import { classGrade, termGrade, type ClassGrade, type CountedItem } from "../class-grade";
import { DEFAULT_LETTERS } from "../letters";
import {
  countsIn, fromRules, guessQuarters, hasStarted, partsOf, quartersProblem, rulesText, semesterOf, shownTerm, termName, termsOf, toOwnRules, toPlace, toRules, toTerm, toTerms, type Place, type Term, type Terms,
} from "../semesters";

const raw = { starts_on: "2026-08-17", s1_ends_on: "2026-12-18", s2_starts_on: "2027-01-05", ends_on: "2027-06-04", today: "2026-11-03", current: 1, only: null, q1_ends_on: "2026-10-16", q3_ends_on: "2027-03-19", quarters: true, rules: {} };
const terms = (rules: object, more: object = {}): Terms => toTerms({ ...raw, ...more, rules })!;

// One item in each quarter and an exam: 80, 90, 70 and 100, then the exams 50 and 60.
const WORK: [Place, Place, number][] = [[1, 11, 80], [1, 12, 90], [2, 13, 70], [2, 14, 100], [1, 21, 50], [2, 22, 60]];
const setup = { weighted: false, categories: [], letters: DEFAULT_LETTERS };
const gradeOf = (t: Terms, view: Term | null, work = WORK, saved: Partial<Record<Term, ClassGrade>> = {}) =>
  termGrade(setup.letters, t, view, (v) => {
    const items: CountedItem[] = work.filter(([s, p]) => (v !== null && v > 20 ? p === v : countsIn(t, v as Term | null, s, p))).map(([, p, grade]) => ({ id: String(p), categoryId: null, points: 10, grade }));
    return classGrade(setup, items);
  }, (x) => saved[x]);
const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);

test("which grades a class has, and the one that opens", () => {
  assert.deepEqual(termsOf(terms({ terms: "quarters" })), [11, 12, 1, 13, 14, 2]);
  assert.deepEqual(termsOf(terms({}, { quarters: false })), [1, 2]);
  assert.deepEqual(termsOf(terms({ year_grade: true }, { quarters: false })), [1, 2, 20]);
  assert.deepEqual(termsOf(terms({ year_grade: true, carry_on: true }, { quarters: false })), [1, 2], "carrying on, Semester 2 is the year");
  assert.deepEqual(termsOf(terms({ year_grade: true }, { only: 2 })), [13, 14, 2]);
  assert.deepEqual(termsOf(null), []);
  const open = (more: object) => shownTerm(terms({ terms: "quarters" }, more), null);
  assert.deepEqual([open({ today: "2026-10-16" }), open({}), open({ today: "2027-01-05", current: 2 }), open({ today: "2027-03-20", current: 2 })], [11, 12, 13, 14]);
  assert.equal(open({ only: 1, today: "2027-04-01", current: 2 }), 12, "a one-semester class stays in its semester");
  assert.equal(shownTerm(terms({}, { quarters: false }), 12), 1, "a quarter it hasn't got");
  assert.equal(shownTerm(terms({}, { quarters: false, only: 1 }), null), null);
});

test("all together: each item counts in its quarter and its semester, an exam only in the semester", () => {
  const t = terms({ terms: "quarters" });
  assert.deepEqual([11, 12, 1, 13, 14, 2].map((v) => round(gradeOf(t, v as Term).overall)), [80, 90, 73.33, 70, 100, 76.67]);
  assert.equal(gradeOf(t, 1).parts, undefined);
});

test("40/40/20 with an exam: each its share, and one with no grade yet left out", () => {
  const t = terms({ terms: "quarters", shares: [40, 40, 20] });
  const g = gradeOf(t, 1);
  assert.deepEqual([round(g.overall), g.letter, g.counted], [78, "C+", 3]);
  assert.deepEqual(g.parts, [{ name: "Quarter 1", share: 40, overall: 80 }, { name: "Quarter 2", share: 40, overall: 90 }, { name: "Semester 1 exam", share: 20, overall: 50 }]);
  assert.equal(round(gradeOf(t, 1, WORK.slice(0, 2)).overall), 85, "no exam yet");
  assert.equal(round(gradeOf(t, 1, WORK.slice(0, 1)).overall), 80);
  assert.deepEqual([gradeOf(t, 1, []).overall, gradeOf(t, 1, []).letter], [null, null]);
});

test("the average of the quarters, the year from its semesters, and a closed one's saved grade in either", () => {
  const t = terms({ terms: "quarters", shares: [50, 50, 0], year_grade: true });
  assert.deepEqual(partsOf(t, 1), [{ term: 11, share: 50 }, { term: 12, share: 50 }]);
  assert.deepEqual([1, 2, 20].map((v) => round(gradeOf(t, v as Term).overall)), [85, 85, 85]);
  const closed: ClassGrade = { overall: 60, letter: "D−", counted: 1, dropped: [], categories: [] };
  assert.deepEqual([round(gradeOf(t, 1, WORK, { 11: closed }).overall), round(gradeOf(t, 20, WORK, { 11: closed }).overall), round(gradeOf(t, 20, WORK, { 1: closed }).overall)], [75, 80, 72.5]);
  assert.equal(round(gradeOf(t, 20, WORK.filter(([s]) => s === 1)).overall), 85, "Semester 2 hasn't started: the year so far");
});

test("carrying on: each grade includes the work before it, never the work after", () => {
  const t = terms({ terms: "quarters", carry_on: true, shares: [40, 40, 20], year_grade: true });
  const work = WORK.slice(0, 4);
  assert.deepEqual([11, 12, 13, 14, 1, 2].map((v) => round(gradeOf(t, v as Term, work).overall)), [80, 85, 80, 85, 85, 85]);
  assert.equal(partsOf(t, 1), null, "shares are for grades that start over");
});

test("names and numbers", () => {
  assert.deepEqual([1, 2, 11, 14, 20, 21, 22].map((t) => termName(t as Place)), ["Semester 1", "Semester 2", "Quarter 1", "Quarter 4", "Year", "Semester 1 exam", "Semester 2 exam"]);
  assert.deepEqual(["12", 21, "3", "", null, undefined].map(toTerm), [12, null, null, null, null, null]);
  assert.deepEqual([toPlace("21"), toPlace("15")], [21, null]);
  assert.deepEqual([11, 12, 21, 13, 14, 22].map((t) => semesterOf(t as Place)), [1, 1, 1, 2, 2, 2]);
  const t = terms({ terms: "quarters" });
  assert.deepEqual(termsOf(t).map((x) => hasStarted(t, x)), [true, true, true, false, false, false]);
});

test("the choices: to the database and back, only what's different, and in words", () => {
  const all = { terms: "quarters", carry_on: false, shares: [40, 40, 20], year_grade: true, late_work: false };
  assert.deepEqual(fromRules(toRules(all)), all);
  assert.deepEqual(fromRules(toOwnRules({ late_work: false, shares: null })), { late_work: false, shares: null });
  assert.deepEqual(toOwnRules({ terms: "months", shares: [1] }), {});
  assert.deepEqual(rulesText(toRules(all)), [
    "Grades for each semester and each quarter.", "Grades start over each quarter.", "A semester’s grade is 40% its first quarter, 40% its second and 20% the exam.",
    "The year’s grade is the average of the semesters.", "Nothing more can be handed in for a semester once it’s closed.",
  ]);
  assert.equal(rulesText(toRules({ terms: "quarters", shares: [50, 50, 0] }))[2], "A semester’s grade is the average of its quarters.");
  assert.deepEqual(rulesText(toRules({ terms: "year" })), ["One grade for the whole year."]);
});

test("where quarters end: the calendar's words, else halfway; and what's wrong with typed ones", () => {
  const d = { startsOn: "2026-08-17", s1EndsOn: "2026-12-18", s2StartsOn: "2027-01-05", endsOn: "2027-06-04" };
  const on = (title: string, day: string) => ({ title, from: day, to: day });
  assert.deepEqual(guessQuarters(d, [on("Quarter 1 ends", "2026-10-16"), on("End of 3rd Quarter", "2027-03-19")], []), { q1EndsOn: "2026-10-16", q3EndsOn: "2027-03-19", found: true });
  assert.deepEqual(guessQuarters(d, [on("Quarter 1 ends", "2026-10-16")], []), { q1EndsOn: "2026-10-17", q3EndsOn: "2027-03-21", found: false });
  assert.deepEqual(guessQuarters(d, [], ["2026-08-17", "2026-09-01", "2026-10-01", "2026-12-18", "2027-01-05", "2027-06-04"]), { q1EndsOn: "2026-09-01", q3EndsOn: "2027-01-05", found: false });
  assert.equal(quartersProblem(d, "2026-10-16", "2027-03-19"), null);
  assert.equal(quartersProblem(d, "", "2027-03-19"), "Fill in both dates.");
  assert.equal(quartersProblem(d, "2026-12-18", "2027-03-19"), "Quarter 1 has to end inside Semester 1.");
  assert.equal(quartersProblem(d, "2026-10-16", "2027-01-01"), "Quarter 3 has to end inside Semester 2.");
});
