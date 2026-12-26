// The mole conversions lab's substances and its arithmetic, with the class
// notes' own atomic masses and 6.02 × 10²³. Pure, no React.

/** Avogadro's number, as the notes use it. */
export const AVOGADRO = 6.02e23;
export const AVOGADRO_TEXT = "6.02 × 10²³";

/** From the class notes' periodic table, in amu (or g/mol). */
export const ATOMIC_MASS = { H: 1.008, C: 12.011, O: 15.999, Na: 22.99, Al: 26.982, Cl: 35.453, Cu: 63.546 } as const;
export type ElementId = keyof typeof ATOMIC_MASS;
export const ELEMENT_NAMES: Record<ElementId, string> = { H: "hydrogen", C: "carbon", O: "oxygen", Na: "sodium", Al: "aluminum", Cl: "chlorine", Cu: "copper" };

export type ParticleKind = "atoms" | "molecules" | "formula units";
export type SubstanceId = "al" | "nacl" | "water" | "cu" | "nahco3" | "citric";
export type Formula = {
  name: string;
  /** Each element and its subscript, as the formula writes them. */
  parts: readonly (readonly [ElementId, number])[];
  particles: ParticleKind;
};
export type Substance = Formula & {
  id: SubstanceId;
  /** How it sits in the boat. */
  form: "pellets" | "powder" | "liquid";
  /** Grams that fill 1 mL as it's scooped (loose, not solid). */
  bulk: number;
  color: string;
};

export const SUBSTANCES: Record<SubstanceId, Substance> = {
  al: { id: "al", name: "aluminum", parts: [["Al", 1]], particles: "atoms", form: "pellets", bulk: 1.5, color: "#c3c9cf" },
  nacl: { id: "nacl", name: "sodium chloride", parts: [["Na", 1], ["Cl", 1]], particles: "formula units", form: "powder", bulk: 1.2, color: "#f7f8fa" },
  water: { id: "water", name: "water", parts: [["H", 2], ["O", 1]], particles: "molecules", form: "liquid", bulk: 1, color: "#9fd0f0" },
  cu: { id: "cu", name: "copper", parts: [["Cu", 1]], particles: "atoms", form: "pellets", bulk: 4.5, color: "#c9713a" },
  nahco3: { id: "nahco3", name: "sodium bicarbonate", parts: [["Na", 1], ["H", 1], ["C", 1], ["O", 3]], particles: "formula units", form: "powder", bulk: 1.1, color: "#f4f3ee" },
  citric: { id: "citric", name: "citric acid", parts: [["C", 6], ["H", 8], ["O", 7]], particles: "molecules", form: "powder", bulk: 0.95, color: "#fbf6e4" },
};
/** Never in a jar: a formula to practice on. */
export const CO2: Formula = { name: "carbon dioxide", parts: [["C", 1], ["O", 2]], particles: "molecules" };
/** The jars for the guided parts, and the ones for the challenge. */
export const CLASS_JARS: readonly SubstanceId[] = ["al", "nacl", "water"];
export const NEW_JARS: readonly SubstanceId[] = ["cu", "nahco3", "citric"];

const SUB = "₀₁₂₃₄₅₆₇₈₉";
const SUP = "⁰¹²³⁴⁵⁶⁷⁸⁹";
export const subscript = (n: number) => (n === 1 ? "" : [...String(n)].map((d) => SUB[Number(d)]).join(""));
export const superscript = (n: number) => (n < 0 ? "⁻" : "") + [...String(Math.abs(n))].map((d) => SUP[Number(d)]).join("");
export const formulaOf = (s: Formula) => s.parts.map(([e, n]) => e + subscript(n)).join("");

/** One element's share of the molar mass, g/mol. */
export const partMass = ([e, n]: readonly [ElementId, number]) => ATOMIC_MASS[e] * n;
/** g/mol. */
export const molarMass = (s: Formula) => Number(s.parts.reduce((sum, p) => sum + partMass(p), 0).toFixed(3));
export const mass3 = (n: number) => n.toFixed(3);

export const molesOf = (s: Substance, grams: number) => grams / molarMass(s);
export const particlesOf = (s: Substance, grams: number) => molesOf(s, grams) * AVOGADRO;

/** Three significant figures, never in scientific notation: 0.0500, 13.5, 104. */
export function three(n: number): string {
  if (n === 0) return "0";
  const whole = Math.floor(Math.log10(Math.abs(Number(n.toPrecision(3)))));
  return n.toFixed(Math.max(0, 2 - whole));
}
/** A number's coefficient and exponent, to three significant figures. */
export function parts(n: number): { c: string; e: number } {
  const [c, e] = n.toExponential(2).split("e");
  return { c, e: Number(e) };
}
/** "1.81 × 10²³" */
export const sci = (n: number) => (n === 0 ? "0" : `${parts(n).c} × 10${superscript(parts(n).e)}`);
export const capital = (t: string) => t[0].toUpperCase() + t.slice(1);
/** One of its particles: "formula unit". */
export const oneOf = (k: ParticleKind) => k.slice(0, -1);
