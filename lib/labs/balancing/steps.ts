import type { Briefing } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { excited, focused, happy, show, thinking, type Field, type Say, type Step } from "../guided/engine";
import { checkText, countIn, equationText, isBalanced, leftCount, mistake, ones, order, pieceText, pretty, solve, speciesOf, tally, type ElementId, type EqId, type PieceId } from "./chem";
import { onStage, type Need, type Stage } from "./stage";

// The guided run, as data: the class's Unit 5 notes on balancing, with models
// to build. Every step shows or teaches before it asks, and a wrong answer is
// met with what the student's own numbers give (docs/labs/balancing-lab.md).
// The mystery questions use equations that are in neither the notes, the
// problem set nor the lesson.

/** The picture on the card beside the light. */
export type Card =
  /** Each piece's count on both sides, as in the notes, for what's on the bench. */
  | { show: "counts" }
  /** The notes' four steps. `at`: the one being done. */
  | { show: "steps"; at?: 1 | 2 | 3 | 4 }
  /** What each number in 2 H₂O means. */
  | { show: "numbers" }
  /** Water beside hydrogen peroxide. */
  | { show: "names" }
  /** Reading a formula with parentheses. */
  | { show: "groups" }
  | null;

export type PartId = "atoms" | "coefficients" | "order" | "odd" | "groups" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "atoms", name: "Atoms in, atoms out" },
  { id: "coefficients", name: "Coefficients, not subscripts" },
  { id: "order", name: "One element at a time" },
  { id: "odd", name: "Counts that won't match" },
  { id: "groups", name: "Groups that stay together" },
  { id: "mystery", name: "Mystery questions" },
];
export type LabStep = Step<Stage, Need, Card, PartId>;

export const TITLE = "Balancing equations";
export const BRIEFING: Briefing = {
  goal: { text: "Build reactions out of atoms, run them, and fix the ones where atoms have nowhere to go." },
  why: [{ text: "A reaction only rearranges atoms. It never makes or destroys one. By the end you'll be able to balance an equation so that every atom going in comes out." }],
  ideas: [
    { term: "Chemical equation", text: "what reacts → what's made." },
    { term: "Coefficient", text: "the number in front of a formula. It says how many of that particle." },
    { term: "Subscript", text: "the small number inside a formula. It says how many of that atom are in one particle." },
    { term: "Balanced", text: "the same number of each kind of atom on both sides." },
  ],
  plan: [{ text: "Balance equations with atom models, learn which element to start with, work through odd counts and groups like nitrate, then answer seven mystery questions." }],
};
export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to build reactions out of atoms and find out why equations have to balance.", mood: "happy", gesture: "wave" },
  { text: "This is a hologram table. In the light is a plan for a reaction. The solid balls on the left are the reactants, the atoms you start with. The empty outlines on the right are the products, what you want to make.", mood: "confident", gesture: "point", at: "viewer" },
];

const rotate = <T,>(xs: readonly T[], by: number) => [...xs.slice(by % xs.length), ...xs.slice(0, by % xs.length)];

// ---------------------------------------------------------------- fields used more than once

/** How to get there, one piece at a time, in the notes' order. */
const PATHS: Partial<Record<EqId, string>> = {
  propyne: "Start with C: 3 on the left, so 3 CO₂. Then H: 4 on the left, so 2 H₂O. O is last: the right has 6 + 2 = 8 O, so 4 O₂.",
  cyclohexane: "Start with C: 6 on the left, so 6 CO₂. Then H: 12 on the left, so 6 H₂O. O is last: the right has 12 + 6 = 18 O, so 9 O₂.",
  chlorate: "K and Cl match already. O comes 3 at a time on the left (3, 6) and 2 at a time on the right (2, 4, 6). Both reach 6 with 2 KClO₃ and 3 O₂. Now there are 2 K and 2 Cl on the left, so 2 KCl.",
  phosphorus: "O comes 2 at a time on the left (2, 4, 6, 8, 10) and 5 at a time on the right (5, 10). Both reach 10 with 5 O₂ and 2 P₂O₅. Now there are 4 P on the right, so 4 P.",
  barium: "Count NO₃ as one piece: 2 on the left, so 2 KNO₃. That makes 2 K on the right, and there are 2 K on the left. SO₄ and Ba match with one of each.",
  ethane: "Start with C: 2 on the left, so 2 CO₂. Then H: 6 on the left, so 3 H₂O. O is last: the right has 4 + 3 = 7 O. O₂ brings 2 at a time, so that would take 3½. Double every number: 2 C₂H₆, 7 O₂, 4 CO₂ and 6 H₂O.",
  chloride: "Cl comes 2 at a time on the left (2, 4, 6) and 3 at a time on the right (3, 6). Both reach 6 with 3 Cl₂ and 2 PCl₃. Now there are 2 P on the right, so 2 P.",
  fluoride: "There are 2 N on the left, so 2 NF₃. That's 6 F on the right, and F₂ brings 2 at a time, so 3 F₂.",
  manganese: "There are 3 Mn on the right, so 3 Mn. There are 4 O on the right, and O₂ brings 2 at a time, so 2 O₂.",
  ethylene: "Start with C: 2 on the left, so 2 CO₂. Then H: 4 on the left, so 2 H₂O. O is last: the right has 4 + 2 = 6 O, so 3 O₂.",
  butene: "Start with C: 4 on the left, so 4 CO₂. Then H: 8 on the left, so 4 H₂O. O is last: the right has 8 + 4 = 12 O, so 6 O₂.",
  isoprene: "Start with C: 5 on the left, so 5 CO₂. Then H: 8 on the left, so 4 H₂O. O is last: the right has 10 + 4 = 14 O, so 7 O₂.",
  rust: "Start with Cl: 3 on the left, so 3 NaCl. That needs 3 Na, so 3 NaOH. Then O and H are 3 on each side.",
  sulfate: "Count SO₄ as one piece: 3 on the left, so 3 BaSO₄. That needs 3 Ba, so 3 BaCl₂. Al: 2 on the left, so 2 AlCl₃. Then Cl is 6 on each side.",
  iodide: "Count NO₃ as one piece: 2 on the left, so 2 KNO₃. That needs 2 K, so 2 KI. Then I is 2 on each side.",
  roasting: "Start with Fe: 2 on the right, so 2 FeS. Then S: 2 on the left, so 2 SO₂. O is last: the right has 3 + 4 = 7 O. O₂ brings 2 at a time, so that would take 3½. Double every number: 4 FeS, 7 O₂, 2 Fe₂O₃ and 4 SO₂.",
  zinc: "Zn and S match already. O is last: the right has 1 + 2 = 3 O. O₂ brings 2 at a time, so that would take 1½. Double every number: 2 ZnS, 3 O₂, 2 ZnO and 2 SO₂.",
  butadiene: "Start with C: 4 on the left, so 4 CO₂. Then H: 6 on the left, so 3 H₂O. O is last: the right has 8 + 3 = 11 O. O₂ brings 2 at a time, so that would take 5½. Double every number: 2 C₄H₆, 11 O₂, 8 CO₂ and 6 H₂O.",
};
function equationField(eq: EqId): Field {
  const how = `${PATHS[eq]} ${checkText(eq)}`;
  const n = (given: string) => given.split(",").map(Number);
  return {
    id: "equation",
    label: "Fill in the coefficients (empty box = 1)",
    kind: "equation",
    parts: speciesOf(eq).map((s) => pretty(s.formula)),
    arrow: leftCount(eq),
    right: solve(eq).join(","),
    // Balanced but not smallest: the way there isn't the trouble.
    help: (g) => (isBalanced(eq, n(g)) ? `${mistake(eq, n(g))} That's ${equationText(eq, solve(eq))}.` : `${mistake(eq, n(g))} ${how}`),
    how,
  };
}
/** How many of one atom are in, say, 3 CO₂. `why`: how the formula gives the number in one particle. */
function countField(id: string, n: number, formula: string, atom: ElementId, why: string): Field {
  const each = countIn(formula, atom);
  const what = `${n} ${pretty(formula)}`;
  const how = `One ${pretty(formula)} has ${each} ${atom}${why}.${n === 1 ? "" : ` There are ${n} of them, so ${n} × ${each} = ${n * each}.`}`;
  return {
    id,
    label: `How many ${atom} atoms are in ${what}?`,
    kind: "number",
    right: String(n * each),
    help: (g) => `${n > 1 && g === String(each) ? `That's how many are in just one ${pretty(formula)}. ` : g === String(n + each) ? "Multiply the numbers instead of adding them. " : ""}${how}`,
    how,
  };
}

// ---------------------------------------------------------------- the mystery questions

const CHECKS: { eq: EqId; n: readonly number[] }[] = [
  { eq: "so3", n: [2, 1, 2] },
  { eq: "no2", n: [1, 1, 2] },
  { eq: "lime", n: [1, 1, 1] },
  { eq: "laughing", n: [1, 1, 1] },
];
const COUNTS: { n: number; formula: string; atoms: [ElementId, string][] }[] = [
  { n: 2, formula: "Mg(NO3)2", atoms: [["N", ": 1 in each NO₃, and there are 2 NO₃"], ["O", ": 3 in each NO₃, and there are 2 NO₃"]] },
  { n: 2, formula: "Al2(SO4)3", atoms: [["S", ": 1 in each SO₄, and there are 3 SO₄"], ["O", ": 4 in each SO₄, and there are 3 SO₄"]] },
  { n: 3, formula: "Pb(NO3)2", atoms: [["N", ": 1 in each NO₃, and there are 2 NO₃"], ["O", ": 3 in each NO₃, and there are 2 NO₃"]] },
];
const SIMPLE: EqId[] = ["chloride", "fluoride", "manganese"];
const BURNING: EqId[] = ["ethylene", "butene", "isoprene"];
const GROUPED: EqId[] = ["rust", "sulfate", "iodide"];
const HARD: EqId[] = ["roasting", "zinc", "butadiene"];

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const turn = () => Math.floor(random() * 3);
  const line = focused("This one counts. Take your time, then press Check.");
  const check = pick(CHECKS);
  const rows = tally(check.eq, check.n);
  const off = rows.find((t) => t.left !== t.right);
  const reason = (p: PieceId) => `The ${p} atoms don't match.`;
  const ALL = "Every element matches.";
  const counted = `Count each side: ${rows.map((t) => `${pieceText(t.piece)} is ${t.left} on the left and ${t.right} on the right`).join(", and ")}. ${off ? "So it isn't balanced." : "So it's balanced."}`;
  const count = pick(COUNTS);
  const balance = (id: string, k: number, eq: EqId, tests: PartId, task: string, say: Say = line): LabStep => ({
    id,
    part: "mystery",
    tests,
    say: [],
    load: onStage(eq),
    off: ["counts"],
    task: `Mystery ${k} of 7: ${task}`,
    line: say,
    ask: equationText(eq, null, true),
    fields: [equationField(eq)],
    final: true,
    prove: onStage(eq, solve(eq), true),
  });
  return [
    {
      id: "mystery-check",
      part: "mystery",
      tests: "atoms",
      say: [happy("You've got every piece now. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("The first three are quick. You can open your notebook any time: the four steps are in there.")],
      load: onStage(check.eq, check.n),
      off: ["counts"],
      task: "Mystery 1 of 7: is it balanced?",
      line,
      ask: equationText(check.eq, check.n, true),
      fields: [
        { id: "balanced", label: "Is this equation balanced?", kind: "choice", choices: ["Yes", "No"], right: off ? "No" : "Yes", help: () => counted },
        { id: "why", label: "How do you know?", kind: "choice", choices: rotate([ALL, ...rows.map((t) => reason(t.piece))], turn()), right: off ? reason(off.piece) : ALL, help: () => counted },
      ],
      final: true,
      prove: onStage(check.eq, check.n, true),
    },
    {
      id: "mystery-count",
      part: "mystery",
      tests: "groups",
      say: [],
      task: "Mystery 2 of 7: count the atoms",
      line: focused("Coefficient, subscripts and parentheses all count here."),
      ask: `Think about ${count.n} ${pretty(count.formula)}.`,
      fields: count.atoms.map(([atom, why]) => countField(atom, count.n, count.formula, atom, why)),
      final: true,
    },
    {
      id: "mystery-trap",
      part: "mystery",
      tests: "coefficients",
      say: [],
      load: onStage("potash"),
      off: ["counts"],
      task: "Mystery 3 of 7: find the mistake",
      line,
      ask: "To balance K + Cl₂ → KCl, a student wrote K + Cl₂ → KCl₂.",
      fields: [
        {
          id: "mistake",
          label: "What's true about that?",
          kind: "choice",
          choices: rotate(["It's wrong. KCl₂ isn't potassium chloride, KCl.", "It's fine. The atoms match now.", "It's wrong. Cl₂ should be changed to Cl."], turn()),
          right: "It's wrong. KCl₂ isn't potassium chloride, KCl.",
          help: (g) => `${g.startsWith("It's fine") ? "The atoms do match, but the substance changed. " : "Changing Cl₂ to Cl changes a subscript too. "}A subscript is part of what a substance is, so it can't be changed. Only coefficients can: 2 K + Cl₂ → 2 KCl.`,
        },
      ],
      final: true,
      prove: onStage("potash", solve("potash"), true),
    },
    balance("mystery-simple", 4, pick(SIMPLE), "odd", "balance it"),
    balance("mystery-burning", 5, pick(BURNING), "order", "balance a burning reaction"),
    balance("mystery-groups", 6, pick(GROUPED), "groups", "balance it"),
    balance("mystery-hard", 7, pick(HARD), "odd", "the hardest one", focused("Last one, and it's a tough one. If a number comes out with a half, you know what to do.")),
  ];
}

// ---------------------------------------------------------------- the run

/** Every step after Salty's opening. `seed` chooses the mystery questions. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ atoms in, atoms out
    {
      id: "magnesium-run",
      part: "atoms",
      say: [show("Here's magnesium burning in oxygen: Mg + O₂ → MgO. Magnesium and oxygen go in, and magnesium oxide, a white powder, comes out.")],
      load: onStage("magnesium"),
      need: { to: "run" },
      task: "Press React and watch the atoms",
      line: show("Let's try one of each. Press React, and every atom will fly to an outline of its own kind.", "switch"),
      then: [
        show("One O atom has nowhere to go. O₂ brings 2 O atoms, but one MgO only has room for 1."),
        thinking("Could that atom just disappear? No. Matter can't be created or destroyed. That's the Law of Conservation of Matter. So this plan can't be right yet."),
      ],
    },
    {
      id: "magnesium-fix",
      part: "atoms",
      say: [],
      load: onStage("magnesium"),
      need: { to: "solve" },
      card: { show: "counts" },
      task: "Give every atom a place",
      line: show("Use the + and − buttons to change how many of each you have. When the counts match, press React to test it.", "switch"),
      then: [
        excited("Every atom has a place! The equation is balanced: 2 Mg + O₂ → 2 MgO."),
        show("Look at the displays, too. The mass going in equals the mass coming out, because they're the same atoms, just rearranged."),
      ],
    },
    {
      id: "numbers-card",
      part: "atoms",
      say: [show("The numbers you changed are coefficients. They say how many of each particle. If there's just one, like the O₂, you don't write the 1.", "student"), show("The small numbers are subscripts. They say how many of an atom are inside one particle. To count atoms, multiply the two.", "student")],
      card: { show: "numbers" },
      task: "Count some atoms",
      line: focused("Coefficient times subscript. No subscript after an atom means 1."),
      ask: "Two quick counts",
      fields: [countField("oxygen", 3, "O2", "O", ", from the subscript"), countField("hydrogen", 2, "NH3", "H", ", from the subscript")],
    },
    // ------------------------------------------------ coefficients, not subscripts
    {
      id: "trap",
      part: "coefficients",
      say: [show("Next: hydrogen and oxygen make water. With one of each, an O atom is left over again."), thinking("Here's a shortcut a lot of people try. What if you just write a small 2 after the O, so the product is H₂O₂? Then both O atoms have a place.")],
      load: onStage("water", ones("water"), true),
      need: { to: "subscript" },
      task: "Try the shortcut: write H₂O₂",
      line: show("Press “Write H₂O₂ instead” and see what you get.", "viewer"),
      then: [
        show("The atoms do match. But read the name: H₂O₂ is hydrogen peroxide. It bleaches hair and cleans cuts, and you can't drink it. It isn't water!", "viewer"),
        happy("A subscript is part of what a substance is. Change it, and you have a different substance. So to balance, change coefficients only, never subscripts."),
      ],
    },
    {
      id: "water-fix",
      part: "coefficients",
      say: [],
      load: onStage("water"),
      need: { to: "solve" },
      card: { show: "counts" },
      task: "Balance it the right way",
      line: show("Now make real water. Change the coefficients until every atom has a place, then press React.", "switch"),
      then: [excited("2 H₂ + O₂ → 2 H₂O. That's real water, and nothing is left over!")],
    },
    {
      id: "coefficient-card",
      part: "coefficients",
      say: [],
      card: { show: "names" },
      task: "Coefficient or subscript?",
      line: focused("Three quick questions about what you just saw."),
      ask: "Water, H₂O, and hydrogen peroxide, H₂O₂",
      fields: [
        { id: "two", label: "Which one means two water molecules?", kind: "choice", choices: ["H₂O₂", "2 H₂O", "H₄O₂"], right: "2 H₂O", help: (g) => `${g === "2 H₂O" || !g ? "" : `${g} changes the subscripts, so it isn't water. `}The number in front says how many: 2 H₂O is two water molecules.` },
        { id: "change", label: "To balance an equation, you can change…", kind: "choice", choices: ["only coefficients", "only subscripts", "either one"], right: "only coefficients", help: () => "Changing a subscript makes a different substance, the way H₂O becomes H₂O₂. Only the coefficients can change." },
{
          id: "same",
          label: "In 2 H₂ + O₂ → 2 H₂O, what's the same on both sides?",
          kind: "choice",
          choices: ["the number of molecules", "the atoms of each element", "both of those"],
          right: "the atoms of each element",
          help: () => "Count the molecules: 3 go in (2 H₂ and 1 O₂), but only 2 come out. Now count the atoms: 4 H and 2 O on each side. Atoms get rearranged into new molecules, so only the atoms have to match.",
        },
      ],
    },
    {
      id: "coefficient-again",
      part: "coefficients",
      again: ["numbers-card", "coefficient-card"],
      say: [happy("Here's one more, for extra practice.")],
      card: { show: "numbers" },
      task: "One more count",
      line: focused("The number in front is how many particles. The small number is how many atoms in each one."),
      ask: "Three molecules of propane, C₃H₈",
      fields: [
        { id: "write", label: "How do you write three propane molecules?", kind: "choice", choices: ["C₉H₂₄", "C₃H₈₃", "3 C₃H₈"], right: "3 C₃H₈", help: () => "The formula stays C₃H₈, because it has to stay propane. How many goes in front: 3 C₃H₈." },
        countField("hydrogen", 3, "C3H8", "H", ", from the subscript"),
      ],
    },
    // ------------------------------------------------ one element at a time
    {
      id: "propane-c",
      part: "order",
      say: [
        show("Now a bigger one: propane, the gas in a barbecue tank. Burning it uses O₂ and makes CO₂ and H₂O. Guessing would take a while, so let's use steps."),
        show("Step 1, count. Step 2, choose where to start: the element in the fewest substances, with H, O and anything by itself last. O is in three substances here. C is only in two, so start with C.", "student"),
      ],
      load: onStage("propane"),
      need: { to: "match", piece: "C", only: [2] },
      card: { show: "counts" },
      task: "Make the C atoms match",
      line: show("There are 3 C on the left. How many CO₂ does it take to give 3 C on the right?", "s2"),
      then: [happy("3 CO₂, so C matches. That's step 3: change one coefficient at a time, then count again.")],
    },
    {
      id: "propane-h",
      part: "order",
      say: [],
      need: { to: "match", piece: "H", only: [3] },
      card: { show: "counts" },
      task: "Now make the H atoms match",
      line: show("There are 8 H on the left, and each H₂O has 2. How many H₂O?", "s3"),
      then: [happy("4 H₂O, so H matches. And C didn't change.")],
    },
    {
      id: "propane-o",
      part: "order",
      say: [show("Now you'll see why O was saved for last. O₂ is oxygen by itself, so its coefficient changes only O. So C and H will stay matched.")],
      need: { to: "solve", only: [1] },
      card: { show: "counts" },
      task: "Make O match, then press React",
      line: show("Count the O on the right, in the CO₂ and the H₂O together. Then change O₂, and press React.", "s1"),
      then: [excited("C₃H₈ + 5 O₂ → 3 CO₂ + 4 H₂O. Step 4 is the check, and the reaction just did it for you: every atom has a place!")],
    },
    {
      id: "ammonia",
      part: "order",
      say: [happy("Your turn to choose where to start. Nitrogen and hydrogen make ammonia, which farms use for fertilizer. The four steps are on the card.")],
      load: onStage("ammonia"),
      need: { to: "solve" },
      card: { show: "steps" },
      task: "Balance N₂ + H₂ → NH₃",
      line: focused("If you get stuck, press “Show me how” under the equation."),
      then: [happy("N₂ + 3 H₂ → 2 NH₃. You got 6 H on each side.")],
    },
    {
      id: "order-card",
      part: "order",
      say: [happy("Now one on paper, without the models. This gas burns hot enough to weld metal.")],
      load: onStage("propyne"),
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance C₃H₄ + O₂ on paper",
      line: focused("C first, then H, and O last. Write your counts on scrap paper."),
      ask: equationText("propyne", null, true),
      fields: [equationField("propyne")],
      prove: onStage("propyne", solve("propyne"), true),
      then: [happy("C₃H₄ + 4 O₂ → 3 CO₂ + 2 H₂O. There it is in the light, with a place for every atom."), happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    {
      id: "order-again",
      part: "order",
      again: ["order-card"],
      say: [happy("Here's one more like it, for extra practice.")],
      load: onStage("cyclohexane"),
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance C₆H₁₂ + O₂ on paper",
      line: focused("C first, then H, and O last."),
      ask: equationText("cyclohexane", null, true),
      fields: [equationField("cyclohexane")],
      prove: onStage("cyclohexane", solve("cyclohexane"), true),
    },
    // ------------------------------------------------ counts that won't match
    {
      id: "alumina",
      part: "odd",
      say: [
        show("Aluminum and oxygen make aluminum oxide, Al₂O₃. Look at the O: it comes 2 at a time on the left, and 3 at a time on the right."),
        show("Adding one more won't fix that. So count up. By 2s: 2, 4, 6. By 3s: 3, 6. The first number they both reach is 6, so make 6 O on each side.", "student"),
      ],
      load: onStage("alumina"),
      need: { to: "solve" },
      card: { show: "counts" },
      task: "Balance Al + O₂ → Al₂O₃",
      line: focused("Get 6 O on each side first. Al is by itself, so save it for last. Then press React."),
      then: [happy("4 Al + 3 O₂ → 2 Al₂O₃. Al was by itself, so changing it at the end didn't change any O.")],
    },
    {
      id: "smallest",
      part: "odd",
      say: [show("Here's a plan where everything already matches: 4 H₂ + 2 O₂ → 4 H₂O. But chemists always use the smallest whole numbers that work.")],
      load: onStage("water", [4, 2, 4]),
      need: { to: "solve" },
      card: { show: "counts" },
      task: "Find the smallest whole numbers",
      line: focused("What number can 4, 2 and 4 all be divided by? Do that, then press React."),
      then: [happy("Divide them all by 2, and you're back to 2 H₂ + O₂ → 2 H₂O. Same recipe, smallest numbers.")],
    },
    {
      id: "sulfide",
      part: "odd",
      say: [
        show("This gas smells like rotten eggs: hydrogen sulfide, H₂S. When it burns, S and H already match with one of each. But O is 2 on the left and 3 on the right."),
        thinking("O₂ always brings 2 O at a time. To get 3, you'd need one and a half O₂, and there's no such thing as half a molecule."),
        show("So double everything. Then the right has 6 O instead of 3, and you can get 6 by adding 2s.", "student"),
      ],
      load: onStage("sulfide"),
      need: { to: "solve", double: true },
      card: { show: "counts" },
      task: "Double everything, then fix the O",
      line: focused("Press “Double everything.” Then change O₂ until O matches, and press React."),
      then: [happy("2 H₂S + 3 O₂ → 2 SO₂ + 2 H₂O."), happy("On paper you can write the half, 3/2 O₂, and then multiply every coefficient by 2. It's the same trick.")],
    },
    {
      id: "double-card",
      part: "odd",
      say: [happy("Your turn with that trick, on paper. Ethane is part of natural gas, and it burns like propane did.")],
      load: onStage("ethane"),
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance C₂H₆ + O₂ on paper",
      line: focused("C first, then H, and O last. If O needs a half, double every number."),
      ask: equationText("ethane", null, true),
      fields: [equationField("ethane")],
      prove: onStage("ethane", solve("ethane"), true),
    },
    {
      id: "odd-card",
      part: "odd",
      say: [happy("One more on paper, with no half this time. This is a way to make oxygen in a lab: heat potassium chlorate, KClO₃.")],
      load: onStage("chlorate"),
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance KClO₃ → KCl + O₂ on paper",
      line: focused("O comes 3 at a time on the left and 2 at a time on the right. Count up until both reach the same number."),
      ask: equationText("chlorate", null, true),
      fields: [equationField("chlorate")],
      prove: onStage("chlorate", solve("chlorate"), true),
    },
    {
      id: "odd-again",
      part: "odd",
      again: ["odd-card", "double-card"],
      say: [happy("Here's one more like it, for extra practice.")],
      load: onStage("phosphorus"),
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance P + O₂ → P₂O₅ on paper",
      line: focused("O comes 2 at a time and 5 at a time. P is by itself, so save it for last."),
      ask: equationText("phosphorus", null, true),
      fields: [equationField("phosphorus")],
      prove: onStage("phosphorus", solve("phosphorus"), true),
    },
    // ------------------------------------------------ groups
    {
      id: "silver",
      part: "groups",
      say: [
        show("Some atoms travel as a group. Nitrate, NO₃, stays in one piece through this whole reaction. So the light shows it as one big ball, and you can count it as one thing."),
        show("In Ca(NO₃)₂, the 2 outside the parentheses means two whole NO₃ groups.", "student"),
      ],
      load: onStage("silver"),
      need: { to: "solve" },
      card: { show: "counts" },
      task: "Balance it, with NO₃ as one piece",
      line: focused("Silver nitrate and calcium chloride. Start with NO₃ or Cl, and count the groups, not their N and O."),
      then: [excited("2 AgNO₃ + CaCl₂ → 2 AgCl + Ca(NO₃)₂. Counting groups is a lot quicker than counting every O!")],
    },
    {
      id: "group-card",
      part: "groups",
      say: [show("Sometimes you do need every atom. The subscript outside the parentheses multiplies everything inside them.", "student")],
      card: { show: "groups" },
      task: "Count inside the parentheses",
      line: focused("Inside first, times the number outside, times the coefficient."),
      ask: "Parentheses, then a coefficient",
      fields: [countField("nitrate", 1, "Ba(NO3)2", "O", ": 3 in each NO₃, and there are 2 NO₃"), countField("hydroxide", 2, "Fe(OH)3", "H", ": 1 in each OH, and there are 3 OH")].map((f) => ({ ...f, label: f.label.replace("in 1 ", "in one ") })),
    },
    {
      id: "antacid",
      part: "groups",
      say: [
        show("This is an antacid tablet, Mg(OH)₂, working on stomach acid, HCl. Watch out: here the OH doesn't stay in one piece. It picks up an H and becomes water. So count H and O one by one."),
        thinking("And this time, the counts are off. You count the atoms yourself, and React will tell you if you're right."),
      ],
      load: onStage("antacid"),
      need: { to: "solve" },
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance the antacid, counting yourself",
      line: focused("Mg matches already. Start with Cl, and save H and O for last."),
      then: [happy("Mg(OH)₂ + 2 HCl → MgCl₂ + 2 H₂O. You counted that one all by yourself!")],
    },
    {
      id: "lead",
      part: "groups",
      say: [show("The last one with models has two groups: nitrate, NO₃, and phosphate, PO₄. Both stay in one piece. The counts are off again.")],
      load: onStage("lead"),
      need: { to: "solve" },
      off: ["counts"],
      card: { show: "steps" },
      task: "Balance Pb(NO₃)₂ + Na₃PO₄",
      line: focused("Start with Pb: 1 on the left and 3 on the right. Then PO₄, and then the other two."),
      then: [excited("3 Pb(NO₃)₂ + 2 Na₃PO₄ → Pb₃(PO₄)₂ + 6 NaNO₃. That's the biggest one in this lab, and you did it!")],
    },
    {
      id: "group-again",
      part: "groups",
      again: ["group-card"],
      say: [happy("Here's one more with groups, for extra practice.")],
      load: onStage("barium"),
      off: ["counts"],
      card: { show: "groups" },
      task: "Balance K₂SO₄ + Ba(NO₃)₂ on paper",
      line: focused("SO₄ and NO₃ both stay in one piece. Count each as one thing."),
      ask: equationText("barium", null, true),
      fields: [countField("oxygen", 1, "Ba(NO3)2", "N", ": 1 in each NO₃, and there are 2 NO₃"), equationField("barium")].map((f) => ({ ...f, label: f.label.replace("in 1 ", "in one ") })),
      prove: onStage("barium", solve("barium"), true),
    },
    ...mysterySteps(seed),
  ];
}

/** Free play: what's worth knowing about the equation on the bench. */
export function freeFacts({ eq, n }: Stage): string[] {
  const off = mistake(eq, n);
  const first = order(eq);
  return [off ? `Start with ${pieceText(first[0])}. Save ${pieceText(first[first.length - 1])} for last.` : `Balanced: ${equationText(eq, n, true)}`];
}
