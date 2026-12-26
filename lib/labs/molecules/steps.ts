import { seededRandom } from "../core/sim/random";
import type { Line } from "../core/guide";
import {
  bondEnds,
  BOND_TYPES,
  ELEMENTS,
  FORCES,
  SHAPES,
  bondType,
  canHydrogenBond,
  deltaEN,
  dipoleOf,
  domainsOf,
  enText,
  hasPolarBonds,
  isPolar,
  moleculeOf,
  puller,
  sameDomains,
  shapeOf,
  shapeOfMolecule,
  strongestForce,
  type Arrow,
  type Domains,
  type El,
  type Molecule,
  type MoleculeId,
} from "./chem";
import { onStage, type Stage } from "./stage";

// The guided run, as data: Unit 3's notes on molecular geometry, bond
// polarity, molecular polarity and intermolecular forces. Every step shows
// or teaches before it asks, and an answer that's wrong is met with what the
// mistake was and how to get it right (docs/labs/molecule-lab.md). The
// examples are the class notes' own where they fit; what's asked alone is
// different from the problem set, so homework answers aren't given away.

export type Say = Omit<Line<unknown>, "text"> & { text: string };

/** Something to fill in on the card. */
export type Field = {
  id: string;
  label: string;
  /** What's right, as written on the card. */
  right: string;
  /** Why `given` is wrong, and how to get it right. */
  help: (given: string) => string;
  /** How to work it out, for "Show me how" (left out: `help` says it whatever was given). */
  how?: string;
} & ({ kind: "choice"; choices: readonly string[] } | { kind: "number" } | { kind: "decimal" });

/** The picture on the card beside the table. */
export type Card =
  /** A Lewis structure. */
  | { show: "lewis"; of: MoleculeId }
  /** ΔEN worked out with arrows, down to its place on the scale. */
  | { show: "worked"; bond: readonly [El, El] }
  /** The two electronegativities, and the scale to place ΔEN on. */
  | { show: "bond"; bond: readonly [El, El] }
  /** The electronegativities a molecule's arrows need. */
  | { show: "en"; of: MoleculeId }
  /** The three-step rule for the strongest force. */
  | { show: "forces" }
  /** When each pair came apart. */
  | { show: "temps" }
  /** From Lewis structure to liquid or gas, worked out with arrows. */
  | { show: "chain"; of: MoleculeId }
  | null;

export type PartId = "domains" | "pairs" | "lewis" | "bonds" | "polarity" | "forces" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "domains", name: "Electron domains" },
  { id: "pairs", name: "Lone pairs" },
  { id: "lewis", name: "From Lewis structure to shape" },
  { id: "bonds", name: "Bond polarity" },
  { id: "polarity", name: "Molecular polarity" },
  { id: "forces", name: "Intermolecular forces" },
  { id: "mystery", name: "Mystery molecules" },
];

/** What a step waits for. Done as soon as it's so. */
export type Need =
  | { to: "build"; domains: Domains }
  | { to: "swap"; right: El }
  /** The electric field, on. */
  | { to: "field" }
  /** The second molecule turned so opposite charges face. */
  | { to: "face" }
  | { to: "heat" };
/** What a step's Check button looks for. */
export type Check = { what: "domains"; domains: Domains; /** The molecule whose Lewis structure is on the card. */ of?: MoleculeId } | { what: "arrows" };

/** The displays switched off (what they'd show is the question). */
export type OffDisplay = "domains" | "shape" | "angle" | "en" | "share" | "force";

export type LabStep = {
  id: string;
  part: PartId;
  say: Say[];
  /** The tracker's task. */
  task: string;
  /** Salty's line while it's the task. */
  line: Say;
  then?: Say[];
  /** What's put in the light as the step begins. */
  load?: Stage;
  need?: Need;
  check?: Check;
  /** Done when these are answered. */
  fields?: Field[];
  /** Over the answer card. */
  ask?: string;
  card?: Card;
  off?: readonly OffDisplay[];
  /** The atoms on the bench for the right side of the bond. */
  dishes?: readonly El[];
  /** Counts toward the score: one try, then the answer is explained. */
  final?: boolean;
  /** One more of the same kind, only for a student who missed any of these steps (or asked how). */
  again?: readonly string[];
  /** A mystery's own part, to practice again. */
  tests?: PartId;
  /** Once answered, the hologram shows the arrows and turns the field on. */
  prove?: boolean;
};

const happy = (text: string): Say => ({ text, mood: "happy" });
const excited = (text: string): Say => ({ text, mood: "excited", gesture: "cheer" });
const show = (text: string, at = "viewer"): Say => ({ text, mood: "confident", gesture: "point", at });
const focused = (text: string): Say => ({ text, mood: "focused" });

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- what a mistake was

/** What's wrong with `got` as a build of `want` (null: it's right). `of`: it was read from this molecule's Lewis structure. */
export function domainsOff(want: Domains, got: Domains, of?: MoleculeId): string | null {
  if (sameDomains(want, got)) return null;
  if (of) {
    const m = moleculeOf(of);
    const { name } = ELEMENTS[m.center];
    if (got.atoms !== want.atoms) return `Count the atoms joined to ${name}: ${want.atoms}. You have ${got.atoms}.`;
    return want.pairs === 0
      ? `${cap(name)} has no lone pairs in this structure. The other atoms' lone pairs don't count, only the center atom's.`
      : `Now the lone pairs on ${name}. The structure shows ${want.pairs}, and you have ${got.pairs}. Only the center atom's count.`;
  }
  const total = want.atoms + want.pairs;
  const have = got.atoms + got.pairs;
  const shape = shapeOf(want)!.shape;
  if (have !== total) return `Count every domain, atoms and lone pairs together. This one needs ${total}, and you have ${have}.`;
  return `You have ${total} domains, which is right. A ${shape} shape has ${many(want.atoms, "atom")}, so ${want.pairs === 1 ? "one of the domains is a lone pair" : `${want.pairs} of the domains are lone pairs`}.`;
}

const bondText = (a: El, b: El) => `${a}–${b}`;
const deText = (a: El, b: El) => `|${enText(a)} − ${enText(b)}| = ${deltaEN(a, b).toFixed(2)}`;

/** What's wrong with the arrows drawn on `m` (null: they're right). One bond at a time. */
export function arrowsOff(m: Molecule, arrows: readonly Arrow[]): string | null {
  for (const [i, bond] of m.bonds.entries()) {
    const want = dipoleOf(m, bond);
    if (arrows[i] === want) continue;
    const name = bondText(...bondEnds(m, bond.to));
    const strong = puller(m.center, bond.to);
    if (strong === null) return `A ${name} bond's ΔEN is ${deText(...bondEnds(m, bond.to))}. That's 0.4 or less, so it's nonpolar and gets no arrow.`;
    const weak = strong === m.center ? bond.to : m.center;
    if (arrows[i] === 0) return `${m.bonds.filter((b) => b.to === bond.to).length > 1 ? `Every ${name} bond needs an arrow` : `The ${name} bond needs an arrow`}: its ΔEN is ${deText(...bondEnds(m, bond.to))}, so it's polar.`;
    return `A ${name} arrow is backwards. ${strong} (${enText(strong)}) is more electronegative than ${weak} (${enText(weak)}), so the arrow points toward ${strong}.`;
  }
  return null;
}

// ---------------------------------------------------------------- fields used more than once

const deltaField = (a: El, b: El): Field => ({
  id: "delta",
  label: `ΔEN of ${bondText(a, b)}`,
  kind: "decimal",
  right: deltaEN(a, b).toFixed(2),
  help: (g) =>
    `${Math.abs(Number(g) - (ELEMENTS[a].en + ELEMENTS[b].en)) < 0.02 ? "You added them. Δ means difference, so subtract. " : ""}Take the two electronegativities and subtract: ${deText(a, b)}.`,
});

function typeReason(a: El, b: El): string {
  const d = deltaEN(a, b);
  const text = d.toFixed(2);
  if (d <= 0.4) return `ΔEN is ${text}. That's 0.4 or less, so the electrons are shared almost equally: nonpolar covalent.`;
  if (d <= 1.7) return `ΔEN is ${text}. That's more than 0.4 but not more than 1.7, so the electrons are shared unequally: polar covalent.`;
  return ELEMENTS[a].metal || ELEMENTS[b].metal
    ? `ΔEN is ${text}. That's more than 1.7, and ${ELEMENTS[a].metal ? ELEMENTS[a].name : ELEMENTS[b].name} is a metal, so the electrons are transferred: ionic.`
    : `ΔEN is ${text}, more than 1.7, but ${a} and ${b} are both nonmetals. Nonmetals share, so it's still polar covalent.`;
}
const typeField = (a: El, b: El): Field => ({ id: "type", label: "Type of bond", kind: "choice", choices: BOND_TYPES, right: bondType(a, b), help: () => typeReason(a, b) });

function domainsField(m: Molecule): Field {
  const d = domainsOf(m);
  const n = d.atoms + d.pairs;
  const shared = m.bonds.reduce((sum, b) => sum + b.order, 0);
  return {
    id: "domains",
    label: `Electron domains on ${m.center}`,
    kind: "number",
    right: String(n),
    help: (g) =>
      `${shared !== m.bonds.length && Number(g) === shared + d.pairs ? "You counted a double bond as two. It's one domain, because its electrons are all in the same place. " : Number(g) > n && d.pairs === 0 ? `Lone pairs on the outer atoms don't count, only what's around ${m.center}. ` : d.pairs > 0 && Number(g) === d.atoms ? "Lone pairs on the center atom count too. " : ""}${m.center} has ${many(d.atoms, "bond")} and ${many(d.pairs, "lone pair")}: ${n} domains.`,
  };
}
function shapeReason(m: Molecule, given: string): string {
  const d = domainsOf(m);
  const { shape } = shapeOfMolecule(m);
  const plain = shapeOf({ atoms: d.atoms + d.pairs, pairs: 0 })?.shape;
  const sum = `${many(d.atoms, "bond")} and ${many(d.pairs, "lone pair")} on ${m.center}`;
  if (d.pairs > 0 && given === plain) return `That's the shape with no lone pairs. The name describes only the atoms, so with ${sum} it's ${shape}.`;
  return `With ${sum}, the shape is ${shape}.`;
}
/** From the domains to the name. */
function shapeHow(m: Molecule): string {
  const { atoms, pairs } = domainsOf(m);
  const n = atoms + pairs;
  const apart = shapeOf({ atoms: n, pairs: 0 })!;
  const spread = `${n} domains spread out to about ${apart.angle}. `;
  if (pairs === 0) return `${spread}None of them is a lone pair, so the shape is ${apart.shape}.`;
  return `${spread}${pairs === 1 ? "One of them is a lone pair" : `${cap(["", "one", "two"][pairs])} of them are lone pairs`}, and the name describes only the atoms, so the shape is ${shapeOfMolecule(m).shape}.`;
}
const shapeField = (m: Molecule): Field => ({ id: "shape", label: "Shape", kind: "choice", choices: SHAPES, right: shapeOfMolecule(m).shape, help: (g) => shapeReason(m, g), how: shapeHow(m) });

const YES = "polar";
const NO = "nonpolar";
/** Why a molecule is polar or not. */
export function polarityReason(m: Molecule): string {
  const { shape } = shapeOfMolecule(m);
  const outer = new Set(m.bonds.map((b) => b.to));
  if (!hasPolarBonds(m)) return `None of its bonds are polar, so there are no dipoles at all. The molecule is nonpolar.`;
  if (!isPolar(m)) return `Its ${m.bonds.length} bond dipoles are equal and spread evenly around a ${shape} shape, so they cancel. The molecule is nonpolar.`;
  if (outer.size > 1) return `Its bonds aren't all alike, so the dipoles can't cancel. The molecule is polar.`;
  return `Its ${shape} shape puts the bond dipoles on one side, so they don't cancel. The molecule is polar.`;
}
const polarField = (m: Molecule): Field => ({ id: "molecule", label: `The ${m.formula} molecule is`, kind: "choice", choices: [YES, NO], right: isPolar(m) ? YES : NO, help: () => polarityReason(m) });
const bondsField = (m: Molecule): Field => ({
  id: "bonds",
  label: `The ${bondText(m.center, m.bonds[0].to)} bonds are`,
  kind: "choice",
  choices: [YES, NO],
  right: hasPolarBonds(m) ? YES : NO,
  help: () => `ΔEN is ${deText(m.center, m.bonds[0].to)}. ${hasPolarBonds(m) ? "That's more than 0.4, so the bonds are polar." : "That's 0.4 or less, so the bonds are nonpolar."}`,
});

/** Why a molecule's strongest force is what it is. */
export function forceReason(m: Molecule): string {
  if (canHydrogenBond(m)) return `H is bonded to ${m.center === "H" ? m.bonds[0].to : m.center}, which is one of F, O and N. So the strongest force is hydrogen bonding.`;
  const h = m.bonds.some((b) => b.to === "H") ? `Its H is bonded to ${m.center}, not to F, O or N, so it can't hydrogen bond. ` : "";
  return isPolar(m) ? `${h}The molecule is polar, so the strongest force is dipole–dipole.` : `${h}The molecule is nonpolar, so the only force is London dispersion.`;
}
const forceField = (m: Molecule): Field => ({ id: "force", label: `Strongest force between ${m.formula} molecules`, kind: "choice", choices: FORCES, right: strongestForce(m), help: () => forceReason(m) });

// ---------------------------------------------------------------- the mystery molecules

/** Two molecules with four domains each: which has the smaller angle? */
const SQUEEZED: { small: MoleculeId; big: MoleculeId }[] = [
  { small: "nf3", big: "sicl4" },
  { small: "scl2", big: "cf4" },
  { small: "pf3", big: "cf4" },
];
const LEWIS: MoleculeId[] = ["pf3", "scl2", "nf3"];
const BONDS: (readonly [El, El])[] = [["C", "F"], ["Mg", "O"], ["H", "S"]];
const PULLS: (readonly [El, El])[] = [["Si", "Cl"], ["F", "N"], ["S", "Cl"]];
/** Polar bonds that cancel. */
const EVEN: MoleculeId[] = ["bcl3", "so3", "sicl4"];
const HOLDS: MoleculeId[] = ["ch3f", "nf3", "hf"];
/** Close in mass, so the force between them is what differs. Boiling points in °C. */
const HOTTEST = [
  { right: "H₂O₂", because: "its H atoms are bonded to O, so it can hydrogen bond", others: [["CH₃F", "is polar but can't hydrogen bond: its H atoms are bonded to C"], ["F₂", "is nonpolar, with only London dispersion"]] },
  { right: "N₂H₄", because: "its H atoms are bonded to N, so it can hydrogen bond", others: [["CH₃F", "is polar but can't hydrogen bond: its H atoms are bonded to C"], ["O₂", "is nonpolar, with only London dispersion"]] },
] as const;

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const lewis = pick(LEWIS);
  const squeezed = pick(SQUEEZED.filter((s) => s.small !== lewis));
  const [a, b] = pick(BONDS);
  const [left, right] = pick(PULLS);
  const even = pick(EVEN.filter((id) => id !== squeezed.big));
  const holds = pick(HOLDS.filter((id) => id !== lewis && id !== squeezed.small));
  const hottest = pick(HOTTEST);
  const line = focused("This one counts. Take your time, then press Check.");
  const mL = moleculeOf(lewis);
  const mE = moleculeOf(even);
  const mH = moleculeOf(holds);
  const small = moleculeOf(squeezed.small);
  const big = moleculeOf(squeezed.big);
  const strong = puller(left, right)!;
  const toward = (e: El) => `toward ${e}`;
  const three = [hottest.right, ...hottest.others.map((o) => o[0])].map((f) => ({ f, at: random() })).sort((x, y) => x.at - y.at).map((x) => x.f);
  return [
    {
      id: "mystery-shape",
      part: "mystery",
      tests: "lewis",
      say: [happy("You've got all the pieces. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("They only use what you've already done, and you can open your notebook any time.")],
      load: onStage.shape(),
      task: "Mystery 1 of 7: find the shape",
      line,
      ask: `This is ${mL.name}, ${mL.formula}.`,
      card: { show: "lewis", of: lewis },
      fields: [domainsField(mL), shapeField(mL)],
      final: true,
    },
    {
      id: "mystery-angle",
      part: "mystery",
      tests: "pairs",
      say: [],
      load: onStage.shape(),
      task: "Mystery 2 of 7: compare the angles",
      line,
      ask: `${small.formula} has ${many(small.bonds.length, "bond")} and ${many(small.pairs, "lone pair")} on its center atom. ${big.formula} has ${many(big.bonds.length, "bond")} and no lone pairs.`,
      fields: [
        {
          id: "angle",
          label: "Which has the smaller bond angle?",
          kind: "choice",
          choices: [small.formula, big.formula, "They're the same."],
          right: small.formula,
          help: () => `Both have four domains, but a lone pair repels more strongly than a bond and squeezes the atoms together. So ${small.formula}'s angle is smaller than ${big.formula}'s 109.5°.`,
        },
      ],
      final: true,
    },
    {
      id: "mystery-bond",
      part: "mystery",
      tests: "bonds",
      say: [],
      load: onStage.bond(a, b),
      task: "Mystery 3 of 7: classify the bond",
      line: focused("The displays are off. Use the numbers on the card."),
      ask: `One bond: ${bondText(a, b)}.`,
      card: { show: "bond", bond: [a, b] },
      off: ["en", "share"],
      fields: [deltaField(a, b), typeField(a, b)],
      final: true,
    },
    {
      id: "mystery-dipole",
      part: "mystery",
      tests: "bonds",
      say: [],
      load: onStage.bond(left, right),
      task: "Mystery 4 of 7: point the dipole",
      line,
      ask: `Another bond: ${bondText(left, right)}.`,
      card: { show: "bond", bond: [left, right] },
      off: ["en", "share"],
      fields: [
        { id: "negative", label: "Which atom is δ−?", kind: "choice", choices: [left, right], right: strong, help: () => `The more electronegative atom pulls the shared electrons closer, so it's δ−. ${enText(strong)} is the bigger number: ${strong}.` },
        { id: "arrow", label: "Which way does the bond dipole point?", kind: "choice", choices: [toward(left), toward(right)], right: toward(strong), help: () => `A bond dipole points from the δ+ atom toward the δ− atom: toward ${strong}.` },
      ],
      final: true,
    },
    {
      id: "mystery-polar",
      part: "mystery",
      tests: "polarity",
      say: [],
      load: onStage.molecule(even),
      task: "Mystery 5 of 7: polar or nonpolar?",
      line: focused("No field for this one. Turn the model, and picture the arrows."),
      ask: `This is ${mE.name}, ${mE.formula}.`,
      card: { show: "en", of: even },
      fields: [bondsField(mE), polarField(mE)],
      final: true,
      prove: true,
    },
    {
      id: "mystery-force",
      part: "mystery",
      tests: "forces",
      say: [],
      load: onStage.pair(holds, 2),
      task: "Mystery 6 of 7: name the force",
      line,
      ask: `Two molecules of ${mH.name}, ${mH.formula}. It's a polar molecule.`,
      off: ["force"],
      fields: [
        {
          id: "hydrogen",
          label: `Can ${mH.formula} form hydrogen bonds with itself?`,
          kind: "choice",
          choices: ["Yes", "No"],
          right: canHydrogenBond(mH) ? "Yes" : "No",
          help: () =>
            canHydrogenBond(mH) ? "H is bonded to F, which is one of F, O and N, so it can." : mH.bonds.some((x) => x.to === "H") ? `Having both H and F isn't enough. H has to be bonded to F, O or N, and here every H is bonded to ${mH.center}.` : "There's no H in it at all. A hydrogen bond needs an H that's bonded to F, O or N.",
        },
        forceField(mH),
      ],
      final: true,
    },
    {
      id: "mystery-heat",
      part: "mystery",
      tests: "forces",
      say: [],
      load: onStage.shape(),
      task: "Mystery 7 of 7: predict the highest boiling point",
      line: focused("Last one. No model this time, just the formulas."),
      ask: `These three molecules have about the same mass. In CH₃F, every H is bonded to C. In ${hottest.right}, every H is bonded to ${hottest.right === "H₂O₂" ? "O" : "N"}.`,
      fields: [
        {
          id: "hottest",
          label: "Which has the highest boiling point?",
          kind: "choice",
          choices: three,
          right: hottest.right,
          help: (g) => `${g} ${hottest.others.find((o) => o[0] === g)?.[1]}. ${hottest.right} boils at the highest temperature, because ${hottest.because}.`,
        },
        {
          id: "why",
          label: "Why?",
          kind: "choice",
          choices: ["It has the strongest bonds inside each molecule.", "It has the strongest force between its molecules.", "It has the most atoms."],
          right: "It has the strongest force between its molecules.",
          help: (g) => `${g.includes("inside") ? "Warming a liquid until it boils doesn't break the bonds inside its molecules. " : "The number of atoms isn't what decides it here. "}It pulls molecules away from each other, so what counts is the force between them.`,
        },
      ],
      final: true,
    },
  ];
}

// ---------------------------------------------------------------- the run

const mol = moleculeOf;
const arrowTask = (formula: string) => `Draw the bond dipoles on ${formula}, then check`;

/** Every step after Salty's opening. `seed` chooses the mystery molecules. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ electron domains
    {
      id: "two",
      part: "domains",
      say: [],
      load: onStage.shape(),
      need: { to: "build", domains: { atoms: 2, pairs: 0 } },
      task: "Join two atoms to the center atom",
      line: show("Drag an atom from its pad into the light, or press + below. Then one more. Watch where they settle.", "atoms"),
      then: [
        show("They went to opposite sides, 180° apart. That shape is called linear."),
        show("Here's why. Each bond is made of electrons, electrons are all negative, and negatives repel. So the bonds push each other as far apart as they can."),
        happy("A region where electrons are found around an atom is an electron domain. This atom has two."),
      ],
    },
    {
      id: "three",
      part: "domains",
      say: [],
      need: { to: "build", domains: { atoms: 3, pairs: 0 } },
      task: "Join a third atom",
      line: show("Join one more, and watch the angle change.", "atoms"),
      then: [show("Three domains push out to 120° apart, all in one flat plane. That's trigonal planar: “tri” for three, “planar” for flat.")],
    },
    {
      id: "four",
      part: "domains",
      say: [],
      need: { to: "build", domains: { atoms: 4, pairs: 0 } },
      task: "Join a fourth atom",
      line: show("Last one. Will four atoms make a flat cross?", "atoms"),
      then: [
        { text: "Not flat! A flat cross would be only 90° apart. By using all three dimensions, they get 109.5°. That's tetrahedral.", mood: "excited" },
        show("Drag the model to turn it, and you'll see all four atoms are the same distance from each other."),
        happy("This idea has a long name: the Valence Shell Electron Pair Repulsion model, or VSEPR. The 3D arrangement it predicts is the molecular geometry."),
      ],
    },
    {
      id: "domains-card",
      part: "domains",
      say: [],
      task: "Record what you found",
      line: focused("Fill in the card. The model is still there to look at."),
      ask: "Four atoms joined to the center.",
      off: ["domains", "shape", "angle"],
      fields: [
        { id: "count", label: "Electron domains", kind: "number", right: "4", help: () => "Each bonded atom is one domain here. Count them on the model: 4." },
        { id: "shape", label: "Shape", kind: "choice", choices: ["linear", "trigonal planar", "tetrahedral"], right: "tetrahedral", help: (g) => (g === "linear" ? "Linear is two domains, in a straight line. Four domains make a tetrahedral shape." : "Trigonal planar is three domains, lying flat. Four domains make a tetrahedral shape."), how: "Four domains get as far apart as they can by using all three dimensions. That shape is tetrahedral." },
        { id: "angle", label: "Bond angle", kind: "choice", choices: ["90°", "109.5°", "120°"], right: "109.5°", help: (g) => (g === "90°" ? "90° would be a flat cross. The atoms get farther apart than that by leaving the flat plane: 109.5°." : "120° is for three domains. A fourth one squeezes in, so the angle drops to 109.5°."), how: "Two domains sit at 180°, three at 120°, and four at 109.5°." },
        { id: "why", label: "Why do domains spread out?", kind: "choice", choices: ["The outer atoms are too big to touch.", "Electrons repel each other.", "Gravity pulls them down."], right: "Electrons repel each other.", help: () => "Every domain is made of electrons. They're all negative, and like charges repel, so the domains get as far apart as they can." },
      ],
    },
    // ------------------------------------------------ lone pairs
    {
      id: "pyramid",
      part: "pairs",
      say: [show("Not every domain holds an atom. A lone pair is two valence (outer) electrons that aren't shared in a bond. They still take up space around the atom.", "pairs")],
      load: onStage.shape(4, 0),
      need: { to: "build", domains: { atoms: 3, pairs: 1 } },
      task: "Swap one atom for a lone pair",
      line: show("Take away one atom with the − button, then add a lone pair. That keeps four domains.", "pairs"),
      then: [
        show("It's still four domains in nearly the same places. But the name of a shape describes only the atoms, and three atoms under a point make a trigonal pyramidal shape."),
        show("Look at the angle: about 107°, not 109.5°. A lone pair repels more strongly than a bond does, so it squeezes the atoms closer together."),
      ],
    },
    {
      id: "bent",
      part: "pairs",
      say: [],
      need: { to: "build", domains: { atoms: 2, pairs: 2 } },
      task: "Swap another atom for a lone pair",
      line: show("Do it once more: one less atom, one more lone pair.", "pairs"),
      then: [show("Two atoms and two lone pairs make a bent shape. Two lone pairs squeeze even harder, so the angle is about 104.5°.")],
    },
    {
      id: "pairs-card",
      part: "pairs",
      say: [],
      task: "Record what lone pairs do",
      line: focused("Two questions about what you just saw."),
      ask: "Two atoms and two lone pairs.",
      fields: [
        { id: "name", label: "The name “bent” describes", kind: "choice", choices: ["the atoms and the lone pairs", "only the atoms"], right: "only the atoms", help: () => "There are four domains here, but the name covers only what the atoms do. Two atoms at an angle: bent." },
        {
          id: "squeeze",
          label: "A lone pair makes the bond angle",
          kind: "choice",
          choices: ["larger", "smaller", "no different"],
          right: "smaller",
          help: () => "Compare them: 109.5° with no lone pairs, about 107° with one, about 104.5° with two. Lone pairs repel more strongly, so the angle gets smaller.",
        },
      ],
    },
    {
      id: "bent-three",
      part: "pairs",
      say: [],
      load: onStage.shape(),
      check: { what: "domains", domains: { atoms: 2, pairs: 1 } },
      task: "Build a bent shape with three electron domains",
      line: focused("There's a second way to get a bent shape. Build one with three domains in all, then press Check."),
      off: ["shape", "angle"],
      then: [show("Bent again! This one started from three domains at 120°, and the lone pair squeezed it to a bit less than 120°.")],
    },
    // ------------------------------------------------ from Lewis structures
    {
      id: "co2-shape",
      part: "lewis",
      say: [
        show("Now a real molecule: carbon dioxide. Its Lewis structure is on the card. Each line is a shared pair of electrons, which is a bond. Each pair of dots is a lone pair."),
        show("To find the shape, look only at the center atom, carbon. The lone pairs on the oxygens don't count."),
        show("Each double bond is two shared pairs, but they're in the same place. So a double bond is one electron domain, and so is a triple bond."),
      ],
      load: onStage.molecule("co2"),
      task: "Find the shape of CO₂",
      line: focused("Count carbon's domains on the Lewis structure, then name the shape."),
      ask: "Carbon dioxide, CO₂",
      card: { show: "lewis", of: "co2" },
      off: ["shape"],
      fields: [domainsField(mol("co2")), shapeField(mol("co2"))],
    },
    {
      id: "nh3-shape",
      part: "lewis",
      say: [happy("Your turn to build one. A Lewis structure is drawn flat, so it doesn't show the real shape. You have to work that out.")],
      load: onStage.shape(),
      check: { what: "domains", domains: domainsOf(mol("nh3")), of: "nh3" },
      card: { show: "lewis", of: "nh3" },
      off: ["shape", "angle"],
      task: "Build the shape of NH₃ from its Lewis structure",
      line: focused("Join what nitrogen has around it: its bonds and its lone pairs. Then press Check."),
      then: [show("Ammonia is trigonal pyramidal, about 107°. Three bonds, one lone pair.")],
    },
    {
      id: "so2-shape",
      part: "lewis",
      say: [],
      load: onStage.molecule("so2"),
      task: "Find the shape of SO₂",
      line: focused("One more, on your own. Look closely at sulfur: it has a double bond and a lone pair."),
      ask: "Sulfur dioxide, SO₂",
      card: { show: "lewis", of: "so2" },
      off: ["shape"],
      fields: [
        domainsField(mol("so2")),
        shapeField(mol("so2")),
        { id: "angle", label: "Bond angle", kind: "choice", choices: ["180°", "<120°", "~104.5°"], right: "<120°", help: (g) => (g === "180°" ? "180° is for two domains. Sulfur's lone pair is a third domain, so it starts from 120° and gets squeezed to a bit less." : "~104.5° is the bent shape with four domains. This one has three, so it starts from 120° and gets squeezed to a bit less."), how: "Three domains sit at 120°. One of them is a lone pair, which squeezes the atoms a bit closer: less than 120°." },
      ],
      then: [happy("That's molecular geometry. Shapes will matter again in a minute. First, let's look inside one bond."),
        happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    {
      id: "ch2o-again",
      part: "lewis",
      again: ["co2-shape", "nh3-shape", "so2-shape"],
      say: [happy("Here's one more like those, for extra practice.")],
      load: onStage.molecule("ch2o"),
      task: "Find the shape of CH₂O",
      line: focused("Same steps: look only at carbon, count its domains, then name the shape."),
      ask: "Formaldehyde, CH₂O",
      card: { show: "lewis", of: "ch2o" },
      off: ["shape"],
      fields: [domainsField(mol("ch2o")), shapeField(mol("ch2o"))],
    },
    // ------------------------------------------------ bond polarity
    {
      id: "swap-h",
      part: "bonds",
      say: [
        show("Two chlorine atoms, sharing a pair of electrons. The cloud shows where those electrons spend their time."),
        show("Electronegativity, or EN, is how strongly an atom attracts shared electrons. Both of these are 3.16, so they share equally. That's a nonpolar covalent bond."),
      ],
      load: onStage.bond("Cl", "Cl"),
      need: { to: "swap", right: "H" },
      dishes: ["H", "K"],
      task: "Swap the right atom for hydrogen",
      line: show("Hydrogen's EN is only 2.20. Swap it in, and watch the cloud.", "H"),
      then: [
        show("Chlorine pulls harder, so the shared electrons spend more time near it. That makes chlorine slightly negative and hydrogen slightly positive."),
        show("We write those with a small delta: δ− on chlorine, δ+ on hydrogen. They're partial charges, because the electrons are still shared, just not equally. That's a polar covalent bond."),
      ],
    },
    {
      id: "swap-k",
      part: "bonds",
      say: [],
      need: { to: "swap", right: "K" },
      dishes: ["H", "K"],
      task: "Swap the right atom for potassium",
      line: show("Now potassium, a metal. Its EN is just 0.82.", "K"),
      then: [show("That difference is so big that chlorine takes the electron completely. Now they have whole charges, Cl⁻ and K⁺, and the bond is ionic.")],
    },
    {
      id: "hcl-type",
      part: "bonds",
      say: [
        show("So the difference in EN tells you the type of bond. We call it ΔEN. Follow the arrows on the card: take the two numbers, subtract, and drop any minus sign."),
        show("Then find it on the scale. Up to 0.4 is nonpolar covalent. More than that, up to 1.7, is polar covalent. Above 1.7 is ionic."),
      ],
      load: onStage.bond("H", "Cl"),
      task: "Classify the H–Cl bond",
      line: focused("ΔEN is worked out for you this time. Where does 0.96 fall on the scale?"),
      ask: "The H–Cl bond",
      card: { show: "worked", bond: ["H", "Cl"] },
      off: ["share"],
      fields: [typeField("H", "Cl")],
    },
    {
      id: "ch-type",
      part: "bonds",
      say: [],
      load: onStage.bond("C", "H"),
      task: "Work out ΔEN for C–H, and classify it",
      line: focused("Now you do the subtraction. This bond is in a lot of molecules, so it's a good one to know."),
      ask: "The C–H bond",
      card: { show: "bond", bond: ["C", "H"] },
      off: ["share"],
      fields: [deltaField("C", "H"), typeField("C", "H")],
      then: [happy("0.35 is close to the line, but it's on the nonpolar side. We'll treat every C–H bond as nonpolar.")],
    },
    {
      id: "hf-type",
      part: "bonds",
      say: [{ text: "One catch before the next one. Two nonmetals always share, even when ΔEN is above 1.7. So a bond is only ionic if one of the atoms is a metal.", mood: "thinking", gesture: "think" }],
      load: onStage.bond("H", "F"),
      task: "Work out ΔEN for H–F, and classify it",
      line: focused("Hydrogen and fluorine are both nonmetals. Keep that in mind."),
      ask: "The H–F bond",
      card: { show: "bond", bond: ["H", "F"] },
      off: ["share"],
      fields: [deltaField("H", "F"), typeField("H", "F")],
    },
    {
      id: "mgcl-again",
      part: "bonds",
      again: ["hcl-type", "ch-type", "hf-type"],
      say: [happy("One more bond like those, for extra practice.")],
      load: onStage.bond("Mg", "Cl"),
      task: "Work out ΔEN for Mg–Cl, and classify it",
      line: focused("Subtract first. If it's above 1.7, check whether one of the atoms is a metal."),
      ask: "The Mg–Cl bond",
      card: { show: "bond", bond: ["Mg", "Cl"] },
      off: ["share"],
      fields: [deltaField("Mg", "Cl"), typeField("Mg", "Cl")],
    },
    {
      id: "hbr-arrow",
      part: "bonds",
      say: [show("Chemists draw a polar bond's pull as an arrow called a bond dipole. It starts at the δ+ atom, where its tail is crossed like a plus sign, and points toward the δ− atom.")],
      load: onStage.molecule("hbr"),
      check: { what: "arrows" },
      card: { show: "en", of: "hbr" },
      task: arrowTask("HBr"),
      line: show("Click the bond to draw an arrow. Click again to flip it, and once more to take it off."),
      then: [excited("That's it: toward bromine, the more electronegative one.")],
    },
    // ------------------------------------------------ molecular polarity
    {
      id: "co2-arrows",
      part: "polarity",
      say: [show("Back to whole molecules. In CO₂, both bonds are polar. Let's draw their dipoles and see what they add up to.")],
      load: onStage.molecule("co2"),
      check: { what: "arrows" },
      card: { show: "en", of: "co2" },
      task: arrowTask("CO₂"),
      line: focused("One arrow for each bond. Each points toward the more electronegative atom."),
      then: [show("Two equal pulls in exactly opposite directions. Neither side wins, so the dipoles cancel.")],
    },
    {
      id: "co2-field",
      part: "polarity",
      say: [show("Let's test it. These two plates make an electric field: the left one is positive, the right one negative. A molecule with a δ− end gets turned until that end faces the positive plate.")],
      need: { to: "field" },
      task: "Turn on the electric field",
      line: show("Turn on the field, and watch the molecule.", "switch"),
      then: [
        show("Nothing! Drag it to a new angle and let go. It just stays there, because neither end is more negative than the other."),
        happy("So CO₂ has polar bonds, but it's a nonpolar molecule. Those are two different things."),
      ],
    },
    {
      id: "h2o-arrows",
      part: "polarity",
      say: [],
      load: onStage.molecule("h2o"),
      check: { what: "arrows" },
      card: { show: "en", of: "h2o" },
      task: arrowTask("H₂O"),
      line: focused("Now water. Check which atom is more electronegative this time."),
      then: [show("Both arrows point up toward oxygen. Partly sideways too, but the sideways parts cancel, and the upward parts add.")],
    },
    {
      id: "h2o-field",
      part: "polarity",
      say: [],
      need: { to: "field" },
      task: "Turn on the electric field",
      line: show("What will water do? Turn on the field.", "switch"),
      then: [
        excited("It turned! Oxygen, the δ− end, faces the positive plate. Drag it away and let go: it swings right back."),
        happy("Water's bent shape keeps its dipoles from canceling, so water is a polar molecule. In a real glass the molecules keep tumbling, but they still lean this way in a field."),
      ],
    },
    {
      id: "compare-card",
      part: "polarity",
      say: [],
      task: "Explain the difference",
      line: focused("This is the big idea of the lab, so take a second with it."),
      ask: "CO₂ and H₂O both have two polar bonds.",
      fields: [
        {
          id: "why",
          label: "Why is only water polar?",
          kind: "choice",
          choices: ["Its bonds are polar, and CO₂'s aren't.", "It's a smaller molecule.", "Its bent shape keeps the dipoles from canceling."],
          right: "Its bent shape keeps the dipoles from canceling.",
          help: (g) => (g.includes("bonds") ? "You drew arrows on both molecules, so both have polar bonds. In linear CO₂ they point opposite ways and cancel. In bent H₂O they don't." : "Size doesn't decide it. In linear CO₂ the dipoles point opposite ways and cancel. In bent H₂O they don't."),
          how: "Look at the shapes. In linear CO₂ the two dipoles point opposite ways and cancel. In bent H₂O they both point toward the oxygen side, so they don't.",
        },
      ],
    },
    {
      id: "ch3cl-arrows",
      part: "polarity",
      say: [show("Here's chloromethane, a tetrahedral molecule with two kinds of bond. Only polar bonds get an arrow.")],
      load: onStage.molecule("ch3cl"),
      check: { what: "arrows" },
      card: { show: "en", of: "ch3cl" },
      task: arrowTask("CH₃Cl"),
      line: focused("Which of its bonds are polar? You've already worked out C–H."),
      then: [show("One arrow, with nothing to cancel it.")],
    },
    {
      id: "ch3cl-card",
      part: "polarity",
      say: [],
      task: "Predict: is CH₃Cl polar?",
      line: focused("Predict before we test it."),
      ask: "Chloromethane, CH₃Cl",
      fields: [polarField(mol("ch3cl"))],
    },
    {
      id: "ch3cl-field",
      part: "polarity",
      say: [],
      need: { to: "field" },
      task: "Test your prediction in the field",
      line: show("Now see if you're right. Turn on the field.", "switch"),
      then: [excited("Chlorine swings to the positive plate. It's polar, just as you said.")],
    },
    {
      id: "ch4-card",
      part: "polarity",
      say: [happy("So there are three steps. One, find the shape. Two, draw the dipoles. Three, ask if they cancel. Try them on methane.")],
      load: onStage.molecule("ch4"),
      task: "Decide if CH₄ is polar",
      line: focused("The numbers you need are on the card."),
      ask: "Methane, CH₄",
      card: { show: "en", of: "ch4" },
      fields: [bondsField(mol("ch4")), polarField(mol("ch4"))],
      prove: true,
      then: [show("The field is on, and methane doesn't turn. It has no polar bonds, so it has no δ+ or δ− end.")],
    },
    {
      id: "nh3-card",
      part: "polarity",
      say: [],
      load: onStage.molecule("nh3"),
      task: "Decide if NH₃ is polar",
      line: focused("Ammonia, the one you built. Turn the model if it helps."),
      ask: "Ammonia, NH₃",
      card: { show: "en", of: "nh3" },
      fields: [bondsField(mol("nh3")), polarField(mol("nh3"))],
      prove: true,
      then: [show("There it goes. All three arrows point up toward nitrogen, so they can't cancel.")],
    },
    {
      id: "cf4-again",
      part: "polarity",
      again: ["compare-card", "ch3cl-card", "ch4-card", "nh3-card"],
      say: [happy("One more molecule like those, for extra practice. Polar bonds first, then the whole molecule.")],
      load: onStage.molecule("cf4"),
      task: "Decide if CF₄ is polar",
      line: focused("Turn the model. Picture an arrow on each bond, and ask if they cancel."),
      ask: "Carbon tetrafluoride, CF₄",
      card: { show: "en", of: "cf4" },
      fields: [bondsField(mol("cf4")), polarField(mol("cf4"))],
      prove: true,
      then: [show("Four polar bonds, spread evenly, so they cancel. Polar bonds, nonpolar molecule, just like CO₂.")],
    },
    // ------------------------------------------------ intermolecular forces
    {
      id: "ch4-heat",
      part: "forces",
      say: [
        show("So far we've looked inside one molecule. Here are two. An attraction between molecules is called an intermolecular force, or IMF. It's much weaker than a bond."),
        show("Methane has no charged ends. But its electrons are always moving, so for an instant one side has a few more. That tugs on the electrons of the molecule next to it, and the two attract."),
        show("That's a London dispersion force. It comes and goes, so for molecules of about the same size it's the weakest kind. Every molecule has it, and nonpolar molecules have nothing else."),
      ],
      load: onStage.pair("ch4"),
      need: { to: "heat" },
      task: "Warm up the pair until it comes apart",
      line: show("How weak? They start very cold. Warm them up, and see when they let go.", "switch"),
      then: [show("They let go at −162 °C. That's methane's boiling point: where its molecules have enough energy to get away from each other.")],
    },
    {
      id: "ch3cl-face",
      part: "forces",
      say: [show("Now a polar molecule, chloromethane. Each one has a δ+ end and a δ− end. Right now two δ− ends face each other, so they push apart.")],
      load: onStage.pair("ch3cl"),
      need: { to: "face" },
      task: "Turn the right molecule until opposite charges face",
      line: show("Click the molecule on the right to turn it. Which end should face the chlorine on the left?"),
      then: [show("They pulled together! The δ+ end of one is attracted to the δ− end of the other. That's a dipole–dipole interaction.")],
    },
    {
      id: "ch3cl-heat",
      part: "forces",
      say: [],
      need: { to: "heat" },
      task: "Warm up the pair until it comes apart",
      line: show("These have London dispersion and dipole–dipole. Warm them up.", "switch"),
      then: [
        show("−24 °C. Much warmer than methane's −162 °C. The extra pull is the dipole–dipole force."),
        { text: "But not all of it. Chloromethane is also a bigger molecule, and more electrons mean stronger London dispersion. For a fair test, compare molecules of about the same mass.", mood: "thinking" },
      ],
    },
    {
      id: "h2o-face",
      part: "forces",
      say: [show("Last pair: water. Two hydrogens are facing each other, and both are δ+.")],
      load: onStage.pair("h2o"),
      need: { to: "face" },
      task: "Turn the right molecule until opposite charges face",
      line: show("Turn the right one until its oxygen faces the hydrogen on the left."),
      then: [
        show("This one has its own name: hydrogen bonding. It happens when H is bonded to F, O or N, and is attracted to an F, O or N in a molecule nearby."),
        { text: "Careful with the name. A hydrogen bond isn't the bond inside the molecule. It's the dotted line between two molecules, a very strong kind of dipole–dipole.", mood: "thinking" },
      ],
    },
    {
      id: "h2o-heat",
      part: "forces",
      say: [],
      need: { to: "heat" },
      task: "Warm up the pair until it comes apart",
      line: show("Here's the fair test. Water and methane have almost the same mass, 18 and 16. Will water let go at −162 °C too?", "switch"),
      then: [excited("100 °C! That's 262 degrees warmer than methane, with almost the same mass. That's how strong hydrogen bonding is.")],
    },
    {
      id: "order-card",
      part: "forces",
      say: [],
      task: "Put the forces in order",
      line: focused("The stronger the force, the more warming it takes to pull the molecules apart."),
      ask: "When each pair came apart",
      card: { show: "temps" },
      off: ["force"],
      fields: [
        { id: "weakest", label: "The weakest force", kind: "choice", choices: FORCES, right: "London dispersion", help: () => "Methane's pair came apart first, at −162 °C, and it had only London dispersion." },
        { id: "strongest", label: "The strongest force", kind: "choice", choices: FORCES, right: "hydrogen bonding", help: () => "Water's pair lasted until 100 °C, and it had hydrogen bonding." },
      ],
    },
    {
      id: "co2-force",
      part: "forces",
      say: [show("Here's how to find the strongest force for any molecule. Go down the list on the card, and pick the last one that fits."), show("Every molecule has London dispersion. If it's polar, it has dipole–dipole too. If H is bonded to F, O or N, it can hydrogen bond.")],
      load: onStage.pair("co2", 2),
      task: "Find the strongest force between CO₂ molecules",
      line: focused("Go down the list on the card. What did the field show about CO₂?"),
      ask: "Two CO₂ molecules",
      card: { show: "forces" },
      off: ["force"],
      fields: [forceField(mol("co2"))],
    },
    {
      id: "nh3-force",
      part: "forces",
      say: [],
      load: onStage.pair("nh3", 2),
      task: "Find the strongest force between NH₃ molecules",
      line: focused("Same list, for ammonia."),
      ask: "Two NH₃ molecules",
      card: { show: "forces" },
      off: ["force"],
      fields: [forceField(mol("nh3"))],
    },
    {
      id: "hydrogen-card",
      part: "forces",
      say: [],
      load: onStage.pair("ch3cl", 2),
      task: "Decide if CH₃Cl can hydrogen bond",
      line: focused("This one catches a lot of people. Look at what each hydrogen is bonded to."),
      ask: "CH₃Cl has three hydrogen atoms.",
      off: ["force"],
      fields: [
        {
          id: "can",
          label: "Can it form hydrogen bonds?",
          kind: "choice",
          choices: ["Yes, because it has hydrogen.", "Yes, because it's polar.", "No, because its hydrogens are bonded to carbon."],
          right: "No, because its hydrogens are bonded to carbon.",
          help: (g) => `${g.includes("polar") ? "Being polar gives it dipole–dipole, but not hydrogen bonding." : "Having hydrogen isn't enough."} H has to be bonded to F, O or N. In CH₃Cl every H is bonded to C.`,
          how: "To hydrogen bond, H has to be bonded to F, O or N. In CH₃Cl every H is bonded to C.",
        },
      ],
    },
    {
      id: "hbr-again",
      part: "forces",
      again: ["order-card", "co2-force", "nh3-force", "hydrogen-card"],
      say: [happy("One more pair, for extra practice.")],
      load: onStage.pair("hbr", 2),
      task: "Find the strongest force between HBr molecules",
      line: focused("Go down the list again. HBr is polar. What is its H bonded to?"),
      ask: "Two HBr molecules",
      card: { show: "forces" },
      off: ["force"],
      fields: [forceField(mol("hbr"))],
    },
    {
      id: "chain-card",
      part: "forces",
      say: [
        show("Now you can answer the question we started with: why is water a liquid at room temperature, when methane is a gas?"),
        show("Follow the arrows on the card for water. Its Lewis structure gives its shape. The bent shape keeps its dipoles from canceling, so it's polar. H bonded to O gives it hydrogen bonding, so it takes 100 °C to pull its molecules apart."),
      ],
      load: onStage.pair("ch4"),
      task: "Work out why methane is a gas",
      line: focused("The card shows water's steps. Go through the same steps for methane."),
      ask: "Water is done for you. Now methane, CH₄.",
      card: { show: "chain", of: "h2o" },
      off: ["force"],
      fields: [
        { ...shapeField(mol("ch4")), label: "Methane's shape (four bonds, no lone pairs)" },
        polarField(mol("ch4")),
        { ...forceField(mol("ch4")), label: "Strongest force between methane molecules" },
        {
          id: "state",
          label: "Methane boils at −162 °C. So at room temperature, 25 °C, it's a",
          kind: "choice",
          choices: ["liquid", "gas"],
          right: "gas",
          help: () => "25 °C is far warmer than −162 °C. Methane's molecules have more than enough energy to get away from each other, so it's a gas.",
        },
      ],
      then: [excited("From a drawing on paper to why there are oceans! The bonds and the shape decide polarity, and that helps decide how strongly molecules hold on to each other.")],
    },
    ...mysterySteps(seed),
  ];
}
