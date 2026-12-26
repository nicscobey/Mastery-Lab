import type { Briefing } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { focused, happy, excited, show, thinking, type Field, type Say, type Step } from "../guided/engine";
import { completeText, compound, dissolvedProduct, ionOf, ionText, ionsBefore, ionsOf, ionsText, isSlight, isSoluble, mix, net, netText, solidColor, solubleReason, solutionOf, spectators, times, type Compound, type IonId, type Mix, type SolutionId } from "./chem";
import { onStage, type Need, type Stage } from "./stage";

// The guided run, as data: Unit 6's notes on ionic equations, with the
// class's solubility chart. Every step shows or teaches before it asks, and
// a wrong answer is met with what the mistake was
// (docs/labs/ionic-equations-lab.md). The mystery questions use reactions
// that aren't in the notes or the problem set, so answers aren't given away.

/** The picture on the card beside the hologram. */
export type Card =
  /** A formula splitting into its ions. `ask`: the numbers are the question. */
  | { show: "split"; of: SolutionId; ask?: boolean }
  /** Two compounds trading partners. `ask`: the products are the question. */
  | { show: "swap"; pair: readonly [SolutionId, SolutionId]; ask?: boolean }
  /** The class's solubility chart. */
  | { show: "rules" }
  /** What's been mixed so far. */
  | { show: "table" }
  /** The three equations, one under another. `upTo`: how far they go. `cross`: the spectators are crossed out. `blank`: these numbers are the question. */
  | { show: "equations"; pair: readonly [SolutionId, SolutionId]; upTo: "molecular" | "complete" | "net"; cross?: boolean; blank?: "coefficients" | "ions" }
  | null;

export type PartId = "split" | "mix" | "predict" | "plate" | "spectators" | "equations" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "split", name: "Dissolving" },
  { id: "mix", name: "Mixing two solutions" },
  { id: "predict", name: "Predicting a precipitate" },
  { id: "plate", name: "The spot plate" },
  { id: "spectators", name: "Spectator ions" },
  { id: "equations", name: "Net ionic equations" },
  { id: "mystery", name: "Mystery questions" },
];
export type LabStep = Step<Stage, Need, Card, PartId>;
type Pair = readonly [SolutionId, SolutionId];

export const TITLE = "Ionic equations";
export const BRIEFING: Briefing = {
  goal: { text: "Mix solutions, zoom in until you can see the ions, and write the equation for what really happens." },
  why: [{ text: "Two clear liquids can turn cloudy in a second. In a real lab you only see the cloud. Here you can also see which ions make it, and which ones just float by." }],
  ideas: [
    { term: "Ion", text: "an atom, or a group of atoms, with a charge." },
    { term: "Aqueous (aq)", text: "dissolved in water." },
    { term: "Precipitate", text: "a solid that forms when two solutions are mixed." },
    { term: "Spectator ion", text: "an ion that's there but doesn't take part in the reaction." },
  ],
  plan: [{ text: "Dissolve some crystals, mix solutions on a spot plate, predict which ones make a solid, write net ionic equations, then answer seven mystery questions." }],
};
export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to mix solutions and find out what their ions do.", mood: "happy", gesture: "wave" },
  { text: "Ions are far too small to see, so this hologram table shows whatever you put on it magnified. The displays over it say what you're looking at. Drag the table to turn it!", mood: "confident", gesture: "point", at: "viewer" },
];

const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// ---------------------------------------------------------------- fields used more than once

/** How many of one ion a formula unit makes. */
function countField(c: Compound, which: "cation" | "anion"): Field {
  const id = c[which];
  const n = which === "cation" ? c.cations : c.anions;
  const ion = ionOf(id);
  const reason = ion.poly
    ? n > 1
      ? `The ${n} is outside the parentheses, so there are ${n} whole ${ion.formula} groups: ${times(n, ionText(id))}.`
      : `${ion.formula} is one polyatomic ion, and it stays together. There's 1.`
    : n > 1
      ? `The subscript after ${ion.formula} is ${n}, so there are ${n} separate ions: ${times(n, ionText(id))}.`
      : `${ion.formula} has no subscript, which means 1.`;
  return { id: which, label: `How many ${ionText(id)} ions?`, kind: "number", right: String(n), help: () => reason };
}
function productsField(m: Mix, order: number): Field {
  const bare = (id: IonId) => ionOf(id).formula;
  const { a, b, products } = m;
  const right = products.map((p) => p.formula).join(" and ");
  // The usual mistakes: charges not balanced, like charges paired, nothing traded.
  const uncrossed = `${bare(a.cation)}${bare(b.anion)} and ${bare(b.cation)}${bare(a.anion)}`;
  const alike = `${bare(a.cation)}${bare(b.cation)} and ${bare(a.anion)}${bare(b.anion)}`;
  const glued = `${bare(a.cation)}${bare(a.anion)}${bare(b.cation)}${bare(b.anion)} only`;
  const choices = [alike, right, uncrossed === right ? glued : uncrossed];
  for (let i = 0; i < order; i += 1) choices.push(choices.shift()!);
  const charges = products.map((p) => `${p.formula} is made of ${ionsText(ionsOf(p), false)}`).join(", and ");
  const crossed = `Swap partners, then make each compound neutral: ${charges}.`;
  return {
    id: "products",
    label: "What two products could form?",
    kind: "choice",
    choices,
    right,
    help: (g) =>
      `${g === alike ? "Two positive ions repel each other, and so do two negative ones. A positive ion needs a negative partner. " : g === glued ? "They don't all join into one compound. They trade partners, so there are two products. " : g === uncrossed && uncrossed !== right ? "Those are the right partners, but check the charges. A compound has to be neutral. " : ""}${crossed}`,
    how: `Each positive ion pairs with the other solution's negative ion. ${crossed}`,
  };
}
const YES = "soluble (aq)";
const NO = "insoluble (s)";
const solubleField = (c: Compound, id: string): Field => ({ id, label: `${c.formula} is`, kind: "choice", choices: [YES, NO], right: isSoluble(c) ? YES : NO, help: () => solubleReason(c) });
const NONE = "No Rxn";
/** What the mix makes: one of its products, or nothing. */
function solidField(m: Mix): Field {
  const why = m.products.map(solubleReason).join(" ");
  const right = m.solid?.formula ?? NONE;
  return {
    id: "solid",
    label: "What precipitate forms?",
    kind: "choice",
    choices: [m.products[0].formula, m.products[1].formula, NONE],
    right,
    help: () => `${why} ${m.solid ? `So the precipitate is ${m.solid.formula}.` : "Both stay dissolved, so there's no reaction. We write “No Rxn.”"}`,
  };
}
/** Tap every spectator. */
function spectatorField(m: Mix): Field {
  const choices = ionsBefore(m).map((i) => ionText(i.id));
  const watch = spectators(m).map(ionText);
  const s = m.solid!;
  const act = [ionText(s.cation), ionText(s.anion)];
  return {
    id: "spectators",
    label: "Tap every spectator ion",
    kind: "many",
    choices,
    right: choices.filter((c) => watch.includes(c)).join("|"),
    help: (g) => {
      const got = g.split("|").filter(Boolean);
      const wrong = got.filter((c) => act.includes(c));
      const left = watch.filter((c) => !got.includes(c));
      if (wrong.length) return `${list(wrong)} ${wrong.length > 1 ? "aren't spectators. They" : "isn't a spectator. It"} became part of the solid, ${s.formula}. The spectators are the ions that stay dissolved: ${list(watch)}.`;
      if (left.length && got.length) return `${list(got)} ${got.length > 1 ? "are" : "is"} right, but there's another: ${list(left)}. Both are (aq) before and after.`;
      return `The solid is ${s.formula}, so ${list(act)} react. The other two, ${list(watch)}, are (aq) on both sides.`;
    },
    how: `The solid is ${s.formula}, so ${list(act)} take part. The other two, ${list(watch)}, are (aq) before and after. They're the spectators.`,
  };
}
/** Balancing the molecular equation: the numbers that aren't 1. */
function coefficientField(m: Mix, at: 0 | 1 | 2 | 3): Field {
  const all = [m.a, m.b, ...m.products];
  const c = all[at];
  const n = m.n[at];
  const [solid, other] = [m.solid!, dissolvedProduct(m)];
  const react = at < 2;
  const from = react ? ([solid.cation, solid.anion].find((i) => i === c.cation || i === c.anion) as IonId) : ([other.cation, other.anion].find((i) => ionsBefore(m).find((b) => b.id === i)!.n === n * (i === c.cation ? c.cations : c.anions)) as IonId);
  const need = react ? m.n[2 + m.products.indexOf(solid)] * (from === solid.cation ? solid.cations : solid.anions) : ionsBefore(m).find((i) => i.id === from)!.n;
  const each = from === c.cation ? c.cations : c.anions;
  const reason = react
    ? `${solid.formula} needs ${need} ${ionOf(from).formula}, and each ${c.formula} brings ${each}. So you need ${n} ${c.formula}.`
    : `There ${need === 1 ? "is" : "are"} ${need} ${ionOf(from).formula} on the left, and each ${c.formula} holds ${each}. So it's ${n} ${c.formula}.`;
  return { id: `n${at}`, label: `Coefficient of ${c.formula}`, kind: "number", right: String(n), help: () => reason };
}
/** How many of an ion there are in the complete ionic equation. */
function totalField(m: Mix, id: IonId): Field {
  const from = m.a.cation === id || m.a.anion === id ? 0 : 1;
  const c = [m.a, m.b][from];
  const k = m.n[from];
  const each = id === c.cation ? c.cations : c.anions;
  return {
    id: `ions-${id}`,
    label: `Number of ${ionText(id)}`,
    kind: "number",
    right: String(k * each),
    help: (g) => `${Number(g) === each && k > 1 ? `That's the number in one ${c.formula}, but there are ${k}. ` : ""}${times(k, c.formula)} has ${k} × ${each} = ${k * each} ${ionText(id)}.`,
    how: `Multiply the coefficient by the subscript: ${k} ${c.formula}, with ${each} ${ionOf(id).formula} in each, makes ${k * each} ${ionText(id)}.`,
  };
}
/** The net ionic equation's numbers. */
function netFields(m: Mix): Field[] {
  const n = net(m)!;
  const field = (which: "cation" | "anion"): Field => ({
    id: which,
    label: `Number of ${ionText(n[which].id)}`,
    kind: "number",
    right: String(n[which].n),
    help: () => `One ${n.solid.formula} is made of ${n[which].n} ${ionOf(n[which].id).formula}${which === "cation" ? "" : ` for every ${n.cation.n} ${ionOf(n.cation.id).formula}`}, so it takes ${n[which].n} ${ionText(n[which].id)}.`,
  });
  const plus = n.cation.n * ionOf(n.cation.id).charge;
  const sum = `${n.cation.n} × (${ionOf(n.cation.id).charge}+) = ${plus}+, and ${n.anion.n} × (${-ionOf(n.anion.id).charge}−) = ${plus}−`;
  return [
    field("cation"),
    field("anion"),
    {
      id: "charge",
      label: "Total charge on the left side",
      kind: "choice",
      choices: [`${plus}+`, "0", `${plus}−`],
      right: "0",
      help: () => `Add the ions' charges: ${sum}. They add up to 0. The solid on the right has no charge, so the two sides match.`,
    },
  ];
}
/** Pick the net ionic equation out of the usual mistakes. */
function netField(m: Mix, order: number): Field {
  const n = net(m)!;
  const right = netText(m);
  const full = completeText(m);
  const s = n.solid;
  const swapped = dissolvedProduct(m);
  // The dissolved product's ions: the pair that didn't react.
  const others = `${ionsText(ionsOf(swapped))} → ${swapped.formula}(s)`;
  const loose = n.cation.n * n.anion.n > 1 ? `${ionText(s.cation)}(aq) + ${ionText(s.anion)}(aq) → ${s.formula}(s)` : `${ionOf(s.cation).formula}(s) + ${ionOf(s.anion).formula}(s) → ${s.formula}(s)`;
  const choices = [others, loose, right];
  for (let i = 0; i < order; i += 1) choices.push(choices.shift()!);
  return {
    id: "net",
    label: "Which is the net ionic equation?",
    kind: "choice",
    choices,
    right,
    help: (g) =>
      g === others
        ? `${list(ionsOf(swapped).map((i) => ionText(i.id)))} are the spectators. ${swapped.formula} is soluble, so it never forms a solid. Cross them out and keep what's left: ${right}.`
        : g === loose && n.cation.n * n.anion.n > 1
          ? `That's the right pair of ions, but it isn't balanced. ${s.formula} needs ${ionsText([n.cation, n.anion], false)}: ${right}.`
          : g === loose
            ? `Before mixing, they were dissolved ions, not solids: they need their charges and (aq). The answer is ${right}.`
            : `Start from ${full}. Cross out what's the same on both sides, and what's left is ${right}.`,
    how: `Cross out what's the same on both sides of the complete ionic equation. What's left is ${right}.`,
  };
}

// ---------------------------------------------------------------- the mystery questions

const SPLITS: SolutionId[] = ["AlNO33", "NH42SO4", "K3PO4"];
/** Each makes a solid, and none is in the notes, the problem set or the class lab. */
const SOLIDS: Pair[] = [["ZnCl2", "KOH"], ["PbNO32", "Na2SO4"], ["K2CO3", "BaNO32"], ["CuNO32", "KOH"]];
const NOTHING: Pair[] = [["NH4Cl", "Na2SO4"], ["MgCl2", "CuNO32"], ["NH4Cl", "CuSO4"]];
/** Two or three ions to one, or two to three. */
const NUMBERS: Pair[] = [["MgCl2", "K3PO4"], ["CaNO32", "Na3PO4"]];
const SILVER: Pair[] = [["KBr", "AgNO3"], ["K2CO3", "AgNO3"]];

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const split = pick(SPLITS);
  const products = pick(SOLIDS);
  const solid = pick(SOLIDS.filter((p) => p !== products));
  const nothing = pick(NOTHING);
  const silver = pick(SILVER);
  const numbers = pick(NUMBERS);
  const netPair = pick(SOLIDS.filter((p) => p !== products && p !== solid));
  const line = focused("This one counts. Take your time, then press Check.");
  const both = (p: Pair) => `${solutionOf(p[0]).formula}(aq) and ${solutionOf(p[1]).formula}(aq)`;
  const m = (p: Pair) => mix(p[0], p[1]);
  const none = m(nothing);
  return [
    {
      id: "mystery-split",
      part: "mystery",
      tests: "split",
      say: [happy("You've got all the pieces. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("They only use what you've already done, and you can open your notebook any time. The solubility chart is in there too.")],
      load: onStage.crystal(split),
      task: "Mystery 1 of 7: split it into ions",
      line,
      ask: `One formula unit of ${solutionOf(split).formula}, ${solutionOf(split).name}, dissolves in water.`,
      fields: [countField(solutionOf(split), "cation"), countField(solutionOf(split), "anion")],
      final: true,
      prove: onStage.crystal(split, true),
    },
    {
      id: "mystery-products",
      part: "mystery",
      tests: "predict",
      say: [],
      load: onStage.well(),
      task: "Mystery 2 of 7: swap partners",
      line,
      ask: `You mix ${both(products)}.`,
      fields: [productsField(m(products), Math.floor(random() * 3))],
      final: true,
    },
    {
      id: "mystery-solid",
      part: "mystery",
      tests: "predict",
      say: [],
      load: onStage.well(),
      task: "Mystery 3 of 7: find the precipitate",
      line: focused("The chart is on the card. Check both products."),
      ask: `You mix ${both(solid)}.`,
      card: { show: "rules" },
      fields: [solidField(m(solid))],
      final: true,
      prove: onStage.well(...solid),
    },
    {
      id: "mystery-none",
      part: "mystery",
      tests: "plate",
      say: [],
      load: onStage.well(...nothing),
      task: "Mystery 4 of 7: explain what you see",
      line: focused("Look at the hologram. These two are already mixed."),
      ask: `${both(nothing)} are mixed, and nothing seems to happen.`,
      fields: [
        {
          id: "why",
          label: "Why doesn't a precipitate form?",
          kind: "choice",
          choices: ["The solutions need to be heated first.", `Both possible products, ${list(none.products.map((p) => p.formula))}, are soluble.`, "The ions all have the same charge."],
          right: `Both possible products, ${list(none.products.map((p) => p.formula))}, are soluble.`,
          help: () => `The ions could only pair up as ${list(none.products.map((p) => p.formula))}, and both of those dissolve. So every ion stays in the water.`,
        },
        {
          id: "write",
          label: "What do you write for the net ionic equation?",
          kind: "choice",
          choices: ["The complete ionic equation", "Nothing: there isn't one (No Rxn)", "The molecular equation"],
          right: "Nothing: there isn't one (No Rxn)",
          help: () => "Every ion is a spectator, so they all get crossed out and nothing is left. With no reaction, there's no net ionic equation.",
        },
      ],
      final: true,
    },
    {
      id: "mystery-spectators",
      part: "mystery",
      tests: "spectators",
      say: [],
      load: onStage.well(),
      task: "Mystery 5 of 7: find the spectators",
      line,
      ask: `${m(silver).solid!.formula} precipitates when you mix ${both(silver)}.`,
      fields: [spectatorField(m(silver))],
      final: true,
      prove: onStage.lit(...silver),
    },
    {
      id: "mystery-net",
      part: "mystery",
      tests: "equations",
      say: [],
      load: onStage.well(),
      task: "Mystery 6 of 7: pick the net ionic equation",
      line,
      ask: `${m(netPair).solid!.formula} precipitates when you mix ${both(netPair)}.`,
      fields: [netField(m(netPair), Math.floor(random() * 3))],
      final: true,
      prove: onStage.lit(...netPair),
    },
    {
      id: "mystery-numbers",
      part: "mystery",
      tests: "equations",
      say: [],
      load: onStage.well(),
      task: "Mystery 7 of 7: write a net ionic equation",
      line: focused("Last one. Think about what one unit of the solid is made of."),
      ask: `Mixing ${both(numbers)} makes solid ${m(numbers).solid!.formula}. Write its net ionic equation: ? ${ionText(m(numbers).solid!.cation)}(aq) + ? ${ionText(m(numbers).solid!.anion)}(aq) → ${m(numbers).solid!.formula}(s)`,
      fields: netFields(m(numbers)),
      final: true,
      prove: onStage.lit(...numbers),
    },
  ];
}

// ---------------------------------------------------------------- the run

const FIRST: Pair = ["NaCl", "AgNO3"];
const TOGETHER: Pair = ["MgSO4", "NaOH"];
const ALONE: Pair = ["FeCl3", "NaOH"];
const EXTRA: Pair = ["CaCl2", "Na2CO3"];
const CLEAR: Pair = ["KNO3", "CaCl2"];
const m1 = mix(...FIRST);
const m2 = mix(...TOGETHER);
const m3 = mix(...ALONE);
const m4 = mix(...EXTRA);
const m5 = mix(...CLEAR);
const splitChoice = (c: Compound) => ionsText(ionsOf(c));

/** Every step after Salty's opening. `seed` chooses the mystery questions. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ dissolving
    {
      id: "salt",
      part: "split",
      say: [],
      load: onStage.crystal("NaCl"),
      need: { to: "dissolve" },
      task: "Put the salt crystal in water",
      line: show("This is a tiny piece of table salt, NaCl. It's made of sodium ions, Na⁺, and chloride ions, Cl⁻, held together by their opposite charges. Drag the water into the light, or just click it.", "switch"),
      then: [
        show("The crystal came apart! When an ionic compound dissolves, it dissociates: it separates into its ions, and each ion drifts through the water by itself."),
        show("Chemists write (aq) for aqueous, which means dissolved in water, and (s) for solid. So NaCl(aq) really means Na⁺(aq) and Cl⁻(aq). There's water all around these ions. It isn't drawn, so you can see them."),
      ],
    },
    {
      id: "calcium",
      part: "split",
      say: [],
      load: onStage.crystal("CaCl2"),
      card: { show: "split", of: "CaCl2" },
      need: { to: "dissolve" },
      task: "Put the calcium chloride in water",
      line: show("This one is calcium chloride, CaCl₂. Dissolve it, and compare how many of each ion you get.", "switch"),
      then: [
        show("Twice as many Cl⁻ as Ca²⁺. The subscript in CaCl₂ tells you so: each calcium comes with 2 chlorides."),
        happy("Follow the arrows on the card. The subscript 2 becomes a coefficient, 2 Cl⁻. We don't write Cl₂⁻, because the two chlorides aren't joined to each other anymore."),
      ],
    },
    {
      id: "carbonate",
      part: "split",
      say: [],
      load: onStage.crystal("Na2CO3"),
      card: { show: "split", of: "Na2CO3" },
      need: { to: "dissolve" },
      task: "Put the sodium carbonate in water",
      line: show("Sodium carbonate, Na₂CO₃. Watch what happens to the carbonate, CO₃²⁻.", "switch"),
      then: [show("The carbonate stayed in one piece. It's a polyatomic ion: a group of atoms, joined by covalent bonds, with one charge. Water pulls ions apart from each other, but it doesn't break a polyatomic ion.")],
    },
    {
      id: "split-iron",
      part: "split",
      say: [],
      load: onStage.crystal("FeCl3"),
      task: "Split FeCl₃ into its ions",
      line: focused("Now you work one out before it dissolves. Read the formula, and fill in the card."),
      ask: "One formula unit of iron(III) chloride, FeCl₃, dissolves.",
      card: { show: "split", of: "FeCl3", ask: true },
      fields: [
        countField(solutionOf("FeCl3"), "cation"),
        countField(solutionOf("FeCl3"), "anion"),
        {
          id: "written",
          label: "How do you write the ions?",
          kind: "choice",
          choices: ["Fe³⁺(aq) + Cl₃⁻(aq)", splitChoice(solutionOf("FeCl3")), "Fe(aq) + 3 Cl(aq)"],
          right: splitChoice(solutionOf("FeCl3")),
          help: (g) => (g.includes("Cl₃") ? "Cl₃⁻ would mean three chlorines stuck together. They're separate, so the 3 goes in front: 3 Cl⁻." : g.includes("⁺") || g === "" ? "Write each ion with its charge, and put how many there are in front: Fe³⁺ + 3 Cl⁻." : "Those have no charges, so they'd be neutral atoms. Dissolved ions always show their charge: Fe³⁺ and Cl⁻."),
          how: "Write each ion with its charge, and put how many there are in front: Fe³⁺ + 3 Cl⁻.",
        },
      ],
      prove: onStage.crystal("FeCl3", true),
      then: [show("There it goes. One Fe³⁺ for every three Cl⁻.")],
    },
    {
      id: "split-nitrate",
      part: "split",
      say: [],
      load: onStage.crystal("MgNO32"),
      task: "Split Mg(NO₃)₂ into its ions",
      line: focused("This one has a polyatomic ion with parentheses around it. The number outside them counts whole groups."),
      ask: "One formula unit of magnesium nitrate, Mg(NO₃)₂, dissolves.",
      card: { show: "split", of: "MgNO32", ask: true },
      fields: [
        countField(solutionOf("MgNO32"), "cation"),
        {
          ...countField(solutionOf("MgNO32"), "anion"),
          help: (g) => `${g === "3" || g === "6" ? "The small 3 counts the oxygens inside one nitrate, NO₃⁻. " : ""}The 2 outside the parentheses counts whole nitrates, so there are 2 NO₃⁻.`,
          how: "The 3 is part of the ion's own name, NO₃⁻. The 2 outside the parentheses counts whole nitrates, so there are 2 NO₃⁻.",
        },
      ],
      prove: onStage.crystal("MgNO32", true),
    },
    {
      id: "split-again",
      part: "split",
      again: ["split-iron", "split-nitrate"],
      say: [happy("Here's one more like those, for extra practice.")],
      load: onStage.crystal("NH42CO3"),
      task: "Split (NH₄)₂CO₃ into its ions",
      line: focused("Both of these are polyatomic ions. Look for the number outside the parentheses."),
      ask: "One formula unit of ammonium carbonate, (NH₄)₂CO₃, dissolves.",
      card: { show: "split", of: "NH42CO3", ask: true },
      fields: [countField(solutionOf("NH42CO3"), "cation"), countField(solutionOf("NH42CO3"), "anion")],
      prove: onStage.crystal("NH42CO3", true),
    },
    // ------------------------------------------------ mixing
    {
      id: "first-mix",
      part: "mix",
      say: [show("Now for two solutions at once. This is a spot plate: a tray of small wells for mixing a few drops at a time.", "plate")],
      load: onStage.well(),
      need: { to: "mix", pair: FIRST },
      task: "Mix NaCl and AgNO₃ in a well",
      line: show("Drag the sodium chloride bottle into the light, then the silver nitrate bottle. Clicking them works too. Each adds two drops. Watch what happens when they meet.", "NaCl"),
      then: [
        show("Two clear solutions, and now it's cloudy white! A solid that forms when solutions mix is called a precipitate."),
        show("Look in the light. Every Ag⁺ found a Cl⁻, and they locked together as solid silver chloride, AgCl(s). It doesn't dissolve, so it sinks."),
        show("Now find Na⁺ and NO₃⁻. They're still drifting, the same as before. Hold on to that. It'll matter soon."),
      ],
    },
    {
      id: "clear-mix",
      part: "mix",
      say: [],
      load: onStage.well(),
      need: { to: "mix", pair: ["NaCl", "KNO3"] },
      task: "Mix NaCl and KNO₃ in a well",
      line: show("Same thing, with potassium nitrate this time.", "NaCl"),
      then: [show("Nothing. All four kinds of ions are still dissolved, just sharing the same water. Nothing new formed, so there was no reaction. In your notes that's written “No Rxn.”")],
    },
    {
      id: "mix-card",
      part: "mix",
      say: [],
      task: "Record what you saw",
      line: focused("Two quick questions about those two mixes."),
      ask: "One mix turned cloudy, and one stayed clear.",
      fields: [
        {
          id: "cloud",
          label: "What made the first mix cloudy?",
          kind: "choice",
          choices: ["Na⁺ and NO₃⁻ joined into a solid.", "Ag⁺ and Cl⁻ joined into a solid.", "The water froze."],
          right: "Ag⁺ and Cl⁻ joined into a solid.",
          help: (g) => (g.startsWith("Na") ? "Na⁺ and NO₃⁻ were still drifting at the end. The pair that locked together was Ag⁺ and Cl⁻, which made solid AgCl." : "A positive ion and a negative ion locked together into a solid that doesn't dissolve: Ag⁺ and Cl⁻, which made AgCl."),
        },
        {
          id: "clear",
          label: "Why did the second mix stay clear?",
          kind: "choice",
          choices: ["Every ion stayed dissolved.", "There were no ions in it.", "The ions were destroyed."],
          right: "Every ion stayed dissolved.",
          help: () => "Na⁺, Cl⁻, K⁺ and NO₃⁻ were all still there, drifting in the water. No pair of them makes a solid, so it stayed clear.",
        },
      ],
    },
    // ------------------------------------------------ predicting
    {
      id: "swap-card",
      part: "predict",
      say: [
        thinking("How could you know ahead of time which mix makes a solid? Start with what could form."),
        show("A positive ion is a cation, and a negative ion is an anion. In a double-replacement reaction, the two compounds trade partners. Follow the arrows on the card: each cation goes with the other compound's anion.", "student"),
        show("Then make each new formula neutral. Ag⁺ and Cl⁻ are 1+ and 1−, so it's one of each: AgCl. Magnesium is 2+ and hydroxide is 1−, so that would take two hydroxides: Mg(OH)₂.", "student"),
      ],
      load: onStage.well(...FIRST),
      card: { show: "swap", pair: FIRST },
      task: "Find the possible products of MgSO₄ + NaOH",
      line: focused("Now magnesium sulfate and sodium hydroxide trade partners. Which two compounds could form?"),
      ask: "Now you: MgSO₄ + NaOH",
      fields: [productsField(m2, 1)],
    },
    {
      id: "rules-card",
      part: "predict",
      say: [
        show("Next, ask whether each possible product dissolves. If it does, it's soluble, and its ions stay in the water. If it doesn't, it's insoluble, and it's your precipitate.", "student"),
        show("The solubility chart tells you. Try it with our first mix. NaNO₃ has Na⁺, so it's soluble. AgCl is a chloride, and most of those dissolve, but silver is an exception. So AgCl is insoluble, and that's what we saw.", "student"),
        thinking("Why wouldn't something dissolve? Water pulls on ions, but ions also pull on each other. In AgCl, they hold each other too tightly for water to pull them apart."),
      ],
      load: onStage.well(),
      card: { show: "rules" },
      task: "Look up Mg(OH)₂ and Na₂SO₄",
      line: focused("Use the chart. Find a row that fits each compound, and check the exceptions."),
      ask: "Will MgSO₄ + NaOH make a precipitate?",
      fields: [solubleField(m2.products[0], "p"), solubleField(m2.products[1], "q"), { ...solidField(m2), label: "So what precipitate forms?" }],
    },
    {
      id: "test-it",
      part: "predict",
      say: [],
      load: onStage.well(),
      need: { to: "mix", pair: TOGETHER },
      task: "Test it: mix MgSO₄ and NaOH",
      line: show("You predicted a precipitate of Mg(OH)₂. Mix them and find out.", "MgSO4"),
      then: [excited("Cloudy white, just as you predicted! And each magnesium in that solid has two hydroxides with it, like the formula says.")],
    },
    {
      id: "clear-card",
      part: "predict",
      say: [],
      load: onStage.well(),
      card: { show: "rules" },
      task: "Predict KNO₃ + CaCl₂",
      line: focused("Do the whole prediction this time: trade partners, then check both products on the chart."),
      ask: "KNO₃(aq) + CaCl₂(aq)",
      fields: [productsField(m5, 2), solidField(m5)],
      prove: onStage.well(...CLEAR),
      then: [show("I mixed those for you. It stayed clear. Every ion is still dissolved, so it's “No Rxn.”")],
    },
    {
      id: "predict-again",
      part: "predict",
      again: ["swap-card", "rules-card", "clear-card"],
      say: [happy("Here's one more prediction, for extra practice.")],
      load: onStage.well(),
      card: { show: "rules" },
      task: "Predict CaCl₂ + Na₂CO₃",
      line: focused("Trade partners first, then check both products on the chart."),
      ask: "CaCl₂(aq) + Na₂CO₃(aq)",
      fields: [productsField(m4, 0), solidField(m4)],
      prove: onStage.well(...EXTRA),
    },
    // ------------------------------------------------ the spot plate
    {
      id: "plate",
      part: "plate",
      say: [show("Here are all six solutions from your class lab. Let's test one of them, sodium hydroxide, against the other five.", "plate"), happy("Your results go into the data table by themselves, and any mix you've already tested is there now. Before each new one, try to guess: will it turn cloudy?")],
      load: onStage.well(),
      need: { to: "mix-each", one: "NaOH", others: ["CaCl2", "Na2CO3", "MgSO4", "KNO3", "FeCl3"] },
      card: { show: "table" },
      task: "Test NaOH with each of the other five solutions",
      line: show("Put NaOH and one other solution in each well. A new well starts by itself.", "NaOH"),
      then: [excited("All five tested! Did you see the iron one? That rust-brown solid is Fe(OH)₃, iron(III) hydroxide.")],
    },
    {
      id: "plate-card",
      part: "plate",
      say: [],
      card: { show: "table" },
      task: "Find the pattern in your data",
      line: focused("Look down your data table."),
      ask: "NaOH with five other solutions",
      fields: [
        { id: "count", label: "How many made a precipitate?", kind: "number", right: "3", help: () => "Count the rows that name a solid: CaCl₂, MgSO₄ and FeCl₃. That's 3." },
        {
          id: "shared",
          label: "Which ion is in all of those solids?",
          kind: "choice",
          choices: ["Na⁺", "OH⁻", "Cl⁻"],
          right: "OH⁻",
          help: () => "The solids are Ca(OH)₂, Mg(OH)₂ and Fe(OH)₃. Every one is a hydroxide, so they all have OH⁻ in them.",
        },
        {
          id: "why",
          label: "Why did KNO₃ stay clear?",
          kind: "choice",
          choices: ["KNO₃ has no ions in it.", "KOH and NaNO₃ are both soluble.", "NaOH only reacts with chlorides."],
          right: "KOH and NaNO₃ are both soluble.",
          help: (g) => `${g.startsWith("KNO₃") ? "KNO₃(aq) does have ions: K⁺ and NO₃⁻. " : g.startsWith("NaOH") ? "It reacted with MgSO₄, which isn't a chloride. " : ""}If KNO₃ and NaOH trade partners, you get KOH and NaNO₃. The chart says anything with K⁺ or Na⁺ dissolves, so no solid can form.`,
        },
      ],
      then: [happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    // ------------------------------------------------ spectators
    {
      id: "three-equations",
      part: "spectators",
      say: [
        show("Back to our first mix, sodium chloride and silver nitrate. The first equation on the card is the molecular equation. It shows every compound as a whole formula.", "student"),
        show("But you've seen that compounds marked (aq) are really separate ions. Write them that way, and you get the complete ionic equation. Follow the arrows: each (aq) compound splits. AgCl is a solid, so it stays together.", "student"),
        show("Compare the two sides. Na⁺ is on the left and on the right, exactly the same. An ion like that is a spectator ion: it's there, but it doesn't take part in the reaction.", "student"),
      ],
      load: onStage.well(...FIRST),
      card: { show: "equations", pair: FIRST, upTo: "complete" },
      task: "Find the spectator ions",
      line: focused("Which ions are the same on both sides? There's more than one. The hologram can help: which ones are still drifting?"),
      ask: "Sodium chloride and silver nitrate",
      fields: [spectatorField(m1)],
      prove: onStage.lit(...FIRST),
      then: [show("Those are the ones. I've circled them in the light. They drifted before we mixed, and they're still drifting now.")],
    },
    {
      id: "net-card",
      part: "spectators",
      say: [show("Now cross the spectators out of both sides, like the card shows. What's left is only what really reacted. That's the net ionic equation.", "student")],
      card: { show: "equations", pair: FIRST, upTo: "complete", cross: true },
      task: "Pick the net ionic equation",
      line: focused("What's left once the spectators are crossed out?"),
      ask: "Sodium chloride and silver nitrate",
      fields: [netField(m1, 1)],
      then: [
        happy("Ag⁺(aq) + Cl⁻(aq) → AgCl(s). It says exactly what you saw in the light, and nothing else."),
        happy("Check the charges too. On the left, 1+ and 1− add up to 0. On the right, the solid has no charge. Both sides match, and they always have to."),
      ],
    },
    // ------------------------------------------------ net ionic equations
    {
      id: "mg-balance",
      part: "equations",
      say: [
        happy("Let's write one together from the start: magnesium sulfate and sodium hydroxide. There are four steps. Write and balance the molecular equation, split the (aq) compounds, find the spectators, and remove them."),
        show("Step 1. The products are Mg(OH)₂ and Na₂SO₄, and Mg(OH)₂ is the solid. Now balance it. Mg(OH)₂ needs two OH, but one NaOH brings only one.", "student"),
      ],
      load: onStage.well(...TOGETHER),
      card: { show: "equations", pair: TOGETHER, upTo: "molecular", blank: "coefficients" },
      task: "Step 1: balance the molecular equation",
      line: focused("How many NaOH does it take? The other coefficients are all 1."),
      ask: "Magnesium sulfate and sodium hydroxide",
      fields: [coefficientField(m2, 1)],
    },
    {
      id: "mg-split",
      part: "equations",
      say: [],
      card: { show: "equations", pair: TOGETHER, upTo: "complete", blank: "ions" },
      task: "Step 2: split the (aq) compounds into ions",
      line: focused("There are 2 NaOH now, so count the ions in both of them. Solids don't split."),
      ask: "Magnesium sulfate and sodium hydroxide",
      fields: [
        totalField(m2, "Na"),
        totalField(m2, "OH"),
        {
          id: "solid",
          label: "How do you write Mg(OH)₂(s)?",
          kind: "choice",
          choices: ["Mg²⁺(aq) + 2 OH⁻(aq)", "Mg(OH)₂(s)"],
          right: "Mg(OH)₂(s)",
          help: () => "Only aqueous compounds split into ions. Mg(OH)₂ is a solid, so its ions are locked together, and it stays as Mg(OH)₂(s).",
        },
      ],
    },
    {
      id: "mg-spectators",
      part: "equations",
      say: [],
      card: { show: "equations", pair: TOGETHER, upTo: "complete" },
      task: "Step 3: find the spectator ions",
      line: focused("Look for ions that are the same on both sides."),
      ask: "Magnesium sulfate and sodium hydroxide",
      fields: [spectatorField(m2)],
      prove: onStage.lit(...TOGETHER),
    },
    {
      id: "mg-net",
      part: "equations",
      say: [],
      card: { show: "equations", pair: TOGETHER, upTo: "complete", cross: true },
      task: "Step 4: write the net ionic equation",
      line: focused("Write down what's left, and check that the charges balance."),
      ask: "? Mg²⁺(aq) + ? OH⁻(aq) → Mg(OH)₂(s)",
      fields: netFields(m2),
      then: [excited("Mg²⁺(aq) + 2 OH⁻(aq) → Mg(OH)₂(s). That's a whole net ionic equation, start to finish!")],
    },
    {
      id: "fe-balance",
      part: "equations",
      say: [happy("Now one on your own: that rust-brown one, iron(III) chloride and sodium hydroxide. Same four steps.")],
      load: onStage.well(...ALONE),
      card: { show: "equations", pair: ALONE, upTo: "molecular", blank: "coefficients" },
      task: "Step 1: balance the molecular equation",
      line: focused("The solid is Fe(OH)₃. What does it need, and what does that leave for NaCl?"),
      ask: "Iron(III) chloride and sodium hydroxide",
      fields: [coefficientField(m3, 1), coefficientField(m3, 3)],
    },
    {
      id: "fe-split",
      part: "equations",
      say: [],
      card: { show: "equations", pair: ALONE, upTo: "complete", blank: "ions" },
      task: "Steps 2 and 3: split it, then find the spectators",
      line: focused("Split the (aq) compounds in your head or on paper. How many of each ion? Which two are on both sides?"),
      ask: "Iron(III) chloride and sodium hydroxide",
      fields: [totalField(m3, "Cl"), totalField(m3, "OH"), spectatorField(m3)],
      prove: onStage.lit(...ALONE),
    },
    {
      id: "fe-net",
      part: "equations",
      say: [],
      card: { show: "equations", pair: ALONE, upTo: "complete", cross: true },
      task: "Step 4: write the net ionic equation",
      line: focused("Write what's left, and check the charges."),
      ask: "? Fe³⁺(aq) + ? OH⁻(aq) → Fe(OH)₃(s)",
      fields: netFields(m3),
      then: [happy("Fe³⁺(aq) + 3 OH⁻(aq) → Fe(OH)₃(s). Compare it with the magnesium one. Any solution with Mg²⁺ or Fe³⁺ would give you the same net equations, because the spectators don't matter.")],
    },
    {
      id: "equation-again",
      part: "equations",
      again: ["mg-balance", "mg-split", "mg-spectators", "mg-net", "fe-balance", "fe-split", "fe-net"],
      say: [happy("One more equation, for extra practice. This one makes a carbonate.")],
      load: onStage.well(...EXTRA),
      card: { show: "equations", pair: EXTRA, upTo: "complete" },
      task: "Write the net ionic equation for CaCl₂ + Na₂CO₃",
      line: focused("It's already split. Find the spectators, then pick what's left."),
      ask: "Calcium chloride and sodium carbonate",
      fields: [spectatorField(m4), netField(m4, 2)],
      prove: onStage.lit(...EXTRA),
    },
    ...mysterySteps(seed),
  ];
}

/** Free play: what a mix does, in words. */
export function mixFacts(m: Mix): string[] {
  if (!m.solid) {
    if (m.a.cation === m.b.cation || m.a.anion === m.b.anion) return [`Both solutions have ${ionText(m.a.cation === m.b.cation ? m.a.cation : m.a.anion)}, so trading partners doesn't make anything new. No Rxn.`];
    return [`The possible products are ${list(m.products.map((p) => p.formula))}, and both are soluble. No Rxn.`, ...m.products.filter(isSlight).map((p) => `The chart calls ${p.formula} slightly soluble, so in a real well this might turn a little cloudy.`)];
  }
  const facts = [`${m.solid.formula} is insoluble, so a ${solidColor(m.solid).word} precipitate forms.`, `Net ionic equation: ${netText(m)}`, `Spectators: ${list(spectators(m).map(ionText))}`];
  // The chart is a simplification for these, and a student may well see it in class.
  if (["Fe", "Al"].includes(m.solid.cation) && m.solid.anion === "CO3") facts.push(`That's what the chart predicts. With real solutions, the solid is mostly ${compound(m.solid.cation, "OH").formula}, and you may see CO₂ bubbles.`);
  if (m.solid.cation === "Ag" && m.solid.anion === "OH") facts.push("That's what the chart predicts. With real solutions, AgOH turns into brown silver oxide, Ag₂O, right away.");
  return facts;
}

