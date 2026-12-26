import type { FinalQuestion, LessonQuestions } from "../types";
import { amount, both, cells, given, guess, modelWhy, num0, plain, questionText, recipeOf, ROW_NAMES, same, subOf, wrongNumbers, type Problem, type RecipeId, type Row } from "./chem";

// The six end questions of the mole ratios lesson, with every version of
// each. Answers are worked out here, on the server.

const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) : null);
const number = (v: string | null) => (v === null ? NaN : Number.parseFloat(v.replace(",", ".")));
const range = (from: number, to: number, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, k) => from + k * step);

/** Coefficient, subscript, and reactant or product. */
function parts(r: RecipeId, j: number): FinalQuestion {
  const x = recipeOf(r).i[j];
  const side = j < recipeOf(r).cut ? "reactant" : "product";
  const of = `${x[0]}${x[1]}`;
  return {
    id: `parts.${r}.${j}`,
    skill: "parts",
    title: `Name the parts of ${of}`,
    answer: `Coefficient ${x[0]}, subscript ${subOf(x)}, ${side}`,
    view: { kind: "parts", r, j, of },
    check(a) {
      const [c, s, w] = [text(a.coefficient), text(a.subscript), text(a.side)];
      if (!c || !s || !w) return null;
      const right = [c === String(x[0]), s === String(subOf(x)), w.toLowerCase().startsWith(side.slice(0, 4))];
      return { right: right.every(Boolean), missed: right.every(Boolean) ? [] : ["parts"], gave: `Coefficient ${c}, subscript ${s}, ${w}`, reveal: { right, coefficient: x[0], subscript: subOf(x), side } };
    },
  };
}

function ratio(r: RecipeId, i: number, j: number): FinalQuestion {
  const [X, Y] = [recipeOf(r).i[i], recipeOf(r).i[j]];
  return {
    id: `ratio.${r}.${i}${j}`,
    skill: "ratio",
    title: `What's the mole ratio of ${X[2]} to ${Y[2]}?`,
    answer: `${X[0]} to ${Y[0]}`,
    view: { kind: "ratio", r, i, j },
    check(a) {
      const [x, y] = [text(a.first), text(a.second)];
      const [v, w] = [number(x), number(y)];
      if (Number.isNaN(v) || Number.isNaN(w)) return null;
      const right = v > 0 && Math.abs(v * Y[0] - w * X[0]) < 0.001;
      const subscripts = !right && v === subOf(X) && w === subOf(Y);
      return { right, missed: right ? [] : [subscripts ? "mistake" : "ratio"], gave: `${x} to ${y}`, reveal: {} };
    },
  };
}

/** One number: how many moles. */
function moles(id: string, skill: string, p: Problem): FinalQuestion {
  const [, W] = both(p);
  const why: FinalQuestion["why"] = p.who
    ? {
        who: p.who,
        did: `For ${p.n} mol of ${both(p)[0][2]}, ${p.who} did ${p.n} ÷ ${wrongNumbers(p)[0]}, then × ${wrongNumbers(p)[1]}. It should be ÷ ${both(p)[0][0]}, then × ${W[0]}.`,
        model: modelWhy(p),
        key: "divi|multipl|batch|coef|switch|swap|flip|revers|backward|order|wrong|know|want|first",
        nudge: `Say which number ${p.who} divided by, and which one it should be.`,
        start: `${p.who} divided by ...`,
      }
    : undefined;
  return {
    id,
    skill,
    title: p.who ? `${p.who}'s answer is wrong. ${questionText(p)}` : questionText(p),
    answer: `${num0(amount(p))} mol ${W[1]}`,
    view: { kind: p.who ? "mistake" : "amount", p },
    check(a) {
      const given = text(a.value);
      const v = number(given);
      if (Number.isNaN(v)) return null;
      const right = Math.abs(v - amount(p)) < 0.01;
      const slips = right ? [] : guess(p, v);
      return { right, missed: right ? [] : slips.length ? slips : [skill], gave: `${given} mol ${W[1]}`, reveal: { slip: slips.length === 1 ? slips[0] : null } };
    },
    why,
  };
}

/** A whole BCA table. */
function table(p: Problem): FinalQuestion {
  const right = cells(p);
  const asked = ROW_NAMES.flatMap(([row]) => recipeOf(p.r).i.map((_, j) => ({ row, j })).filter(({ row: k, j }) => !given(p, k, j)));
  const key = (row: Row, j: number) => `${row}${j}`;
  return {
    id: `table.${p.r}.${p.know}${p.want}.${p.n}`,
    skill: "table",
    title: `Fill in a BCA table. ${questionText(p)}`,
    answer: `${num0(amount(p))} mol ${both(p)[1][1]}`,
    view: { kind: "table", p },
    check(a) {
      const typed = a.cells as Record<string, unknown> | undefined;
      if (!typed || typeof typed !== "object") return null;
      const values = asked.map(({ row, j }) => text(typed[key(row, j)]));
      if (values.some((v) => !v)) return null;
      const ok = asked.map(({ row, j }, k) => same(values[k], right[row][j]));
      const all = ok.every(Boolean);
      const change = Math.abs(Number.parseFloat(plain(typed[key("C", p.want)])));
      const slips = all ? [] : guess(p, change);
      const wrong = ok.filter((x) => !x).length;
      return {
        right: all,
        missed: all ? [] : slips.length ? slips : ["table"],
        gave: all ? "Every box right" : `${wrong} of ${asked.length} boxes wrong. For the change in ${both(p)[1][1]}: ${text(typed[key("C", p.want)])}`,
        reveal: { slip: slips.length === 1 ? slips[0] : null },
      };
    },
  };
}

export const MOLE_RATIO_QUESTIONS: LessonQuestions = [
  [parts("grill", 3), parts("burn", 0), parts("grill", 1), parts("burn", 3), parts("grill", 2)],
  ([[0, 2], [1, 3], [2, 3], [1, 2], [0, 3]] as const).map(([i, j]) => ratio("grill", i, j)),
  range(5, 12).map((k) => moles(`back.nh3.20.${2 * k}`, "back", { r: "nh3", know: 2, want: 0, n: 2 * k })),
  range(5, 12).map((k) => moles(`half.h2o.01.${2 * k + 1}`, "half", { r: "h2o", know: 0, want: 1, n: 2 * k + 1 })),
  range(15, 35, 5).map((n) => table({ r: "grill", know: 1, want: 3, n })),
  (
    [
      { want: 2, n: 15 },
      { want: 3, n: 40 },
      { want: 2, n: 45 },
      { want: 2, n: 30 },
      { want: 3, n: 60 },
      { want: 2, n: 60 },
    ] as const
  ).map(({ want, n }) => moles(`flip.grill.1${want}.${n}`, "flip", { r: "grill", know: 1, want, n, who: "Kai", err: "flip" })),
];

