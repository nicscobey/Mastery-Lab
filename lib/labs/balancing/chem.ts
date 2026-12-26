import { sub, times } from "./text";

// The chemistry of the balancing lab: formulas read into atoms, equations, and
// what a set of coefficients does to the counts on each side. A group of atoms
// that stays together (NO₃, SO₄, PO₄) is one piece, as the class's notes say.
// Pure data and functions; nothing here knows about the screen.

export const ELEMENTS = {
  H: { name: "hydrogen", mass: 1.01 },
  C: { name: "carbon", mass: 12.01 },
  N: { name: "nitrogen", mass: 14.01 },
  O: { name: "oxygen", mass: 16.0 },
  F: { name: "fluorine", mass: 19.0 },
  Na: { name: "sodium", mass: 22.99 },
  Mg: { name: "magnesium", mass: 24.31 },
  Al: { name: "aluminum", mass: 26.98 },
  P: { name: "phosphorus", mass: 30.97 },
  S: { name: "sulfur", mass: 32.07 },
  Cl: { name: "chlorine", mass: 35.45 },
  K: { name: "potassium", mass: 39.1 },
  Ca: { name: "calcium", mass: 40.08 },
  Mn: { name: "manganese", mass: 54.94 },
  Fe: { name: "iron", mass: 55.85 },
  Zn: { name: "zinc", mass: 65.38 },
  Ag: { name: "silver", mass: 107.87 },
  I: { name: "iodine", mass: 126.9 },
  Ba: { name: "barium", mass: 137.33 },
  Pb: { name: "lead", mass: 207.2 },
} as const;
export type ElementId = keyof typeof ELEMENTS;
export const GROUPS = {
  NO3: { name: "nitrate", atoms: ["N", "O", "O", "O"] },
  SO4: { name: "sulfate", atoms: ["S", "O", "O", "O", "O"] },
  PO4: { name: "phosphate", atoms: ["P", "O", "O", "O", "O"] },
} as const satisfies Record<string, { name: string; atoms: readonly ElementId[] }>;
export type GroupId = keyof typeof GROUPS;
/** One thing to count: an atom, or a group that stays together. */
export type PieceId = ElementId | GroupId;
export const isGroup = (id: PieceId): id is GroupId => id in GROUPS;
export const pretty = (formula: string) => formula.replace(/\d+/g, (d) => sub(Number(d), true));
/** "O" or "SO₄". */
export const pieceText = (id: PieceId) => (isGroup(id) ? pretty(id) : id);
export const pieceName = (id: PieceId) => (isGroup(id) ? GROUPS[id].name : ELEMENTS[id].name);
/** "2 O atoms", "1 NO₃ group" */
export const some = (n: number, id: PieceId) => `${n} ${pieceText(id)} ${isGroup(id) ? "group" : "atom"}${n === 1 ? "" : "s"}`;

/** A formula's pieces, in the order written: Ca(NO3)2 is Ca, NO3, NO3. */
export function piecesOf(formula: string): PieceId[] {
  const out: PieceId[] = [];
  const re = /(NO3|SO4|PO4)|\(([^)]+)\)(\d*)|([A-Z][a-z]?)(\d*)/g;
  let read = 0;
  for (const m of formula.matchAll(re)) {
    read += m[0].length;
    const inner = m[1] ? [m[1] as GroupId] : m[2] ? piecesOf(m[2]) : [m[4] as ElementId];
    for (let i = 0; i < Number(m[3] || m[5] || 1); i += 1) out.push(...inner);
  }
  if (read !== formula.length || out.some((p) => !(p in ELEMENTS) && !(p in GROUPS))) throw new Error(`can't read ${formula}`);
  return out;
}
/** Every atom, with groups opened up. */
export const atomsOf = (formula: string): ElementId[] => piecesOf(formula).flatMap((p) => (isGroup(p) ? [...GROUPS[p].atoms] : [p]));
export const countIn = (formula: string, atom: ElementId) => atomsOf(formula).filter((a) => a === atom).length;
export const massOf = (formula: string) => atomsOf(formula).reduce((s, a) => s + ELEMENTS[a].mass, 0);

// ---------------------------------------------------------------- equations

export type Species = { formula: string; name: string; state: "s" | "l" | "g" | "aq" };
export type Equation = { name: string; left: readonly Species[]; right: readonly Species[] };
const NAMES: Record<string, string> = {
  Mg: "magnesium", O2: "oxygen", MgO: "magnesium oxide", H2: "hydrogen", H2O: "water", H2O2: "hydrogen peroxide", C3H8: "propane", CO2: "carbon dioxide", N2: "nitrogen", NH3: "ammonia", C3H4: "propyne", C6H12: "cyclohexane", Al: "aluminum", Al2O3: "aluminum oxide",
  H2S: "hydrogen sulfide", SO2: "sulfur dioxide", KClO3: "potassium chlorate", KCl: "potassium chloride", P: "phosphorus", P2O5: "phosphorus oxide", AgNO3: "silver nitrate", CaCl2: "calcium chloride", AgCl: "silver chloride", "Ca(NO3)2": "calcium nitrate", "Mg(OH)2": "magnesium hydroxide", HCl: "hydrochloric acid", MgCl2: "magnesium chloride",
  "Pb(NO3)2": "lead(II) nitrate", Na3PO4: "sodium phosphate", "Pb3(PO4)2": "lead(II) phosphate", NaNO3: "sodium nitrate", K2SO4: "potassium sulfate", "Ba(NO3)2": "barium nitrate", BaSO4: "barium sulfate", KNO3: "potassium nitrate", SO3: "sulfur trioxide", NO2: "nitrogen dioxide", K: "potassium", CaO: "calcium oxide", CaCO3: "calcium carbonate", N2O: "dinitrogen monoxide",
  Cl2: "chlorine", PCl3: "phosphorus trichloride", F2: "fluorine", NF3: "nitrogen trifluoride", Mn: "manganese", Mn3O4: "manganese oxide", C2H4: "ethylene", C4H8: "butene", C5H8: "isoprene", FeCl3: "iron(III) chloride", NaOH: "sodium hydroxide", "Fe(OH)3": "iron(III) hydroxide", NaCl: "sodium chloride", "Al2(SO4)3": "aluminum sulfate", BaCl2: "barium chloride", AlCl3: "aluminum chloride",
  KI: "potassium iodide", PbI2: "lead(II) iodide", FeS: "iron(II) sulfide", Fe2O3: "iron(III) oxide", ZnS: "zinc sulfide", ZnO: "zinc oxide", C4H6: "butadiene", Mg3N2: "magnesium nitride", H2SO4: "sulfuric acid", Na2SO4: "sodium sulfate", CH4: "methane", Na: "sodium", Fe: "iron", Zn: "zinc", ZnCl2: "zinc chloride", C2H6: "ethane",
};
const eq = (name: string, text: string): Equation => {
  const side = (t: string): Species[] =>
    t.split(" + ").map((x) => {
      const m = /^(.+)\((s|l|g|aq)\)$/.exec(x)!;
      return { formula: m[1], name: NAMES[m[1]], state: m[2] as Species["state"] };
    });
  const [l, r] = text.split(" > ");
  return { name, left: side(l), right: side(r) };
};
export const EQUATIONS = {
  // The guided run.
  magnesium: eq("Burning magnesium", "Mg(s) + O2(g) > MgO(s)"),
  water: eq("Making water", "H2(g) + O2(g) > H2O(l)"),
  peroxide: eq("Hydrogen peroxide", "H2(g) + O2(g) > H2O2(l)"),
  propane: eq("Burning propane", "C3H8(g) + O2(g) > CO2(g) + H2O(g)"),
  ammonia: eq("Making ammonia", "N2(g) + H2(g) > NH3(g)"),
  propyne: eq("A welding torch", "C3H4(g) + O2(g) > CO2(g) + H2O(g)"),
  cyclohexane: eq("Burning cyclohexane", "C6H12(l) + O2(g) > CO2(g) + H2O(g)"),
  alumina: eq("Aluminum and oxygen", "Al(s) + O2(g) > Al2O3(s)"),
  sulfide: eq("Burning rotten-egg gas", "H2S(g) + O2(g) > SO2(g) + H2O(g)"),
  chlorate: eq("Making oxygen", "KClO3(s) > KCl(s) + O2(g)"),
  phosphorus: eq("Burning phosphorus", "P(s) + O2(g) > P2O5(s)"),
  silver: eq("A white solid", "AgNO3(aq) + CaCl2(aq) > AgCl(s) + Ca(NO3)2(aq)"),
  antacid: eq("An antacid at work", "Mg(OH)2(s) + HCl(aq) > MgCl2(aq) + H2O(l)"),
  lead: eq("Lead and phosphate", "Pb(NO3)2(aq) + Na3PO4(aq) > Pb3(PO4)2(s) + NaNO3(aq)"),
  barium: eq("Barium and sulfate", "K2SO4(aq) + Ba(NO3)2(aq) > BaSO4(s) + KNO3(aq)"),
  // The mystery questions: in neither the notes, the problem set nor the lesson.
  so3: eq("Sulfur trioxide", "SO2(g) + O2(g) > SO3(g)"),
  no2: eq("Brown gas", "N2(g) + O2(g) > NO2(g)"),
  lime: eq("Lime and carbon dioxide", "CaO(s) + CO2(g) > CaCO3(s)"),
  laughing: eq("Laughing gas breaking down", "N2O(g) > N2(g) + O2(g)"),
  potash: eq("Potassium and chlorine", "K(s) + Cl2(g) > KCl(s)"),
  chloride: eq("Phosphorus and chlorine", "P(s) + Cl2(g) > PCl3(l)"),
  fluoride: eq("Nitrogen and fluorine", "N2(g) + F2(g) > NF3(g)"),
  manganese: eq("Manganese and oxygen", "Mn(s) + O2(g) > Mn3O4(s)"),
  ethylene: eq("Burning ethylene", "C2H4(g) + O2(g) > CO2(g) + H2O(g)"),
  butene: eq("Burning butene", "C4H8(g) + O2(g) > CO2(g) + H2O(g)"),
  isoprene: eq("Burning isoprene", "C5H8(l) + O2(g) > CO2(g) + H2O(g)"),
  rust: eq("A rust-colored solid", "FeCl3(aq) + NaOH(aq) > Fe(OH)3(s) + NaCl(aq)"),
  sulfate: eq("Barium takes sulfate", "Al2(SO4)3(aq) + BaCl2(aq) > BaSO4(s) + AlCl3(aq)"),
  iodide: eq("A bright yellow solid", "Pb(NO3)2(aq) + KI(aq) > PbI2(s) + KNO3(aq)"),
  roasting: eq("Roasting iron sulfide", "FeS(s) + O2(g) > Fe2O3(s) + SO2(g)"),
  zinc: eq("Roasting zinc sulfide", "ZnS(s) + O2(g) > ZnO(s) + SO2(g)"),
  butadiene: eq("Burning butadiene", "C4H6(g) + O2(g) > CO2(g) + H2O(g)"),
  // Free play only: the class notes' own.
  nitride: eq("Magnesium and nitrogen", "Mg(s) + N2(g) > Mg3N2(s)"),
  split: eq("Splitting water", "H2O(l) > H2(g) + O2(g)"),
  neutral: eq("Sulfuric acid and sodium hydroxide", "H2SO4(aq) + NaOH(aq) > Na2SO4(aq) + H2O(l)"),
  ethane: eq("Burning ethane", "C2H6(g) + O2(g) > CO2(g) + H2O(l)"),
  methane: eq("Burning methane", "CH4(g) + O2(g) > CO2(g) + H2O(g)"),
  iron: eq("Iron and chlorine", "Fe(s) + Cl2(g) > FeCl3(s)"),
  acid: eq("Zinc in acid", "Zn(s) + HCl(aq) > ZnCl2(aq) + H2(g)"),
} as const satisfies Record<string, Equation>;
export type EqId = keyof typeof EQUATIONS;
export const EQ_IDS = Object.keys(EQUATIONS) as EqId[];
export const equationOf = (id: EqId): Equation => EQUATIONS[id];
export const speciesOf = (id: EqId): readonly Species[] => [...equationOf(id).left, ...equationOf(id).right];
export const leftCount = (id: EqId) => equationOf(id).left.length;
export const ones = (id: EqId) => speciesOf(id).map(() => 1);
/** The most of one substance the window has room for. */
export const MOST = 12;

export type Tally = { piece: PieceId; left: number; right: number };
/** Every piece, counted on each side. */
export function tally(id: EqId, n: readonly number[]): Tally[] {
  const split = leftCount(id);
  const rows = new Map<PieceId, Tally>();
  speciesOf(id).forEach((s, i) => {
    for (const piece of piecesOf(s.formula)) {
      const row = rows.get(piece) ?? { piece, left: 0, right: 0 };
      row[i < split ? "left" : "right"] += n[i];
      rows.set(piece, row);
    }
  });
  return [...rows.values()];
}
const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
/** What every coefficient can be divided by. */
export const common = (n: readonly number[]) => n.reduce(gcd);
export const isBalanced = (id: EqId, n: readonly number[]) => tally(id, n).every((t) => t.left === t.right);
export const isSolved = (id: EqId, n: readonly number[]) => isBalanced(id, n) && common(n) === 1;
const solved = new Map<EqId, readonly number[]>();
/** The smallest whole numbers that balance it. */
export function solve(id: EqId): readonly number[] {
  const known = solved.get(id);
  if (known) return known;
  const count = speciesOf(id).length;
  const at = (k: number) => Array.from({ length: count }, (_, i) => 1 + (Math.floor(k / MOST ** i) % MOST));
  for (let k = 0; k < MOST ** count; k += 1)
    if (isSolved(id, at(k))) {
      solved.set(id, at(k));
      return at(k);
    }
  throw new Error(`can't balance ${id}`);
}
/** Mass of each side, in amu. */
export function masses(id: EqId, n: readonly number[]): [number, number] {
  const out: [number, number] = [0, 0];
  speciesOf(id).forEach((s, i) => (out[i < leftCount(id) ? 0 : 1] += n[i] * massOf(s.formula)));
  return out;
}

/** Which to balance first: what's in the fewest substances, with H and O last, and whatever is by itself at the very end. */
export function order(id: EqId): PieceId[] {
  const list = speciesOf(id).map((s) => piecesOf(s.formula));
  const inHow = (p: PieceId) => list.filter((l) => l.includes(p)).length;
  const alone = (p: PieceId) => (list.some((l) => l.every((x) => x === p)) ? 1 : 0);
  const late = (p: PieceId) => (p === "H" || p === "O" ? 1 : 0);
  return tally(id, ones(id))
    .map((t) => t.piece)
    .sort((a, b) => late(a) - late(b) || alone(a) - alone(b) || inHow(a) - inHow(b));
}

/** `n` null: a blank for every number. */
export function equationText(id: EqId, n: readonly number[] | null, states = false): string {
  const parts = speciesOf(id).map((s, i) => times(n ? n[i] : null, pretty(s.formula) + (states ? `(${s.state})` : "")));
  const split = leftCount(id);
  return `${parts.slice(0, split).join(" + ")} → ${parts.slice(split).join(" + ")}`;
}
/** "Check: 2 C, 4 H, 6 O on each side." */
export const checkText = (id: EqId) => `Check: ${tally(id, solve(id)).map((t) => `${t.left} ${pieceText(t.piece)}`).join(", ")} on each side.`;

/** What's wrong with a set of coefficients, said plainly. Null: nothing. */
export function mistake(id: EqId, n: readonly number[]): string | null {
  const off = order(id).map((p) => tally(id, n).find((t) => t.piece === p)!).filter((t) => t.left !== t.right);
  if (off.length) return `Your numbers give ${off.slice(0, 2).map((t) => `${some(t.left, t.piece)} on the left and ${t.right} on the right`).join(", and ")}.`;
  const by = common(n);
  return by > 1 ? `The atoms do match, but every number can still be divided by ${by}. Use the smallest whole numbers.` : null;
}
