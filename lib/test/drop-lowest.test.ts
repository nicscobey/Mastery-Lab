import assert from "node:assert/strict";
import test from "node:test";
import { classGrade, itemWords, type ClassGradeItem, type CountedItem } from "../class-grade";
import { dropLines, parseDrops, toDrop, type Droppable } from "../drop-lowest";
import { DEFAULT_LETTERS } from "../letters";

const item = (id: string, earned: number, points: number): Droppable => ({ id, points, grade: (earned / points) * 100 });
const percent = (items: Droppable[]) => items.reduce((n, i) => n + i.grade * i.points, 0) / items.reduce((n, i) => n + i.points, 0);
const ids = (s: Set<string>) => [...s].sort();

/** The best percent from trying every set of `n` to leave out. */
function best(items: Droppable[], n: number): number {
  const go = (from: number, left: number, kept: Droppable[]): number => {
    if (from === items.length) return left === 0 ? percent(kept) : -Infinity;
    const keep = go(from + 1, left, [...kept, items[from]]);
    return left > 0 ? Math.max(keep, go(from + 1, left - 1, kept)) : keep;
  };
  return go(0, Math.min(n, items.length - 1), []);
}

test("the design's example: not the lowest percent, the one that hurts most; 85.5%, a B", () => {
  const quizzes = [item("q1", 4, 10), item("q2", 60, 100), item("q3", 45, 50)];
  assert.deepEqual(ids(toDrop(quizzes, 1)), ["q2"]);
  const setup = {
    weighted: true,
    letters: DEFAULT_LETTERS,
    categories: [{ id: "t", name: "Tests", weight: 60, drop: 0 }, { id: "q", name: "Quizzes", weight: 40, drop: 1 }],
  };
  const g = classGrade(setup, [...quizzes.map((i) => ({ ...i, categoryId: "q" })), { id: "t1", categoryId: "t", points: 200, grade: 88 }]);
  assert.equal(g.overall!.toFixed(1), "85.5");
  assert.equal(g.letter, "B");
  assert.deepEqual([g.dropped, g.categories[1].dropped, g.categories[1].counted, g.categories[1].average!.toFixed(1), g.counted], [["q2"], 1, 2, "81.7", 3]);
});

test("the best set, against every combination", () => {
  // A small fixed generator, so a failure repeats.
  let seed = 20261222;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * n);
  };
  for (let round = 0; round < 3000; round += 1) {
    const items = Array.from({ length: 1 + rand(8) }, (_, i) => {
      const points = [5, 10, 20, 50, 100, 3][rand(6)];
      return item(`i${i}`, rand(points + 1), points);
    });
    const n = rand(5);
    const out = toDrop(items, n);
    assert.equal(out.size, Math.min(n, items.length - 1));
    const got = percent(items.filter((i) => !out.has(i.id)));
    assert.ok(Math.abs(got - best(items, n)) < 1e-7, JSON.stringify({ items, n, got }));
    // The order they come in doesn't matter: a student and their teacher get the same.
    assert.deepEqual(ids(toDrop([...items].reverse(), n)), ids(out));
  }
});

test("one at a time would miss it", () => {
  const items = [item("a", 20, 20), item("b", 0, 10), item("c", 45, 100), item("d", 45, 100)];
  const without = (from: Droppable[], n: number) => {
    const out = toDrop(from, n);
    return from.filter((i) => !out.has(i.id));
  };
  assert.deepEqual(ids(toDrop(items, 2)), ["c", "d"]);
  assert.ok(percent(without(items, 2)) > percent(without(without(items, 1), 1)) + 10);
});

const setup = (drop: number) => ({ weighted: false, categories: [{ id: "q", name: "Quizzes", weight: 0, drop }] });
const counted = (id: string, grade: number | null, points = 10): CountedItem => ({ id, categoryId: "q", points, grade });

test("one score always stays; ungraded and excused work never uses a drop", () => {
  assert.deepEqual(classGrade(setup(3), [counted("a", 40)]).dropped, []);
  assert.deepEqual(classGrade(setup(3), [counted("a", 40), counted("b", 90)]).dropped, ["a"]);
  // Excused, not graded yet or not shared: no grade.
  const g = classGrade(setup(1), [counted("x", null), counted("a", 40), counted("b", 90), counted("zero", 0, 0)]);
  assert.deepEqual([g.dropped, g.overall], [["a"], 90]);
  assert.deepEqual(classGrade(setup(1), [counted("x", null), counted("a", 40)]).dropped, []);
});

test("Missing can be the one dropped; a new lower score takes its place", () => {
  assert.deepEqual(classGrade(setup(1), [counted("missing", 0), counted("a", 70)]).dropped, ["missing"]);
  assert.deepEqual(classGrade(setup(1), [counted("a", 70), counted("b", 80)]).dropped, ["a"]);
  assert.deepEqual(classGrade(setup(1), [counted("a", 70), counted("b", 80), counted("c", 60)]).dropped, ["c"]);
});

test("extra credit never changes which is dropped, and still counts", () => {
  const items = [counted("a", 50), counted("b", 80), counted("c", 90)];
  const g = classGrade(setup(1), items, [{ categoryId: "q", points: 2 }]);
  assert.deepEqual(g.dropped, classGrade(setup(1), items).dropped);
  assert.equal(g.overall, 95);
});

test("each category drops its own; none by default", () => {
  const two = { weighted: false, categories: [{ id: "q", name: "Quizzes", weight: 0, drop: 1 }, { id: "t", name: "Tests", weight: 0 }] };
  assert.deepEqual(classGrade(two, [counted("a", 50), counted("b", 80), { id: "t1", categoryId: "t", points: 10, grade: 0 }, { id: "t2", categoryId: "t", points: 10, grade: 90 }]).dropped, ["a"]);
});

test("in words", () => {
  assert.deepEqual(dropLines([{ name: "Quizzes", drop: 1 }, { name: "Tests", drop: 0 }, { name: "Labs", drop: 2 }]), [
    "The lowest score in Quizzes is dropped.",
    "The lowest 2 scores in Labs are dropped.",
  ]);
  assert.deepEqual(["0", " 3 ", "20", "21", "", "1.5", "-1", "x"].map(parseDrops), [0, 3, 20, null, null, null, null, null]);
  const base = { graded: true, status: "graded", gradePct: 60, scorePct: 60, lateDeduction: 0 } as ClassGradeItem;
  assert.deepEqual(itemWords(base, true, "Quizzes"), { main: "60%", note: "Dropped. Leaving this one out helps your Quizzes score most.", tone: "grade" });
  assert.equal(itemWords({ ...base, status: "missing", gradePct: 0 }, true, "Quizzes").note, "Dropped for now. You can still hand it in.");
});
