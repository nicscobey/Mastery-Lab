// The chemistry of the molecule lab: electronegativity, molecular shapes
// (VSEPR), bond dipoles, molecular polarity and intermolecular forces, by the
// rules in the Unit 3 class notes. Pure data and functions; nothing here
// knows about the screen.

export const minus = (n: number | string) => String(n).replace("-", "−");

// ---------------------------------------------------------------- elements

/** Electronegativity (Pauling), as on the class's periodic table. `metal` matters to the ionic rule. */
export const ELEMENTS = {
  H: { name: "hydrogen", en: 2.2, metal: false },
  B: { name: "boron", en: 2.04, metal: false },
  C: { name: "carbon", en: 2.55, metal: false },
  N: { name: "nitrogen", en: 3.04, metal: false },
  O: { name: "oxygen", en: 3.44, metal: false },
  F: { name: "fluorine", en: 3.98, metal: false },
  Mg: { name: "magnesium", en: 1.31, metal: true },
  Si: { name: "silicon", en: 1.9, metal: false },
  P: { name: "phosphorus", en: 2.19, metal: false },
  S: { name: "sulfur", en: 2.58, metal: false },
  Cl: { name: "chlorine", en: 3.16, metal: false },
  K: { name: "potassium", en: 0.82, metal: true },
  Br: { name: "bromine", en: 2.96, metal: false },
} as const;
export type El = keyof typeof ELEMENTS;
export const enText = (e: El) => ELEMENTS[e].en.toFixed(2);

// ---------------------------------------------------------------- bonds

/** ΔEN, to two decimals: |EN₁ − EN₂|. */
export const deltaEN = (a: El, b: El) => Math.round(Math.abs(ELEMENTS[a].en - ELEMENTS[b].en) * 100) / 100;

export const BOND_TYPES = ["nonpolar covalent", "polar covalent", "ionic"] as const;
export type BondType = (typeof BOND_TYPES)[number];
/** The notes' rule: up to 0.4 nonpolar; up to 1.7 polar; more is ionic, unless both are nonmetals. */
export function bondType(a: El, b: El): BondType {
  const d = deltaEN(a, b);
  if (d <= 0.4) return "nonpolar covalent";
  if (d <= 1.7 || (!ELEMENTS[a].metal && !ELEMENTS[b].metal)) return "polar covalent";
  return "ionic";
}
/** The atom that pulls the shared electrons harder (null: a tie, or near enough that the bond is nonpolar). */
export const puller = (a: El, b: El): El | null => (deltaEN(a, b) <= 0.4 ? null : ELEMENTS[a].en > ELEMENTS[b].en ? a : b);

// ---------------------------------------------------------------- shapes

export const SHAPES = ["linear", "trigonal planar", "bent", "tetrahedral", "trigonal pyramidal"] as const;
export type Shape = (typeof SHAPES)[number];
/** What's around the center atom: bonded atoms, and lone pairs. */
export type Domains = { atoms: number; pairs: number };
export const MOST_DOMAINS = 4;
export const sameDomains = (a: Domains, b: Domains) => a.atoms === b.atoms && a.pairs === b.pairs;

/** The shape, and the bond angle as the notes write it. Null until there are two bonds. */
export function shapeOf({ atoms, pairs }: Domains): { shape: Shape; angle: string } | null {
  if (atoms < 2) return null;
  const n = atoms + pairs;
  if (n === 2) return { shape: "linear", angle: "180°" };
  if (n === 3) return pairs === 0 ? { shape: "trigonal planar", angle: "120°" } : { shape: "bent", angle: "<120°" };
  if (pairs === 0) return { shape: "tetrahedral", angle: "109.5°" };
  return pairs === 1 ? { shape: "trigonal pyramidal", angle: "~107°" } : { shape: "bent", angle: "~104.5°" };
}

export type Vec = readonly [number, number, number];
const rad = (d: number) => (d * Math.PI) / 180;
const norm = ([x, y, z]: Vec): Vec => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
/** `count` directions on a cone round "down", with `angle` degrees between neighbors. */
function cone(count: number, angle: number, from: number): Vec[] {
  // For directions at angle t from the axis, spaced s apart round it: cos(angle) = cos²t + sin²t·cos s.
  const s = (2 * Math.PI) / count;
  const sin2 = (1 - Math.cos(rad(angle))) / (1 - Math.cos(s));
  const sinT = Math.sqrt(sin2);
  return Array.from({ length: count }, (_, i) => {
    const a = from + i * s;
    return [Math.cos(a) * sinT, -Math.sqrt(1 - sin2), Math.sin(a) * sinT] as Vec;
  });
}
/** Two directions in the page, opening downward. */
const vee = (angle: number): Vec[] => [-1, 1].map((k) => [k * Math.sin(rad(angle / 2)), -Math.cos(rad(angle / 2)), 0] as Vec);

/** Where each domain points (unit vectors), atoms then lone pairs: as far apart as they get, with lone pairs taking more room. */
export function directions({ atoms, pairs }: Domains): { atoms: Vec[]; pairs: Vec[] } {
  const key = `${atoms},${pairs}`;
  const up: Vec = [0, 1, 0];
  switch (key) {
    case "0,0":
      return { atoms: [], pairs: [] };
    case "1,0":
      return { atoms: [[1, 0, 0]], pairs: [] };
    case "0,1":
      return { atoms: [], pairs: [up] };
    case "2,0":
      return { atoms: [[-1, 0, 0], [1, 0, 0]], pairs: [] };
    case "1,1":
      return { atoms: [[-1, 0, 0]], pairs: [[1, 0, 0]] };
    case "0,2":
      return { atoms: [], pairs: [[-1, 0, 0], [1, 0, 0]] };
    case "3,0":
      return { atoms: [up, ...vee(120)], pairs: [] };
    case "2,1":
      return { atoms: vee(118), pairs: [up] };
    case "1,2":
      return { atoms: [up], pairs: vee(120) };
    case "0,3":
      return { atoms: [], pairs: [up, ...vee(120)] };
    case "4,0":
      return { atoms: [up, ...cone(3, 109.47, Math.PI / 6 + 0.35)], pairs: [] };
    case "3,1":
      return { atoms: cone(3, 107, Math.PI / 6 + 0.35), pairs: [up] };
    case "2,2":
      return { atoms: vee(104.5), pairs: [-1, 1].map((k) => norm([0, 0.62, k * 0.8])) };
    case "1,3":
      return { atoms: [up], pairs: cone(3, 109.47, Math.PI / 6 + 0.35) };
    default:
      return { atoms: [], pairs: [up, ...cone(3, 109.47, Math.PI / 6 + 0.35)].slice(0, pairs) };
  }
}

// ---------------------------------------------------------------- molecules

export type Bond = { to: El; order: 1 | 2 | 3; /** Lone pairs on the outer atom, for its Lewis structure. */ lone: number };
export type Molecule = {
  name: string;
  formula: string;
  center: El;
  /** Lone pairs on the center atom. */
  pairs: number;
  bonds: readonly Bond[];
  /** Boiling point in °C (given for the pairs that are warmed up). */
  boils?: number;
};
const to = (el: El, n = 1, order: Bond["order"] = 1): Bond[] => {
  const lone = el === "H" ? 0 : el === "O" || el === "S" ? (order === 2 ? 2 : 3) : 3;
  return Array.from({ length: n }, () => ({ to: el, order, lone }));
};
const make = (name: string, formula: string, center: El, pairs: number, bonds: Bond[], boils?: number): Molecule => ({ name, formula, center, pairs, bonds, boils });

export const MOLECULES = {
  // From the notes.
  co2: make("carbon dioxide", "CO₂", "C", 0, to("O", 2, 2)),
  h2o: make("water", "H₂O", "O", 2, to("H", 2), 100),
  ch4: make("methane", "CH₄", "C", 0, to("H", 4), -162),
  ch3cl: make("chloromethane", "CH₃Cl", "C", 0, [...to("Cl"), ...to("H", 3)], -24),
  nh3: make("ammonia", "NH₃", "N", 1, to("H", 3)),
  so2: make("sulfur dioxide", "SO₂", "S", 1, [...to("O", 1, 2), ...to("O")]),
  ch2o: make("formaldehyde", "CH₂O", "C", 0, [...to("H", 2), ...to("O", 1, 2)]),
  bf3: make("boron trifluoride", "BF₃", "B", 0, to("F", 3)),
  hbr: make("hydrogen bromide", "HBr", "Br", 3, to("H")),
  // For the mystery questions: none are in the problem set or the test review.
  nf3: make("nitrogen trifluoride", "NF₃", "N", 1, to("F", 3)),
  pf3: make("phosphorus trifluoride", "PF₃", "P", 1, to("F", 3)),
  scl2: make("sulfur dichloride", "SCl₂", "S", 2, to("Cl", 2)),
  cf4: make("carbon tetrafluoride", "CF₄", "C", 0, to("F", 4)),
  sicl4: make("silicon tetrachloride", "SiCl₄", "Si", 0, to("Cl", 4)),
  so3: make("sulfur trioxide", "SO₃", "S", 0, [...to("O", 1, 2), ...to("O", 2)]),
  bcl3: make("boron trichloride", "BCl₃", "B", 0, to("Cl", 3)),
  ch3f: make("fluoromethane", "CH₃F", "C", 0, [...to("F"), ...to("H", 3)]),
  hf: make("hydrogen fluoride", "HF", "F", 3, to("H")),
} as const satisfies Record<string, Molecule>;
export type MoleculeId = keyof typeof MOLECULES;
export const MOLECULE_IDS = Object.keys(MOLECULES) as MoleculeId[];
export const moleculeOf = (id: MoleculeId): Molecule => MOLECULES[id];

export const domainsOf = (m: Molecule): Domains => ({ atoms: m.bonds.length, pairs: m.pairs });
/** Two atoms are always in a line, whatever their lone pairs. */
export const shapeOfMolecule = (m: Molecule): { shape: Shape; angle: string } => shapeOf(domainsOf(m)) ?? { shape: "linear", angle: "none" };

/** A bond's dipole arrow: 1 points at the outer atom, −1 at the center, 0 none (a nonpolar bond). */
export type Arrow = 0 | 1 | -1;
export function dipoleOf(m: Molecule, bond: Bond): Arrow {
  const p = puller(m.center, bond.to);
  return p === null ? 0 : p === bond.to ? 1 : -1;
}
export const dipolesOf = (m: Molecule): Arrow[] => m.bonds.map((b) => dipoleOf(m, b));
export const hasPolarBonds = (m: Molecule) => dipolesOf(m).some((a) => a !== 0);

/** Where the bonds point: a two-atom molecule lies flat. */
export const bondDirections = (m: Molecule) => (m.bonds.length === 1 ? { atoms: [[-1, 0, 0] as Vec], pairs: directions({ atoms: 1, pairs: m.pairs }).pairs.map(([x, y, z]) => [y, -x, z] as Vec) } : directions(domainsOf(m)));

/** All the bond dipoles added up: which way the molecule's δ− end is, and how strongly. */
export function netDipole(m: Molecule): Vec {
  const dir = bondDirections(m).atoms;
  const sum = [0, 0, 0];
  m.bonds.forEach((b, i) => {
    const pull = dipoleOf(m, b) * deltaEN(m.center, b.to);
    for (let k = 0; k < 3; k += 1) sum[k] += dir[i][k] * pull;
  });
  return sum as unknown as Vec;
}
/** Polar: the bond dipoles don't cancel. */
export const isPolar = (m: Molecule) => Math.hypot(...netDipole(m)) > 0.05;

/** Partial charge on each atom: the center, then the outer atoms. 0 where its bonds are nonpolar. */
export function partialCharges(m: Molecule): { center: -1 | 0 | 1; outer: (-1 | 0 | 1)[] } {
  const arrows = dipolesOf(m);
  const toward = arrows.reduce<number>((a, b) => a + b, 0);
  return { center: Math.sign(toward) as -1 | 0 | 1, outer: arrows.map((a) => (a === 0 ? 0 : (-a as -1 | 1))) };
}

// ---------------------------------------------------------------- between molecules

export const FORCES = ["London dispersion", "dipole–dipole", "hydrogen bonding"] as const;
export type Force = (typeof FORCES)[number];
const FON: readonly El[] = ["F", "O", "N"];
/** H joined to F, O or N. */
export const canHydrogenBond = (m: Molecule) => (FON.includes(m.center) && m.bonds.some((b) => b.to === "H")) || (m.center === "H" && m.bonds.some((b) => FON.includes(b.to)));
export const strongestForce = (m: Molecule): Force => (canHydrogenBond(m) ? "hydrogen bonding" : isPolar(m) ? "dipole–dipole" : "London dispersion");

/**
 * Two of the same molecule side by side. The second starts with the same end
 * facing the first (so like charges face each other) and turns a quarter at
 * a time; at two quarters, opposite ends face.
 */
export type Facing = "opposite" | "alike" | "sideways" | "none";
export const facingOf = (m: Molecule, turn: number): Facing => (!isPolar(m) ? "none" : (["alike", "sideways", "opposite", "sideways"] as const)[((turn % 4) + 4) % 4]);

/** A bond's two atoms, left to right as it's drawn: with only one bond the outer atom is on the left, so H–Br. */
export const bondEnds = (m: Molecule, to: El): readonly [El, El] => (m.bonds.length === 1 ? [to, m.center] : [m.center, to]);
