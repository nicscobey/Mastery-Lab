import type { Briefing } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { excited, focused, happy, show, thinking, type Field, type Say, type Step } from "../guided/engine";
import { alone, cap, compound, elementOf, equationText, ion, isAbove, isSolid, productsText, react, solutionOf, symbolOf, whyText, type ElementId, type Reaction, type SolutionId } from "./chem";
import { onStage, type Need, type Stage } from "./stage";

// The guided run, as data: Unit 6's notes on single replacement, with the
// class's activity series. Every step shows or teaches before it asks, and a
// wrong answer is met with what the mistake was
// (docs/labs/activity-series-lab.md). The mystery questions use reactions
// that aren't in the notes or the problem set, so answers aren't given away.

type Pair = readonly [ElementId, SolutionId];
/** The picture on the card beside the hologram. */
export type Card =
  /** The class's activity series. `mark`: these are pointed out. */
  | { show: "series"; mark?: readonly ElementId[]; halogens?: boolean }
  /** What reacted with what, so far. */
  | { show: "grid" }
  /** One element taking another's place in a compound. */
  | { show: "swap"; pair: Pair }
  /** Counting what both compounds share, which decides an equation's numbers. `hide`: how many of each is the question too. */
  | { show: "count"; pair: Pair; hide?: boolean }
  | null;

export type PartId = "meet" | "rank" | "series" | "equations" | "acids" | "halogens" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "meet", name: "A metal meets a solution" },
  { id: "rank", name: "Ranking five metals" },
  { id: "series", name: "The activity series" },
  { id: "equations", name: "Writing the equation" },
  { id: "acids", name: "Metals in acid" },
  { id: "halogens", name: "Halogens" },
  { id: "mystery", name: "Mystery questions" },
];
export type LabStep = Step<Stage, Need, Card, PartId>;

export const TITLE = "Metals and the activity series";
export const BRIEFING: Briefing = {
  goal: { text: "Put metals in solutions, watch atoms and ions trade places, and find out which element replaces which." },
  why: [{ text: "Some metals react the moment they touch a solution, and some never do. By the end you'll be able to say which, and write the equation, before anything touches." }],
  ideas: [
    { term: "Ion", text: "an atom, or a group of atoms, with a charge." },
    { term: "Single replacement", text: "a reaction in which one element replaces another in a compound." },
    { term: "Activity series", text: "a list of elements from most reactive to least reactive." },
    { term: "No Rxn", text: "no reaction." },
  ],
  plan: [{ text: "Watch zinc and copper trade places, rank five metals from your own tests, use the activity series to predict reactions, balance their equations, try acids and halogens, then answer seven mystery questions." }],
};
export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to put metals in solutions and see which ones react.", mood: "happy", gesture: "wave" },
  { text: "This is a hologram table. It takes what's in a beaker and shows it magnified, down to the atoms and ions. The displays over it say what you're looking at. Drag the table to turn it!", mood: "confident", gesture: "point", at: "viewer" },
];

const list = (xs: readonly string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const rotate = <T,>(xs: T[], by: number) => [...xs.slice(by % xs.length), ...xs.slice(0, by % xs.length)];
const sideways = (r: Reaction) => `${alone(r.element)} + ${r.solution.formula}`;

// ---------------------------------------------------------------- fields used more than once

const YES = "It reacts";
const NO = "No Rxn";
const reactField = (r: Reaction, label = `${sideways(r)}:`, id = "reacts"): Field => ({ id, label, kind: "choice", choices: [YES, NO], right: r.reacts ? YES : NO, help: () => whyText(r) });

/** How the new formula's charges come out even. */
function madeText(r: Reaction): string {
  const c = r.made;
  return `${ion(c.cation)} and ${ion(c.anion)} have to add up to zero, so it takes ${c.cations} ${ion(c.cation)} and ${c.anions} ${ion(c.anion)}: ${c.formula}`;
}
function productsField(r: Reaction, turn: number): Field {
  const right = productsText(r);
  const isHalogen = elementOf(r.element).kind === "halogen";
  const [keeps, joins] = isHalogen ? [r.solution.cation, r.element] : [r.element, r.solution.anion];
  const loose = (id: ElementId | typeof r.solution.anion) => (id in { SO4: 1, NO3: 1 } ? compound("K", id as never).formula.slice(1) : elementOf(id as ElementId).symbol);
  // The usual mistakes: one of each without checking the charges; the wrong two joined.
  const plain = `${loose(keeps)}${loose(joins)} and ${alone(r.other)}`;
  const twoMetals = isHalogen ? `${loose(r.element)}${loose(r.other)} and ${loose(r.solution.cation)}` : `${loose(r.element)}${loose(r.other)} and ${loose(r.solution.anion)}`;
  const nothing = `${r.solution.formula} and ${alone(r.element)}`;
  const choices = rotate([right, twoMetals, plain === right ? nothing : plain], turn);
  const how = `${cap(elementOf(r.element).name)} takes ${elementOf(r.other).name}'s place in the compound. ${madeText(r)}. ${cap(elementOf(r.other).name)} is left by itself: ${alone(r.other)}.`;
  return {
    id: "products",
    label: "What are the products?",
    kind: "choice",
    choices,
    right,
    help: (g) =>
      `${g === twoMetals ? (isHalogen ? "Two negative ions don't join: they repel each other. " : "Two metals don't join here. A metal's positive ion pairs with a negative ion. ") : g === nothing ? "That's what you started with. " : g === plain && plain !== right ? "Those are the right partners, but the charges don't add up to zero. " : ""}${how}`,
    how,
  };
}
const SPOTS = ["element", "solution", "made", "freed"] as const;
/** What the two compounds share, counted as one piece: how many are in each formula, and how many there are once it's balanced. */
export function sharedOf(r: Reaction) {
  const side = elementOf(r.element).kind === "halogen" ? "cation" : "anion";
  const many = side === "cation" ? "cations" : "anions";
  return { name: symbolOf(r.solution[side]), left: r.solution[many], right: r.made[many], total: r.n[1] * r.solution[many] };
}
/** The equation's numbers, by counting atoms on both sides, as in the notes. */
function numberFields(r: Reaction, which: readonly (0 | 1 | 2 | 3)[]): Field[] {
  const what = [alone(r.element), r.solution.formula, r.made.formula, alone(r.other)];
  const isHalogen = elementOf(r.element).kind === "halogen";
  const pair = (id: ElementId) => (elementOf(id).diatomic ? 2 : 1);
  const [elementAtoms, otherAtoms] = [r.n[0] * pair(r.element), r.n[3] * pair(r.other)];
  const [E, O] = [elementOf(r.element).symbol, elementOf(r.other).symbol];
  const s = sharedOf(r);
  const count = `Count ${s.name} first. Each ${what[1]} has ${s.left}, and each ${what[2]} has ${s.right}. The smallest number both ${s.left} and ${s.right} go into is ${s.total}.`;
  const why = [
    `There are ${elementAtoms} ${E} on the right, in ${r.n[2]} ${what[2]}. So it's ${r.n[0]} ${what[0]} on the left.`,
    isHalogen ? `${r.n[2]} ${what[2]} have ${s.total} ${s.name}, and each ${what[1]} has ${s.left}. So it's ${r.n[1]} ${what[1]}.` : `${count} ${s.total} ÷ ${s.left} = ${r.n[1]}, so it's ${r.n[1]} ${what[1]}.`,
    isHalogen ? `There are ${elementAtoms} ${E} on the left, in ${what[0]}, and each ${what[2]} has ${r.made.anions}. So it's ${r.n[2]} ${what[2]}.` : `${count} ${s.total} ÷ ${s.right} = ${r.n[2]}, so it's ${r.n[2]} ${what[2]}.`,
    `There are ${otherAtoms} ${O} on the left, in ${r.n[1]} ${what[1]}, so there are ${otherAtoms} on the right${pair(r.other) === 2 ? `. They go in pairs, so that's ${r.n[3]} ${what[3]}` : `: ${r.n[3]} ${what[3]}`}.`,
  ];
  return which.map((i) => ({ id: SPOTS[i], label: `Coefficient of ${what[i]}`, kind: "number", right: String(r.n[i]), help: () => why[i] }));
}
const ABOVE = (r: Reaction) => `${cap(elementOf(r.element).name)} is above ${elementOf(r.other).name}.`;
const BELOW = (r: Reaction) => `${cap(elementOf(r.element).name)} is below ${elementOf(r.other).name}.`;
const reasonField = (r: Reaction, turn: number): Field => {
  const third = "All metals react with all solutions.";
  return {
    id: "why",
    label: "How do you know?",
    kind: "choice",
    choices: rotate([ABOVE(r), BELOW(r), third], turn),
    right: r.reacts ? ABOVE(r) : BELOW(r),
    help: (g) => `${g === third ? "They don't: you've seen some that did nothing. " : ""}${whyText(r)}`,
  };
};

// ---------------------------------------------------------------- the mystery questions

/** None is in the notes, the problem set or this lab's own examples. */
const YESES: Pair[] = [["Zn", "PbNO32"], ["Zn", "SnCl2"], ["Fe", "PbNO32"], ["Mg", "FeCl2"]];
const NOES: Pair[] = [["Pb", "ZnNO32"], ["Cu", "SnCl2"], ["Ag", "PbNO32"], ["Sn", "FeCl2"]];
const CHARGES: Pair[] = [["Sn", "AgNO3"], ["Fe", "AgNO3"]];
const NUMBERS: Pair[] = [["Al", "PbNO32"], ["Al", "SnCl2"], ["Al", "FeCl2"]];
const ACIDS: ElementId[][] = [["Al", "Ag", "Fe", "Au"], ["Au", "Sn", "Ag", "Al"], ["Fe", "Au", "Ni", "Ag"]];
const HALOGEN: Pair[] = [["Br", "KI"], ["I", "KCl"], ["Br", "NaF"]];
/** A metal known only by what it does. */
const UNKNOWNS: { x: ElementId; others: ElementId[]; yes: ElementId; no: ElementId }[] = [
  { x: "Fe", others: ["Mg", "Cu"], yes: "Ni", no: "Zn" },
  { x: "Zn", others: ["Mg", "Ag"], yes: "Fe", no: "Al" },
  { x: "Sn", others: ["Zn", "Cu"], yes: "Pb", no: "Ni" },
];

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const turn = () => Math.floor(random() * 3);
  const r = (p: Pair) => react(p[0], p[1]);
  const line = focused("This one counts. Take your time, then press Check.");
  // The first may react or not, so "it reacts" isn't always the answer.
  const first = pick([...YESES, ...NOES]);
  const no = pick(NOES.filter((p) => p !== first));
  const charge = pick(CHARGES);
  const numbers = pick(NUMBERS);
  const acid = pick(ACIDS);
  const hal = pick(HALOGEN);
  const x = pick(UNKNOWNS);
  const [rf, rn, rc, rb, rh] = [first, no, charge, numbers, hal].map(r);
  const bubbles = acid.filter((m) => isAbove(m, "H"));
  const series = { show: "series" } as const;
  const words = (id: ElementId) => elementOf(id).name;
  return [
    {
      id: "mystery-reacts",
      part: "mystery",
      tests: "series",
      say: [happy("You've got all the pieces. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("They only use what you've already done, and you can open your notebook any time. The activity series is in there too.")],
      load: onStage(first[1]),
      task: "Mystery 1 of 7: will it react?",
      line,
      card: series,
      ask: `A strip of ${words(first[0])} goes into ${solutionOf(first[1]).formula}(aq).`,
      fields: [reactField(rf, "What happens?"), reasonField(rf, turn())],
      final: true,
      prove: onStage(first[1], first[0]),
    },
    {
      id: "mystery-nothing",
      part: "mystery",
      tests: "series",
      say: [],
      load: onStage(no[1], no[0]),
      task: "Mystery 2 of 7: explain what you see",
      line: focused("Look at the hologram. The metal is already in the solution."),
      ask: `A strip of ${words(no[0])} has been in ${solutionOf(no[1]).formula}(aq) for an hour. Nothing happened.`,
      fields: [
        {
          id: "why",
          label: "Why not?",
          kind: "choice",
          choices: rotate([`${cap(words(no[0]))} is less reactive than ${words(rn.other)}.`, `${cap(words(no[0]))} is more reactive than ${words(rn.other)}.`, "The strip was too small."], turn()),
          right: `${cap(words(no[0]))} is less reactive than ${words(rn.other)}.`,
          help: () => `${whyText(rn)} That means it's less reactive, so its atoms stay on the strip and ${ion(rn.other)} stays dissolved.`,
        },
      ],
      final: true,
    },
    {
      id: "mystery-metal",
      part: "mystery",
      tests: "rank",
      say: [],
      load: onStage("HCl"),
      task: "Mystery 3 of 7: name the metal",
      line: focused("Nobody labeled this strip. Work it out from the two tests."),
      card: series,
      ask: `Metal X replaces ${words(x.yes)} in a solution, but it can't replace ${words(x.no)}.`,
      fields: [
        {
          id: "metal",
          label: "Which one could metal X be?",
          kind: "choice",
          choices: rotate([x.x, ...x.others].map((m) => cap(words(m))), turn()),
          right: cap(words(x.x)),
          help: () => `It replaces ${words(x.yes)}, so it's above ${words(x.yes)}. It can't replace ${words(x.no)}, so it's below ${words(x.no)}. Only ${words(x.x)} is between them.`,
        },
      ],
      final: true,
    },
    {
      id: "mystery-products",
      part: "mystery",
      tests: "equations",
      say: [],
      load: onStage(charge[1]),
      task: "Mystery 4 of 7: predict the products",
      line,
      ask: `${sideways(rc)} reacts. ${cap(words(charge[0]))} ions are ${ion(charge[0])}.`,
      fields: [productsField(rc, turn())],
      final: true,
      prove: onStage(charge[1], charge[0]),
    },
    {
      id: "mystery-numbers",
      part: "mystery",
      tests: "equations",
      say: [],
      load: onStage(numbers[1]),
      task: "Mystery 5 of 7: balance the equation",
      line,
      ask: equationText(rb, true),
      fields: numberFields(rb, [0, 1, 2, 3]),
      final: true,
      prove: onStage(numbers[1], numbers[0]),
    },
    {
      id: "mystery-acid",
      part: "mystery",
      tests: "acids",
      say: [],
      load: onStage("HCl"),
      task: "Mystery 6 of 7: metals in acid",
      line,
      card: series,
      ask: "Four metals each go into hydrochloric acid, HCl(aq).",
      fields: [acidField(acid)],
      final: true,
      prove: onStage("HCl", bubbles[0]),
    },
    {
      id: "mystery-halogen",
      part: "mystery",
      tests: "halogens",
      say: [],
      load: onStage(hal[1]),
      task: "Mystery 7 of 7: a halogen",
      line: focused("Last one. Think about where both halogens are on their own list."),
      card: { show: "series", halogens: true },
      ask: `${cap(words(hal[0]))}, ${alone(hal[0])}, is added to ${solutionOf(hal[1]).formula}(aq).`,
      fields: [halogenField(rh, turn())],
      final: true,
      prove: onStage(hal[1], hal[0]),
    },
  ];
}
function acidField(metals: readonly ElementId[]): Field {
  const right = metals.filter((m) => isAbove(m, "H"));
  const names = (ids: readonly ElementId[]) => list(ids.map((m) => elementOf(m).name));
  const say = (ids: readonly ElementId[]) => ids.map((m) => cap(elementOf(m).name)).join("|");
  const how = `${cap(names(right))} ${right.length > 1 ? "are" : "is"} above hydrogen, so ${right.length > 1 ? "they replace" : "it replaces"} it and H₂ bubbles off. ${cap(names(metals.filter((m) => !right.includes(m))))} are below hydrogen: No Rxn.`;
  return {
    id: "bubbles",
    label: "Tap every metal that makes bubbles",
    kind: "many",
    choices: metals.map((m) => cap(elementOf(m).name)),
    right: say(right),
    help: () => `Find H on the series. ${how}`,
  };
}
function halogenField(r: Reaction, turn: number): Field {
  const makes = `It makes ${productsText(r)}.`;
  const [a, b] = [elementOf(r.element).name, elementOf(r.other).name];
  const joined = `${elementOf(r.element).symbol} and ${elementOf(r.other).symbol} join together.`;
  return {
    id: "happens",
    label: "What happens?",
    kind: "choice",
    choices: rotate([makes, NO, joined], turn),
    right: r.reacts ? makes : NO,
    help: (g) => `${g === joined ? "In single replacement, one halogen takes the other's place. They don't join. " : ""}${r.reacts ? `${cap(a)} is above ${b}, so it takes ${b}'s place: ${productsText(r)}.` : `${cap(a)} is below ${b}, so it can't take its place. No Rxn.`}`,
  };
}

// ---------------------------------------------------------------- the run

const dip = (element: ElementId, solution: SolutionId): Pick<LabStep, "load" | "need"> => ({ load: onStage(solution), need: { to: "dip", element, solution } });
const silver = react("Mg", "AgNO3");
const nickel = react("Al", "NiNO32");
const acid = react("Mg", "HCl");
const iodide = react("Br", "NaI");

/** Every step after Salty's opening. `seed` chooses the mystery questions. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ a metal meets a solution
    {
      id: "zinc-copper",
      part: "meet",
      say: [show("This blue solution is copper(II) sulfate, CuSO₄. It's dissolved, so it's really Cu²⁺ ions and SO₄²⁻ ions drifting in water. The water isn't drawn, so you can see them.")],
      ...dip("Zn", "CuSO4"),
      task: "Put the zinc strip in the CuSO₄",
      line: show("Drag the zinc strip into the light to put it in the beaker, or just click it. Then watch the zinc's atoms.", "Zn"),
      then: [
        show("Look at the beaker in front of you. The strip is getting a brown-red coat, and the blue is fading. That coat is copper, the metal!"),
        show("Now look in the light. The yellow dots are electrons. Each Cu²⁺ ion takes 2 of them from a zinc atom. Its charge is gone, so now it's a copper atom, Cu, and it sticks to the strip."),
        show("The zinc atom lost 2 negative electrons, so now it's a positive ion, Zn²⁺. It leaves the strip and drifts away in the water. Meanwhile the SO₄²⁻ didn't change at all."),
        happy("Zinc took copper's place in the solution. When one element replaces another in a compound, it's a single-replacement reaction."),
      ],
    },
    {
      id: "copper-zinc",
      part: "meet",
      say: [],
      ...dip("Cu", "ZnSO4"),
      task: "Put the copper strip in the ZnSO₄",
      line: show("Now the other way around: copper metal, in a solution of zinc sulfate. Will they trade places?", "Cu"),
      then: [
        show("Nothing happens. The Zn²⁺ ions bump into the copper, but they don't trade places with it. No reaction, which your notes write as “No Rxn.”"),
        happy("So zinc can take copper's place, but copper can't take zinc's. We say zinc is more reactive than copper."),
      ],
    },
    {
      id: "meet-card",
      part: "meet",
      say: [],
      task: "Record what you saw",
      line: focused("Three quick questions about those two strips."),
      ask: "Zinc in CuSO₄, then copper in ZnSO₄",
      fields: [
        { id: "coat", label: "What was the coat on the zinc strip?", kind: "choice", choices: ["Zinc sulfate", "Copper metal", "Rust"], right: "Copper metal", help: (g) => `${g === "Zinc sulfate" ? "Zinc sulfate is there, but it's dissolved in the water. " : g === "Rust" ? "Rust needs iron, and there isn't any here. " : ""}Cu²⁺ ions left the solution and became copper atoms, Cu. Those atoms are the coat.` },
        { id: "became", label: "What did the zinc atoms become?", kind: "choice", choices: ["Copper atoms", "Zn²⁺ ions in the water", "They disappeared"], right: "Zn²⁺ ions in the water", help: (g) => `${g === "Copper atoms" ? "One element can't turn into another here. The copper came from the Cu²⁺ ions. " : g === "They disappeared" ? "Atoms never disappear in a reaction. " : ""}The zinc atoms left the strip as Zn²⁺ ions, and now they're dissolved in the water.` },
        { id: "reactive", label: "Which metal is more reactive?", kind: "choice", choices: ["Copper", "Zinc", "They're the same"], right: "Zinc", help: () => "Zinc replaced copper, but copper couldn't replace zinc. The one that does the replacing is more reactive, so it's zinc." },
      ],
    },
    // ------------------------------------------------ ranking
    {
      id: "grid",
      part: "rank",
      say: [show("You know zinc beats copper. Now find where three more metals belong: magnesium, nickel and silver. You have two beakers to test them in.", "ZnSO4"), happy("If a metal reacts, it's more reactive than the metal in the solution. If nothing happens, it's less reactive. Your results go into the table by themselves.")],
      load: onStage("ZnSO4"),
      need: { to: "grid", elements: ["Mg", "Ni", "Ag"], solutions: ["ZnSO4", "CuSO4"] },
      card: { show: "grid" },
      task: "Test Mg, Ni and Ag in both beakers",
      line: show("Drag each strip into the light, then drag the other beaker in and do it again. Clicking them works too. Each strip gets a fresh start.", "Mg"),
      then: [happy("Six tests done! In a real lab, some of these take minutes to show. The hologram speeds them up. With magnesium you'd see some bubbles too, because it also reacts with water a little.")],
    },
    {
      id: "rank-card",
      part: "rank",
      say: [],
      card: { show: "grid" },
      task: "Rank the five metals",
      line: focused("Use your table. A metal that reacts is above the metal in the solution."),
      ask: "Magnesium, zinc, nickel, copper and silver",
      fields: [
        { id: "top", label: "Which is the most reactive?", kind: "choice", choices: ["Zinc", "Nickel", "Magnesium"], right: "Magnesium", help: () => "Magnesium reacted with Zn²⁺ and with Cu²⁺, so it's above both. Nickel couldn't replace zinc, so nickel is below zinc. That puts magnesium at the top." },
        { id: "nickel", label: "Where does nickel belong?", kind: "choice", choices: ["Above zinc", "Between zinc and copper", "Below copper"], right: "Between zinc and copper", help: () => "Nickel did nothing in ZnSO₄, so it's below zinc. It did react in CuSO₄, so it's above copper. It's between them." },
        { id: "bottom", label: "Which is the least reactive?", kind: "choice", choices: ["Silver", "Copper", "Nickel"], right: "Silver", help: () => "Silver did nothing in either beaker, so it's below zinc and below copper. It's at the bottom." },
      ],
      then: [excited("Magnesium, zinc, nickel, copper, silver, from most reactive to least. You just made an activity series from your own data!")],
    },
    // ------------------------------------------------ the activity series
    {
      id: "series-card",
      part: "series",
      say: [
        show("Chemists have done this for many elements. The activity series lists them from most reactive to least reactive. Your five are marked, in the order you found.", "student"),
        show("Here's how to use it. A metal replaces any metal below it on the list. It can't replace one above it. The metal that's by itself is the one that has to be higher.", "student"),
        show("Try it with your first test. Zinc by itself, Zn, went into CuSO₄. Zinc is above copper, so it replaced copper. That's what you saw.", "student"),
      ],
      load: onStage("ZnNO32"),
      card: { show: "series", mark: ["Mg", "Zn", "Ni", "Cu", "Ag"] },
      task: "Predict two reactions with the series",
      line: focused("Find both metals on the list. Is the one by itself higher?"),
      ask: "A strip of metal goes into each solution.",
      fields: [reactField(react("Al", "ZnNO32"), "Al in Zn(NO₃)₂:", "al"), reactField(react("Pb", "MgNO32"), "Pb in Mg(NO₃)₂:", "pb")],
    },
    {
      id: "test-it",
      part: "series",
      say: [],
      ...dip("Al", "ZnNO32"),
      task: "Test it: put aluminum in Zn(NO₃)₂",
      line: show("You predicted that aluminum replaces zinc. Dip it in and find out.", "Al"),
      then: [excited("Zinc on the aluminum, just as the series says! In a real lab, you'd scratch the aluminum first. It has a thin coat of aluminum oxide that keeps it from reacting.")],
    },
    {
      id: "series-again",
      part: "series",
      again: ["rank-card", "series-card"],
      say: [happy("Here's one more prediction, for extra practice.")],
      load: onStage("NiNO32"),
      card: { show: "series" },
      task: "Predict Sn in Ni(NO₃)₂",
      line: focused("Find tin, Sn, and nickel, Ni. Which one is by itself, and is it higher?"),
      ask: "A strip of tin goes into Ni(NO₃)₂(aq).",
      fields: [reactField(react("Sn", "NiNO32"), "What happens?"), reasonField(react("Sn", "NiNO32"), 1)],
      prove: onStage("NiNO32", "Sn"),
    },
    // ------------------------------------------------ equations
    {
      id: "products-card",
      part: "equations",
      say: [
        show("Now let's write what happened. Follow the arrows on the card: zinc goes where copper was, next to the sulfate. Copper is left by itself.", "student"),
        show("Then check the new formula's charges. Zn²⁺ and SO₄²⁻ are 2+ and 2−. They add up to zero with one of each, so it's ZnSO₄.", "student"),
        show("It isn't always one of each. Mg²⁺ with NO₃⁻ is 2+ and 1−, so it takes two nitrates to reach zero: Mg(NO₃)₂. The subscript 2 goes outside the parentheses.", "student"),
      ],
      load: onStage("CuSO4", "Zn"),
      card: { show: "swap", pair: ["Zn", "CuSO4"] },
      task: "Find the products of Al + Ni(NO₃)₂",
      line: focused("Aluminum's ion is Al³⁺, and nitrate is NO₃⁻. What does the new formula need to be neutral?"),
      ask: "Now you: Al + Ni(NO₃)₂",
      fields: [productsField(nickel, 1)],
    },
    {
      id: "silver-dip",
      part: "equations",
      say: [thinking("What about the numbers in front, the coefficients? Do this one first, so you can see what's made.")],
      ...dip("Mg", "AgNO3"),
      task: "Put the magnesium strip in the AgNO₃",
      line: show("Magnesium in silver nitrate. Watch how many Ag⁺ ions it takes to replace each magnesium atom.", "Mg"),
      then: [show("Two Ag⁺ for each Mg! So the products are Mg(NO₃)₂ and silver, Ag. Now let's see if counting atoms gives you the same 2.")],
    },
    {
      id: "silver-numbers",
      part: "equations",
      say: [
        show("Balancing means the same number of each kind of atom on both sides. Change only coefficients, never subscripts. The nitrate stays in one piece, so count NO₃ as one thing.", "student"),
        show("Start with NO₃, because it's in both compounds. AgNO₃ has 1, but Mg(NO₃)₂ has 2. So you need 2 AgNO₃ to have 2 on each side. Follow the arrow on the card.", "student"),
      ],
      card: { show: "count", pair: ["Mg", "AgNO3"] },
      task: "Balance Mg + AgNO₃",
      line: focused("NO₃ first. Then count the Ag that brings along, and match it on the right."),
      ask: equationText(silver, false).replace("2 AgNO₃", "? AgNO₃").replace("2 Ag(s)", "? Ag(s)"),
      fields: numberFields(silver, [1, 3]),
      then: [happy("Mg(s) + 2 AgNO₃(aq) → Mg(NO₃)₂(aq) + 2 Ag(s). Mg: 1 and 1. Ag: 2 and 2. NO₃: 2 and 2. Balanced, and it matches what you saw!")],
    },
    {
      id: "nickel-numbers",
      part: "equations",
      say: [
        happy("Now the aluminum one. Start with NO₃ again. Ni(NO₃)₂ has 2, and Al(NO₃)₃ has 3, so you'll need more than one of each."),
        show("Count up by 2s: 2, 4, 6. Count up by 3s: 3, 6. They meet at 6. That's 3 Ni(NO₃)₂ and 2 Al(NO₃)₃. Then match the metals that are by themselves.", "student"),
      ],
      load: onStage("NiNO32", "Al"),
      card: { show: "count", pair: ["Al", "NiNO32"] },
      task: "Balance Al + Ni(NO₃)₂",
      line: focused("Do the two compounds first. Then count Al and Ni on both sides."),
      ask: equationText(nickel, true),
      fields: numberFields(nickel, [0, 1, 2, 3]),
      then: [excited("2 Al(s) + 3 Ni(NO₃)₂(aq) → 2 Al(NO₃)₃(aq) + 3 Ni(s). That's a hard one, and you balanced it!"), happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    {
      id: "equation-again",
      part: "equations",
      again: ["products-card", "silver-numbers", "nickel-numbers"],
      say: [happy("Here's one more equation, for extra practice.")],
      load: onStage("AgNO3"),
      card: { show: "count", pair: ["Zn", "AgNO3"], hide: true },
      task: "Write the equation for Zn + AgNO₃",
      line: focused("Zinc's ion is Zn²⁺, and silver's is Ag⁺. Products first, then the numbers."),
      ask: "Zn(s) + ? AgNO₃(aq)",
      fields: [productsField(react("Zn", "AgNO3"), 2), ...numberFields(react("Zn", "AgNO3"), [1, 3])],
      prove: onStage("AgNO3", "Zn"),
    },
    // ------------------------------------------------ acids
    {
      id: "acid-dip",
      part: "acids",
      say: [show("This beaker has hydrochloric acid, HCl(aq). In water it's H⁺ ions and Cl⁻ ions. Hydrogen isn't a metal, but it's on the activity series too, so metals can replace it.")],
      ...dip("Mg", "HCl"),
      task: "Put the magnesium strip in the HCl",
      line: show("Magnesium is far above hydrogen. Dip it in.", "Mg"),
      then: [
        show("Bubbles! Magnesium took hydrogen's place. The H⁺ ions became hydrogen atoms, the atoms joined in pairs, and H₂ gas floated up."),
        happy("Hydrogen goes in pairs whenever it's by itself. It's one of the diatomic elements: H₂, N₂, O₂, F₂, Cl₂, Br₂ and I₂. So write H₂, never just H."),
      ],
    },
    {
      id: "silver-acid",
      part: "acids",
      say: [],
      ...dip("Ag", "HCl"),
      task: "Put the silver strip in the HCl",
      line: show("Now silver. Find it on the series first, in your notebook. Is it above hydrogen or below?", "Ag"),
      then: [show("No bubbles. Silver is below hydrogen, so it can't replace it. No Rxn. That's one reason silver makes good jewelry.")],
    },
    {
      id: "acid-card",
      part: "acids",
      say: [],
      card: { show: "series", mark: ["H"] },
      task: "Sort four metals, then balance one",
      line: focused("A metal above hydrogen makes bubbles in acid. A metal below it doesn't."),
      ask: "Metals in HCl(aq): Mg(s) + ? HCl(aq) → MgCl₂(aq) + H₂(g)",
      fields: [acidField(["Ni", "Cu", "Al", "Au"]), ...numberFields(acid, [1])],
    },
    // ------------------------------------------------ halogens
    {
      id: "chlorine-dip",
      part: "halogens",
      say: [
        show("Last kind. The halogens, F, Cl, Br, I and At, are nonmetals, and their ions are negative. They have their own activity series, in the same order as on the periodic table.", "viewer"),
        show("A halogen can't replace a metal. It replaces another halogen, the negative ion in the compound. This beaker has potassium bromide, KBr."),
      ],
      ...dip("Cl", "KBr"),
      task: "Add chlorine, Cl₂, to the KBr",
      line: show("Click the bottle of chlorine water to add some. Watch the Br⁻ ions.", "Cl"),
      then: [
        show("It turned orange. That's bromine, Br₂. The chlorine atoms became Cl⁻ ions, and the Br⁻ ions became bromine atoms."),
        show("The bromine atoms joined in pairs, as Br₂. Chlorine is above bromine, so it took its place: Cl₂ + 2 KBr → 2 KCl + Br₂."),
      ],
    },
    {
      id: "iodine-dip",
      part: "halogens",
      say: [],
      ...dip("I", "KBr"),
      task: "Add iodine, I₂, to the KBr",
      line: show("Now iodine, in a fresh beaker of KBr.", "I"),
      then: [show("The water has iodine's own brown color, but the ions didn't change. Iodine is below bromine, so it can't replace it. No Rxn.")],
    },
    {
      id: "halogen-card",
      part: "halogens",
      say: [],
      load: onStage("NaI"),
      card: { show: "series", halogens: true },
      task: "Predict Br₂ + NaI, and balance it",
      line: focused("Find bromine and iodine on the halogens' own list."),
      ask: "Bromine, Br₂, is added to NaI(aq).",
      fields: [halogenField(iodide, 1), ...numberFields(iodide, [1, 2])],
      prove: onStage("NaI", "Br"),
      then: [happy("Br₂ + 2 NaI → 2 NaBr + I₂. Two iodines on the left, because I₂ needs a pair.")],
    },
    {
      id: "halogen-again",
      part: "halogens",
      again: ["acid-card", "halogen-card"],
      say: [happy("Here's one more, for extra practice.")],
      load: onStage("MgI2"),
      card: { show: "series", halogens: true },
      task: "Predict Cl₂ + MgI₂",
      line: focused("Which halogen is by itself, and is it higher?"),
      ask: "Chlorine, Cl₂, is added to MgI₂(aq).",
      fields: [halogenField(react("Cl", "MgI2"), 2)],
      prove: onStage("MgI2", "Cl"),
    },
    ...mysterySteps(seed),
  ];
}

/** Free play: what a mix does, in words. */
export function dipFacts(stage: Stage): string[] {
  if (!stage.element) return ["Put something in the beaker. Will it react?"];
  const r = react(stage.element, stage.solution);
  if (r.element === r.other) return ["That's the same element as in the solution, so there's nothing to replace. No Rxn."];
  const facts = [whyText(r), ...(r.reacts ? [equationText(r)] : [])];
  if (r.element === "Al") facts.push("In a real lab, scratch the aluminum first: its thin oxide coat keeps it from reacting.");
  if (r.reacts && isSolid(r.made)) facts.push(`${r.made.formula} doesn't dissolve, so a real strip soon gets a white coat that slows it down.`);
  return facts;
}
