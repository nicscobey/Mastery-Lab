import assert from "node:assert/strict";
import { test } from "node:test";
import { parseEquation } from "../equations";
import { findQuestion, markAnswers, pickQuestion, questionsFor, scoreLesson } from "../final";
import { getLesson, isLesson, LESSONS } from "../catalog";
import { amount, cells, given, recipeOf, type Problem, type RecipeId } from "../mole-ratios/chem";
import type { FinalQuestion } from "../types";

type View = Record<string, unknown>;

/** Works a mole ratio question out from its view alone, the way a student would. */
function solveMoles(v: View): Record<string, unknown> {
  const p = v.p as Problem;
  if (v.kind === "parts") {
    const r = v.r as RecipeId, j = v.j as number;
    const [, coefficient, rest] = String(v.of).match(/^(\d+)(.*)$/)!;
    const sub = rest.match(/[₀-₉]/)![0].codePointAt(0)! - 0x2080;
    return { coefficient, subscript: String(sub), side: j < recipeOf(r).cut ? "Reactant" : "product" };
  }
  if (v.kind === "ratio") return { first: String(recipeOf(v.r as RecipeId).i[v.i as number][0]), second: String(recipeOf(v.r as RecipeId).i[v.j as number][0]) };
  if (v.kind === "table") {
    const c = cells(p);
    return { cells: Object.fromEntries((["B", "C", "A"] as const).flatMap((row) => c[row].map((x, j) => [`${row}${j}`, x]).filter(([k]) => !given(p, row, Number(k.slice(1)))))) };
  }
  return { value: String(amount(p)) };
}

/** Smallest whole numbers that balance an equation, found by trying. */
function solveBalance(equation: string, max: number): number[][] {
  const eq = parseEquation(equation);
  const n = eq.formulas.length;
  const found: number[][] = [];
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const walk = (v: number[]) => {
    if (v.length === n - 1) {
      // The last one follows from any piece it holds.
      const p = eq.pieces.find((x) => eq.total(x, [...v.map(() => 0), 1], 1) > 0)!;
      const last = (eq.total(p, [...v, 0], 0) - eq.total(p, [...v, 0], 1)) / eq.total(p, [...v.map(() => 0), 1], 1);
      const all = [...v, last];
      if (Number.isInteger(last) && last > 0 && all.reduce(gcd) === 1 && eq.pieces.every((x) => eq.total(x, all, 0) === eq.total(x, all, 1))) found.push(all);
      return;
    }
    for (let k = 1; k <= max; k += 1) walk([...v, k]);
  };
  walk([]);
  return found;
}

test("catalog: ids fit the database's rule, and every skill a question can miss has a name", () => {
  for (const l of LESSONS) {
    assert.match(l.id, /^lesson-[a-z0-9-]{1,34}$/);
    assert.ok(isLesson(l.id));
    assert.equal(l.lesson.parts.length, l.lesson.partNotes.length);
    const names = new Set(l.lesson.skills.map((s) => s.id));
    for (const q of questionsFor(l.id)!.flat()) assert.ok(names.has(q.skill), `${q.id}: ${q.skill}`);
  }
  assert.ok(!isLesson("titration"));
  assert.equal(getLesson("titration"), null);
});

test("every lesson asks six questions with at least four versions each, and only the sixth asks why", () => {
  const ids = new Set<string>();
  for (const l of LESSONS) {
    const slots = questionsFor(l.id)!;
    assert.equal(slots.length, 6);
    slots.forEach((versions, k) => {
      assert.ok(versions.length >= 4, `${l.id} question ${k + 1} has ${versions.length}`);
      for (const q of versions) {
        assert.match(q.id, /^[a-z0-9][a-z0-9.-]{0,59}$/);
        assert.ok(!ids.has(`${l.id}:${q.id}`), `${q.id} twice`);
        ids.add(`${l.id}:${q.id}`);
        assert.equal(Boolean(q.why), k === 5, q.id);
        if (q.why) assert.match(q.why.model, new RegExp(q.why.key, "i"), `${q.id}: its own good answer would be turned away`);
      }
    });
  }
});

test("mole ratios: working from the question alone gives the right answer, and slips are named", () => {
  for (const q of questionsFor("lesson-mole-ratios")!.flat()) {
    const got = q.check(solveMoles(q.view));
    assert.equal(got?.right, true, `${q.id}: ${JSON.stringify(got)}`);
    assert.deepEqual(got?.missed, []);
  }
  const back = findQuestion("lesson-mole-ratios", 3, "back.nh3.20.12")!;
  assert.deepEqual(back.check({ value: "24" })?.missed, ["flip"], "switched the two numbers");
  assert.equal(back.check({ value: "6,0" })?.right, true, "a comma for the decimal point");
  const kai = findQuestion("lesson-mole-ratios", 6, "flip.grill.12.15")!;
  assert.equal(kai.check({ value: "9" })?.right, true);
  assert.equal(kai.check({ value: "25" })?.right, false, "Kai's own answer");
  const table = findQuestion("lesson-mole-ratios", 5, "table.grill.13.15")!;
  const cellsRight = (solveMoles(table.view) as { cells: Record<string, string> }).cells;
  assert.equal(table.check({ cells: { ...cellsRight, C1: "15" } })?.right, false, "the minus sign matters");
  assert.equal(table.check({ cells: { ...cellsRight, B0: "excess" } })?.right, true);
});

test("balancing: one answer in smallest whole numbers, and it's the one marked right", () => {
  const slots = questionsFor("lesson-balancing-equations")!;
  for (const q of slots.flat()) {
    const st = q.view.st as { w: string; L?: string; opts?: string[]; labels?: string[] };
    if (st.w === "bal") {
      const max = Math.max(...(q.check({ values: parseEquation(st.L!).formulas.map(() => "1") })!.reveal.values as number[]));
      const all = solveBalance(st.L!, max);
      assert.equal(all.length, 1, `${q.id} has ${all.length} answers`);
      assert.equal(q.check({ values: all[0].map(String) })?.right, true, q.id);
      const twice = q.check({ values: all[0].map((n) => String(2 * n)) })!;
      assert.equal(twice.right, false);
      assert.match(String(twice.reveal.message), /can be smaller/);
    } else if (st.w === "fill") {
      const [, k, f] = q.title.match(/\{(\d+)(.*)\}/)!;
      const eq = parseEquation(`${f} -> ${f}`);
      const values = st.labels!.map((l) => String(eq.total(l.replace(" atoms", ""), [Number(k), 0], 0)));
      assert.equal(q.check({ values })?.right, true, q.id);
    } else {
      const right = st.opts!.map((_, n) => q.check({ choice: n })!.right);
      assert.equal(right.filter(Boolean).length, 1, q.id);
      const balanced = (text: string) => {
        const c: number[] = [];
        const bare = text.replace(/[{}]/g, "").split(" -> ").map((side) => side.split(" + ").map((x) => { const m = x.match(/^(\d*)(.*)$/)!; c.push(Number(m[1]) || 1); return m[2]; }).join(" + ")).join(" -> ");
        const eq = parseEquation(bare);
        return eq.pieces.filter((p) => eq.total(p, c, 0) !== eq.total(p, c, 1));
      };
      if (typeof q.view.eq === "string") {
        const off = balanced(q.view.eq);
        assert.ok(off.length <= 1);
        assert.equal(st.opts![right.indexOf(true)], off.length ? `{${off[0]}}` : "They all match", q.id);
      } else {
        const product = q.title.match(/product is \{(\w+)\}/)![1];
        st.opts!.forEach((o, n) => assert.equal(right[n], balanced(o).length === 0 && new RegExp(`> \\d*${product}\\}`).test(o), `${q.id} ${o}`));
      }
    }
  }
});

test("a question's view never holds its answer", () => {
  const keys = (x: unknown): string[] => (x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => [k, ...keys(v)]) : []);
  for (const l of LESSONS)
    for (const q of questionsFor(l.id)!.flat())
      for (const k of keys(q.view)) assert.ok(!["a", "answer", "right", "why", "sum", "miss", "notes", "model"].includes(k), `${q.id} sends ${k}`);
});

test("nonsense isn't an answer", () => {
  for (const q of questionsFor("lesson-mole-ratios")!.flat().concat(questionsFor("lesson-balancing-equations")!.flat() as FinalQuestion[]))
    for (const a of [{}, { value: "" }, { values: [] }, { values: ["1"] }, { choice: 9 }, { choice: "0" }, { cells: "x" }, { value: 3 }, { coefficient: "4" }]) assert.equal(q.check(a), null, `${q.id} ${JSON.stringify(a)}`);
});

test("picking: the same attempt always asks the same questions, and four in a row never repeat one", () => {
  for (const l of LESSONS)
    for (let n = 1; n <= 6; n += 1) {
      const four = [0, 1, 2, 3].map((d) => pickQuestion(l.id, "student-1", d, n)!.id);
      assert.equal(new Set(four).size, 4);
      assert.equal(pickQuestion(l.id, "student-1", 2, n)!.id, four[2]);
    }
  assert.equal(pickQuestion("titration", "s", 0, 1), null);
  assert.equal(pickQuestion("lesson-mole-ratios", "s", 0, 7), null);
});

test("score: right answers out of six, and only once all six are in", () => {
  const id = "lesson-mole-ratios";
  const answers = [1, 2, 3, 4, 5, 6].map((number) => {
    const q = pickQuestion(id, "s", 0, number)!;
    return { number, question: q.id, answer: solveMoles(q.view) };
  });
  assert.equal(scoreLesson(id, answers)?.total, 100);
  assert.equal(scoreLesson(id, answers.slice(0, 5)), null);
  assert.equal(scoreLesson(id, answers.map((a) => (a.number > 4 ? { ...a, answer: {} } : a)))?.total, 66.7);
  assert.equal(scoreLesson(id, [...answers, { number: 7, question: "why", answer: { text: "x" } }])?.total, 100, "what they wrote never counts");
  assert.equal(markAnswers(id, [{ number: 1, question: "gone", answer: {} }])[0].right, false);
});
