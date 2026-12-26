import { HALOGENS, METALS } from "@/lib/reference-sheets/activity-series";
import { chargeText, sub, times } from "../ions/chem";

// The chemistry of the activity series lab: metals (and hydrogen) and
// halogens, the solutions they go in, and what replaces what, by the class's
// own activity series sheet (lib/reference-sheets/activity-series.ts). Pure
// data and functions; nothing here knows about the screen.

export type Element = {
  symbol: string;
  name: string;
  /** Its ion's charge. */
  charge: number;
  kind: "metal" | "hydrogen" | "halogen";
  /** Goes in pairs by itself: H₂, Cl₂. */
  diatomic?: boolean;
};
const metal = (symbol: string, name: string, charge: number): Element => ({ symbol, name, charge, kind: "metal" });
const halogen = (symbol: string, name: string): Element => ({ symbol, name, charge: -1, kind: "halogen", diatomic: true });
/** Charges as in the notes: silver 1+, the other transition metals 2+. */
export const ELEMENTS = {
  Mg: metal("Mg", "magnesium", 2),
  Al: metal("Al", "aluminum", 3),
  Zn: metal("Zn", "zinc", 2),
  Fe: metal("Fe", "iron", 2),
  Ni: metal("Ni", "nickel", 2),
  Sn: metal("Sn", "tin", 2),
  Pb: metal("Pb", "lead", 2),
  H: { symbol: "H", name: "hydrogen", charge: 1, kind: "hydrogen", diatomic: true },
  Cu: metal("Cu", "copper", 2),
  Ag: metal("Ag", "silver", 1),
  Au: metal("Au", "gold", 1),
  F: halogen("F", "fluorine"),
  Cl: halogen("Cl", "chlorine"),
  Br: halogen("Br", "bromine"),
  I: halogen("I", "iodine"),
  Na: metal("Na", "sodium", 1),
  K: metal("K", "potassium", 1),
} as const satisfies Record<string, Element>;
export type ElementId = keyof typeof ELEMENTS;
export const elementOf = (id: ElementId): Element => ELEMENTS[id];
/** The element by itself: Zn, Cl₂. */
export const alone = (id: ElementId) => elementOf(id).symbol + (elementOf(id).diatomic ? "₂" : "");

export const GROUPS = {
  SO4: { symbol: "SO₄", name: "sulfate", charge: -2 },
  NO3: { symbol: "NO₃", name: "nitrate", charge: -1 },
} as const;
export type GroupId = keyof typeof GROUPS;
export type PartId = ElementId | GroupId;
const isGroup = (id: PartId): id is GroupId => id in GROUPS;
const partOf = (id: PartId): { symbol: string; name: string; charge: number } => (isGroup(id) ? GROUPS[id] : ELEMENTS[id]);
/** Without its charge: Zn, NO₃ */
export const symbolOf = (id: PartId) => partOf(id).symbol;
export const chargeOf = (id: PartId) => partOf(id).charge;
/** Zn²⁺, SO₄²⁻ */
export const ion = (id: PartId) => partOf(id).symbol + chargeText(partOf(id).charge);
const ENDS: Partial<Record<ElementId, string>> = { F: "fluoride", Cl: "chloride", Br: "bromide", I: "iodide" };

// ---------------------------------------------------------------- compounds

export type Compound = { cation: ElementId; anion: PartId; cations: number; anions: number; formula: string; name: string };
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
export function compound(cation: ElementId, anion: PartId): Compound {
  const plus = chargeOf(cation);
  const minus = -chargeOf(anion);
  const g = gcd(plus, minus);
  const cations = minus / g;
  const anions = plus / g;
  const group = isGroup(anion) && anions > 1 ? `(${partOf(anion).symbol})` : partOf(anion).symbol;
  const many = ["Fe", "Ni", "Sn", "Pb", "Cu"].includes(cation) ? "(II)" : "";
  const name = cation === "H" ? (anion === "Cl" ? "hydrochloric acid" : "an acid") : `${elementOf(cation).name}${many} ${isGroup(anion) ? GROUPS[anion].name : ENDS[anion]}`;
  return { cation, anion, cations, anions, formula: partOf(cation).symbol + sub(cations) + group + sub(anions), name };
}
export const SOLUTIONS = {
  CuSO4: compound("Cu", "SO4"),
  ZnSO4: compound("Zn", "SO4"),
  AgNO3: compound("Ag", "NO3"),
  ZnNO32: compound("Zn", "NO3"),
  NiNO32: compound("Ni", "NO3"),
  PbNO32: compound("Pb", "NO3"),
  MgNO32: compound("Mg", "NO3"),
  AlNO33: compound("Al", "NO3"),
  SnCl2: compound("Sn", "Cl"),
  FeCl2: compound("Fe", "Cl"),
  HCl: compound("H", "Cl"),
  KBr: compound("K", "Br"),
  NaI: compound("Na", "I"),
  KI: compound("K", "I"),
  KCl: compound("K", "Cl"),
  NaF: compound("Na", "F"),
  MgI2: compound("Mg", "I"),
} as const satisfies Record<string, Compound>;
export type SolutionId = keyof typeof SOLUTIONS;
export const SOLUTION_IDS = Object.keys(SOLUTIONS) as SolutionId[];
export const solutionOf = (id: SolutionId): Compound => SOLUTIONS[id];
/** A solution of a halide, for a halogen to go in; the others are for metals. */
export const forHalogens = (id: SolutionId) => ["K", "Na"].includes(solutionOf(id).cation) || id === "MgI2";
export const FREE_METALS: readonly ElementId[] = ["Mg", "Al", "Zn", "Fe", "Ni", "Sn", "Pb", "Cu", "Ag", "Au"];
export const FREE_HALOGENS: readonly ElementId[] = ["Cl", "Br", "I"];

// ---------------------------------------------------------------- the activity series

/** How far down the class's sheet: 0 is the most reactive. */
export function rank(id: ElementId): number {
  const { symbol, kind } = elementOf(id);
  return (kind === "halogen" ? HALOGENS : METALS).findIndex((e) => e.symbol === symbol);
}
export const isAbove = (a: ElementId, b: ElementId) => rank(a) < rank(b);

// ---------------------------------------------------------------- an element in a solution

export type Reaction = {
  element: ElementId;
  solution: Compound;
  /** What the element would replace. */
  other: ElementId;
  reacts: boolean;
  /** The new compound, if it reacts. */
  made: Compound;
  /** Coefficients: the element, the solution, the new compound, what's replaced. */
  n: readonly [number, number, number, number];
  /** Electrons handed over, in the balanced equation. */
  electrons: number;
};
export function react(element: ElementId, id: SolutionId): Reaction {
  const solution = solutionOf(id);
  const isHalogen = elementOf(element).kind === "halogen";
  const other = (isHalogen ? solution.anion : solution.cation) as ElementId;
  const made = isHalogen ? compound(solution.cation, element) : compound(element, solution.anion);
  const each = (e: ElementId) => (elementOf(e).diatomic ? 2 : 1);
  const count = (c: Compound, p: PartId) => (c.cation === p ? c.cations : c.anions);
  const stays = isHalogen ? solution.cation : solution.anion;
  for (let made_ = 1; made_ <= 12; made_ += 1)
    for (let from = 1; from <= 12; from += 1) {
      if (made_ * count(made, stays) !== from * count(solution, stays)) continue;
      const a = (made_ * count(made, element)) / each(element);
      const b = (from * count(solution, other)) / each(other);
      if (Number.isInteger(a) && Number.isInteger(b)) return { element, solution, other, reacts: isAbove(element, other), made, n: [a, from, made_, b], electrons: made_ * count(made, element) * Math.abs(chargeOf(element)) };
    }
  throw new Error(`can't balance ${element} + ${id}`);
}
/** Which is higher, and what that means: why it reacts, or doesn't. */
export function whyText(r: Reaction): string {
  const [a, b] = [elementOf(r.element).name, elementOf(r.other).name];
  return r.reacts ? `${cap(a)} is above ${b} on the activity series, so it replaces ${b}.` : `${cap(a)} is below ${b} on the activity series, so it can't replace it. No Rxn.`;
}
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
export const productsText = (r: Reaction) => `${r.made.formula} and ${alone(r.other)}`;
const stateOf = (id: ElementId) => (id === "H" || id === "Cl" ? "(g)" : id === "Br" ? "(l)" : "(s)");
/** By the class's solubility chart, lead's sulfate and chloride don't dissolve. */
export const isSolid = (c: Compound) => c.cation === "Pb" && (c.anion === "SO4" || c.anion === "Cl");
/** `blank`: a question mark for every number. */
export function equationText(r: Reaction, blank = false): string {
  const t = (n: number, what: string) => (blank ? `? ${what}` : times(n, what));
  const left = `${t(r.n[0], alone(r.element) + (elementOf(r.element).kind === "halogen" ? "(aq)" : stateOf(r.element)))} + ${t(r.n[1], `${r.solution.formula}(aq)`)}`;
  return r.reacts ? `${left} → ${t(r.n[2], `${r.made.formula}${isSolid(r.made) ? "(s)" : "(aq)"}`)} + ${t(r.n[3], alone(r.other) + (r.other === "Br" || r.other === "I" ? "(aq)" : stateOf(r.other)))}` : `${left} → No Rxn`;
}

// ---------------------------------------------------------------- what it looks like

/** A solution's color (null: colorless). */
export function colorOf(what: ElementId): string | null {
  return ({ Cu: "#3f9be0", Ni: "#58b878", Fe: "#b5d3a6" } as Partial<Record<ElementId, string>>)[what] ?? null;
}
/** A halogen's color once it's in the water. */
export const halogenColor = (id: ElementId) => (id === "Br" ? "#e08a2c" : id === "I" ? "#a8632a" : "#dfe9b8");
/** What a student would see, in a few words. */
export function lookOf(r: Reaction): string {
  if (!r.reacts) return "nothing happens";
  if (r.other === "H") return "bubbles";
  if (elementOf(r.element).kind === "halogen") return r.other === "I" ? "it turns brown" : "it turns orange";
  return `${elementOf(r.other).name} coats the strip`;
}
export const pairKey = (element: ElementId, solution: SolutionId) => `${element}+${solution}`;
export const pairOf = (key: string) => key.split("+") as [ElementId, SolutionId];
