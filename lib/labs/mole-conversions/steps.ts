import type { Line } from "../core/guide";
import { seededRandom } from "../core/sim/random";
import { factorText, timesFactor, topOf, unitLeft, unitText, type Chain, type Factor, type Unit } from "./chain";
import type { Bench } from "./model";
import {
  AVOGADRO,
  AVOGADRO_TEXT,
  CLASS_JARS,
  NEW_JARS,
  SUBSTANCES,
  capital,
  formulaOf,
  mass3,
  molarMass,
  molesOf,
  partMass,
  parts,
  particlesOf,
  sci,
  superscript,
  three,
  CO2 as co2,
  type Formula,
  type Substance,
  type SubstanceId,
} from "./substances";

// The guided run, as data: Unit 4's "The Mole & Molar Mass" and "Mole
// Conversions", on the bench of the class's own Mole Measurements lab. Every
// step shows or teaches before it asks, and a wrong answer is met with what
// the mistake was and how to get it right (docs/labs/mole-conversions-lab.md).
// The amounts asked for aren't the class lab's or the problem set's, so this
// gives away neither.

export type Say = Line<Bench>;

export type Field = {
  id: string;
  label: string;
  /** What's right, as it's written. */
  right: string;
  /** Why `given` is wrong, and how to get it right. */
  help: (given: string) => string;
} & (
  | { kind: "choice"; choices: readonly string[] }
  /** Which conversion factor, and which way up. */
  | { kind: "factor"; of: Substance }
  | { kind: "number"; value: number; unit: string; /** How far off, as a share, rounding may leave it. */ within: number }
  /** Scientific notation: given as "1.81e23". */
  | { kind: "sci"; value: number; unit: string }
);

export type Card =
  /** Conversions, with the units crossed out: worked in full, or with the card's boxes still to fill (fields f1, a1, f2, a2, by row). */
  | { show: "chain"; rows: readonly Chain[]; how: "worked" | "fill"; title?: string }
  /** A molar mass, added up from its formula. */
  | { show: "molar"; of: Formula; how: "worked" | "fill" | "data" }
  /** Mass, moles and particles, joined by arrows: the sample in the boat. */
  | { show: "live" }
  /** The three kinds of representative particle, drawn. */
  | { show: "kinds" }
  /** What a question gives, as a short list. */
  | { show: "given"; lines: readonly string[] }
  | null;

export type PartId = "mole" | "molar" | "mass" | "particles" | "both" | "challenge";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "mole", name: "The mole" },
  { id: "molar", name: "Molar mass" },
  { id: "mass", name: "Moles and mass" },
  { id: "particles", name: "Moles and particles" },
  { id: "both", name: "Particles and mass" },
  { id: "challenge", name: "Challenge" },
];

/** A sample to weigh out. */
export type Weigh = {
  of: SubstanceId;
  /** Grams, unrounded. */
  grams: number;
  /** How the card says it: "0.400 mol". */
  amount: string;
  /** The grams are the student's to work out: the card doesn't say them. */
  hideGrams?: boolean;
  /** How to get the grams, for the report and a challenge that's wrong. */
  how: string;
};

export type LabStep = {
  id: string;
  part: PartId;
  say: Say[];
  /** The tracker's task. */
  task: string;
  /** Salty's line while it's the task. */
  line: Say;
  then?: Say[];
  /** What's in the boat as the step begins ("empty": nothing). Left out: whatever was there. */
  load?: { of: SubstanceId; grams: number } | "empty";
  /** Done by one press. */
  press?: "goggles" | "tare";
  /** Done as soon as the boat holds one mole of this. */
  fill?: SubstanceId;
  /** Done when "Check my sample" finds this. */
  weigh?: Weigh;
  /** Done when these are answered. */
  fields?: (b: Bench) => Field[];
  /** Over the answer card. */
  ask?: string;
  card?: (b: Bench) => Card;
  /** A worked example: up while Salty explains it, and there to look back at from the answer card. */
  worked?: Card;
  /** The example is built up as Salty explains: how many of its factors and results are written in during each line of `say`. */
  build?: readonly number[];
  /** One more like this step, with new numbers: only for a student who missed it or was shown how. */
  again?: string;
  /** The particle counter is off until the step is done (what it would show is the question). */
  off?: boolean;
  jars?: readonly SubstanceId[];
  /** Counts toward the score: one try, then the answer is explained. */
  final?: boolean;
};

/** How close a weighed sample must be, in grams: about one pinch. */
export const CLOSE_G = 0.1;

const happy = (text: Say["text"]): Say => ({ text, mood: "happy" });
const excited = (text: Say["text"]): Say => ({ text, mood: "excited", gesture: "cheer" });
const show = (text: Say["text"], at: string): Say => ({ text, mood: "confident", gesture: "point", at });
const teach = (text: Say["text"]): Say => ({ text, mood: "confident" });
const focused = (text: Say["text"]): Say => ({ text, mood: "focused" });

const ONE_MORE = happy("You got there. Let's do one more like it, so it sticks. Then we'll move on.");

const { al, nacl, water, cu, nahco3, citric } = SUBSTANCES;
const M = (s: Formula) => mass3(molarMass(s));

// ---------------------------------------------------------------- the answers, and what a mistake was

const near = (a: number, b: number, share = 0.006) => Math.abs(a - b) <= Math.abs(b) * share + 1e-12;
/** 13 for 13.5: the right number with too few figures left. */
const tooRound = (given: number, value: number) => !near(given, value) && [1, 2].some((f) => near(given, Number(value.toPrecision(f)), 1e-6));

/** The whole conversion in a sentence. */
export const sumOf = (c: Chain) => `${c.start} ${unitText(c.from, c.of)} × (${c.factors.map((f) => factorText(f, c.of)).join(") × (")}) = ${c.result} ${unitText(c.to, c.of)}`;

const chain = (of: Substance, start: string, value: number, from: Unit, factors: readonly Factor[]): Chain & { value: number } => {
  const out = factors.reduce((n, f) => timesFactor(n, f, of), value);
  const to = topOf(factors[factors.length - 1]);
  return { of, start, from, factors, to, value: out, result: to === "p" ? sci(out) : three(out) };
};

const upsideDown = (f: Factor) => f.split("/").reverse().join("/") as Factor;

/** Which factor goes in place `at` of a row. */
function factorField(c: Chain, at: number, id: string): Field {
  const right = c.factors[at];
  const before = c.factors.slice(0, at);
  const now = at === 0 ? c.from : topOf(c.factors[at - 1]);
  const [has, want] = [unitText(now, c.of), unitText(topOf(right), c.of)];
  return {
    id,
    label: c.factors.length > 1 ? (at === 0 ? "First conversion factor" : "Second conversion factor") : "Conversion factor",
    kind: "factor",
    of: c.of,
    right,
    help: (g) =>
      g === upsideDown(right)
        ? `That's the right pair of numbers, upside down. It leaves ${unitLeft(c.from, [...before, g as Factor], c.of)}, so nothing cancels. Put ${has} on the bottom, to cancel ${has}.`
        : `You have ${has} and want ${want}, so you need the factor with both of those in it. Put ${has} on the bottom, to cancel: ${factorText(right, c.of)}.`,
  };
}

/** The number a row comes to. */
function resultField(c: Chain & { value: number }, id: string, startValue: number): Field {
  const unit = unitText(c.to, c.of);
  const label = c.to === "g" ? "Mass" : c.to === "mol" ? "Moles" : `Number of ${c.of.particles}`;
  const sum = `${sumOf(c)}.`;
  if (c.to === "p") return sciField(id, label, c.value, unit, sum, c, startValue);
  // What each factor the wrong way up would give.
  const flipped = c.factors.reduce((n, f) => timesFactor(n, upsideDown(f), c.of), startValue);
  return {
    id,
    label,
    kind: "number",
    value: c.value,
    unit,
    within: 0.006,
    right: c.result,
    help: (g) => `${numberMistake(Number(g), c.value, flipped, c)}${sum}`,
  };
}
function numberMistake(given: number, value: number, flipped: number, c: Chain): string {
  if (tooRound(given, value)) return "You rounded too far. Keep three significant figures. ";
  if (c.factors.length === 1 && near(given, flipped)) return bottomIsMol(c.factors[0]) ? "You divided. The 1 mol is on the bottom here, so multiply. " : "You multiplied. The bigger number is on the bottom here, so divide. ";
  // A power of ten out: a slip with the exponent.
  if (given > 0 && near(given / 10 ** Math.round(Math.log10(given / value)), value)) return "The digits are right, but the decimal point is in the wrong place. " + (c.from === "p" ? "Check the exponents on your calculator. " : "");
  return "";
}
const bottomIsMol = (f: Factor) => f.endsWith("/mol");

function sciField(id: string, label: string, value: number, unit: string, sum: string, c?: Chain, startValue = 0): Field {
  const { c: digits, e } = parts(value);
  return {
    id,
    label,
    kind: "sci",
    value,
    unit,
    right: `${digits}e${e}`,
    help: (g) => {
      const [gc, ge] = g.split("e").map(Number);
      if (near(gc, Number(digits), 0.008) && ge !== e) return `${digits} is right, but the exponent isn't. ${sum}`;
      if (tooRound(gc * 10 ** ge, value)) return `You rounded too far. Keep three significant figures. ${sum}`;
      if (c?.from === "g" && near(gc * 10 ** ge, startValue * AVOGADRO, 0.01)) return `You went straight from grams to ${c.of.particles}. Divide by the molar mass first, to get moles. ${sum}`;
      if (c?.from === "mol" && startValue && near(gc * 10 ** ge, startValue / AVOGADRO, 0.01)) return `You divided. One mole is ${AVOGADRO_TEXT} ${c.of.particles}, so multiply. ${sum}`;
      return sum;
    },
  };
}

/** A molar mass, as its element totals and their sum. */
function molarFields(s: Formula, totals: boolean): Field[] {
  const work = s.parts.map((p) => `${p[1]}(${mass3(partMass([p[0], 1]))})`).join(" + ");
  const fields: Field[] = totals
    ? s.parts.map((p): Field => {
        const one = partMass([p[0], 1]);
        return {
          id: `part-${p[0]}`,
          label: `${p[0]} in the formula`,
          kind: "number",
          value: partMass(p),
          unit: "g/mol",
          within: 0.0005,
          right: mass3(partMass(p)),
          help: (g) =>
            `${p[1] > 1 && near(Number(g), one, 0.001) ? `That's one ${p[0]}. ` : ""}${p[1] === 1 ? `There's no subscript after ${p[0]}, so there's 1` : `The subscript after ${p[0]} is ${p[1]}`}: ${p[1]} × ${mass3(one)} = ${mass3(partMass(p))}.`,
        };
      })
    : [];
  const noSubs = s.parts.reduce((n, [e]) => n + partMass([e, 1]), 0);
  fields.push({
    id: "molar",
    label: `Molar mass of ${formulaOf(s)}`,
    kind: "number",
    value: molarMass(s),
    unit: "g/mol",
    // Rounded to one decimal place is still fine.
    within: 0.0012,
    right: M(s),
    help: (g) => `${near(Number(g), noSubs, 0.001) && noSubs !== molarMass(s) ? "You counted each element once. Multiply each by its subscript first. " : ""}${totals ? s.parts.map((p) => mass3(partMass(p))).join(" + ") : work} = ${M(s)} g/mol.`,
  });
  return fields;
}

/** What's wrong with a sample as an answer to `w` (null: it's right). */
export function whatsOff(w: Weigh, of: SubstanceId | null, grams: number, final = false): string | null {
  const s = SUBSTANCES[w.of];
  if (!of || grams < 0.005) return `The boat is empty. Click the ${s.name} jar to add some.`;
  if (of !== w.of) return `That's ${SUBSTANCES[of].name}. This one needs ${s.name}, ${formulaOf(s)}. Empty the boat and start again.`;
  const by = grams - w.grams;
  if (Math.abs(by) <= CLOSE_G + 0.005) return null;
  if (final) return `You weighed ${grams.toFixed(2)} g. ${w.how}`;
  const size = Math.abs(by) >= 10 ? `about ${Math.abs(by).toFixed(0)} g` : `${Math.abs(by).toFixed(1)} g`;
  return `You have ${grams.toFixed(2)} g, and you want ${three(w.grams)} g. ${by > 0 ? `Take out ${size}.` : `Add ${size} more.`}`;
}

// ---------------------------------------------------------------- the worked examples and the numbers used

const W = {
  molesToMass: chain(nacl, "0.250", 0.25, "mol", ["g/mol"]),
  massToMoles: chain(al, "12.0", 12, "g", ["mol/g"]),
  molesToParticles: chain(water, "0.300", 0.3, "mol", ["p/mol"]),
  particlesToMoles: chain(al, `3.01 × 10${superscript(22)}`, 3.01e22, "p", ["mol/p"]),
  oneSetup: chain(nacl, "10.0", 10, "g", ["mol/g", "p/mol"]),
};
/** Two steps: the first one's answer is what the second starts with. */
const twoSteps = (of: Substance, particles: number) => {
  const first = chain(of, sci(particles), particles, "p", ["mol/p"]);
  const second = chain(of, first.result, first.value, "mol", ["g/mol"]);
  return [first, second] as const;
};
const TWO = twoSteps(water, 4.5e23);

const ALONE = {
  molesToMass: chain(al, "0.400", 0.4, "mol", ["g/mol"]),
  molesToParticles: chain(nacl, "0.450", 0.45, "mol", ["p/mol"]),
  particlesToMoles: chain(water, `9.03 × 10${superscript(22)}`, 9.03e22, "p", ["mol/p"]),
};
const TWO_ALONE = twoSteps(al, 2e23);
/** The same again with new numbers, after a miss. */
const AGAIN = {
  molesToMass: chain(nacl, "0.150", 0.15, "mol", ["g/mol"]),
  massToMoles: chain(al, "15.0", 15, "g", ["mol/g"]),
  molesToParticles: chain(al, "0.700", 0.7, "mol", ["p/mol"]),
  particlesToMoles: chain(al, `1.50 × 10${superscript(24)}`, 1.5e24, "p", ["mol/p"]),
  oneSetup: chain(al, "16.0", 16, "g", ["mol/g", "p/mol"]),
};
const TWO_AGAIN = twoSteps(nacl, 3.5e23);
/** What the balance said for a step the student weighed. */
const readFor = (b: Bench, step: string, otherwise: number) => Number((b.recorded[step]?.grams ?? otherwise).toFixed(2));

const oneRow = (c: Chain & { value: number }, start: number): Field[] => [...c.factors.map((_, i) => factorField(c, i, `f${i + 1}`)), resultField(c, "a1", start)];
const KINDS = ["atoms", "molecules", "formula units"] as const;
const kind = (id: string, name: string, right: (typeof KINDS)[number], why: string): Field => ({ id, label: name, kind: "choice", choices: KINDS, right, help: () => why });
const KIND_FIELDS = [
  kind("al", "Aluminum, Al", "atoms", "Al is an element, and not one of the seven that pair up, so its particles are atoms."),
  kind("nacl", "Sodium chloride, NaCl", "formula units", "Sodium is a metal and chlorine is a nonmetal, so this is an ionic compound. Its particles are formula units."),
  kind("water", "Water, H₂O", "molecules", "Hydrogen and oxygen are both nonmetals, so they're covalently bonded. That makes molecules."),
];
const KIND_AGAIN = [
  kind("cacl2", "Calcium chloride, CaCl₂", "formula units", "Calcium is a metal and chlorine is a nonmetal, so this is an ionic compound. Its particles are formula units."),
  kind("n2", "Nitrogen, N₂", "molecules", "Nitrogen is one of the seven elements that come in pairs. Each N₂ is a molecule of two atoms."),
  kind("fe", "Iron, Fe", "atoms", "Iron is an element, and not one of the seven that pair up, so its particles are atoms."),
];
/** Is it more or less than a mole? Asked before the math, to catch a factor the wrong way up. */
const sizeField = (particles: number): Field => ({
  id: "size",
  label: `Compare it with ${AVOGADRO_TEXT}. Will the answer be more or less than 1 mol?`,
  kind: "choice",
  choices: ["Less than 1 mol", "More than 1 mol"],
  right: particles < AVOGADRO ? "Less than 1 mol" : "More than 1 mol",
  help: () => `One mole is ${AVOGADRO_TEXT}. The exponent in ${sci(particles)} is ${particles < AVOGADRO ? "smaller, so this is less" : "bigger, so this is more"} than one mole.`,
});
const twoRows = ([a, b]: ReturnType<typeof twoSteps>, start: number): Field[] =>
  [factorField(a, 0, "f1"), resultField(a, "a1", start), factorField(b, 0, "f2"), resultField(b, "a2", a.value)].map((f, i) => ({ ...f, label: `${i < 2 ? "Step 1" : "Step 2"}: ${f.label.toLowerCase()}` }));

const SAME = "They're all the same";

// ---------------------------------------------------------------- the challenge

const NAMES = ["Copper", "Sodium bicarbonate", "Citric acid", SAME] as const;
const ten = (s: Substance) => three(molesOf(s, 10));
const compare = (ask: string, label: string, right: string, help: (g: string) => string): Pick<LabStep, "ask" | "fields"> => ({ ask, fields: () => [{ id: "most", label, kind: "choice", choices: NAMES, right, help }] });
/** The last challenge question, one for each time through: equal masses twice, then equal moles. */
const COMPARE = [
  compare("Picture 10.0 g of each of these. Which one has the most particles?", "Most particles in 10.0 g", "Copper", (g) => `${g === SAME ? "Equal masses aren't equal counts. Only equal moles are. " : ""}Copper has the smallest molar mass, so 10.0 g of it is the most moles: ${ten(cu)} mol, against ${ten(nahco3)} and ${ten(citric)}. More moles means more particles.`),
  compare("Picture 10.0 g of each of these. Which one has the fewest particles?", "Fewest particles in 10.0 g", "Citric acid", (g) => `${g === SAME ? "Equal masses aren't equal counts. Only equal moles are. " : ""}Citric acid has the largest molar mass, so 10.0 g of it is the fewest moles: ${ten(citric)} mol, against ${ten(cu)} and ${ten(nahco3)}. Fewer moles means fewer particles.`),
  compare("Picture 0.500 mol of each of these. Which one has the most particles?", "Most particles in 0.500 mol", SAME, () => "Equal moles always have equal numbers of particles, whatever the substance. Their masses are different, not their counts."),
];
/** `round`: how many times it's been redone. Every number is new each time (there are three of each). */
function challengeSteps(seed: number, round: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[(Math.floor(random() * from.length) + round) % from.length];
  const line = focused("This one counts. Take your time, then press Check.");
  const weighMoles = pick([0.2, 0.25, 0.3]);
  const cuMass = chain(cu, three(weighMoles), weighMoles, "mol", ["g/mol"]);
  const sodaG = pick([10.5, 14.2, 17.6]);
  const sodaMoles = chain(nahco3, sodaG.toFixed(2), sodaG, "g", ["mol/g"]);
  const citricMol = pick([0.45, 0.35, 0.55]);
  const citricCount = chain(citric, three(citricMol), citricMol, "mol", ["p/mol"]);
  const cuCount = pick([7.22e23, 4.82e23, 1.26e24]);
  const cuMoles = chain(cu, sci(cuCount), cuCount, "p", ["mol/p"]);
  const sodaCount = pick([8.4e22, 1.2e23, 6.8e22]);
  const sodaMass = chain(nahco3, sci(sodaCount), sodaCount, "p", ["mol/p", "g/mol"]);
  const citricG = pick([15, 21.5, 28.8]);
  const citricParticles = chain(citric, citricG.toFixed(2), citricG, "g", ["mol/g", "p/mol"]);
  const base = { part: "challenge" as const, say: [] as Say[], line, jars: NEW_JARS, off: true, final: true };
  const steps: LabStep[] = [
    {
      ...base,
      id: "final-weigh-moles",
      say: [
        excited("You've done every one of these conversions. Last part: a challenge, with three new jars and the particle counter off."),
        teach("This time nobody tells you which conversion it is. For each one, ask: what do I have, and what do I want?"),
        happy("Seven questions, one check each. Your notebook is yours to use. If some go wrong, you can do the challenge again with new numbers."),
      ],
      line: focused("Work out the mass first, then weigh it out. You get one check, so read the balance before you press it."),
      load: "empty",
      task: "weigh out some copper",
      weigh: { of: "cu", grams: cuMass.value, amount: `${three(weighMoles)} mol`, hideGrams: true, how: `${sumOf(cuMass)}.` },
      card: () => ({ show: "molar", of: cu, how: "data" }),
    },
    {
      ...base,
      id: "final-mass-moles",
      load: { of: "nahco3", grams: sodaG },
      line: focused("I weighed this one for you, so read the balance. This one counts."),
      task: "a sample in the boat",
      ask: `How many moles of sodium bicarbonate are in the boat?`,
      card: () => ({ show: "molar", of: nahco3, how: "data" }),
      fields: () => [...molarFields(nahco3, false), { ...resultField(sodaMoles, "a1", sodaG), label: "Moles in the boat" }],
    },
    {
      ...base,
      id: "final-moles-particles",
      load: "empty",
      task: "a jar of citric acid",
      ask: `How many molecules are in ${three(citricMol)} mol of citric acid?`,
      card: () => ({ show: "given", lines: [`${three(citricMol)} mol of ${formulaOf(citric)}`] }),
      fields: () => [resultField(citricCount, "a1", citricMol)],
    },
    {
      ...base,
      id: "final-particles-moles",
      load: "empty",
      task: "a pile of copper atoms",
      ask: `How many moles is ${sci(cuCount)} atoms of copper?`,
      card: () => ({ show: "given", lines: [`${sci(cuCount)} atoms of ${formulaOf(cu)}`] }),
      fields: () => [resultField(cuMoles, "a1", cuCount)],
    },
    {
      ...base,
      id: "final-weigh-particles",
      load: "empty",
      line: focused("The balance can only weigh grams, so work out how many you need. You get one check."),
      task: "weigh out some sodium bicarbonate",
      weigh: { of: "nahco3", grams: sodaMass.value, amount: `${sci(sodaCount)} formula units`, hideGrams: true, how: `${sumOf(sodaMass)}.` },
      card: () => ({ show: "given", lines: [`Molar mass: ${M(nahco3)} g/mol`] }),
    },
    {
      ...base,
      id: "final-mass-particles",
      load: { of: "citric", grams: citricG },
      line: focused("Read the balance, then work out how many molecules that is."),
      task: "another sample in the boat",
      ask: "How many molecules of citric acid are in the boat?",
      card: () => ({ show: "given", lines: [`${formulaOf(citric)}, molar mass ${M(citric)} g/mol`] }),
      fields: () => [resultField(citricParticles, "a1", citricG)],
    },
    {
      ...base,
      id: "final-compare",
      load: "empty",
      task: "three substances",
      card: () => ({ show: "given", lines: [cu, nahco3, citric].map((s) => `${capital(s.name)}: ${M(s)} g/mol`) }),
      ...COMPARE[round % 3],
    },
  ];
  // Not in the order they were taught, so the last example can't just be copied.
  const order = ["final-weigh-moles", "final-particles-moles", "final-mass-moles", "final-weigh-particles", "final-moles-particles", "final-mass-particles", "final-compare"];
  return order.map((id, i) => {
    const s = steps.find((x) => x.id === id)!;
    return { ...s, task: `Challenge ${i + 1} of 7: ${s.task}` };
  });
}
/** What each challenge question turned out to be, for the report. */
export const CHALLENGE_SKILL: Record<string, string> = {
  "final-weigh-moles": "Moles to mass",
  "final-particles-moles": "Particles to moles",
  "final-mass-moles": "Mass to moles",
  "final-weigh-particles": "Particles to mass",
  "final-moles-particles": "Moles to particles",
  "final-mass-particles": "Mass to particles",
  "final-compare": "Comparing samples",
};

// ---------------------------------------------------------------- the run

export function makeSteps(seed: number, round = 0): LabStep[] {
  const guided: LabStep[] = [
    // ---- the mole
    { id: "goggles", part: "mole", say: [], task: "Put on your safety goggles", line: show("First, goggles. We're working with chemicals, so they stay on the whole time.", "goggles"), press: "goggles" },
    {
      id: "tare",
      part: "mole",
      say: [],
      task: "Tare the balance",
      line: show("The balance is weighing the empty weigh boat. Press Tare to set it to zero, so it only counts what we put in.", "balance"),
      press: "tare",
    },
    {
      id: "fill-al",
      part: "mole",
      say: [
        teach("Atoms are far too small to count one at a time. So chemists count them in groups, the way bakers count eggs by the dozen."),
        teach(`A dozen is 12. A mole is ${AVOGADRO_TEXT}: that's 602 with 21 zeros after it. It's called Avogadro's number.`),
        teach(`We write mole as "mol". Careful: it isn't short for molecule. A mole is a number of things, and a molecule is one kind of thing.`),
        show("No real lab has a counter like this one. It shows the particles in our sample, and each one you see stands for about 10²² of them.", "counter"),
        show("Each box in the light holds one mole. Let's fill one with aluminum.", "counter"),
      ],
      task: "Fill one box: 1 mol of aluminum",
      line: show("Drag a scoop from the aluminum jar to the balance, or press +. When you get close, switch to the spoonful and the pinch.", "jar-al"),
      load: "empty",
      fill: "al",
      card: () => ({ show: "live" }),
      then: [excited((b) => `That's one mole of aluminum, to within a pinch: about ${AVOGADRO_TEXT} atoms! And the balance says it's ${b.recorded["fill-al"]?.grams.toFixed(2) ?? "about 27"} g.`)],
    },
    {
      id: "kinds",
      part: "mole",
      say: [
        teach("Aluminum is an element, so we counted atoms. Seven elements, like oxygen, O₂, and nitrogen, N₂, come in pairs, so for those we count molecules."),
        teach("Nonmetals bonded together, like CH₄, are a covalent compound. It's made of molecules."),
        teach("A metal with nonmetals, like MgBr₂, is an ionic compound. It has no separate molecules, only ions in a pattern. So we count formula units: the simplest ratio of those ions."),
        teach("Atom, molecule or formula unit: that's the substance's representative particle. It's what a mole of it counts."),
      ],
      worked: { show: "kinds" },
      task: "Record each representative particle",
      line: focused("Which particle does a mole of each one count? Fill in the card."),
      ask: "Choose the representative particle for each one.",
      fields: () => KIND_FIELDS,
      then: [happy("Yes. A mole is the same number of any of them.")],
    },
    {
      id: "kinds-2",
      again: "kinds",
      part: "mole",
      say: [ONE_MORE],
      task: "Record three more representative particles",
      line: focused("Look for metals first. Then watch out for an element that comes in pairs."),
      ask: "Choose the representative particle for each one.",
      worked: { show: "kinds" },
      fields: () => KIND_AGAIN,
    },
    // ---- molar mass
    {
      id: "fill-nacl",
      part: "molar",
      say: [
        show(`One mole of aluminum was about 27 g. On the periodic table, aluminum's atomic mass, the average mass of one atom, is ${mass3(26.982)} amu. Same number!`, "counter"),
        teach("That's no accident. The size of a mole was chosen to make those two numbers match."),
        teach("The mass of one mole is called the molar mass, in grams per mole. For an element, it's the atomic mass with new units: g/mol."),
        teach("For a compound, add up every atom in the formula. The card shows sodium chloride: one Na, one Cl."),
      ],
      task: `Fill one box: 1 mol of sodium chloride`,
      line: show(`So one mole should be about ${three(molarMass(nacl))} g. Weigh it out, and watch the box fill.`, "jar-nacl"),
      load: "empty",
      fill: "nacl",
      card: () => ({ show: "molar", of: nacl, how: "worked" }),
      then: [happy((b) => `One mole again, and ${b.recorded["fill-nacl"]?.grams.toFixed(2) ?? "58.4"} g this time. The molar mass told us before we weighed it.`)],
    },
    {
      id: "molar-water",
      part: "molar",
      say: [teach("When an element has a subscript, multiply its atomic mass by it first, then add. Keep every digit until the end.")],
      load: "empty",
      task: "Work out water's molar mass",
      line: focused("Your turn, with water. Do each element first, then add them."),
      ask: "What is the molar mass of H₂O?",
      card: () => ({ show: "molar", of: water, how: "fill" }),
      fields: () => molarFields(water, true),
    },
    {
      id: "molar-water-2",
      again: "molar-water",
      part: "molar",
      say: [ONE_MORE],
      task: "Work out carbon dioxide's molar mass",
      line: focused("Same idea, new formula. Check which element the subscript goes with."),
      ask: "What is the molar mass of CO₂?",
      card: () => ({ show: "molar", of: co2, how: "fill" }),
      fields: () => molarFields(co2, true),
    },
    {
      id: "weigh-water",
      part: "molar",
      say: [],
      task: "Weigh out 1 mol of water",
      line: show("Now weigh out one mole of water. I've turned the counter off, so trust your molar mass. Then press Check my sample.", "jar-water"),
      load: "empty",
      off: true,
      weigh: { of: "water", grams: molarMass(water), amount: "1.00 mol", how: `One mole has a mass of ${M(water)} g.` },
      then: [show("Counter back on. One box, full to within a tenth of a gram!", "counter")],
    },
    {
      id: "compare-moles",
      part: "molar",
      say: [teach(`So we've made one mole of each: about ${three(molarMass(al))} g of aluminum, ${three(molarMass(nacl))} g of sodium chloride and ${three(molarMass(water))} g of water. They all filled exactly one box.`), teach("One formula unit of sodium chloride has more mass than one water molecule. So the same number of them has more mass too.")],
      task: "Compare the three samples",
      line: focused("Look back at your three samples in the notebook if it helps."),
      ask: "You weighed 1 mol of each.",
      fields: () => [
        {
          id: "count",
          label: "Which had the most particles?",
          kind: "choice",
          choices: ["Aluminum", "Sodium chloride", "Water", SAME],
          right: SAME,
          help: () => `Each one filled one box. One mole is always ${AVOGADRO_TEXT} particles, whatever the substance.`,
        },
        {
          id: "why",
          label: "Why were their masses different?",
          kind: "choice",
          choices: ["Their particles have different masses", "Some had more moles", "The particles were packed more tightly"],
          right: "Their particles have different masses",
          help: (g) => (g === "Some had more moles" ? "Each sample was exactly 1 mol. What changed is how much mass each particle has." : "How tightly it's packed changes the volume, not the mass. What changed is how much mass each particle has."),
        },
      ],
    },
    // ---- moles and mass
    {
      id: "moles-mass",
      part: "mass",
      say: [
        { text: "What if we don't want exactly one mole? Molar mass is a conversion factor: 58.443 g and 1 mol are the same amount of salt.", mood: "confident" },
        teach("Since they're equal, multiplying by one over the other changes the unit, but not the amount."),
        teach("Look at the card. We start with 0.250 mol. Put mol on the bottom of the factor, and mol cancels. Grams are left."),
        teach("Then do what the setup says: 0.250 times 58.443, divided by 1. That's 14.6 g, rounded to three significant figures."),
      ],
      load: "empty",
      task: "Convert 0.400 mol of aluminum to grams",
      line: focused("Your turn. Pick the factor that cancels mol, and then do the math. Watch what gets crossed out."),
      build: [0, 0, 1, 2],
      ask: "What is the mass of 0.400 mol of aluminum?",
      worked: { show: "chain", rows: [W.molesToMass], how: "worked", title: "Moles to mass" },
      card: () => ({ show: "chain", rows: [ALONE.molesToMass], how: "fill" }),
      fields: () => oneRow(ALONE.molesToMass, 0.4),
    },
    {
      id: "moles-mass-2",
      again: "moles-mass",
      part: "mass",
      say: [ONE_MORE],
      task: "Convert 0.150 mol of sodium chloride to grams",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "What is the mass of 0.150 mol of NaCl?",
      worked: { show: "chain", rows: [W.molesToMass], how: "worked", title: "Moles to mass" },
      card: () => ({ show: "chain", rows: [AGAIN.molesToMass], how: "fill" }),
      fields: () => oneRow(AGAIN.molesToMass, 0.15),
    },
    {
      id: "weigh-al",
      part: "mass",
      say: [],
      load: "empty",
      off: true,
      task: "Weigh out 0.400 mol of aluminum",
      line: show("You worked it out, so now make it. Weigh out that much aluminum, and the counter will tell us if the math was right.", "jar-al"),
      weigh: { of: "al", grams: ALONE.molesToMass.value, amount: "0.400 mol", how: `${sumOf(ALONE.molesToMass)}.` },
      then: [show((b) => `It says ${three(molesOf(al, b.recorded["weigh-al"]?.grams ?? 10.8))} mol. Your math predicted a real sample.`, "counter")],
    },
    {
      id: "weigh-nacl",
      part: "mass",
      say: [],
      load: "empty",
      off: true,
      task: "Weigh out 20.0 g of sodium chloride",
      line: show("Now the other way: start with a mass. Weigh out 20.0 g of sodium chloride.", "jar-nacl"),
      weigh: { of: "nacl", grams: 20, amount: "20.0 g", how: "" },
    },
    {
      id: "mass-moles",
      part: "mass",
      say: [
        teach("To go from grams to moles, flip the factor over. Grams go on the bottom this time, so grams cancel."),
        teach("The big number is on the bottom now, so you divide: 12.0 divided by 26.982 is 0.445 mol."),
      ],
      off: true,
      task: "Convert your sample's mass to moles",
      line: focused("Use the mass on your balance. How many moles of sodium chloride did you weigh?"),
      build: [1, 2],
      ask: "How many moles are in your sample?",
      worked: { show: "chain", rows: [W.massToMoles], how: "worked", title: "Mass to moles" },
      card: (b) => {
        const g = readFor(b, "weigh-nacl", 20);
        return { show: "chain", rows: [chain(nacl, g.toFixed(2), g, "g", ["mol/g"])], how: "fill" };
      },
      fields: (b) => {
        const g = readFor(b, "weigh-nacl", 20);
        return oneRow(chain(nacl, g.toFixed(2), g, "g", ["mol/g"]), g);
      },
      then: [show("The counter agrees. That works for any sample you can weigh.", "counter")],
    },
    {
      id: "mass-moles-2",
      again: "mass-moles",
      part: "mass",
      say: [ONE_MORE],
      task: "Convert 15.0 g of aluminum to moles",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "How many moles are in 15.0 g of aluminum?",
      worked: { show: "chain", rows: [W.massToMoles], how: "worked", title: "Mass to moles" },
      card: () => ({ show: "chain", rows: [AGAIN.massToMoles], how: "fill" }),
      fields: () => oneRow(AGAIN.massToMoles, 15),
    },
    // ---- moles and particles
    {
      id: "moles-particles",
      part: "particles",
      say: [
        teach(`The other conversion factor is Avogadro's number: ${AVOGADRO_TEXT} particles in 1 mol.`),
        teach("Same idea. Starting with moles, mol goes on the bottom and cancels. We're left with molecules."),
        teach("0.300 times 6.02 × 10²³ is 1.806 × 10²³, so 1.81 × 10²³ molecules. On a calculator, 6.02 × 10²³ is 6.02, the E button (it may say EE or EXP), then 23."),
      ],
      load: "empty",
      task: "Convert 0.450 mol to formula units",
      line: focused("Your turn, with sodium chloride. The exponent goes in the small box."),
      build: [0, 1, 2],
      ask: "How many formula units are in 0.450 mol of NaCl?",
      worked: { show: "chain", rows: [W.molesToParticles], how: "worked", title: "Moles to particles" },
      card: () => ({ show: "chain", rows: [ALONE.molesToParticles], how: "fill" }),
      fields: () => oneRow(ALONE.molesToParticles, 0.45),
    },
    {
      id: "moles-particles-2",
      again: "moles-particles",
      part: "particles",
      say: [ONE_MORE],
      task: "Convert 0.700 mol to atoms",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "How many atoms are in 0.700 mol of aluminum?",
      worked: { show: "chain", rows: [W.molesToParticles], how: "worked", title: "Moles to particles" },
      card: () => ({ show: "chain", rows: [AGAIN.molesToParticles], how: "fill" }),
      fields: () => oneRow(AGAIN.molesToParticles, 0.7),
    },
    {
      id: "particles-moles",
      part: "particles",
      say: [
        teach("And backwards: starting with particles, flip it, so the particles cancel."),
        teach("A quick check: 10²² is ten times smaller than 10²³. So this is much less than one mole, and the answer should be too. It is: 0.0500 mol."),
      ],
      task: "Convert 9.03 × 10²² molecules to moles",
      line: focused("Your turn, with water. Decide how big the answer should be first. Then you'll know if your math makes sense."),
      build: [1, 2],
      ask: `How many moles is 9.03 × 10²² molecules of H₂O?`,
      worked: { show: "chain", rows: [W.particlesToMoles], how: "worked", title: "Particles to moles" },
      card: () => ({ show: "chain", rows: [ALONE.particlesToMoles], how: "fill" }),
      fields: () => [sizeField(9.03e22), ...oneRow(ALONE.particlesToMoles, 9.03e22)],
    },
    {
      id: "particles-moles-2",
      again: "particles-moles",
      part: "particles",
      say: [ONE_MORE],
      task: "Convert 1.50 × 10²⁴ atoms to moles",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "How many moles is 1.50 × 10²⁴ atoms of aluminum?",
      worked: { show: "chain", rows: [W.particlesToMoles], how: "worked", title: "Particles to moles" },
      card: () => ({ show: "chain", rows: [AGAIN.particlesToMoles], how: "fill" }),
      fields: () => [sizeField(1.5e24), ...oneRow(AGAIN.particlesToMoles, 1.5e24)],
    },
    // ---- particles and mass
    {
      id: "particles-mass",
      part: "both",
      say: [
        teach("Now put them together. No factor goes straight from particles to grams. Every trip goes through moles."),
        teach("So it takes two steps. First, particles to moles, the way you just did it: 0.748 mol."),
        teach("Follow the arrow: that answer is where the second step starts. Then moles to grams: 13.5 g."),
      ],
      task: "Convert 2.00 × 10²³ atoms to grams",
      line: focused("Your turn: aluminum, in two steps. Your first answer moves down to start the second."),
      build: [0, 2, 4],
      ask: "What is the mass of 2.00 × 10²³ atoms of aluminum?",
      worked: { show: "chain", rows: TWO, how: "worked", title: "Particles to mass" },
      card: () => ({ show: "chain", rows: TWO_ALONE, how: "fill" }),
      fields: () => twoRows(TWO_ALONE, 2e23),
    },
    {
      id: "particles-mass-2",
      again: "particles-mass",
      part: "both",
      say: [ONE_MORE],
      task: "Convert 3.50 × 10²³ formula units to grams",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "What is the mass of 3.50 × 10²³ formula units of NaCl?",
      worked: { show: "chain", rows: TWO, how: "worked", title: "Particles to mass" },
      card: () => ({ show: "chain", rows: TWO_AGAIN, how: "fill" }),
      fields: () => twoRows(TWO_AGAIN, 3.5e23),
    },
    {
      id: "weigh-atoms",
      part: "both",
      say: [],
      load: "empty",
      off: true,
      task: "Weigh out 2.00 × 10²³ atoms of aluminum",
      line: show("Time to count out two hundred billion trillion atoms. With a balance, it takes a few scoops!", "jar-al"),
      weigh: { of: "al", grams: TWO_ALONE[1].value, amount: "2.00 × 10²³ atoms", how: `${sumOf(TWO_ALONE[0])}. ${sumOf(TWO_ALONE[1])}.` },
      then: [show((b) => `${sci(particlesOf(al, b.recorded["weigh-atoms"]?.grams ?? 8.96))} atoms. You just counted atoms by weighing them.`, "counter")],
    },
    {
      id: "mass-particles",
      part: "both",
      say: [
        teach("You can also write both steps as one setup. It still goes through moles. You just don't stop to write them down."),
        teach("Grams cancel with the first factor, and mol cancels between the two. Only formula units are left."),
        teach("Divide by 58.443, then multiply by 6.02 × 10²³. Round once, at the end."),
      ],
      load: { of: "water", grams: 7.25 },
      off: true,
      task: "Convert the water's mass to molecules",
      line: focused("There's water in the boat. Read its mass, then find how many molecules it is, in one setup."),
      build: [0, 2, 3],
      ask: "How many molecules of water are in the boat?",
      worked: { show: "chain", rows: [W.oneSetup], how: "worked", title: "Mass to particles, in one setup" },
      card: () => ({ show: "chain", rows: [chain(water, "7.25", 7.25, "g", ["mol/g", "p/mol"])], how: "fill" }),
      fields: () => oneRow(chain(water, "7.25", 7.25, "g", ["mol/g", "p/mol"]), 7.25),
      then: [show("There they are. That's the hardest conversion in this unit, and you did it in one line.", "counter")],
    },
    {
      id: "mass-particles-2",
      again: "mass-particles",
      part: "both",
      say: [ONE_MORE],
      task: "Convert 16.0 g of aluminum to atoms",
      line: focused("Same idea, new numbers. Try this one on your own."),
      ask: "How many atoms are in 16.0 g of aluminum?",
      worked: { show: "chain", rows: [W.oneSetup], how: "worked", title: "Mass to particles, in one setup" },
      card: () => ({ show: "chain", rows: [AGAIN.oneSetup], how: "fill" }),
      fields: () => oneRow(AGAIN.oneSetup, 16),
    },
    {
      id: "compare-mass",
      part: "both",
      say: [
        teach("One more idea. Equal moles have equal particles. But what about equal masses?"),
        teach(`Take 20 g of each. Sodium chloride is ${three(molesOf(nacl, 20))} mol, aluminum is ${three(molesOf(al, 20))} mol, and water is ${three(molesOf(water, 20))} mol.`),
        teach("The smaller the molar mass, the more moles fit in the same mass, and the more particles there are."),
      ],
      load: "empty",
      task: "Compare equal masses",
      line: focused("Three gases this time. Look at their molar masses."),
      ask: "You have 5.00 g each of He (4.003 g/mol), CH₄ (16.043 g/mol) and N₂ (28.014 g/mol).",
      fields: () => [
        {
          id: "most",
          label: "Which has the most particles?",
          kind: "choice",
          choices: ["He", "CH₄", "N₂", SAME],
          right: "He",
          help: (g) => (g === SAME ? "That's true for equal moles, not equal masses. Helium has the smallest molar mass, so 5.00 g of it is the most moles, and the most particles." : "It's the other way around. Helium has the smallest molar mass, so 5.00 g of it is the most moles, and the most particles."),
        },
      ],
    },
  ];
  return [...guided.map((s) => ({ jars: CLASS_JARS, ...s })), ...challengeSteps(seed, round)];
}
