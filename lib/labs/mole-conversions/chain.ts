import { AVOGADRO, AVOGADRO_TEXT, mass3, molarMass, type Substance } from "./substances";

// A conversion written as the class notes write it: what you start with, times
// one conversion factor or two, with the units that cancel crossed out.

/** What an amount is measured in: grams, moles, or particles. */
export type Unit = "g" | "mol" | "p";
/** A conversion factor, by which way up it is: molar mass (g over mol, or mol over g) or Avogadro's number. */
export type Factor = "g/mol" | "mol/g" | "p/mol" | "mol/p";
export const FACTORS: readonly Factor[] = ["g/mol", "mol/g", "p/mol", "mol/p"];

export type Chain = { of: Substance; /** As written: "0.400", "4.50 × 10²³". */ start: string; from: Unit; factors: readonly Factor[]; result: string; to: Unit };

export const topOf = (f: Factor) => f.split("/")[0] as Unit;
export const bottomOf = (f: Factor) => f.split("/")[1] as Unit;
export const unitText = (u: Unit, s: Substance) => (u === "p" ? s.particles : u);
/** The number on the factor's side that has `u`. */
export const amountIn = (f: Factor, u: Unit, s: Substance) => (u === "mol" ? "1" : u === "g" ? mass3(molarMass(s)) : AVOGADRO_TEXT);
export const nameOf = (f: Factor) => (f.includes("g") ? "molar mass" : "Avogadro’s number");
/** A factor in a sentence: "1 mol / 58.443 g". */
export const factorText = (f: Factor, s: Substance) => `${amountIn(f, topOf(f), s)} ${unitText(topOf(f), s)} / ${amountIn(f, bottomOf(f), s)} ${unitText(bottomOf(f), s)}`;

export const timesFactor = (n: number, f: Factor, s: Substance) => {
  const by = f.includes("g") ? molarMass(s) : AVOGADRO;
  return bottomOf(f) === "mol" ? n * by : n / by;
};

/** Which units cancel, and what's left. */
export function cancel(from: Unit, factors: readonly (Factor | null)[]) {
  const top = [{ at: -1, u: from }, ...factors.flatMap((f, at) => (f ? [{ at, u: topOf(f) }] : []))];
  const bottom = factors.flatMap((f, at) => (f ? [{ at, u: bottomOf(f) }] : []));
  const crossedTop = new Set<number>();
  const crossedBottom = new Set<number>();
  for (const b of bottom) {
    const t = top.find((x) => x.u === b.u && !crossedTop.has(x.at));
    if (!t) continue;
    crossedTop.add(t.at);
    crossedBottom.add(b.at);
  }
  return { crossedTop, crossedBottom, top: top.filter((x) => !crossedTop.has(x.at)).map((x) => x.u), bottom: bottom.filter((x) => !crossedBottom.has(x.at)).map((x) => x.u) };
}
/** The unit left over, in words: "mol", or "g × mol / mol" when it doesn't work out. */
export function unitLeft(from: Unit, factors: readonly (Factor | null)[], s: Substance): string {
  const { top, bottom } = cancel(from, factors);
  const side = (us: Unit[]) => us.map((u) => unitText(u, s)).join(" × ");
  return `${side(top) || "1"}${bottom.length ? ` / ${side(bottom)}` : ""}`;
}
