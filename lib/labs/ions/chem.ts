// The chemistry of the ionic equations lab: ions, the compounds they make,
// the class's solubility chart, and the three kinds of equation, by the
// rules in the Unit 6 class notes. Pure data and functions; nothing here
// knows about the screen.

// ---------------------------------------------------------------- ions

export type Ion = { formula: string; name: string; charge: number; /** A group of atoms that stays together. */ poly?: boolean };
export const IONS = {
  Na: { formula: "Na", name: "sodium", charge: 1 },
  K: { formula: "K", name: "potassium", charge: 1 },
  NH4: { formula: "NH₄", name: "ammonium", charge: 1, poly: true },
  Ag: { formula: "Ag", name: "silver", charge: 1 },
  Mg: { formula: "Mg", name: "magnesium", charge: 2 },
  Ca: { formula: "Ca", name: "calcium", charge: 2 },
  Ba: { formula: "Ba", name: "barium", charge: 2 },
  Zn: { formula: "Zn", name: "zinc", charge: 2 },
  Pb: { formula: "Pb", name: "lead(II)", charge: 2 },
  Cu: { formula: "Cu", name: "copper(II)", charge: 2 },
  Fe: { formula: "Fe", name: "iron(III)", charge: 3 },
  Al: { formula: "Al", name: "aluminum", charge: 3 },
  Cl: { formula: "Cl", name: "chloride", charge: -1 },
  Br: { formula: "Br", name: "bromide", charge: -1 },
  OH: { formula: "OH", name: "hydroxide", charge: -1, poly: true },
  NO3: { formula: "NO₃", name: "nitrate", charge: -1, poly: true },
  CO3: { formula: "CO₃", name: "carbonate", charge: -2, poly: true },
  SO4: { formula: "SO₄", name: "sulfate", charge: -2, poly: true },
  PO4: { formula: "PO₄", name: "phosphate", charge: -3, poly: true },
} as const satisfies Record<string, Ion>;
export type IonId = keyof typeof IONS;
export const ionOf = (id: IonId): Ion => IONS[id];

const SUBS = "₀₁₂₃₄₅₆₇₈₉";
const SUPS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const digits = (n: number, set: string) => [...String(n)].map((d) => set[Number(d)]).join("");
export const sub = (n: number) => (n === 1 ? "" : digits(n, SUBS));
/** An ion's charge as it's written: ⁺, ²⁺, ⁻, ³⁻. */
export const chargeText = (charge: number) => `${Math.abs(charge) === 1 ? "" : digits(Math.abs(charge), SUPS)}${charge > 0 ? "⁺" : "⁻"}`;
/** Ca²⁺, NO₃⁻ */
export const ionText = (id: IonId) => IONS[id].formula + chargeText(IONS[id].charge);
/** A coefficient in front, when it isn't 1. */
export const times = (n: number, what: string) => (n === 1 ? what : `${n} ${what}`);

// ---------------------------------------------------------------- compounds

export type Compound = { cation: IonId; anion: IonId; /** How many of each in the formula. */ cations: number; anions: number; formula: string; name: string };
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
const part = (id: IonId, n: number) => ("poly" in IONS[id] && n > 1 ? `(${IONS[id].formula})${sub(n)}` : IONS[id].formula + sub(n));
/** The neutral compound two ions make: enough of each that the charges add up to zero. */
export function compound(cation: IonId, anion: IonId): Compound {
  const plus = IONS[cation].charge;
  const minus = -IONS[anion].charge;
  const g = gcd(plus, minus);
  const cations = minus / g;
  const anions = plus / g;
  return { cation, anion, cations, anions, formula: part(cation, cations) + part(anion, anions), name: `${IONS[cation].name} ${IONS[anion].name}` };
}
export const sameCompound = (a: Compound, b: Compound) => a.formula === b.formula;

/** The solutions in this lab's bottles. */
export const SOLUTIONS = {
  // The class lab's six.
  CaCl2: compound("Ca", "Cl"),
  Na2CO3: compound("Na", "CO3"),
  MgSO4: compound("Mg", "SO4"),
  NaOH: compound("Na", "OH"),
  KNO3: compound("K", "NO3"),
  FeCl3: compound("Fe", "Cl"),
  // For the first example, from the notes.
  NaCl: compound("Na", "Cl"),
  AgNO3: compound("Ag", "NO3"),
  // For splitting into ions, and the mystery questions.
  MgNO32: compound("Mg", "NO3"),
  NH42CO3: compound("NH4", "CO3"),
  AlNO33: compound("Al", "NO3"),
  K3PO4: compound("K", "PO4"),
  NH42SO4: compound("NH4", "SO4"),
  AlCl3: compound("Al", "Cl"),
  ZnCl2: compound("Zn", "Cl"),
  PbNO32: compound("Pb", "NO3"),
  Na2SO4: compound("Na", "SO4"),
  BaNO32: compound("Ba", "NO3"),
  K2CO3: compound("K", "CO3"),
  KOH: compound("K", "OH"),
  KBr: compound("K", "Br"),
  CuNO32: compound("Cu", "NO3"),
  CuSO4: compound("Cu", "SO4"),
  NH4Cl: compound("NH4", "Cl"),
  MgCl2: compound("Mg", "Cl"),
  Na3PO4: compound("Na", "PO4"),
  CaNO32: compound("Ca", "NO3"),
} as const satisfies Record<string, Compound>;
export type SolutionId = keyof typeof SOLUTIONS;
export const solutionOf = (id: SolutionId): Compound => SOLUTIONS[id];
export const SOLUTION_IDS = Object.keys(SOLUTIONS) as SolutionId[];
/** The class lab's six bottles. */
export const SIX: readonly SolutionId[] = ["CaCl2", "Na2CO3", "MgSO4", "NaOH", "KNO3", "FeCl3"];
/** Free play's bottles: the chart has a rule for everything they can make. */
export const FREE_BOTTLES: readonly SolutionId[] = [...SIX, "NaCl", "AgNO3", "CuSO4", "K3PO4", "BaNO32"];

// ---------------------------------------------------------------- the class's solubility chart

export type SolubilityRule = { id: string; soluble: boolean; what: string; except: string; of: (c: Compound) => boolean; not: (c: Compound) => boolean };
const cationIn = (...ids: IonId[]) => (c: Compound) => ids.includes(c.cation);
const ALWAYS: IonId[] = ["Na", "K", "NH4"];
/** In order: the first that fits decides. The letters are the chart's own. */
export const RULES: readonly SolubilityRule[] = [
  { id: "a", soluble: true, what: "Na⁺, K⁺ and NH₄⁺", except: "", of: cationIn(...ALWAYS), not: () => false },
  { id: "b", soluble: true, what: "nitrates, NO₃⁻", except: "", of: (c) => c.anion === "NO3", not: () => false },
  { id: "d", soluble: true, what: "chlorides, Cl⁻", except: "silver and lead", of: (c) => c.anion === "Cl", not: cationIn("Ag", "Pb") },
  { id: "e", soluble: true, what: "sulfates, SO₄²⁻", except: "barium and lead (calcium and silver: slightly)", of: (c) => c.anion === "SO4", not: cationIn("Ba", "Pb") },
  { id: "f", soluble: false, what: "silver, Ag⁺", except: "silver nitrate", of: cationIn("Ag"), not: (c) => c.anion === "NO3" },
  { id: "h", soluble: false, what: "carbonates, CO₃²⁻", except: "with Na⁺, K⁺, NH₄⁺", of: (c) => c.anion === "CO3", not: cationIn(...ALWAYS) },
  { id: "i", soluble: false, what: "phosphates, PO₄³⁻", except: "with Na⁺, K⁺, NH₄⁺", of: (c) => c.anion === "PO4", not: cationIn(...ALWAYS) },
  { id: "j", soluble: false, what: "hydroxides, OH⁻", except: "with Na⁺, K⁺, NH₄⁺, Ba²⁺", of: (c) => c.anion === "OH", not: cationIn(...ALWAYS, "Ba") },
];
/** The rule that decides a compound, and whether it's the rule itself or its exception. */
export function ruleFor(c: Compound): { rule: SolubilityRule; exception: boolean; soluble: boolean } {
  const rule = RULES.find((r) => r.of(c));
  if (!rule) throw new Error(`no rule for ${c.formula}`);
  const exception = rule.not(c);
  return { rule, exception, soluble: rule.soluble !== exception };
}
export const isSoluble = (c: Compound) => ruleFor(c).soluble;
/** The chart calls these sulfates "slightly soluble": with drops, they may or may not turn cloudy. */
export const isSlight = (c: Compound) => (c.cation === "Ca" || c.cation === "Ag") && c.anion === "SO4";
/** Why a compound dissolves or not, from the chart. */
export function solubleReason(c: Compound): string {
  const { rule, exception, soluble } = ruleFor(c);
  if (rule.id === "a") return `${c.formula} has ${ionText(c.cation)}, and compounds with Na⁺, K⁺ or NH₄⁺ always dissolve. It's soluble.`;
  if (rule.id === "b") return `${c.formula} is a nitrate, and nitrates always dissolve. It's soluble.`;
  if (rule.id === "f") return `${c.formula} has Ag⁺, and silver compounds don't dissolve, except silver nitrate. It's insoluble.`;
  const kind = IONS[c.anion].name;
  const [most, but] = rule.soluble ? ["Most", "dissolve"] : ["Most", "don't dissolve"];
  return `${c.formula} is a ${kind}. ${most} ${kind}s ${but}${exception ? `, but ${IONS[c.cation].name} is an exception` : ""}. It's ${soluble ? "soluble" : "insoluble"}.`;
}

// ---------------------------------------------------------------- mixing two solutions

export type Term = { n: number; of: Compound };
export type Mix = {
  a: Compound;
  b: Compound;
  /** a's cation with b's anion, then b's cation with a's anion. */
  products: readonly [Compound, Compound];
  /** The product that isn't soluble (null: no reaction). */
  solid: Compound | null;
  /** The balanced molecular equation's coefficients: a, b, then the products. */
  n: readonly [number, number, number, number];
};
export type IonCount = { id: IonId; n: number };

/** The smallest whole numbers that balance a + b → the two products. */
function balance(a: Compound, b: Compound, p: Compound, q: Compound): Mix["n"] {
  // a's cation goes to p and b's anion with it; b's cation goes to q with a's anion.
  for (let x = 1; x <= 12; x += 1)
    for (let y = 1; y <= 12; y += 1) {
      const np = (x * a.cations) / p.cations;
      const nq = (y * b.cations) / q.cations;
      if (np * p.anions === y * b.anions && nq * q.anions === x * a.anions && Number.isInteger(np) && Number.isInteger(nq)) return [x, y, np, nq];
    }
  throw new Error(`can't balance ${a.formula} + ${b.formula}`);
}
export function mix(idA: SolutionId, idB: SolutionId): Mix {
  const a = solutionOf(idA);
  const b = solutionOf(idB);
  const products = [compound(a.cation, b.anion), compound(b.cation, a.anion)] as const;
  // Two solutions that share an ion have nothing new to make.
  const swaps = a.cation !== b.cation && a.anion !== b.anion;
  return { a, b, products, solid: swaps ? (products.find((p) => !isSoluble(p)) ?? null) : null, n: swaps ? balance(a, b, ...products) : [1, 1, 1, 1] };
}
/** The dissolved product, when the other is a solid. */
export const dissolvedProduct = (m: Mix): Compound => (m.products[0] === m.solid ? m.products[1] : m.products[0]);

/** The ions of `n` of a dissolved compound. */
export const ionsOf = (c: Compound, n = 1): [IonCount, IonCount] => [{ id: c.cation, n: n * c.cations }, { id: c.anion, n: n * c.anions }];
/** The ions that do nothing: dissolved on both sides. */
export const spectators = (m: Mix): IonId[] => (m.solid ? [dissolvedProduct(m).cation, dissolvedProduct(m).anion] : [m.a.cation, m.a.anion, m.b.cation, m.b.anion]);
/** Every ion before mixing, in the order of the complete ionic equation. */
export const ionsBefore = (m: Mix): IonCount[] => [...ionsOf(m.a, m.n[0]), ...ionsOf(m.b, m.n[1])];

/** The net ionic equation's numbers, in lowest terms: cations, anions, and formula units of solid. */
export function net(m: Mix): { cation: IonCount; anion: IonCount; solid: Compound; made: number } | null {
  if (!m.solid) return null;
  const s = m.solid;
  return { cation: { id: s.cation, n: s.cations }, anion: { id: s.anion, n: s.anions }, solid: s, made: 1 };
}

// ---------------------------------------------------------------- the equations, written out

const aq = (s: string) => `${s}(aq)`;
const state = (c: Compound) => (isSoluble(c) ? "(aq)" : "(s)");
export const termText = (n: number, c: Compound) => times(n, c.formula + state(c));
export const ionsText = (ions: readonly IonCount[], states = true) => ions.map((i) => times(i.n, states ? aq(ionText(i.id)) : ionText(i.id))).join(" + ");
export const molecularText = (m: Mix) => `${termText(m.n[0], m.a)} + ${termText(m.n[1], m.b)} → ${termText(m.n[2], m.products[0])} + ${termText(m.n[3], m.products[1])}`;
export const completeText = (m: Mix) => {
  const right = m.products.map((p, i) => (p === m.solid ? termText(m.n[2 + i], p) : ionsText(ionsOf(p, m.n[2 + i])))).join(" + ");
  return `${ionsText(ionsBefore(m))} → ${right}`;
};
export const netText = (m: Mix) => {
  const n = net(m);
  return n ? `${ionsText([n.cation, n.anion])} → ${n.solid.formula}(s)` : "No Rxn";
};

// ---------------------------------------------------------------- what it looks like

/** A solution's color in the well (null: colorless). */
export const solutionColor = (c: Compound): string | null => (c.cation === "Fe" ? "#e2a02c" : c.cation === "Cu" ? "#3f9be0" : null);
/** A precipitate's color, and the word for it. */
export function solidColor(c: Compound): { word: string; hex: string } {
  if (c.cation === "Fe" && c.anion === "PO4") return { word: "pale yellow", hex: "#efe6a8" };
  if (c.cation === "Fe") return { word: "rust-brown", hex: "#a8501f" };
  if (c.cation === "Cu") return { word: "blue", hex: "#6fb3dc" };
  if (c.cation === "Ag" && c.anion !== "Cl") return { word: "pale yellow", hex: "#efe6a8" };
  return { word: "white", hex: "#f7f8f8" };
}
/** Two solutions, whichever went in first. */
export const pairKey = (a: SolutionId, b: SolutionId) => [a, b].sort((x, y) => SOLUTION_IDS.indexOf(x) - SOLUTION_IDS.indexOf(y)).join("+");
export const pairOf = (key: string) => key.split("+") as [SolutionId, SolutionId];
/** What a mix looks like, in a few words. */
export const lookOf = (m: Mix) => (m.solid ? `cloudy, ${solidColor(m.solid).word}` : [m.a, m.b].some((c) => solutionColor(c)) ? "no change" : "stays clear");
