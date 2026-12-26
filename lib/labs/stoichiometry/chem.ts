import { variantById, NACL_MOLAR_MASS, type VariantId } from "./constants";

// The sums the stoichiometry lab teaches: a balanced equation, its mole
// ratios, and the BCA (Before, Change, After) mole table from the class
// notes. Numbers are rounded to 3 significant figures at each step, as a
// student writes them, so every number on a card follows from the one before.

export type Species = { formula: string; name: string; coef: number; made: boolean; molarMass: number };
export type Reaction = { species: Species[] };

const s = (formula: string, name: string, coef: number, made: boolean, molarMass: number): Species => ({ formula, name, coef, made, molarMass });

/** Rounded to 3 significant figures. */
export const r3 = (n: number) => Number(n.toPrecision(3));
export const r2dp = (n: number) => Math.round(n * 100) / 100;
/** Written to 3 significant figures: 0.4 → "0.400", 12.5 → "12.5". */
export const sig = (n: number) => (n === 0 ? "0" : Math.abs(n) >= 999.5 ? String(Math.round(n)) : n.toPrecision(3));

/** "N₂ + 3 H₂ → 2 NH₃" */
export function equationText(r: Reaction) {
  const side = (made: boolean) =>
    r.species
      .filter((x) => x.made === made)
      .map((x) => (x.coef === 1 ? x.formula : `${x.coef} ${x.formula}`))
      .join(" + ");
  return `${side(false)} → ${side(true)}`;
}

/** The worked example: ammonia, which most fertilizer is made from. */
export const AMMONIA: Reaction = { species: [s("N₂", "nitrogen", 1, false, 28.01), s("H₂", "hydrogen", 3, false, 2.02), s("NH₃", "ammonia", 2, true, 17.03)] };

/** The reaction on the bench. */
export function saltReaction(variant: VariantId): Reaction {
  const v = variantById(variant)!;
  return {
    species: [s(v.formula, v.name, 1, false, v.molarMass), s("HCl", "hydrochloric acid", v.acidPer, false, 36.46), s("NaCl", "sodium chloride", v.saltPer, true, NACL_MOLAR_MASS), s("H₂O", "water", 1, true, 18.02), s("CO₂", "carbon dioxide", 1, true, 44.01)],
  };
}

/** Moles of species `to` that go with `mol` of species `from`. */
export const ratioOf = (r: Reaction, from: number, to: number, mol: number) => r3((mol * r.species[to].coef) / r.species[from].coef);

/** Grams of `from` (the other reactants in excess) to grams of `to`, every step on the way. */
export type MassMass = { reaction: Reaction; from: number; to: number; grams: number; mol: number; change: number[]; toMol: number; toGrams: number };
export function massMass(reaction: Reaction, from: number, to: number, grams: number): MassMass {
  const mol = r3(grams / reaction.species[from].molarMass);
  const change = reaction.species.map((_, i) => ratioOf(reaction, from, i, mol));
  return { reaction, from, to, grams, mol, change, toMol: change[to], toGrams: r3(change[to] * reaction.species[to].molarMass) };
}

/** Two reactants, both measured: what each could make, which runs out, and what's left of the other. */
export type Limiting = { reaction: Reaction; to: number; mol: [number, number]; makes: [number, number]; limiting: 0 | 1; used: number; left: number };
export function limitingOf(reaction: Reaction, to: number, a: number, b: number): Limiting {
  const makes: [number, number] = [ratioOf(reaction, 0, to, a), ratioOf(reaction, 1, to, b)];
  const limiting = makes[0] <= makes[1] ? 0 : 1;
  const other = 1 - limiting;
  const mol: [number, number] = [a, b];
  const used = ratioOf(reaction, limiting, other, mol[limiting]);
  return { reaction, to, mol, makes, limiting, used, left: Number((mol[other] - used).toFixed(5)) };
}

export const WORKED = massMass(AMMONIA, 0, 2, 5.6);
export const WORKED_LIMIT = limitingOf(AMMONIA, 2, 0.2, 0.45);
/** What the ammonia factory really collected, of the 6.81 g predicted. */
export const WORKED_ACTUAL = 6.47;

// ---------------------------------------------------------------- on your own

export type MassProblem = { story: string; m: MassMass };
export type LimitProblem = { story: string; l: Limiting };
export type YieldProblem = { story: string; theoretical: number; actual: number; percent: number };

const PEROXIDE: Reaction = { species: [s("H₂O₂", "hydrogen peroxide", 2, false, 34.01), s("H₂O", "water", 2, true, 18.02), s("O₂", "oxygen", 1, true, 32.0)] };
const PROPANE: Reaction = { species: [s("C₃H₈", "propane", 1, false, 44.1), s("O₂", "oxygen", 5, false, 32.0), s("CO₂", "carbon dioxide", 3, true, 44.01), s("H₂O", "water", 4, true, 18.02)] };
const SILVER: Reaction = { species: [s("Ag₂O", "silver oxide", 2, false, 231.74), s("Ag", "silver", 4, true, 107.87), s("O₂", "oxygen", 1, true, 32.0)] };
const BROMIDE: Reaction = { species: [s("Al", "aluminum", 2, false, 26.98), s("Br₂", "bromine", 3, false, 159.8), s("AlBr₃", "aluminum bromide", 2, true, 266.68)] };
const SULFUR: Reaction = { species: [s("SO₂", "sulfur dioxide", 2, false, 64.07), s("O₂", "oxygen", 1, false, 32.0), s("SO₃", "sulfur trioxide", 2, true, 80.07)] };
const NITRIDE: Reaction = { species: [s("Mg", "magnesium", 3, false, 24.31), s("N₂", "nitrogen", 1, false, 28.01), s("Mg₃N₂", "magnesium nitride", 1, true, 100.95)] };

export const MASS_PROBLEMS: MassProblem[] = [
  { story: "Hydrogen peroxide on a cut fizzes because it breaks down into water and oxygen. If 6.80 g of H₂O₂ breaks down, how many grams of O₂ form?", m: massMass(PEROXIDE, 0, 2, 6.8) },
  { story: "A camp stove burns 11.0 g of propane, C₃H₈, in excess oxygen. How many grams of CO₂ form?", m: massMass(PROPANE, 0, 2, 11) },
  { story: "Heating silver oxide leaves pure silver. If 11.6 g of Ag₂O breaks down, how many grams of Ag form?", m: massMass(SILVER, 0, 1, 11.6) },
];
export const LIMIT_PROBLEMS: LimitProblem[] = [
  { story: "0.600 mol of aluminum, Al, is mixed with 0.750 mol of bromine, Br₂.", l: limitingOf(BROMIDE, 2, 0.6, 0.75) },
  { story: "0.500 mol of sulfur dioxide, SO₂, is mixed with 0.400 mol of oxygen, O₂.", l: limitingOf(SULFUR, 2, 0.5, 0.4) },
  { story: "0.900 mol of magnesium, Mg, is heated with 0.400 mol of nitrogen, N₂.", l: limitingOf(NITRIDE, 2, 0.9, 0.4) },
];
const yields = (story: string, theoretical: number, actual: number): YieldProblem => ({ story, theoretical, actual, percent: r3((actual / theoretical) * 100) });
export const YIELD_PROBLEMS: YieldProblem[] = [
  yields("A student's theoretical yield of copper is 12.5 g. After drying, the copper weighs 11.2 g.", 12.5, 11.2),
  yields("The equation predicts 8.40 g of zinc oxide. A student collects 7.56 g.", 8.4, 7.56),
  yields("The equation predicts 15.2 g of silver chloride. A student collects 13.9 g.", 15.2, 13.9),
];
