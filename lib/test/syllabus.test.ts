import { strict as assert } from "node:assert";
import { test } from "node:test";
import { gradingLines, latePolicyLines, toSyllabus } from "@/lib/syllabus";

const POLICY = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 10, late_interval: "day" as const, lowest_percent: 0 };

test("the late policy in plain words, with the same example the grades use", () => {
  assert.deepEqual(latePolicyLines(POLICY), [
    "Work not handed in by its due date counts as 50% until you hand it in.",
    "Late work loses 10% for each day (or part of a day) it's late.",
    "For example, a 90% handed in two days late becomes 70%.",
    "For practice, only what you finish after the due date loses points.",
  ]);
  assert.deepEqual(latePolicyLines({ ...POLICY, missing_on: false, late_interval: "hour", late_percent: 5, lowest_percent: 50 }), [
    "Late work loses 5% for each hour (or part of an hour) it's late.",
    "Late work never goes below 50%.",
    "For example, a 90% handed in two hours late becomes 80%.",
    "For practice, only what you finish after the due date loses points.",
  ]);
});

test("no policy (or nothing switched on): late work gets no credit until the grade is changed", () => {
  assert.match(latePolicyLines(null)[0], /gets no credit until/);
  assert.match(latePolicyLines({ ...POLICY, missing_on: false, late_on: false })[0], /gets no credit until/);
});

test("how grades work: weights, groups without weights, or all the points together", () => {
  assert.deepEqual(gradingLines({ weighted: true, categories: [{ name: "Tests", weight: 60 }] }), ["Your grade is made of these parts:"]);
  assert.deepEqual(gradingLines({ weighted: false, categories: [{ name: "Tests", weight: 0 }, { name: "Labs", weight: 0 }, { name: "Practice", weight: 0 }] }), [
    "Graded work is grouped as Tests, Labs and Practice. Your grade is the points you earn out of the points possible, so bigger items count more.",
  ]);
  assert.match(gradingLines({ weighted: false, categories: [] })[0], /^Your grade is the points you earn out of the points possible/);
});

test("syllabus_of's answer: defaults for a class without one; null stays null", () => {
  assert.equal(toSyllabus(null), null);
  const s = toSyllabus({ id: null, body_html: "", visible: false, show_grading: true, show_late: true, show_units: false, weighted: false, categories: [], late: null, units: ["Atoms", "Moles"] })!;
  assert.equal(s.id, null);
  assert.deepEqual([s.showGrading, s.showLate, s.showUnits], [true, true, false]);
  assert.deepEqual(s.units, ["Atoms", "Moles"]);
  assert.equal(s.late, null);
  const w = toSyllabus({ weighted: true, categories: [{ name: "Tests", weight: "60.00", drop: 1 }], late: { late_on: true, late_percent: "10" } })!;
  assert.deepEqual(w.categories, [{ name: "Tests", weight: 60, drop: 1 }]);
  assert.equal(w.late?.late_percent, 10);
});
