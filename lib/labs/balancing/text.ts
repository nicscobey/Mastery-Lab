const DIGITS = "₀₁₂₃₄₅₆₇₈₉";
/** A subscript. 1 isn't written, unless `always`. */
export const sub = (n: number, always = false) => (n === 1 && !always ? "" : String(n).replace(/\d/g, (d) => DIGITS[Number(d)]));
/** With its coefficient: 1 isn't written; null is a blank to fill. */
export const times = (n: number | null, what: string) => (n === null ? `__ ${what}` : n === 1 ? what : `${n} ${what}`);
