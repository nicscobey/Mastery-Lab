import { calculate } from "../stoichiometry/calc";
import { SUBSTANCES, TEST_IDS, type Jar, type SubId, type TestId } from "./constants";

// The chemistry of the case: what each powder does in each test, and why.

export const CO2_G_PER_MOL = 44.01;

type Substance = { formula: string; name: string; /** Only the ones that make CO₂. */ molarMass?: number; equation?: string };
export const SUB: Record<SubId, Substance> = {
  NaCl: { formula: "NaCl", name: "sodium chloride" },
  Na2CO3: { formula: "Na₂CO₃", name: "sodium carbonate", molarMass: 105.99, equation: "Na₂CO₃ + 2HCl → 2NaCl + H₂O + CO₂" },
  NaHCO3: { formula: "NaHCO₃", name: "sodium bicarbonate", molarMass: 84.01, equation: "NaHCO₃ + HCl → NaCl + H₂O + CO₂" },
  CaCO3: { formula: "CaCO₃", name: "calcium carbonate", molarMass: 100.09, equation: "CaCO₃ + 2HCl → CaCl₂ + H₂O + CO₂" },
  MgSO4: { formula: "MgSO₄", name: "magnesium sulfate" },
  sugar: { formula: "C₁₂H₂₂O₁₁", name: "sucrose (table sugar)" },
};

const GAS = "It has carbonate in it (CO₃²⁻), which reacts with acid and makes CO₂ gas.";
const GAS_BI = "It has bicarbonate in it (HCO₃⁻), which reacts with acid and makes CO₂ gas, just as carbonate does.";
const NO_GAS = "There’s no carbonate or bicarbonate in it, so the acid has nothing to make CO₂ from.";
const SODIUM = "It has sodium in it, and sodium turns a flame strong yellow.";

export type TestInfo = {
  title: string;
  does: string;
  how: string;
  /** The two things it can show. */
  yes: string;
  no: string;
  /** Which powders show the first. */
  shows: readonly SubId[];
  sawYes: string;
  sawNo: string;
  /** "It would …" */
  wouldYes: string;
  wouldNo: string;
  why: Record<SubId, string>;
};

export const TESTS: Record<TestId, TestInfo> = {
  water: {
    title: "Stir it into water",
    does: "See if it dissolves",
    how: "You’ll stir a small spoonful into a beaker of water.",
    yes: "Dissolves",
    no: "Doesn’t dissolve",
    shows: ["NaCl", "Na2CO3", "NaHCO3", "MgSO4", "sugar"],
    sawYes: "It all dissolves.",
    sawNo: "It doesn’t dissolve. The powder sinks to the bottom.",
    wouldYes: "dissolve",
    wouldNo: "stay solid",
    why: {
      NaCl: "Sodium compounds dissolve.",
      Na2CO3: "Most carbonates don’t dissolve, but sodium compounds always do.",
      NaHCO3: "Sodium compounds dissolve.",
      CaCO3: "Carbonates don’t dissolve unless they’re with sodium, potassium or ammonium. Calcium isn’t one of those.",
      MgSO4: "Sulfates dissolve, apart from a few such as barium and calcium sulfate.",
      sugar: "Sugar molecules are polar, so water attracts them. Sugar dissolves.",
    },
  },
  conduct: {
    title: "Test if it conducts",
    does: "See if a bulb lights",
    how: "You’ll stir some into water, filter out anything solid, and put two wires in the clear liquid.",
    yes: "Bulb lights",
    no: "Stays dark",
    shows: ["NaCl", "Na2CO3", "NaHCO3", "MgSO4"],
    sawYes: "The bulb lights up.",
    sawNo: "The bulb stays dark.",
    wouldYes: "light the bulb",
    wouldNo: "leave the bulb dark",
    why: {
      NaCl: "It’s ionic. It breaks into Na⁺ and Cl⁻ ions in water, and moving ions carry the current.",
      Na2CO3: "It’s ionic. It breaks into Na⁺ and CO₃²⁻ ions in water, and moving ions carry the current.",
      NaHCO3: "It’s ionic. It breaks into Na⁺ and HCO₃⁻ ions in water, and moving ions carry the current.",
      CaCO3: "It’s ionic, but almost none of it dissolves, so there are hardly any ions in the water.",
      MgSO4: "It’s ionic. It breaks into Mg²⁺ and SO₄²⁻ ions in water, and moving ions carry the current.",
      sugar: "It dissolves as whole molecules, not ions, so nothing carries the current.",
    },
  },
  acid: {
    title: "Add hydrochloric acid",
    does: "Watch for gas",
    how: "You’ll drip hydrochloric acid, HCl, onto a small spoonful.",
    yes: "Bubbles",
    no: "No bubbles",
    shows: ["Na2CO3", "NaHCO3", "CaCO3"],
    sawYes: "It bubbles.",
    sawNo: "No bubbles.",
    wouldYes: "bubble",
    wouldNo: "make no bubbles",
    why: { NaCl: NO_GAS, Na2CO3: GAS, NaHCO3: GAS_BI, CaCO3: GAS, MgSO4: NO_GAS, sugar: NO_GAS },
  },
  mix: {
    title: "Mix with sodium carbonate",
    does: "Watch for a new solid",
    how: "You’ll stir some into water, filter out anything solid, and pour in sodium carbonate solution, Na₂CO₃.",
    yes: "Solid forms",
    no: "Stays clear",
    shows: ["MgSO4"],
    sawYes: "A white solid forms.",
    sawNo: "It stays clear.",
    wouldYes: "form a solid",
    wouldNo: "stay clear",
    why: {
      NaCl: "Its only positive ion is sodium, and sodium compounds dissolve. Nothing can form a solid.",
      Na2CO3: "This only adds more of the same ions. Sodium compounds dissolve, so no solid forms.",
      NaHCO3: "Its only positive ion is sodium, and sodium compounds dissolve. Nothing can form a solid.",
      CaCO3: "Almost none of it dissolves, so hardly any Ca²⁺ gets through the filter to react.",
      MgSO4: "Mg²⁺ and CO₃²⁻ join to make MgCO₃, and that carbonate doesn’t dissolve.",
      sugar: "Sugar has no ions, so nothing pairs up with the carbonate.",
    },
  },
  flame: {
    title: "Hold it in a flame",
    does: "Look at the color",
    how: "You’ll dip a clean wire in its solution and hold the wire in a blue flame.",
    yes: "Strong yellow",
    no: "No strong yellow",
    shows: ["NaCl", "Na2CO3", "NaHCO3"],
    sawYes: "The flame turns strong yellow.",
    sawNo: "The flame doesn’t turn strong yellow.",
    wouldYes: "turn the flame strong yellow",
    wouldNo: "not turn the flame strong yellow",
    why: {
      NaCl: SODIUM,
      Na2CO3: SODIUM,
      NaHCO3: SODIUM,
      CaCO3: "There’s no sodium in it, and hardly any dissolves onto the wire.",
      MgSO4: "There’s no sodium in it, and magnesium doesn’t color a flame.",
      sugar: "There’s no sodium in it, or any other metal.",
    },
  },
  weigh: {
    title: "Weigh the gas",
    does: "Add acid on a balance",
    how: "",
    yes: "Gives off CO₂",
    no: "No CO₂",
    shows: ["Na2CO3", "NaHCO3", "CaCO3"],
    sawYes: "",
    sawNo: "",
    wouldYes: "",
    wouldNo: "",
    why: { NaCl: NO_GAS, Na2CO3: GAS, NaHCO3: GAS_BI, CaCO3: GAS, MgSO4: NO_GAS, sugar: NO_GAS },
  },
};

/** Grams of CO₂ that `powderG` of a substance makes in plenty of acid. */
export const gasOf = (s: SubId, powderG: number) => {
  const m = SUB[s].molarMass;
  return m ? (powderG / m) * CO2_G_PER_MOL : 0;
};
/** What the balance loses: a little CO₂ stays dissolved in the liquid, so slightly less than calculated. */
export const lostOf = (s: SubId, powderG: number) => Math.round(gasOf(s, powderG) * 0.985 * 100) / 100;
export const shows = (t: TestId, s: SubId) => TESTS[t].shows.includes(s);
/** Would substance `s` give what the jar gave? */
export const fits = (t: TestId, s: SubId, jar: SubId) => (t === "weigh" ? gasOf(s, 2) === gasOf(jar, 2) : shows(t, s) === shows(t, jar));
export const g3 = (x: number) => x.toPrecision(3);

/** "Na₂CO₃, NaHCO₃ and CaCO₃". */
export const listed = (items: readonly string[], word = "and") => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} ${word} ${items[items.length - 1]}`);

/** What the student saw in test `t`. */
export const saw = (t: TestId, j: Jar) =>
  t === "weigh" ? (SUB[j.jar].molarMass ? `${lostOf(j.jar, j.powderG).toFixed(2)} g of CO₂ escaped.` : "Nothing escaped: 0.00 g.") : shows(t, j.jar) ? TESTS[t].sawYes : TESTS[t].sawNo;
/** What substance `s` would do in test `t`: "It would …". */
export const would = (t: TestId, s: SubId, powderG: number) =>
  t === "weigh" ? (SUB[s].molarMass ? `lose about ${g3(gasOf(s, powderG))} g` : "lose nothing") : shows(t, s) ? TESTS[t].wouldYes : TESTS[t].wouldNo;

/** A typed mass: a number or a whole calculation (2.00 ÷ 105.99 × 44.01), with or without its unit. NaN if it can't be read. */
export const typedGrams = (text: string) => calculate(text.replace(/\s*(g|grams?)\s*(co2|co₂)?\s*$/i, "")) ?? NaN;

const CLOSE = 0.012;
export const isRightGas = (s: SubId, powderG: number, v: number) => Math.abs(v - gasOf(s, powderG)) <= gasOf(s, powderG) * CLOSE;
/** What went wrong with a CO₂ mass, in words the student can act on. */
export function gasMistake(s: SubId, powderG: number, v: number): string {
  const { formula, molarMass = 1 } = SUB[s];
  const near = (a: number) => Math.abs(v - a) <= Math.abs(a) * CLOSE;
  const moles = powderG / molarMass;
  if (Number.isNaN(v)) return "Type a number, or a calculation such as 3 ÷ 50 × 20.";
  if (near(moles)) return `${g3(moles)} is the moles of ${formula}. One more step: that’s also the moles of CO₂, so multiply by 44.01 g/mol to get grams.`;
  if (near(powderG)) return `${powderG.toFixed(2)} g is the mass of the powder. Only part of it leaves as CO₂.`;
  if (near(moles * 2 * CO2_G_PER_MOL)) return `That’s twice as much. The 2 in the equation belongs to HCl. One mole of ${formula} makes one mole of CO₂.`;
  if (near((powderG * molarMass) / CO2_G_PER_MOL) || near(powderG * molarMass) || near(powderG * molarMass * CO2_G_PER_MOL))
    return `To change grams of ${formula} into moles, divide by its molar mass, ${molarMass} g/mol. Don’t multiply.`;
  if (near(moles / CO2_G_PER_MOL)) return "The last step is upside down. To change moles of CO₂ into grams, multiply by 44.01 g/mol.";
  const other = SUBSTANCES.find((k) => k !== s && SUB[k].molarMass && near(gasOf(k, powderG)));
  if (other) return `That’s the answer for ${SUB[other].formula}. ${formula} has a different molar mass, ${molarMass} g/mol.`;
  return `Change ${powderG.toFixed(2)} g of ${formula} into moles (divide by ${molarMass}), then use the equation to get moles of CO₂, then multiply by 44.01 to get grams.`;
}

/** The fewest tests that could have settled this jar. */
export function fewestTests(jar: SubId): number {
  let best: number = TEST_IDS.length;
  for (let bits = 1; bits < 1 << TEST_IDS.length; bits++) {
    const used = TEST_IDS.filter((_, i) => bits & (1 << i));
    if (used.length < best && SUBSTANCES.every((s) => s === jar || used.some((t) => !fits(t, s, jar)))) best = used.length;
  }
  return best;
}
