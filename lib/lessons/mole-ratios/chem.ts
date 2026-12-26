import type { WhyPrompt } from "../types";

// The chemistry of the mole ratios lesson: its reactions, the two steps, and
// the BCA table. Used by the lesson on the page and by the checking on the
// server.

/** Coefficient, formula, plain name, picture, and the plural when it's food. */
export type Ingredient = [number, string, string, string, string?];
export type Recipe = { /** Where the arrow goes. */ cut: number; unit: string; i: Ingredient[] };

export const R = {
  waffle: { cut: 2, unit: "", i: [[1, "bag of mix", "", "mix", "bags of mix"], [3, "eggs", "", "egg", "eggs"], [2, "waffles", "", "waffle", "waffles"]] },
  nh3: { cut: 2, unit: "mol ", i: [[1, "N₂", "nitrogen", "n2"], [3, "H₂", "hydrogen", "h2"], [2, "NH₃", "ammonia", "nh3"]] },
  h2o: { cut: 2, unit: "mol ", i: [[2, "H₂", "hydrogen", "h2"], [1, "O₂", "oxygen", "o2"], [2, "H₂O", "water", "h2o"]] },
  grill: { cut: 2, unit: "mol ", i: [[1, "C₃H₈", "propane", "c3h8"], [5, "O₂", "oxygen", "o2"], [3, "CO₂", "carbon dioxide", "co2"], [4, "H₂O", "water", "h2o"]] },
  burn: { cut: 2, unit: "mol ", i: [[4, "NH₃", "ammonia", "nh3"], [3, "O₂", "oxygen", "o2"], [2, "N₂", "nitrogen", "n2"], [6, "H₂O", "water", "h2o"]] },
} satisfies Record<string, Recipe>;

export type RecipeId = keyof typeof R;
/** `sub`: they used the subscripts. `flip`: the right two coefficients in the wrong places. */
export type Slip = "sub" | "flip";
/** You know `n` moles of column `know`, and want column `want`. */
export type Problem = { r: RecipeId; know: number; want: number; n: number; who?: string; err?: Slip; pic?: boolean };

export const recipeOf = (r: RecipeId): Recipe => R[r] as Recipe;
export const both = (p: Problem): [Ingredient, Ingredient] => [recipeOf(p.r).i[p.know], recipeOf(p.r).i[p.want]];

/** The formula's first subscript (1 if none is written). */
export const subOf = (x: Ingredient) => {
  const found = x[1].match(/[₀-₉]/)?.[0].codePointAt(0);
  return found ? found - 0x2080 : 1;
};

export const amount = (p: Problem) => {
  const [K, W] = both(p);
  return (p.n / K[0]) * W[0];
};

/** What the wrong work divides and multiplies by. */
export const wrongNumbers = (p: Problem): [number, number] => {
  const [K, W] = both(p);
  return p.err === "flip" ? [W[0], K[0]] : [subOf(K), subOf(W)];
};

const minus = "−";
export const num0 = (x: number) => String(Number(x.toFixed(3)));
const signed = (x: number) => (x < 0 ? minus : "+") + num0(Math.abs(x));

export type Row = "B" | "C" | "A";
export const ROW_NAMES: [Row, string][] = [["B", "Before"], ["C", "Change"], ["A", "After"]];

/** Every cell as it goes in the notes: XS in excess, ? for a reactant you're finding, 0 for products at the start. */
export function cells(p: Problem): Record<Row, string[]> {
  const r = recipeOf(p.r);
  const K = r.i[p.know];
  const reactant = (j: number) => j < r.cut;
  const change = (j: number) => ((reactant(j) ? -1 : 1) * p.n * r.i[j][0]) / K[0];
  const B = r.i.map((_, j) => (!reactant(j) ? "0" : j === p.know ? num0(p.n) : j === p.want ? "?" : "XS"));
  return {
    B,
    C: r.i.map((_, j) => signed(change(j))),
    A: r.i.map((_, j) => (!reactant(j) ? num0(change(j)) : j === p.know ? "0" : B[j])),
  };
}

/** Columns the question doesn't ask about are filled in: another product, and the change for a reactant in excess. */
export const given = (p: Problem, row: Row, j: number) => j !== p.know && j !== p.want && (row === "C" || j >= recipeOf(p.r).cut);

export const plain = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/[−–—]/g, "-").replace(/\s|^\+/g, "").replace(",", ".");
/** Does what they typed mean the same as the answer? */
export function same(typed: unknown, right: string): boolean {
  const v = plain(typed);
  const w = plain(right);
  if (/\d/.test(w)) return v !== "" && !Number.isNaN(Number(v)) && Math.abs(Number(v) - Number(w)) < 0.01;
  return w === "XS" ? /^(XS|EXCESS)$/.test(v) : v === w;
}

/** Which mistake gives this answer: "mistake" (subscripts), "flip", or "steps" (did only one). */
export function guess(p: Problem, value: number): string[] {
  const [K, W] = both(p);
  const near = (x: number) => Math.abs(value - x) < 0.01;
  const out: string[] = [];
  if (near(amount(p))) return out;
  if (near((p.n / subOf(K)) * subOf(W)) || near((p.n / subOf(K)) * W[0]) || near((p.n / K[0]) * subOf(W))) out.push("mistake");
  if (near((p.n / W[0]) * K[0])) out.push("flip");
  if (((near(p.n / K[0]) && W[0] > 1) || (near(p.n * W[0]) && K[0] > 1)) && !out.includes("mistake")) out.push("steps");
  return out;
}

/** The two notes' worth of explanation a student compares their own with. */
export function modelWhy(p: Problem): string {
  const [K, W] = both(p);
  return p.err === "flip"
    ? `${p.who} divided by the coefficient of ${W[1]}, but that's the one we want. Dividing tells you how many batches you can make, and each batch uses ${K[0]} mol of ${K[1]}. So divide by ${K[0]} first, then multiply by ${W[0]}.`
    : `${p.who} used subscripts: the small ${subOf(K)} in ${K[1]} and the small ${subOf(W)} in ${W[1]}. Those count the atoms inside one molecule. The coefficients tell you how many moles go together, so use ${K[0]} and ${W[0]}.`;
}

/** The question in words. */
export function questionText(p: Problem): string {
  const r = recipeOf(p.r);
  const [K, W] = both(p);
  const other = r.i.find((_, j) => j < r.cut && j !== p.know && j !== p.want);
  const have = `${num0(p.n)} mol of ${K[2]}, ${K[1]}`;
  if (p.know < r.cut) {
    if (p.want < r.cut) return `You have ${have}. How much ${W[2]}, ${W[1]}, does it need?`;
    return `You have ${have}${other ? ` and excess ${other[2]}` : ""}. How much ${W[2]} can you make?`;
  }
  return `You want to make ${have}${other ? `, with excess ${other[2]}` : ""}. How much ${W[2]}, ${W[1]}, do you need?`;
}
export const isProduct = (r: RecipeId, j: number) => j >= recipeOf(r).cut;

/** Asking a student to explain what someone did wrong. */
export function whyPrompt(p: Problem & { who: string }): WhyPrompt {
  const [K, W] = both(p);
  const [k, w] = wrongNumbers(p);
  const flip = p.err === "flip";
  return {
    who: p.who,
    did: `For ${p.n} mol of ${K[2]}, ${p.who} did ${p.n} ÷ ${k}, then × ${w}. It should be ÷ ${K[0]}, then × ${W[0]}.`,
    model: modelWhy(p),
    key: flip ? "divi|multipl|batch|coef|switch|swap|flip|revers|backward|order|wrong|know|want|first" : "subs|coef|atom|molec|small|little|tiny|low|big|front",
    nudge: flip ? `Say which number ${p.who} divided by, and which one it should be.` : `Say which kind of number ${p.who} used, and which kind it should be.`,
    picture: { r: p.r, know: p.know, want: p.want },
    start: `${p.who} ${flip ? "divided by" : "used the"} ...`,
  };
}
