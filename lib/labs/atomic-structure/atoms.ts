// What an atom is, for the atomic structure lab: the first 20 elements, and
// everything the lab works out from three counts. Pure, no React.

/** Protons, neutrons and electrons: all the lab needs to know about an atom. */
export type Counts = { p: number; n: number; e: number };
export type Particle = keyof Counts;

export const PARTICLES: readonly Particle[] = ["p", "n", "e"];
export const NAMES: Record<Particle, { one: string; many: string }> = {
  p: { one: "proton", many: "protons" },
  n: { one: "neutron", many: "neutrons" },
  e: { one: "electron", many: "electrons" },
};

/** The most the builder holds. Calcium-44 is its biggest atom. */
export const MOST: Counts = { p: 20, n: 24, e: 20 };

/** Elements by atomic number (index 0 is none). */
export const ELEMENTS: readonly { symbol: string; name: string }[] = [
  { symbol: "", name: "" },
  { symbol: "H", name: "Hydrogen" },
  { symbol: "He", name: "Helium" },
  { symbol: "Li", name: "Lithium" },
  { symbol: "Be", name: "Beryllium" },
  { symbol: "B", name: "Boron" },
  { symbol: "C", name: "Carbon" },
  { symbol: "N", name: "Nitrogen" },
  { symbol: "O", name: "Oxygen" },
  { symbol: "F", name: "Fluorine" },
  { symbol: "Ne", name: "Neon" },
  { symbol: "Na", name: "Sodium" },
  { symbol: "Mg", name: "Magnesium" },
  { symbol: "Al", name: "Aluminum" },
  { symbol: "Si", name: "Silicon" },
  { symbol: "P", name: "Phosphorus" },
  { symbol: "S", name: "Sulfur" },
  { symbol: "Cl", name: "Chlorine" },
  { symbol: "Ar", name: "Argon" },
  { symbol: "K", name: "Potassium" },
  { symbol: "Ca", name: "Calcium" },
];

/** Each one's atomic mass as the periodic table prints it (index 0 is none). */
export const TABLE_MASS = ["", "1.008", "4.003", "6.94", "9.012", "10.81", "12.01", "14.01", "16.00", "19.00", "20.18", "22.99", "24.31", "26.98", "28.09", "30.97", "32.06", "35.45", "39.95", "39.10", "40.08"] as const;
/** Its row and column on the periodic table (18 columns). */
export const placeOf = (p: number): { row: number; col: number } =>
  p === 1 ? { row: 1, col: 1 } : p === 2 ? { row: 1, col: 18 } : p <= 10 ? { row: 2, col: p <= 4 ? p - 2 : p + 8 } : p <= 18 ? { row: 3, col: p <= 12 ? p - 10 : p } : { row: 4, col: p - 18 };

export const massNumber = (c: Counts) => c.p + c.n;
export const chargeOf = (c: Counts) => c.p - c.e;
export const same = (a: Counts, b: Counts) => a.p === b.p && a.n === b.n && a.e === b.e;

/** How many electrons each shell holds, as class teaches it (2-8-8), then the two that start a fourth. */
export const SHELL_ROOM = [2, 8, 8, 2] as const;

/** Electrons in each shell that has any, from the nucleus out. */
export function shells(electrons: number): number[] {
  const out: number[] = [];
  let left = electrons;
  for (const room of SHELL_ROOM) {
    if (left <= 0) break;
    out.push(Math.min(room, left));
    left -= room;
  }
  return out;
}
/** Electrons in the outermost shell that has any. */
export const valence = (electrons: number) => shells(electrons).at(-1) ?? 0;

/** A charge as chemists write it at the top right: "+", "−", "2+", "3−"; nothing for a neutral atom. */
export function chargeMark(q: number): string {
  if (q === 0) return "";
  const size = Math.abs(q);
  return `${size === 1 ? "" : size}${q > 0 ? "+" : "−"}`;
}
/** A charge as a number: "+2", "0", "−1". */
export const signed = (q: number) => (q > 0 ? `+${q}` : q < 0 ? `−${-q}` : "0");

const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "−": "⁻" };
export const superscript = (s: string | number) => [...String(s)].map((c) => SUP[c] ?? c).join("");
/** An ion's symbol in a line of text: "Mg²⁺". */
export const ionText = (c: Counts) => `${ELEMENTS[c.p].symbol}${superscript(chargeMark(chargeOf(c)))}`;
/** Element, mass number and charge in a line of text: "³⁴S²⁻". */
export const isotopeText = (c: Counts) => `${superscript(massNumber(c))}${ionText(c)}`;
/** The same, for a screen reader. */
export const spoken = (c: Counts) =>
  `${ELEMENTS[c.p].name}, mass number ${massNumber(c)}, atomic number ${c.p}, ${chargeOf(c) === 0 ? "no charge" : `charge ${chargeOf(c) > 0 ? "plus" : "minus"} ${Math.abs(chargeOf(c))}`}`;
