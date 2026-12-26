// Counting atoms in chemical equations. An equation is written plainly:
// "Al + Cl2 -> AlCl3". Used by the lesson on the page and by the checking on
// the server, so both count the same way.

export type Equation = {
  left: string[];
  right: string[];
  formulas: string[];
  /** Elements, or whole polyatomic ions when `units` asks for them, in the order met. */
  pieces: string[];
  /** How many of `piece` each substance on one side brings (0 left, 1 right). */
  parts: (piece: string, coefficients: readonly number[], side: 0 | 1) => number[];
  total: (piece: string, coefficients: readonly number[], side: 0 | 1) => number;
};

/** With "OH" among the units, water counts as one H and one OH. */
export function parseEquation(equation: string, units: readonly string[] = []): Equation {
  const [left, right] = equation.split(" -> ").map((side) => side.split(" + "));
  const formulas = [...left, ...right];
  const pieces: string[] = [];
  const counts = formulas.map((formula) => {
    const has: Record<string, number> = {};
    const put = (piece: string, n: number) => {
      has[piece] = (has[piece] ?? 0) + n;
      if (!pieces.includes(piece)) pieces.push(piece);
    };
    let rest = formula.replace(/\((aq|s|l|g)\)/, "");
    if (units.includes("OH")) rest = rest.replace(/^H2O$/, "HOH");
    for (const unit of units) {
      rest = rest.replace(new RegExp(`\\(${unit}\\)(\\d+)|${unit}(?!\\d)`, "g"), (_, k) => {
        put(unit, Number(k) || 1);
        return " ";
      });
    }
    rest = rest.replace(/\(([^)]+)\)(\d+)/g, (_, inside: string, k: string) => {
      for (const m of inside.matchAll(/([A-Z][a-z]?)(\d*)/g)) put(m[1], (Number(m[2]) || 1) * Number(k));
      return " ";
    });
    for (const m of rest.matchAll(/([A-Z][a-z]?)(\d*)/g)) put(m[1], Number(m[2]) || 1);
    return has;
  });
  const parts: Equation["parts"] = (piece, coefficients, side) =>
    formulas
      .map((_, k) => k)
      .filter((k) => k < left.length === (side === 0) && counts[k][piece])
      .map((k) => coefficients[k] * counts[k][piece]);
  return { left, right, formulas, pieces, parts, total: (p, c, s) => parts(p, c, s).reduce((a, b) => a + b, 0) };
}

export type BalanceCheck = { ok: true } | { ok: false; reducible: boolean; message: string };

/** Compares coefficients with the right ones, and names the first piece that doesn't match. */
export function checkCoefficients(eq: Equation, given: readonly number[], answer: readonly number[]): BalanceCheck {
  if (given.every((n, k) => n === answer[k])) return { ok: true };
  const factor = given[0] / answer[0];
  if (given.every((n, k) => Math.abs(n - factor * answer[k]) < 1e-9)) {
    return { ok: false, reducible: true, message: "That's balanced, but the numbers can be smaller. Divide them all by the same number." };
  }
  const piece = eq.pieces.find((p) => eq.total(p, given, 0) !== eq.total(p, given, 1));
  if (!piece) return { ok: false, reducible: false, message: "" };
  const left = eq.total(piece, given, 0);
  return {
    ok: false,
    reducible: false,
    message: `With your numbers, there ${left === 1 ? "is" : "are"} ${left} {${piece}} on the left and ${eq.total(piece, given, 1)} on the right.`,
  };
}

/** A coefficient as it's written: nothing for 1, "5/2 " for a half. */
export const coefficientText = (n: number) => (n === 1 ? "" : n % 1 ? `${n * 2}/2 ` : String(n));

/** "2Al + 3Cl2 -> 2AlCl3" */
export function equationText(equation: string, coefficients: readonly number[]): string {
  let k = 0;
  return equation
    .split(" -> ")
    .map((side) => side.split(" + ").map((f) => coefficientText(coefficients[k++]) + f).join(" + "))
    .join(" -> ");
}
