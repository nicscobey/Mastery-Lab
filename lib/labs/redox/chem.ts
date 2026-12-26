import { chargeText, sub, times } from "../ions/chem";
import { alone, elementOf, ion, react, type ElementId, type Reaction, type SolutionId } from "../metals/chem";

// Redox on top of the activity series lab's reactions (lib/labs/metals/chem.ts):
// who loses and gains electrons, oxidation states, half-reactions, and
// balancing by making the electrons come out even. Pure data and functions.

export type Pair = readonly [ElementId, SolutionId];

/** An oxidation state or a total charge, as in the notes: sign first. */
export const signed = (n: number) => (n === 0 ? "0" : `${n > 0 ? "+" : "−"}${Math.abs(n)}`);
/** 1 isn't written: e⁻, 2e⁻ */
export const electronsText = (n: number) => `${n === 1 ? "" : n}e⁻`;

// ---------------------------------------------------------------- half-reactions

export type Half = {
  id: ElementId;
  kind: "oxidation" | "reduction";
  /** What's there before and after, and how many of each. */
  from: string;
  to: string;
  n: readonly [number, number];
  /** Oxidation states before and after. */
  states: readonly [number, number];
  /** The charge on one of each. */
  charges: readonly [number, number];
  electrons: number;
};
export function halfOf(id: ElementId, kind: Half["kind"]): Half {
  const e = elementOf(id);
  const size = e.diatomic ? 2 : 1;
  // A metal is oxidized to its ion; a halogen's ion is oxidized to the element.
  const atomFirst = (kind === "oxidation") === e.charge > 0;
  const [atom, charged] = [alone(id), ion(id)];
  return {
    id,
    kind,
    from: atomFirst ? atom : charged,
    to: atomFirst ? charged : atom,
    n: atomFirst ? [1, size] : [size, 1],
    states: atomFirst ? [0, e.charge] : [e.charge, 0],
    charges: atomFirst ? [0, e.charge] : [e.charge, 0],
    electrons: size * Math.abs(e.charge),
  };
}
/** The electrons go on the product side of an oxidation and the reactant side of a reduction. */
export function halfText(h: Half, electrons = electronsText(h.electrons)): string {
  const [a, b] = [times(h.n[0], h.from), times(h.n[1], h.to)];
  return h.kind === "oxidation" ? `${a} → ${b} + ${electrons}` : `${a} + ${electrons} → ${b}`;
}

// ---------------------------------------------------------------- a whole reaction

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
export type Redox = {
  r: Reaction;
  ox: Half;
  red: Half;
  /** The ion that's the same on both sides, if there is one. */
  same: string;
  /** What each half-reaction is multiplied by, and the electrons in each after that. */
  by: readonly [number, number];
  electrons: number;
  /** The balanced ionic equation: what's oxidized, what's reduced, then what each becomes. */
  parts: readonly [string, string, string, string];
  n: readonly [number, number, number, number];
  /** The total charge on each side. */
  charge: number;
};
/** Only for a pair that reacts. */
export function redoxOf([element, solution]: Pair): Redox {
  const r = react(element, solution);
  if (!r.reacts) throw new Error(`${element} + ${solution} doesn't react`);
  const isHalogen = elementOf(element).kind === "halogen";
  const ox = halfOf(isHalogen ? r.other : element, "oxidation");
  const red = halfOf(isHalogen ? element : r.other, "reduction");
  const electrons = (ox.electrons * red.electrons) / gcd(ox.electrons, red.electrons);
  const by = [electrons / ox.electrons, electrons / red.electrons] as const;
  const n = [by[0] * ox.n[0], by[1] * red.n[0], by[0] * ox.n[1], by[1] * red.n[1]] as const;
  return {
    r,
    ox,
    red,
    same: ion(isHalogen ? r.solution.cation : r.solution.anion),
    by,
    electrons,
    parts: [ox.from, red.from, ox.to, red.to],
    n,
    charge: n[0] * ox.charges[0] + n[1] * red.charges[0],
  };
}
/** `blank`: a question mark for every number. */
export function ionicText({ parts, n }: Redox, blank = false): string {
  const t = (i: number) => (blank ? `? ${parts[i]}` : times(n[i], parts[i]));
  return `${t(0)} + ${t(1)} → ${t(2)} + ${t(3)}`;
}

// ---------------------------------------------------------------- oxidation states in an ion

/** A central atom with oxygens around it: the oxygens are −2 each, and everything adds up to the charge. */
export type Oxyanion = { symbol: string; name: string; oxygens: number; charge: number };
export const OXYANIONS = {
  NO3: { symbol: "N", name: "nitrogen", oxygens: 3, charge: -1 },
  SO4: { symbol: "S", name: "sulfur", oxygens: 4, charge: -2 },
  CO3: { symbol: "C", name: "carbon", oxygens: 3, charge: -2 },
  SO3: { symbol: "S", name: "sulfur", oxygens: 3, charge: -2 },
  ClO4: { symbol: "Cl", name: "chlorine", oxygens: 4, charge: -1 },
  BrO3: { symbol: "Br", name: "bromine", oxygens: 3, charge: -1 },
} as const satisfies Record<string, Oxyanion>;
export type OxyanionId = keyof typeof OXYANIONS;
export const oxyanion = (id: OxyanionId): Oxyanion => OXYANIONS[id];
export const formulaOf = (o: Oxyanion) => `${o.symbol}O${sub(o.oxygens)}${chargeText(o.charge)}`;
export const oxygenTotal = (o: Oxyanion) => o.oxygens * -2;
export const centerState = (o: Oxyanion) => o.charge - oxygenTotal(o);

// ---------------------------------------------------------------- redox or not

/** Equations to sort. `change`: what changes, if anything does. */
export type Sortable = { text: string; change: { symbol: string; from: number; to: number } | null; /** Two that look as if they might change: each keeps its state. */ keeps: readonly { symbol: string; state: number }[] };
export const SORT = {
  silver: { text: "NaCl(aq) + AgNO₃(aq) → NaNO₃(aq) + AgCl(s)", change: null, keeps: [{ symbol: "Na", state: 1 }, { symbol: "Ag", state: 1 }, { symbol: "Cl", state: -1 }] },
  salt: { text: "2 Na(s) + Cl₂(g) → 2 NaCl(s)", change: { symbol: "Na", from: 0, to: 1 }, keeps: [] },
  lead: { text: "Pb(NO₃)₂(aq) + 2 KI(aq) → PbI₂(s) + 2 KNO₃(aq)", change: null, keeps: [{ symbol: "Pb", state: 2 }, { symbol: "K", state: 1 }, { symbol: "I", state: -1 }] },
  barium: { text: "BaCl₂(aq) + Na₂SO₄(aq) → BaSO₄(s) + 2 NaCl(aq)", change: null, keeps: [{ symbol: "Ba", state: 2 }, { symbol: "Na", state: 1 }, { symbol: "Cl", state: -1 }] },
  oxide: { text: "2 Ca(s) + O₂(g) → 2 CaO(s)", change: { symbol: "Ca", from: 0, to: 2 }, keeps: [{ symbol: "O", state: 0 }] },
  fluoride: { text: "Mg(s) + F₂(g) → MgF₂(s)", change: { symbol: "Mg", from: 0, to: 2 }, keeps: [{ symbol: "F", state: 0 }] },
} as const satisfies Record<string, Sortable>;
export type SortId = keyof typeof SORT;
