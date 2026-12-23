import assert from "node:assert/strict";
import { test } from "node:test";
import { openCourseExport } from "../archive";
import { canvasTime, lateWords, planGradeSetup, setupProblem, type CanvasGroup } from "../grade-setup";
import { planCourse, planGrades } from "../plan";
import { readCourse } from "../read-course";
import { slimCourseExport } from "../slim";
import { madeUpCourse, zip } from "./made-up-course";

// I1 (docs/canvas-grade-setup-design.md): the made-up course's groups, late
// policy and graded work.

const course = async (options: Parameters<typeof madeUpCourse>[0] = { grades: true }) => readCourse(await openCourseExport(zip(madeUpCourse(options))));

test("groups in Canvas's order, their weights and drop rules, the late policy as what's left", async () => {
  const { grades } = await course();
  assert.equal(grades.weighted, true);
  assert.deepEqual(grades.groups, [
    { id: "grp1", title: "Labs", weight: 40, dropLowest: 1 },
    { id: "grp2", title: "Tests", weight: 60, dropLowest: 0 },
    { id: "grp3", title: "Old stuff", weight: 0, dropLowest: 0 },
  ]);
  assert.deepEqual(grades.late, { missing_on: true, missing_percent: 0, late_on: true, late_percent: 10, late_interval: "day", lowest_percent: 50 });
  assert.equal(lateWords(grades.late), "10% off for each day late, never below 50%. Missing work counts as 0%.");
});

test("graded work: online and on-paper become hand-ins, an outside tool and ungraded ones stay resources", async () => {
  const c = await course();
  const items = planCourse(c);
  const of = (title: string) => items.find((i) => i.title === title && i.kind !== "unit")!;
  const row = (title: string) => [of(title).target, of(title).include, of(title).grade?.handsIn, of(title).grade?.points];
  assert.deepEqual(row("Bake a loaf"), ["hand_in", true, "online", 25]);
  assert.deepEqual(row("Crust check"), ["hand_in", true, "paper", 8]);
  assert.deepEqual(row("Watch the oven"), ["resource", true, null, 5]);
  assert.deepEqual(row("Say hello"), ["resource", false, null, 0]);
  assert.equal(of("Say hello").grade!.counts, false);
  assert.deepEqual([of("Bake a loaf").grade!.group, of("Bake a loaf").grade!.dueAt], ["grp1", "2027-01-15T07:59:59.000Z"]);
  const quiz = of("Week 1 test").grade!;
  assert.deepEqual([quiz.group, quiz.points, quiz.dueAt], ["grp2", 50, "2027-01-15T07:59:59.000Z"]);

  const setup = planGrades(c, items)!;
  assert.deepEqual(setup.categories.map((x) => [x.name, x.weight, x.drop, x.include]), [["Labs", 40, 1, true], ["Tests", 60, 0, true], ["Old stuff", 0, 0, true]]);
  assert.deepEqual([setup.weighted, setup.use_late, setup.use_points, setup.use_due], [true, true, true, true]);
});

test("the browser's small copy keeps the grade setup; an export without one plans none", async () => {
  const small = new Uint8Array(await (await slimCourseExport(new Blob([zip(madeUpCourse({ grades: true }))]))).arrayBuffer());
  const [a, b] = [readCourse(await openCourseExport(small)), await course()];
  assert.deepEqual(a.grades, b.grades);
  assert.deepEqual(planGrades(a, planCourse(a)), planGrades(b, planCourse(b)));
  const none = await course({});
  assert.equal(planGrades(none, planCourse(none)), null);
});

test("names a class can't have twice, too many groups, and groups that aren't weighted", () => {
  const group = (id: string, title: string, weight = 10): CanvasGroup => ({ id, title, weight, dropLowest: 0 });
  const setup = planGradeSetup({ weighted: true, late: null, groups: [group("a", "Labs"), group("b", "labs"), group("c", "Not graded")] }, ["a", "b", "c"])!;
  assert.deepEqual(setup.categories.map((c) => c.name), ["Labs", "labs (2)", "Not graded (2)"]);
  assert.equal(setupProblem(setup, []), null);
  assert.match(setupProblem(setup, [{ id: "x", name: "Labs" }])!, /Two grade categories are called “Labs”/);
  assert.match(setupProblem({ ...setup, categories: [{ ...setup.categories[0], name: " not graded " }] }, [])!, /can't be called/);
  // Put in one the class has: no clash.
  assert.equal(setupProblem({ ...setup, categories: [{ ...setup.categories[0], existing_id: "x" }] }, [{ id: "x", name: "Labs" }]), null);

  const many = Array.from({ length: 25 }, (_, i) => group(`g${i}`, `Group ${i}`));
  const capped = planGradeSetup({ weighted: true, late: null, groups: many }, many.map((g) => g.id))!;
  assert.equal(capped.categories.filter((c) => c.include).length, 20);
  // Worth 0% but used: a category that counts for nothing. Empty: left out.
  const zero = planGradeSetup({ weighted: true, late: null, groups: [group("a", "Labs", 100), group("b", "Ungraded", 0), group("c", "Empty", 0)] }, ["a", "b"])!;
  assert.deepEqual(zero.categories.map((c) => [c.name, c.weight, c.include]), [["Labs", 100, true], ["Ungraded", 0, true], ["Empty", 0, false]]);
  const points = planGradeSetup({ weighted: false, late: null, groups: [group("a", "Labs", 30)] }, ["a"])!;
  assert.deepEqual([points.weighted, points.categories[0].weight, points.categories[0].include], [false, 0, true]);
});

test("Canvas's times, and late rules in words", () => {
  assert.equal(canvasTime("2027-01-15T07:59:59"), "2027-01-15T07:59:59.000Z");
  assert.equal(canvasTime("2027-01-15T07:59:59-08:00"), "2027-01-15T15:59:59.000Z");
  assert.equal(canvasTime(""), null);
  assert.equal(canvasTime("2027-13-45T99:00:00"), null);
  assert.equal(lateWords(null), "No points once it's late.");
  assert.equal(lateWords({ missing_on: true, missing_percent: 0, late_on: true, late_percent: 0, late_interval: "day", lowest_percent: 0 }), "Late work keeps full credit. Missing work counts as 0%.");
});
