import type { Briefing } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { excited, focused, happy, show, type Field, type Say, type Step } from "../guided/engine";
import { times } from "../ions/chem";
import { alone, cap, elementOf, equationText, ion, isSolid, react, solutionOf, whyText, type ElementId } from "../metals/chem";
import { onStage, type Need, type Shown, type Stage } from "../metals/stage";
import { SORT, centerState, electronsText, formulaOf, halfOf, halfText, ionicText, oxyanion, oxygenTotal, redoxOf, signed, type Half, type OxyanionId, type Pair, type Redox, type SortId } from "./chem";

// The guided run, as data: Unit 8's two days of redox notes, in their order
// and with their steps, on the activity series lab's table. Every step shows
// or teaches before it asks, and a wrong answer is met with what the mistake
// was (docs/labs/redox-lab.md). Scored questions avoid the notes' examples.

/** The picture on the card beside the hologram. */
export type Card =
  /** Who loses electrons and who gains them. */
  | { show: "trade"; pair: Pair }
  /** The seven rules for oxidation states. */
  | { show: "rules" }
  /** Finding the state that isn't in the rules, worked. */
  | { show: "solve"; ion: OxyanionId }
  /** An equation with each oxidation state over it, and what changed. */
  | { show: "states"; pair: Pair; /** What the changes mean is the question. */ hide?: boolean }
  /** Which one is the agent of what. */
  | { show: "agents"; pair: Pair }
  /** The two half-reactions, with the charges added up under each. */
  | { show: "halves"; pair: Pair }
  /** The half-reactions multiplied, cancelled and added. `hide`: the numbers are the question. */
  | { show: "join"; pair: Pair; hide?: boolean }
  | null;

export type PartId = "trade" | "states" | "changes" | "agents" | "halves" | "balance" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "trade", name: "Trading electrons" },
  { id: "states", name: "Oxidation states" },
  { id: "changes", name: "Before and after" },
  { id: "agents", name: "Agents" },
  { id: "halves", name: "Half-reactions" },
  { id: "balance", name: "Balancing electrons" },
  { id: "mystery", name: "Mystery questions" },
];
export type LabStep = Step<Stage, Need, Card, PartId>;

export const TITLE = "Redox: following the electrons";
export const BRIEFING: Briefing = {
  goal: { text: "Watch electrons move from one element to another, keep track of them with numbers, and use them to balance an equation." },
  why: [{ text: "Batteries, rust and the fire on a stove all run on electrons changing hands. By the end you'll be able to say who loses them, who gains them, and how many." }],
  ideas: [
    { term: "Electron, e⁻", text: "a tiny particle with a 1− charge." },
    { term: "Ion", text: "an atom, or a group of atoms, with a charge." },
    { term: "Single replacement", text: "a reaction in which one element replaces another in a compound." },
    { term: "Activity series", text: "a list of elements from most to least reactive. An element replaces any element below it." },
  ],
  plan: [{ text: "See who loses and gains electrons, learn oxidation states, compare them before and after, name the agents, write half-reactions, balance with electrons, then answer seven mystery questions." }],
};
export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! You've put metals in solutions before. This time we're following the electrons.", mood: "happy", gesture: "wave" },
  { text: "This hologram table takes what's in a beaker and shows it magnified, down to the atoms and ions. The water isn't drawn. The displays over it say what's happening. Drag the table to turn it!", mood: "confident", gesture: "point", at: "viewer" },
];

const rotate = <T,>(xs: readonly T[], by: number) => [...xs.slice(by % xs.length), ...xs.slice(0, by % xs.length)];
const nameOf = (id: ElementId) => elementOf(id).name;
const symbol = (id: ElementId) => elementOf(id).symbol;
/** What a half-reaction says happened to one atom. */
const went = (h: Half) => `${symbol(h.id)} went from ${signed(h.states[0])} to ${signed(h.states[1])}`;
const OX = "Oxidized";
const RED = "Reduced";
const SAME = "No change";
const lost = (h: Half) => (h.kind === "oxidation" ? "lost" : "gained");
const each = (h: Half) => Math.abs(h.states[1] - h.states[0]);

// ---------------------------------------------------------------- fields used more than once

const whichHalf = (h: Half) => (h.kind === "oxidation" ? "Losing electrons is oxidation (LEO)" : "Gaining electrons is reduction (GER)");
/** Each one's fate: oxidized, reduced or neither. */
function fateField(what: string, h: Half | null, id: string): Field {
  return {
    id,
    label: `${what} was`,
    kind: "choice",
    choices: [OX, RED, SAME],
    right: h ? (h.kind === "oxidation" ? OX : RED) : SAME,
    help: () => (h ? `Each ${what} ${lost(h)} ${electronsText(each(h))}. ${whichHalf(h)}, so it was ${h.kind === "oxidation" ? "oxidized" : "reduced"}.` : `${what} is the same before and after. It didn't lose or gain any electrons.`),
  };
}
function whoField({ ox, red, same }: Redox, kind: Half["kind"], turn: number): Field {
  const [h, o] = kind === "oxidation" ? [ox, red] : [red, ox];
  const word = kind === "oxidation" ? "oxidized" : "reduced";
  return {
    id: kind === "oxidation" ? "oxidized" : "reduced",
    label: `What is ${word}?`,
    kind: "choice",
    choices: rotate([h.from, o.from, same], turn),
    right: h.from,
    help: (g) => `${g === o.from ? `${o.from} is the one that ${lost(o)} electrons. ` : g === same ? `${same} is the same on both sides, so it isn't either one. ` : ""}${h.from} becomes ${h.to}. It ${lost(h)} electrons, and ${kind === "oxidation" ? "LEO: Lose Electrons, Oxidation" : "GER: Gain Electrons, Reduction"}.`,
  };
}
const EIGHTS = [6, 4, 7, 5, 2, 3] as const;
/** The state of the middle atom in an ion such as SO₄²⁻. */
function centerField(id: OxyanionId, turn: number): Field {
  const o = oxyanion(id);
  const [x, all] = [centerState(o), oxygenTotal(o)];
  const zero = -all;
  // The usual mistakes: making it add up to 0, or the ion's own charge.
  const wrong = [zero, o.charge, ...EIGHTS].filter((n) => n !== x).slice(0, 2);
  return {
    id: "center",
    label: `Oxidation state of ${o.symbol} in ${formulaOf(o)}`,
    kind: "choice",
    choices: rotate([x, ...wrong].map(signed), turn),
    right: signed(x),
    help: (g) => `${g === signed(zero) ? `That adds up to 0, but it has to add up to the ion's charge, ${signed(o.charge)}. ` : g === signed(o.charge) ? "That's the whole ion's charge, not one atom's. " : ""}Each O is −2, and ${o.oxygens} × (−2) = ${signed(all)}. So x + (${signed(all)}) = ${signed(o.charge)}, and x = ${signed(x)}.`,
  };
}
function stateField(h: Half): Field {
  const to = signed(h.states[1]);
  const ionState = [...h.states].find((n) => n !== 0)!;
  return {
    id: h.kind === "oxidation" ? "up" : "down",
    label: `${symbol(h.id)} goes from ${signed(h.states[0])} to`,
    kind: "choice",
    choices: [signed(-ionState), "0", signed(ionState)],
    right: to,
    help: () => (h.states[1] === 0 ? `Afterward it's ${h.to}, an element by itself, so its oxidation state is 0.` : `Afterward it's the ion ${h.to}, and an ion's oxidation state is its charge: ${to}.`),
  };
}
function agentField({ ox, red, same }: Redox, which: "reducing" | "oxidizing", turn: number): Field {
  const [h, o] = which === "reducing" ? [ox, red] : [red, ox];
  return {
    id: "agent",
    label: `What is the ${which} agent?`,
    kind: "choice",
    choices: rotate([h.from, o.from, same], turn),
    right: h.from,
    help: (g) =>
      `${g === o.from ? `${o.from} is ${o.kind === "oxidation" ? "oxidized" : "reduced"}, which makes it the ${which === "reducing" ? "oxidizing" : "reducing"} agent. ` : g === same ? `${same} doesn't change, so it isn't an agent. ` : ""}${which === "reducing" ? `The reducing agent gives electrons away, so it's the one that's oxidized: ${h.from}.` : `The oxidizing agent takes electrons, so it's the one that's reduced: ${h.from}.`}`,
  };
}
/** Right, and the two usual mistakes: electrons on the wrong side, and the whole thing backward. */
function halfField(h: Half, turn: number, label = `${h.kind === "oxidation" ? "Oxidation" : "Reduction"} half-reaction`, id = `half-${h.kind}`): Field {
  const [a, b] = [times(h.n[0], h.from), times(h.n[1], h.to)];
  const e = electronsText(h.electrons);
  const right = halfText(h);
  const wrongSide = h.kind === "oxidation" ? `${a} + ${e} → ${b}` : `${a} → ${b} + ${e}`;
  const backward = h.kind === "oxidation" ? `${b} + ${e} → ${a}` : `${b} → ${a} + ${e}`;
  const [left, after] = [h.n[0] * h.charges[0], h.n[1] * h.charges[1]];
  return {
    id,
    label,
    kind: "choice",
    choices: rotate([right, wrongSide, backward], turn),
    right,
    help: (g) =>
      `${g === wrongSide ? "The electrons are on the wrong side, so the charges don't match. " : g === backward ? `That one runs backward: here, ${h.from} is what you start with. ` : ""}${h.from} is ${h.kind === "oxidation" ? "oxidized, so the electrons it loses go on the product side" : "reduced, so the electrons it gains go on the reactant side"}: ${right}. The charge is ${signed(h.kind === "oxidation" ? left : left - h.electrons)} on both sides${h.kind === "oxidation" ? `: ${signed(after)} and −${h.electrons} make ${signed(after - h.electrons)}` : `: ${signed(left)} and −${h.electrons} make ${signed(left - h.electrons)}`}.`,
  };
}
const byText = (x: Redox) => `${symbol(x.ox.id)}'s half-reaction loses ${x.ox.electrons}e⁻, and ${symbol(x.red.id)}'s gains ${x.red.electrons}e⁻. The smallest number both ${x.ox.electrons} and ${x.red.electrons} go into is ${x.electrons}.`;
/** What to multiply each half-reaction by. */
function byFields(x: Redox): Field[] {
  return [x.ox, x.red].map((h, i) => ({
    id: i === 0 ? "by-ox" : "by-red",
    label: `Multiply ${symbol(h.id)}'s half-reaction by`,
    kind: "number",
    right: String(x.by[i]),
    help: () => `${byText(x)} ${x.electrons} ÷ ${h.electrons} = ${x.by[i]}, so multiply ${symbol(h.id)}'s by ${x.by[i]}.`,
  }));
}
/** The balanced ionic equation, a box in front of each formula. */
function ionicField(x: Redox): Field {
  const scaled = (h: Half, k: number) => halfText({ ...h, n: [h.n[0] * k, h.n[1] * k], electrons: h.electrons * k });
  return {
    id: "ionic",
    label: "Balance it (a box left empty is a 1)",
    kind: "equation",
    parts: x.parts,
    arrow: 2,
    right: x.n.join(","),
    help: () => `${byText(x)} So multiply: ${scaled(x.ox, x.by[0])}, and ${scaled(x.red, x.by[1])}. Add them, and the ${electronsText(x.electrons)} cancel: ${ionicText(x)}.`,
  };
}
function chargeField(x: Redox): Field {
  const [a, b] = [x.n[0] * x.ox.charges[0], x.n[1] * x.red.charges[0]];
  const one = x.red.charges[0];
  return {
    id: "charge",
    label: "Total charge on each side",
    kind: "choice",
    choices: [...new Set([0, one, x.charge])].map(signed),
    right: signed(x.charge),
    help: (g) => `${g === signed(one) ? "That's the charge of only one ion. " : g === "0" ? "It doesn't have to be 0. It has to be the same on both sides. " : ""}Before the arrow: ${x.n[0]} × ${x.ox.charges[0]} and ${x.n[1]} × (${signed(one)}) make ${signed(a + b)}. After it: ${x.n[2]} × (${signed(x.ox.charges[1])}) and ${x.n[3]} × ${x.red.charges[1]} make ${signed(a + b)}.`,
  };
}
const YES = "Redox";
const NO = "Not redox";
function sortHelp(id: SortId): string {
  const { change, keeps } = SORT[id];
  if (change) return `${change.symbol} by itself is 0. In the compound it's ${signed(change.to)}. An oxidation state changed, so it's redox.`;
  return `${keeps.map((k) => `${k.symbol} is ${signed(k.state)}`).join(", ")}, before and after. Nothing changed, so it isn't redox. The ions only switched partners.`;
}
const sortField = (id: SortId, label: string = SORT[id].text, field: string = id): Field => ({ id: field, label, kind: "choice", choices: [YES, NO], right: SORT[id].change ? YES : NO, help: () => sortHelp(id) });

// ---------------------------------------------------------------- the mystery questions

/** None is one of the notes' examples, or practiced in the run. */
const WHO: Pair[] = [["Zn", "NiNO32"], ["Fe", "AgNO3"], ["Sn", "CuSO4"]];
const CENTERS: OxyanionId[] = ["SO3", "ClO4", "BrO3"];
const SORTS: SortId[] = ["barium", "oxide", "fluoride", "lead"];
const AGENTS: Pair[] = [["Mg", "ZnSO4"], ["Zn", "PbNO32"], ["Mg", "FeCl2"]];
const HALVES: Pair[] = [["Al", "CuSO4"], ["Al", "ZnSO4"], ["Al", "HCl"]];
const NUMBERS: Pair[] = [["Al", "SnCl2"], ["Al", "PbNO32"], ["Al", "FeCl2"]];
const HALOGEN: Pair[] = [["Br", "KI"], ["Br", "NaI"], ["Cl", "NaI"]];
export const MYSTERY_PAIRS = { who: WHO, agents: AGENTS, halves: HALVES, numbers: NUMBERS, halogens: HALOGEN };

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const turn = () => Math.floor(random() * 3);
  const line = focused("This one counts. Take your time, then press Check.");
  const [who, agent, half, numbers, hal] = [WHO, AGENTS, HALVES, NUMBERS, HALOGEN].map(pick);
  const [center, sort] = [pick(CENTERS), pick(SORTS)];
  const which = random() < 0.5 ? "reducing" : "oxidizing";
  const { change, keeps } = SORT[sort];
  const [xw, xa, xh, xn, xl] = [who, agent, half, numbers, hal].map(redoxOf);
  const goesIn = ([e, s]: Pair) => `A strip of ${nameOf(e)} goes into ${solutionOf(s).formula}(aq), and it reacts.`;
  // Why it is or isn't: what really happens, against what only looks like a reason.
  const reason = change ? `${change.symbol} goes from ${signed(change.from)} to ${signed(change.to)}.` : "No oxidation state changes.";
  const others = change ? ["No oxidation state changes.", "It makes a compound."] : [`${keeps[0].symbol} goes from ${signed(keeps[0].state)} to 0.`, "It makes a solid."];
  return [
    {
      id: "mystery-who",
      part: "mystery",
      tests: "trade",
      say: [happy("You've got all the pieces. Last part: seven mystery questions. These count toward your score. Each gets one check, and then I'll explain it, right or wrong."), happy("They only use what you've already done, and you can open your notebook any time.")],
      load: onStage(who[1]),
      task: "Mystery 1 of 7: who loses, who gains?",
      line,
      ask: goesIn(who),
      fields: [whoField(xw, "oxidation", turn()), whoField(xw, "reduction", turn())],
      final: true,
      prove: onStage(who[1], who[0]),
    },
    {
      id: "mystery-state",
      part: "mystery",
      tests: "states",
      say: [],
      task: "Mystery 2 of 7: find an oxidation state",
      line: focused("O is −2. Everything adds up to the ion's charge."),
      ask: `An ion with ${oxyanion(center).oxygens} oxygen atoms: ${formulaOf(oxyanion(center))}`,
      fields: [centerField(center, turn())],
      final: true,
    },
    {
      id: "mystery-sort",
      part: "mystery",
      tests: "agents",
      say: [],
      task: "Mystery 3 of 7: is it redox?",
      line: focused("Find each element's oxidation state on both sides. Does any change?"),
      ask: SORT[sort].text,
      fields: [sortField(sort, "Is it redox?", "redox"), { id: "why", label: "How do you know?", kind: "choice", choices: rotate([reason, ...others], turn()), right: reason, help: (g) => `${g === "It makes a solid." || g === "It makes a compound." ? "That's true, but it doesn't decide it. Redox means electrons moved. " : ""}${sortHelp(sort)}` }],
      final: true,
    },
    {
      id: "mystery-agent",
      part: "mystery",
      tests: "agents",
      say: [],
      load: onStage(agent[1]),
      task: `Mystery 4 of 7: the ${which} agent`,
      line,
      ask: goesIn(agent),
      fields: [agentField(xa, which, turn())],
      final: true,
      prove: onStage(agent[1], agent[0]),
    },
    {
      id: "mystery-half",
      part: "mystery",
      tests: "halves",
      say: [],
      load: onStage(half[1]),
      task: "Mystery 5 of 7: write a half-reaction",
      line,
      ask: goesIn(half),
      fields: [halfField(xh.ox, turn(), `Which is ${nameOf(half[0])}'s half-reaction?`, "half")],
      final: true,
      prove: onStage(half[1], half[0]),
    },
    {
      id: "mystery-numbers",
      part: "mystery",
      tests: "balance",
      say: [],
      load: onStage(numbers[1]),
      task: "Mystery 6 of 7: balance with electrons",
      line: focused("Write both half-reactions on paper first. Make the electrons match."),
      ask: `${cap(nameOf(numbers[0]))} in ${solutionOf(numbers[1]).formula}(aq)`,
      fields: [ionicField(xn), { id: "electrons", label: "How many electrons moved in all?", kind: "number", right: String(xn.electrons), help: () => `${byText(xn)} So ${xn.electrons} electrons move in all.` }],
      final: true,
      prove: onStage(numbers[1], numbers[0]),
    },
    {
      id: "mystery-halogen",
      part: "mystery",
      tests: "agents",
      say: [],
      load: onStage(hal[1]),
      task: "Mystery 7 of 7: a halogen",
      line: focused("Last one. Think about what each halogen starts as, and what it becomes."),
      ask: equationText(react(hal[0], hal[1])),
      fields: [
        whoField(xl, "oxidation", turn()),
        {
          id: "role",
          label: `In this reaction, ${alone(hal[0])} is`,
          kind: "choice",
          choices: ["the oxidizing agent", "the reducing agent", "neither one"],
          right: "the oxidizing agent",
          help: () => `${alone(hal[0])} becomes ${ion(hal[0])}: ${went(xl.red)}. It gained electrons, so it was reduced. The one that's reduced is the oxidizing agent.`,
        },
      ],
      final: true,
      prove: onStage(hal[1], hal[0]),
    },
  ];
}

// ---------------------------------------------------------------- the run

const dip = ([element, solution]: Pair): Pick<LabStep, "load" | "need"> => ({ load: onStage(solution), need: { to: "dip", element, solution } });
const ZN_CU: Pair = ["Zn", "CuSO4"];
const ZN_H: Pair = ["Zn", "HCl"];
const NI_AG: Pair = ["Ni", "AgNO3"];
const CL_BR: Pair = ["Cl", "KBr"];
const MG_SN: Pair = ["Mg", "SnCl2"];
const MG_AG: Pair = ["Mg", "AgNO3"];
const AL_NI: Pair = ["Al", "NiNO32"];
const FE_CU: Pair = ["Fe", "CuSO4"];
const AL_AG: Pair = ["Al", "AgNO3"];
const FATES = ["ox", "red"];

/** Every step after Salty's opening. `seed` chooses the mystery questions. */
export function makeSteps(seed: number): LabStep[] {
  const [znCu, znH, niAg, clBr, mgSn, alNi, feCu, alAg] = [ZN_CU, ZN_H, NI_AG, CL_BR, MG_SN, AL_NI, FE_CU, AL_AG].map(redoxOf);
  const acidIon = halfOf("H", "reduction");
  return [
    // ------------------------------------------------ losing and gaining
    {
      id: "zinc-copper",
      part: "trade",
      say: [show("You've seen this one: zinc replaces copper. The solution is CuSO₄, so it's Cu²⁺ ions and SO₄²⁻ ions in water. This time, watch only the yellow dots. They're electrons.")],
      ...dip(ZN_CU),
      task: "Put the zinc strip in the CuSO₄",
      line: show("Drag the zinc strip into the light to put it in the beaker, or just click it. Where do the electrons start, and where do they end up?", "Zn"),
      then: [
        show("Each zinc atom lost 2 electrons. Electrons are negative, so losing 2 of them left it with a 2+ charge: Zn²⁺. Losing electrons is called oxidation. The zinc was oxidized."),
        show("Each Cu²⁺ ion gained those 2 electrons, and they canceled its charge. Now it's a copper atom, Cu. Gaining electrons is called reduction. The Cu²⁺ was reduced."),
        happy("To remember which is which: LEO the lion says GER. Lose Electrons, Oxidation. Gain Electrons, Reduction."),
        happy("One can't lose electrons unless another gains them, so the two always happen together. That's why it's called redox: reduction and oxidation."),
      ],
    },
    {
      id: "trade-card",
      part: "trade",
      say: [],
      card: { show: "trade", pair: ZN_CU },
      task: "Say what happened to each one",
      line: focused("LEO says GER. The picture on the card shows which way the electrons went."),
      ask: "Zinc in CuSO₄",
      fields: [fateField("Zn", znCu.ox, "zn"), fateField("Cu²⁺", znCu.red, "cu"), fateField("SO₄²⁻", null, "so4")],
      off: FATES,
    },
    {
      id: "zinc-acid",
      part: "trade",
      say: [show("Now an acid. HCl(aq) is H⁺ ions and Cl⁻ ions in water. Watch where the electrons go this time.")],
      ...dip(ZN_H),
      off: FATES,
      task: "Put the zinc strip in the HCl",
      line: show("Dip the zinc in the acid, and follow the electrons.", "Zn"),
      then: [show("Bubbles! Each H⁺ gained 1 electron and became a hydrogen atom. The atoms joined in pairs and floated up as H₂ gas.")],
    },
    {
      id: "acid-card",
      part: "trade",
      say: [],
      task: "Find what was oxidized and reduced",
      line: focused("Who lost electrons, and who gained them?"),
      ask: "Zn + 2 HCl → ZnCl₂ + H₂",
      fields: [whoField(znH, "oxidation", 1), whoField(znH, "reduction", 2)],
      off: FATES,
      then: [happy("Zinc is oxidized again. But a nonmetal's ion can be reduced too, not only a metal's.")],
    },
    // ------------------------------------------------ oxidation states
    {
      id: "rules-card",
      part: "states",
      say: [
        show("You can't always watch the electrons. So chemists give each atom an oxidation state: a number that says how many electrons it has lost or gained. Lost 2 is +2. Gained 1 is −1. Neither is 0.", "student"),
        show("These rules tell you the number. An element by itself is 0. An ion made of one atom is its charge. In compounds, O is usually −2 and H is usually +1.", "student"),
        show("One difference to notice: a charge is written 2+, with the number first. An oxidation state is written +2, with the sign first.", "student"),
      ],
      card: { show: "rules" },
      task: "Use the rules for three atoms",
      line: focused("For each one, find the rule that fits it."),
      ask: "What's the oxidation state?",
      fields: [
        { id: "alone", label: "Ag in a piece of silver, Ag(s)", kind: "choice", choices: ["+1", "0", "−1"], right: "0", help: (g) => `${g === "+1" ? "That's the silver ion, Ag⁺. " : ""}Silver metal is an element by itself. Rule 1: it's 0.` },
        { id: "ion", label: "The ion Al³⁺", kind: "choice", choices: ["+3", "0", "−3"], right: "+3", help: () => "It's an ion made of one atom. Rule 2: its oxidation state is its charge, 3+, so it's +3. It lost 3 electrons." },
        { id: "oxygen", label: "O in CO₂", kind: "choice", choices: ["−4", "0", "−2"], right: "−2", help: (g) => `${g === "−4" ? "That's both O atoms together. An oxidation state is for one atom. " : g === "0" ? "It's 0 only when oxygen is by itself, as O₂. Here it's in a compound. " : ""}Rule 6: O in a compound is usually −2.` },
      ],
    },
    {
      id: "solve-card",
      part: "states",
      say: [
        show("What about an atom with no rule of its own, like N in nitrate, NO₃⁻? Use the last rule: everything adds up to the total charge. Call the unknown x.", "student"),
        show("Follow the arrows. There are 3 O atoms, and each is −2. That's 3 × (−2) = −6. The ion's charge is 1−, so x + (−6) = −1. Add 6 to both sides: x = +5.", "student"),
        show("That doesn't mean a real 5+ charge on the nitrogen. Inside an ion like this, atoms share electrons. Oxidation states are a way to keep count.", "student"),
      ],
      card: { show: "solve", ion: "NO3" },
      task: "Find S in SO₄²⁻",
      line: focused("Same steps as the example: the O atoms first, then what's left for S."),
      ask: "Now you: sulfate, SO₄²⁻",
      fields: [
        { id: "oxygens", label: "All 4 O atoms add up to", kind: "choice", choices: ["−2", "−6", "−8"], right: "−8", help: (g) => `${g === "−2" ? "That's only one of them. " : ""}Each O is −2, and there are 4: 4 × (−2) = −8.` },
        centerField("SO4", 1),
      ],
      then: [happy("S is +6: +6 and −8 make −2, the ion's charge. You'll use nitrate and sulfate a lot, so here's a shortcut. If the whole ion stays the same, so does every atom in it.")],
    },
    {
      id: "solve-again",
      part: "states",
      again: ["rules-card", "solve-card"],
      say: [happy("Here's one more, for extra practice.")],
      card: { show: "solve", ion: "NO3" },
      task: "Find C in CO₃²⁻",
      line: focused("How much do the 3 O atoms add up to? Then what does C have to be?"),
      ask: "Carbonate, CO₃²⁻",
      fields: [centerField("CO3", 2)],
    },
    // ------------------------------------------------ before and after
    {
      id: "nickel-silver",
      part: "changes",
      say: [show("Now put the two ideas together. Here's silver nitrate, AgNO₃, and a strip of nickel. Nickel is above silver on the activity series, so it reacts.")],
      ...dip(NI_AG),
      off: FATES,
      task: "Put the nickel strip in the AgNO₃",
      line: show("Dip it in. You'll use numbers to say what happened to each element.", "Ni"),
      then: [show("Silver coats the strip, and nickel ions are in the water: Ni + 2 AgNO₃ → Ni(NO₃)₂ + 2 Ag.")],
    },
    {
      id: "states-card",
      part: "changes",
      say: [
        show("Here's the method, with zinc and copper sulfate. First, find any ion that's the same on both sides. Sulfate is SO₄²⁻ before and after. It didn't change, so set it aside.", "student"),
        show("Next, write the oxidation state of everything else, on both sides. Then compare. Zn went from 0 to +2. Cu went from +2 to 0.", "student"),
        show("When the number goes up, the atom lost electrons: it's oxidized. When the number goes down, it gained electrons: it's reduced. Reduced means the number got smaller!", "student"),
      ],
      card: { show: "states", pair: ZN_CU },
      off: FATES,
      task: "Compare before and after",
      line: focused("Set aside the ion that stays the same. Then use the rules for Ni and Ag."),
      ask: "Now you: Ni + 2 AgNO₃ → Ni(NO₃)₂ + 2 Ag",
      fields: [
        { id: "same", label: "Which ion is the same on both sides?", kind: "choice", choices: ["Ag⁺", "NO₃⁻", "Ni²⁺"], right: "NO₃⁻", help: (g) => `${g === "Ag⁺" ? "Ag⁺ becomes silver metal, Ag. " : g === "Ni²⁺" ? "Ni²⁺ is only there after. Before, it's nickel metal, Ni. " : ""}Nitrate is NO₃⁻ in AgNO₃, and it's still NO₃⁻ in Ni(NO₃)₂.` },
        stateField(niAg.ox),
        stateField(niAg.red),
      ],
    },
    {
      id: "fate-card",
      part: "changes",
      say: [],
      card: { show: "states", pair: NI_AG, hide: true },
      off: FATES,
      task: "Say what each change means",
      line: focused("Up means it lost electrons. Down means it gained them."),
      ask: "Nickel in AgNO₃",
      fields: [
        { ...fateField("Ni", niAg.ox, "ni"), help: () => "Ni went from 0 up to +2. The number goes up when an atom loses electrons, so it was oxidized." },
        { ...fateField("Ag⁺", niAg.red, "ag"), help: () => "Ag went from +1 down to 0. The number goes down when it gains electrons, so it was reduced." },
        { id: "electrons", label: "How many electrons does each Ni atom lose?", kind: "number", right: "2", help: () => "From 0 to +2 is a change of 2, so each Ni atom loses 2 electrons." },
      ],
      then: [happy("You found all of that from numbers alone. Your notebook keeps the method and the rules."), happy("This is a good place for a break if you need one. Your place is saved, here and at every step.")],
    },
    {
      id: "changes-again",
      part: "changes",
      again: ["states-card", "fate-card"],
      say: [happy("Here's one more, for extra practice.")],
      load: onStage("CuSO4"),
      off: FATES,
      task: "Compare Fe + CuSO₄",
      line: focused("SO₄²⁻ is the same on both sides. What about Fe and Cu?"),
      ask: "Fe + CuSO₄ → FeSO₄ + Cu",
      fields: [stateField(feCu.ox), stateField(feCu.red), { ...fateField("Fe", feCu.ox, "fe"), help: () => "Fe went from 0 up to +2. The number goes up when an atom loses electrons, so it was oxidized." }],
      prove: onStage("CuSO4", "Fe"),
    },
    // ------------------------------------------------ agents
    {
      id: "chlorine-dip",
      part: "agents",
      say: [show("It isn't always the metal that changes. This is potassium bromide, KBr: K⁺ ions and Br⁻ ions. The bottle is chlorine, Cl₂, dissolved in water.")],
      ...dip(CL_BR),
      off: FATES,
      task: "Add chlorine, Cl₂, to the KBr",
      line: show("Click the bottle of chlorine water to add some. Which way do the electrons go?", "Cl"),
      then: [show("The electrons went from the Br⁻ ions to the chlorine atoms. Cl₂ became Cl⁻, and Br⁻ became Br₂, which is orange. K⁺ didn't change.")],
    },
    {
      id: "agent-card",
      part: "agents",
      say: [
        show("Two more names. Zinc gave its electrons to Cu²⁺, so zinc caused the reduction. That makes zinc the reducing agent. It reduces something else, and it's oxidized itself.", "student"),
        show("Cu²⁺ took the electrons, so it caused the oxidation. It's the oxidizing agent, and it's reduced itself. An agent does it to the other one, like a travel agent, who sends someone else on a trip.", "student"),
      ],
      card: { show: "agents", pair: ZN_CU },
      off: FATES,
      task: "Find the agents in Cl₂ + KBr",
      line: focused("First, who lost electrons and who gained them? Then the agents."),
      ask: "Now you: Cl₂ + 2 KBr → 2 KCl + Br₂",
      fields: [whoField(clBr, "oxidation", 2), whoField(clBr, "reduction", 1), agentField(clBr, "oxidizing", 0)],
    },
    {
      id: "sort-card",
      part: "agents",
      say: [
        show("Is every reaction redox? No. Take NaCl + AgNO₃ → NaNO₃ + AgCl. Na is +1 before and after. Ag is +1, Cl is −1, and nitrate stays nitrate. No number changed, so no electrons moved.", "student"),
        show("The ions only switched partners. That's a double replacement, and it isn't redox. A quick clue that it is redox: an element is by itself on one side and in a compound on the other.", "student"),
      ],
      task: "Sort two reactions",
      line: focused("Does any oxidation state change? Look for an element by itself."),
      ask: "Redox, or not?",
      fields: [sortField("salt"), { id: "swap", label: "K₂SO₄(aq) + BaCl₂(aq) → BaSO₄(s) + 2 KCl(aq)", kind: "choice", choices: [YES, NO], right: NO, help: () => "K is +1, Ba is +2, Cl is −1 and sulfate stays sulfate, before and after. Nothing changed, so it isn't redox. The ions only switched partners." }],
    },
    {
      id: "agent-again",
      part: "agents",
      again: ["agent-card", "sort-card"],
      say: [happy("Here's one more, for extra practice.")],
      load: onStage("CuSO4"),
      card: { show: "agents", pair: ZN_CU },
      off: FATES,
      task: "Find the reducing agent in Fe + CuSO₄",
      line: focused("The reducing agent gives its electrons away."),
      ask: "Fe + CuSO₄ → FeSO₄ + Cu",
      fields: [agentField(feCu, "reducing", 1)],
      prove: onStage("CuSO4", "Fe"),
    },
    // ------------------------------------------------ half-reactions
    {
      id: "halves-card",
      part: "halves",
      say: [
        show("A half-reaction shows only one side of the trade, with its electrons written in. Oxidation: Zn → Zn²⁺ + 2e⁻. The electrons were lost, so they're on the product side.", "student"),
        show("Reduction: Cu²⁺ + 2e⁻ → Cu. The electrons were gained, so they're on the reactant side, with what takes them.", "student"),
        show("Check the charge under each. 0 on the left, and +2 with −2 makes 0 on the right. Atoms have to balance, and charge does too.", "student"),
      ],
      load: onStage(MG_SN[1], MG_SN[0]),
      off: FATES,
      card: { show: "halves", pair: ZN_CU },
      task: "Write both halves of Mg + Sn²⁺",
      line: focused("Watch the hologram: magnesium, in tin(II) chloride. Mg becomes Mg²⁺, and Sn²⁺ becomes Sn."),
      ask: "Now you: Mg + SnCl₂ → MgCl₂ + Sn",
      fields: [halfField(mgSn.ox, 1), halfField(mgSn.red, 2)],
    },
    {
      id: "hydrogen-half",
      part: "halves",
      say: [
        show("Hydrogen needs one more step, because it goes in pairs: H₂. Balance the atoms first. It takes 2 H⁺ to make one H₂.", "student"),
        show("Then balance the charge. On the left, two H⁺ make +2. On the right, H₂ is 0. How many electrons bring the left down to 0?", "student"),
      ],
      load: onStage("HCl", "Zn"),
      off: FATES,
      task: "Finish the half-reaction for H⁺",
      line: focused("Atoms first, then charge. Each e⁻ is 1−."),
      ask: "? H⁺ + ? e⁻ → H₂",
      fields: [
        { id: "atoms", label: "How many H⁺?", kind: "number", right: String(acidIon.n[0]), help: () => "H₂ has 2 H atoms, so it takes 2 H⁺." },
        { id: "electrons", label: "How many electrons?", kind: "number", right: String(acidIon.electrons), help: () => `Two H⁺ have a charge of +2 together. 2 electrons add −2, which makes 0, the same as H₂: ${halfText(acidIon)}.` },
      ],
      then: [happy("2 H⁺ + 2e⁻ → H₂. Atoms balanced, then charge.")],
    },
    {
      id: "half-again",
      part: "halves",
      again: ["halves-card", "hydrogen-half"],
      say: [happy("Here's one more, for extra practice.")],
      card: { show: "halves", pair: ZN_CU },
      task: "Write both halves of Al + Ag⁺",
      line: focused("Aluminum becomes Al³⁺. Silver starts as Ag⁺."),
      ask: "Al + 3 AgNO₃ → Al(NO₃)₃ + 3 Ag",
      fields: [halfField(alAg.ox, 2), halfField(alAg.red, 0)],
    },
    // ------------------------------------------------ balancing with electrons
    {
      id: "magnesium-silver",
      part: "balance",
      say: [show("Last idea: use the electrons to balance the whole equation. Here's magnesium, in silver nitrate. Watch how many Ag⁺ ions come to each Mg atom.")],
      ...dip(MG_AG),
      task: "Put the magnesium strip in the AgNO₃",
      line: show("Dip it in, and count.", "Mg"),
      then: [show("Two Ag⁺ for each Mg. A magnesium atom loses 2 electrons, but an Ag⁺ can gain only 1. So it takes two of them.")],
    },
    {
      id: "silver-join",
      part: "balance",
      say: [
        show("On paper: write both half-reactions. Mg loses 2e⁻. Ag⁺ gains only 1e⁻. The electrons lost have to equal the electrons gained, so multiply all of silver's half-reaction by 2.", "student"),
        show("Now both have 2e⁻, one on each side, so they cancel. Add up what's left: Mg + 2 Ag⁺ → Mg²⁺ + 2 Ag. Follow the arrows from each number to where it goes.", "student"),
        show("Then check it. Atoms: 1 Mg and 2 Ag on each side. Charge: two Ag⁺ make +2 on the left, and Mg²⁺ is +2 on the right. The two sides match, so it's balanced.", "student"),
      ],
      card: { show: "join", pair: MG_AG },
      task: "Match the electrons for Al + Ni²⁺",
      line: focused("Al loses 3, and Ni²⁺ gains 2. What number can both reach?"),
      ask: "Now you: Al → Al³⁺ + 3e⁻ and Ni²⁺ + 2e⁻ → Ni",
      fields: byFields(alNi),
      then: [happy("2 × 3 is 6, and 3 × 2 is 6. So 6 electrons are lost, and 6 are gained.")],
    },
    {
      id: "nickel-join",
      part: "balance",
      say: [],
      load: onStage(AL_NI[1], AL_NI[0]),
      card: { show: "join", pair: AL_NI, hide: true },
      task: "Balance Al + Ni²⁺",
      line: focused("Multiply everything in each half-reaction, cancel the electrons, then add."),
      ask: ionicText(alNi, true),
      fields: [ionicField(alNi), chargeField(alNi)],
      then: [excited(`${ionicText(alNi)}. Atoms match, and it's +6 on both sides. That's a hard one, and you balanced it!`), happy("NO₃⁻ isn't in it, because it never changed. An ion that's there but doesn't take part is a spectator ion.")],
    },
    {
      id: "join-again",
      part: "balance",
      again: ["silver-join", "nickel-join"],
      say: [happy("Here's one more, for extra practice. This time it's Al and Ag⁺.")],
      load: onStage(AL_AG[1]),
      card: { show: "join", pair: AL_AG, hide: true },
      task: "Balance Al + Ag⁺",
      line: focused("Al loses 3 electrons. Each Ag⁺ gains 1."),
      ask: ionicText(alAg, true),
      fields: [...byFields(alAg), ionicField(alAg)],
      prove: onStage(AL_AG[1], AL_AG[0]),
    },
    ...mysterySteps(seed),
  ];
}

// ---------------------------------------------------------------- the displays, and free play

/** What each display over the hologram says. A null value: it's switched off, because it's the question. */
export function displaysOf({ solution, element }: Stage, off: readonly string[]): [Shown, Shown, Shown] {
  const s = solutionOf(solution);
  const pair = element && react(element, solution).reacts && element !== react(element, solution).other ? redoxOf([element, solution]) : null;
  const say = (d: string, h: Half | undefined) => (off.includes(d) ? null : h ? h.from : element ? "nothing" : "nothing yet");
  return [
    { title: "In the beaker", value: `${element ? `${alone(element)} + ` : ""}${s.formula}` },
    { title: "Oxidized", value: say("ox", pair?.ox) },
    { title: "Reduced", value: say("red", pair?.red) },
  ];
}
/** Free play: what a mix does, in words. */
export function redoxFacts({ solution, element }: Stage): string[] {
  if (!element) return ["Put something in the beaker. Who will lose electrons?"];
  const r = react(element, solution);
  if (r.element === r.other) return ["That's the same element as in the solution, so there's nothing to replace. No electrons move for good."];
  if (!r.reacts) return [whyText(r), "No oxidation state changes."];
  const x = redoxOf([element, solution]);
  return [
    `${went(x.ox)}: it's oxidized, and ${x.ox.from} is the reducing agent.`,
    `${went(x.red)}: it's reduced, and ${x.red.from} is the oxidizing agent.`,
    `Balanced: ${ionicText(x)}. Electrons moved: ${x.electrons}. ${isSolid(r.made) ? `${x.same} joins the ${x.ox.to} as a solid, ${r.made.formula}, but it isn't oxidized or reduced` : `Spectator ion: ${x.same}`}.`,
  ];
}
