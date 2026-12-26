import { seededRandom } from "../core/sim/random";
import type { Line } from "../core/guide";
import { BORON, CHLORINE, COPPER, GALLIUM, LITHIUM, SILVER, atomicMass, decimalOf, labelOf, relativeMass, sumText, type Mixture } from "./mass";
import { ELEMENTS, chargeOf, ionText, isotopeText, massNumber, same, shells, signed, type Counts, type Particle } from "./atoms";

// The guided run, as data: Unit 2, day 1 (Atomic Structure)
// and day 2's isotopes and atomic mass. Every step
// shows or teaches before it asks, and an answer that's wrong is met with
// what the mistake was and how to get it right (docs/labs/atomic-structure-lab.md).
// A step that asks for work of the student's own has a second one like it
// (`again`), passed over unless the first took help.
// The examples are the class notes' own where they fit; what's asked alone
// is different from the problem set, so homework answers aren't given away.

export type Say = Omit<Line<unknown>, "text"> & { text: string };

/** Something to fill in on the card. */
export type Field = {
  id: string;
  label: string;
  /** What's right, as written on the card. */
  right: string;
  /** Why `given` is wrong, and how to get it right. */
  help: (given: string) => string;
} & ({ kind: "choice"; choices: readonly string[] } | { kind: "number" } | { kind: "charge" } | { kind: "symbol" } | { kind: "decimal"; /** How far off rounding may leave it. */ within: number });

/** The card beside the builder. */
export type Card =
  /** The atom's notation, with arrows from the counts to each number. */
  | { show: "live" }
  /** A notation to build. */
  | { show: "target"; atom: Counts }
  /** The notation's corners are the answer boxes. */
  | { show: "write" }
  /** An isotope to build, by its name: "chlorine-37". */
  | { show: "named"; atom: Counts }
  /** An element's isotopes and its atomic mass: worked out, set up to fill in, or just the data. */
  | { show: "average"; of: Mixture; how: "worked" | "fill" | "data" }
  /** The top of the periodic table, one element's box shown large. */
  | { show: "table"; box: number }
  | null;

export type PartId = "particles" | "element" | "shells" | "notation" | "isotopes" | "ions" | "isoelectronic" | "mystery";
export const PARTS: { id: PartId; name: string }[] = [
  { id: "particles", name: "Particles" },
  { id: "element", name: "Which element?" },
  { id: "shells", name: "Electron shells" },
  { id: "notation", name: "Element notation" },
  { id: "isotopes", name: "Isotopes" },
  { id: "ions", name: "Ions" },
  { id: "isoelectronic", name: "Isoelectronic" },
  { id: "mystery", name: "Mystery atoms" },
];

export type LabStep = {
  id: string;
  part: PartId;
  say: Say[];
  /** The tracker's task. */
  task: string;
  /** Salty's line while it's the task. */
  line: Say;
  then?: Say[];
  /** The atom put in the builder as the step begins. */
  load?: Counts;
  /** Done as soon as the builder holds this. */
  goal?: Counts;
  /** Done when "Check my atom" finds this. */
  build?: Counts;
  /** Done when these are answered. */
  fields?: Field[];
  /** Over the answer card. */
  ask?: string;
  card?: Card;
  /** The displays switched off (what they'd show is the question). */
  off?: readonly ("mass" | "name" | "charge")[];
  /** The outermost electrons glow gold. */
  gold?: boolean;
  /** One more like that step, only for a student who missed it or asked to be shown: the first answer could have been copied from the help. */
  again?: string;
  /** Counts toward the score: one try, then the answer is explained. */
  final?: boolean;
};

const happy = (text: string): Say => ({ text, mood: "happy" });
const excited = (text: string): Say => ({ text, mood: "excited", gesture: "cheer" });
const show = (text: string, at = "builder"): Say => ({ text, mood: "confident", gesture: "point", at });
const focused = (text: string): Say => ({ text, mood: "focused" });

const YES_MASS = "about 1 amu";
const NO_MASS = "about 0 amu";
const NUCLEUS = "the nucleus";
const CLOUD = "the electron cloud";

/** The card for one particle: its charge, its mass and where it goes. */
function particleFields(what: Particle): Field[] {
  const charge = what === "p" ? "+1" : what === "n" ? "0" : "−1";
  const heavy = what !== "e";
  const name = what === "p" ? "proton" : what === "n" ? "neutron" : "electron";
  const saw = { p: "It went from 0 to +1 when the proton went in.", n: "It stayed at +1 when the neutron went in, so the neutron added nothing: 0.", e: "It went from +1 down to 0 when the electron went in, so the electron is −1." }[what];
  return [
    { id: "charge", label: "Charge", kind: "choice", choices: ["+1", "0", "−1"], right: charge, help: () => `Look at the charge display. ${saw}` },
    {
      id: "mass",
      label: "Mass",
      kind: "choice",
      choices: [YES_MASS, NO_MASS],
      right: heavy ? YES_MASS : NO_MASS,
      help: () => (heavy ? `Look at the mass display. It went up by 1 when the ${name} went in.` : "Look at the mass display. It didn't move. An electron has a little mass, but it takes about 1,800 of them to match one proton."),
    },
    {
      id: "where",
      label: "Where it goes",
      kind: "choice",
      choices: [NUCLEUS, CLOUD],
      right: heavy ? NUCLEUS : CLOUD,
      help: () => (heavy ? `The ${name} went to the center of the atom. The center is called the nucleus.` : "The electron stayed outside the center, moving around it. That region is the electron cloud."),
    },
  ];
}

// ---------------------------------------------------------------- what a mistake was

/** What's wrong with `c` as a build of `t`, and how to work it out (null: it's right). One thing at a time, in the order you'd build it. */
export function whatsOff(t: Counts, c: Counts, named = false): string | null {
  if (same(t, c)) return null;
  const A = massNumber(t);
  const q = chargeOf(t);
  if (named && c.p !== t.p) return `The protons decide the element, and ${ELEMENTS[t.p].name.toLowerCase()} always has ${t.p}. You have ${c.p}.`;
  if (named && q === 0 && c.n === t.n) return `Isotopes differ only in neutrons. This one is neutral, so electrons equal protons: ${t.e}. You have ${c.e}.`;
  if (c.p !== t.p)
    return c.p === A
      ? `${A} is the mass number, the protons and neutrons together. The atomic number is at the bottom left: ${t.p} protons.`
      : `Start with the atomic number, at the bottom left. It says ${t.p}, so this atom needs ${t.p} protons. You have ${c.p}.`;
  if (c.n !== t.n)
    return c.n === A
      ? `${A} is the mass number, so it already counts the protons. Take them away: ${A} − ${t.p} = ${t.n} neutrons.`
      : `Now the neutrons: mass number − protons is ${A} − ${t.p} = ${t.n}. You have ${c.n}.`;
  if (q === 0) return `No charge is written, so the atom is neutral: electrons equal protons. That's ${t.e} electrons, and you have ${c.e}.`;
  const size = Math.abs(q);
  const sum = q > 0 ? `${t.p} − ${size} = ${t.e}` : `${t.p} + ${size} = ${t.e}`;
  if (c.e === t.p) return `${t.p} electrons would make it neutral. The charge is ${signed(q)}, so it has ${size} ${q > 0 ? "fewer" : "more"}: ${sum} electrons.`;
  if (c.e === t.p + q) return `You went the wrong way. Electrons are negative, so a ${q > 0 ? "positive ion has lost" : "negative ion has gained"} some: ${sum} electrons.`;
  return `Last, the electrons. Start with ${t.p} protons and ${q > 0 ? "subtract" : "add"} ${size} for the ${signed(q)} charge: ${sum}. You have ${c.e}.`;
}

/** How a whole atom is worked out, from its notation or its name. */
function recipe(t: Counts, named: boolean): string {
  const A = massNumber(t);
  const q = chargeOf(t);
  const size = Math.abs(q);
  const electrons = q === 0 ? `It's neutral, so it has ${t.e} electrons, the same as its protons.` : `The charge is ${signed(q)}, so it ${q > 0 ? "lost" : "gained"} ${size} electron${size === 1 ? "" : "s"}: ${t.p} ${q > 0 ? "−" : "+"} ${size} = ${t.e}.`;
  return `${named ? `${ELEMENTS[t.p].name} always has ${t.p} protons.` : `The bottom number, ${t.p}, is the protons.`} Mass number − protons is ${A} − ${t.p} = ${t.n} neutrons. ${electrons}`;
}
/** On a second one like it, what can be looked at again is how the first one worked, not this one's answer. */
export function lookBack(steps: readonly LabStep[], step: LabStep): { of: string; how: string[] } | null {
  const first = steps.find((s) => s.id === step.again);
  if (!first) return null;
  return { of: first.task.replace(", then check it", ""), how: first.build ? [recipe(first.build, first.card?.show === "named")] : [...new Set((first.fields ?? []).map((f) => f.help("")))] };
}

/** Boxes for a notation read into counts. */
function countFields(t: Counts): Field[] {
  const field = (id: Particle, label: string): Field => ({
    id,
    label,
    kind: "number",
    right: String(t[id]),
    help: (given) => whatsOff(t, { ...t, [id]: Number(given) }) ?? "",
  });
  return [field("p", "Protons"), field("n", "Neutrons"), field("e", "Electrons")];
}

/** The notation's corners to fill in for an atom shown in the builder. */
function notationFields(t: Counts, withSymbol: boolean): Field[] {
  const A = massNumber(t);
  const q = chargeOf(t);
  const { symbol, name } = ELEMENTS[t.p];
  const fields: Field[] = [
    {
      id: "mass",
      label: "Mass number (top left)",
      kind: "number",
      right: String(A),
      help: (g) =>
        Number(g) === t.p
          ? `${t.p} is the protons alone. The mass number is protons plus neutrons: ${t.p} + ${t.n} = ${A}.`
          : Number(g) === t.p + t.n + t.e
            ? `Leave the electrons out, since they have almost no mass. Protons plus neutrons: ${t.p} + ${t.n} = ${A}.`
            : `The mass number is protons plus neutrons: ${t.p} + ${t.n} = ${A}.`,
    },
    {
      id: "atomic",
      label: "Atomic number (bottom left)",
      kind: "number",
      right: String(t.p),
      help: (g) => (Number(g) === A ? `${A} is the mass number, and it goes on top. The atomic number is just the protons: ${t.p}.` : `The atomic number is the number of protons: ${t.p}.`),
    },
    {
      id: "charge",
      label: "Charge (0 if neutral)",
      kind: "charge",
      right: signed(q),
      help: (g) =>
        q === 0
          ? `There are ${t.p} protons and ${t.e} electrons. ${t.p} − ${t.e} = 0, so the atom is neutral.`
          : `Charge is protons − electrons: ${t.p} − ${t.e} = ${signed(q)}.${g === signed(-q) ? ` There are more ${q > 0 ? "protons, so it's positive" : "electrons, so it's negative"}.` : ""}`,
    },
  ];
  if (withSymbol)
    fields.unshift({ id: "symbol", label: "Symbol", kind: "symbol", right: symbol, help: () => `It has ${t.p} protons, so its atomic number is ${t.p}. That's ${name.toLowerCase()}, ${symbol}.` });
  return fields;
}

/** The outermost shell's electrons, for a neutral atom in the builder. */
function valenceField(t: Counts): Field {
  const all = shells(t.e);
  const right = String(all.at(-1));
  return {
    id: "valence",
    label: "Valence electrons",
    kind: "number",
    right,
    help: (g) => `${Number(g) === t.e ? `${t.e} is all of its electrons. ` : ""}Its ${t.e} electrons fill the shells as ${all.join(", then ")}. Only the outermost shell counts, the ring farthest from the nucleus: ${right}.`,
  };
}

// ---------------------------------------------------------------- atomic mass

const near = (given: string, value: number) => Math.abs(Number(given) - value) <= Math.max(0.01, value * 0.002);

/** One isotope's relative mass: mass × percent abundance, as a decimal. */
function relativeField(m: Mixture, at: 0 | 1): Field {
  const i = m.isotopes[at];
  const right = relativeMass(i);
  return {
    id: `relative-${at + 1}`,
    label: `${labelOf(m, i)}'s relative mass (amu)`,
    kind: "decimal",
    within: 0.005,
    right,
    help: (g) => `${near(g, Number(right) * 100) ? `You multiplied by ${i.percent}, the percent. Turn it into a decimal first. ` : ""}${i.percent}% is ${decimalOf(i)} as a decimal, and ${i.mass} × ${decimalOf(i)} = ${right}.`,
  };
}

/** The atomic mass: the relative masses added up. */
function averageField(m: Mixture): Field {
  const [a, b] = m.isotopes;
  const right = atomicMass(m);
  const steps = `${a.mass} × ${decimalOf(a)} = ${relativeMass(a)}, and ${b.mass} × ${decimalOf(b)} = ${relativeMass(b)}. Add them: ${sumText(m)} amu.`;
  return {
    id: "average",
    label: `${m.name[0].toUpperCase()}${m.name.slice(1)}'s atomic mass (amu)`,
    kind: "decimal",
    within: 0.02,
    right,
    help: (g) =>
      `${
        near(g, (a.mass + b.mass) / 2)
          ? "That's the plain average, as if there were the same amount of each. The more common isotope has to count more. "
          : near(g, Number(right) * 100)
            ? "You used the percents. Turn them into decimals first. "
            : ""
      }${steps}`,
  };
}

// ---------------------------------------------------------------- the mystery atoms

const READ: Counts[] = [
  { p: 11, n: 12, e: 10 },
  { p: 8, n: 10, e: 10 },
  { p: 19, n: 22, e: 18 },
];
const WRITE: Counts[] = [
  { p: 16, n: 20, e: 18 },
  { p: 20, n: 24, e: 18 },
  { p: 12, n: 13, e: 10 },
];
const OUTER: Counts[] = [
  { p: 8, n: 8, e: 8 },
  { p: 14, n: 14, e: 14 },
  { p: 6, n: 7, e: 6 },
];
/** Which matches neon's 10 electrons: the right one, then two that don't. */
const TEN: { right: Counts; wrong: [Counts, Counts] }[] = [
  { right: { p: 9, n: 10, e: 10 }, wrong: [{ p: 11, n: 12, e: 11 }, { p: 17, n: 18, e: 18 }] },
  { right: { p: 13, n: 14, e: 10 }, wrong: [{ p: 9, n: 10, e: 9 }, { p: 16, n: 16, e: 18 }] },
  { right: { p: 11, n: 12, e: 10 }, wrong: [{ p: 8, n: 8, e: 8 }, { p: 20, n: 20, e: 18 }] },
];
/** Neutral atoms, each with an isotope of it to find. */
const ISOTOPE_OF: { atom: Counts; more: number }[] = [
  { atom: { p: 14, n: 14, e: 14 }, more: 2 },
  { atom: { p: 7, n: 7, e: 7 }, more: 1 },
  { atom: { p: 16, n: 16, e: 16 }, more: 2 },
];
const MIXTURES = [LITHIUM, COPPER, GALLIUM];
const countsText = (c: Counts) => `${c.p} protons, ${c.n} neutrons, ${c.e} electrons`;
const withAtomic = (c: Counts) => `${ionText(c)} (atomic number ${c.p})`;

function mysterySteps(seed: number): LabStep[] {
  const random = seededRandom(seed);
  const pick = <T,>(from: readonly T[]) => from[Math.floor(random() * from.length)];
  const read = pick(READ);
  const write = pick(WRITE);
  const outer = pick(OUTER);
  const ten = pick(TEN.filter((t) => t.right.p !== read.p));
  const line = focused("This one counts. Take your time, then press Check.");
  const three = [ten.right, ...ten.wrong].map((c) => ({ c, at: random() })).sort((a, b) => a.at - b.at).map((x) => x.c);
  const { atom, more } = pick(ISOTOPE_OF);
  const mixture = pick(MIXTURES);
  const heavier: Counts = { ...atom, n: atom.n + more };
  const isotopeChoices = [{ ...atom, e: atom.e - 1 }, { ...atom, p: atom.p + 1 }, heavier].map((c) => ({ c, at: random() })).sort((a, b) => a.at - b.at).map((x) => countsText(x.c));
  const atomName = ELEMENTS[atom.p].name.toLowerCase();
  return [
    {
      id: "mystery-read",
      part: "mystery",
      say: [happy("You've learned everything you need. The last part is seven mystery questions, and these are the ones that count toward your score."), happy("Each question gets one check, and then I'll show you how it works. You can open your notebook any time.")],
      load: { p: 0, n: 0, e: 0 },
      task: "Mystery 1 of 7: read the notation",
      line,
      ask: "How many of each particle does this have?",
      card: { show: "target", atom: read },
      fields: countFields(read),
      final: true,
    },
    {
      id: "mystery-write",
      part: "mystery",
      say: [],
      load: write,
      task: "Mystery 2 of 7: write the notation",
      line: focused("The displays are off. Use the particle counts at the bottom."),
      ask: "Write this atom's notation.",
      card: { show: "write" },
      off: ["mass", "name", "charge"],
      fields: notationFields(write, true),
      final: true,
    },
    {
      id: "mystery-valence",
      part: "mystery",
      say: [],
      load: outer,
      task: "Mystery 3 of 7: count the valence electrons",
      line,
      ask: `This is neutral ${ELEMENTS[outer.p].name.toLowerCase()}.`,
      fields: [valenceField(outer)],
      final: true,
    },
    {
      id: "mystery-isotope",
      part: "mystery",
      say: [],
      load: atom,
      task: "Mystery 4 of 7: find the isotope",
      line,
      ask: `Neutral ${atomName}-${massNumber(atom)} is on the table.`,
      fields: [
        {
          id: "isotope",
          label: "Which of these is another isotope of it?",
          kind: "choice",
          choices: isotopeChoices,
          right: countsText(heavier),
          help: (g) =>
            `${g === countsText({ ...atom, p: atom.p + 1 }) ? `With ${atom.p + 1} protons, it's a different element.` : `With ${atom.n} neutrons, it's the same isotope. It only lost an electron, so it's an ion.`} Isotopes have the same protons and different neutrons: ${countsText(heavier)}. That's ${atomName}-${massNumber(heavier)}.`,
        },
      ],
      final: true,
    },
    {
      id: "mystery-average",
      part: "mystery",
      say: [],
      load: { p: 0, n: 0, e: 0 },
      task: "Mystery 5 of 7: calculate an atomic mass",
      line: focused("No atom for this one, just the data on the card. You can type the whole calculation in the box. Round to two decimal places."),
      ask: `In nature, ${mixture.name} has two isotopes.`,
      card: { show: "average", of: mixture, how: "data" },
      fields: [averageField(mixture)],
      final: true,
    },
    {
      id: "mystery-same",
      part: "mystery",
      say: [],
      load: { p: 10, n: 10, e: 10 },
      task: "Mystery 6 of 7: find the isoelectronic one",
      line,
      ask: "Neutral neon is on the table.",
      fields: [
        {
          id: "same",
          label: "Which one is isoelectronic with neon?",
          kind: "choice",
          choices: three.map(withAtomic),
          right: withAtomic(ten.right),
          help: (g) => {
            const got = three.find((c) => withAtomic(c) === g);
            return `Isoelectronic means the same number of electrons, and neon has 10. ${got ? `${ionText(got)} has ${got.e}. ` : ""}${ionText(ten.right)} has ${ten.right.p} ${chargeOf(ten.right) > 0 ? "−" : "+"} ${Math.abs(chargeOf(ten.right))} = 10.`;
          },
        },
      ],
      final: true,
    },
    {
      id: "mystery-why",
      part: "mystery",
      say: [],
      load: { p: 9, n: 10, e: 9 },
      task: "Mystery 7 of 7: predict what changes",
      line,
      ask: "Neutral fluorine is on the table.",
      fields: [
        {
          id: "why",
          label: "What happens if it gains 1 electron?",
          kind: "choice",
          choices: ["It becomes neon.", "Its mass number goes up to 20.", "It becomes an anion, and it's still fluorine.", "It becomes a cation, and it's still fluorine."],
          right: "It becomes an anion, and it's still fluorine.",
          help: (g) =>
            g.includes("neon")
              ? "Only protons decide the element. It still has 9 protons, so it's still fluorine. With 10 electrons its charge is −1: an anion."
              : g.includes("mass")
                ? "The mass number counts protons and neutrons, and neither changed. The charge does: 9 − 10 = −1, so it's an anion."
                : "Gaining an electron adds negative charge: 9 − 10 = −1. A negative ion is an anion.",
        },
      ],
      final: true,
    },
  ];
}

// ---------------------------------------------------------------- the run

const AL: Counts = { p: 13, n: 14, e: 13 };
const CL: Counts = { p: 17, n: 18, e: 17 };
const CL37: Counts = { p: 17, n: 20, e: 17 };
const N15: Counts = { p: 7, n: 8, e: 7 };
const S34: Counts = { p: 16, n: 18, e: 18 };
const BE: Counts = { p: 4, n: 5, e: 4 };
const NE22: Counts = { p: 10, n: 12, e: 10 };
const AR40: Counts = { p: 18, n: 22, e: 18 };
const K41: Counts = { p: 19, n: 22, e: 19 };
const CA42: Counts = { p: 20, n: 22, e: 18 };
const LIVE: Card = { show: "live" };
/** Before a second one like the last. */
const ANOTHER = "Good, now you know how it works. Here's one more like it, to try on your own.";

/** Every step after Salty's opening. `seed` chooses the mystery atoms. */
export function makeSteps(seed: number): LabStep[] {
  return [
    // ------------------------------------------------ particles
    {
      id: "proton",
      part: "particles",
      say: [
        show("Three displays float over the light: mass, element and charge."),
        show("Mass is how much matter there is. It's in amu, atomic mass units, because grams are far too big for one particle."),
        show("Charge is electric, like the ends of a battery. It can be positive (+), negative (−) or zero."),
      ],
      load: { p: 0, n: 0, e: 0 },
      goal: { p: 1, n: 0, e: 0 },
      task: "Add one proton",
      line: show("Take a proton from its pad, drag it into the light and let go. Then read the displays.", "protons"),
      then: [show("The mass display says ≈ 1 amu. That sign means about."), show("The proton went to the center of the atom, called the nucleus. The region around the nucleus is the electron cloud.")],
    },
    { id: "proton-card", part: "particles", say: [], task: "Record what the proton did", line: focused("Fill in the card. The gold on the displays shows what that one proton changed."), ask: "What did the proton do?", fields: particleFields("p") },
    { id: "neutron", part: "particles", say: [], goal: { p: 1, n: 1, e: 0 }, task: "Add one neutron", line: show("Now add one neutron, and watch the displays again.", "neutrons") },
    { id: "neutron-card", part: "particles", say: [], task: "Record what the neutron did", line: focused("Record only what the neutron changed."), ask: "What did the neutron do?", fields: particleFields("n") },
    { id: "electron", part: "particles", say: [], goal: { p: 1, n: 1, e: 1 }, task: "Add one electron", line: show("Now one electron. See where it goes this time.", "electrons") },
    {
      id: "electron-card",
      part: "particles",
      say: [],
      task: "Record what the electron did",
      line: focused("Same three things, for the electron."),
      ask: "What did the electron do?",
      fields: particleFields("e"),
      then: [
        show("So an atom has two regions: a nucleus of protons and neutrons, which holds nearly all the mass, and an electron cloud around it."),
        show("Opposite charges attract. That's what keeps the negative electron near the positive nucleus."),
        show("The +1 and the −1 add up to 0, so this atom has no charge. An atom with no charge is called neutral."),
        { text: "One thing this model gets wrong on purpose is size. If a real atom were as big as a stadium, its nucleus would be smaller than a marble.", mood: "excited" },
        { text: "If you like to know why, open the Why page in your notebook. It grows as we go, and it's never on the questions.", mood: "happy" },
      ],
    },
    // ------------------------------------------------ which element
    { id: "same-neutron", part: "element", say: [], goal: { p: 1, n: 2, e: 1 }, task: "Add one neutron and watch the element's name", line: show("The display says this is hydrogen. What decides that? Try one more neutron.", "neutrons") },
    { id: "same-electron", part: "element", say: [], goal: { p: 1, n: 2, e: 2 }, task: "Add one electron and watch the name", line: show("Heavier, but still hydrogen. Now try one more electron.", "electrons") },
    { id: "new-proton", part: "element", say: [], goal: { p: 2, n: 2, e: 2 }, task: "Add one proton and watch the name", line: show("Still hydrogen, with a charge now. Last try: one more proton.", "protons") },
    {
      id: "identity",
      part: "element",
      say: [],
      task: "Record what decides the element",
      line: excited("It changed to helium!"),
      ask: "You added one of each.",
      fields: [
        {
          id: "which",
          label: "Which one changed the element?",
          kind: "choice",
          choices: ["the neutron", "the electron", "the proton"],
          right: "the proton",
          help: (g) => `After ${g || "the neutron and the electron"}, the display still said hydrogen. It changed to helium only when the proton went in.`,
        },
      ],
      then: [show("The number of protons is the atomic number, and every element has its own. Hydrogen is 1 and helium is 2. Change the protons and you have a different element.")],
    },
    {
      id: "table-read",
      part: "element",
      say: [
        show("All the elements are listed on one chart, the periodic table. It's on the wall behind me, and the first 20 are on this card. Each box is one element.", "student"),
        show("Here's helium's box, shown large. The whole number at the top is the atomic number: 2, so every helium atom has 2 protons.", "student"),
        show("The big letters are its symbol, a short way to write its name: He. The first letter is a capital, and a second one is always lowercase.", "student"),
        show("The number at the bottom is about mass. It's an average, and we'll come back to it, so skip it for now.", "student"),
        show("The boxes go in order of atomic number: read across a row, then start the next one, like lines in a book.", "student"),
      ],
      card: { show: "table", box: 2 },
      task: "Find two elements on the periodic table",
      line: focused("Your turn. Find each box, then use its atomic number and its symbol. Press any box to see it large."),
      ask: "Use the periodic table",
      fields: [
        {
          id: "protons",
          label: "How many protons does every carbon atom have?",
          kind: "number",
          right: "6",
          help: (g) => `${Number(g) === 12 ? "12.01 is the mass at the bottom of the box. " : ""}Find the box named carbon, symbol C. The whole number at the top is its atomic number, 6, so every carbon atom has 6 protons.`,
        },
        {
          id: "symbol",
          label: "Symbol of the element with 8 protons",
          kind: "symbol",
          right: "O",
          help: () => "8 protons means atomic number 8. Find the box with 8 at the top: that's oxygen, and its symbol is O.",
        },
      ],
      then: [show("From now on, the periodic table is in your notebook, on its own page. Open it any time, even on the questions that count.", "student")],
    },
    {
      id: "table-read-again",
      again: "table-read",
      part: "element",
      say: [happy(ANOTHER)],
      card: { show: "table", box: 2 },
      task: "Find two more elements",
      line: focused("Two new ones. Careful: a few symbols come from old Latin names, so they don't match the English name."),
      ask: "Use the periodic table",
      fields: [
        { id: "protons", label: "How many protons does every sodium atom have?", kind: "number", right: "11", help: () => "Find the box named sodium. Its symbol is Na, from its Latin name, natrium. The whole number at the top is 11, so it has 11 protons." },
        { id: "symbol", label: "Symbol of the element with 12 protons", kind: "symbol", right: "Mg", help: () => "12 protons means atomic number 12. Find the box with 12 at the top: that's magnesium, and its symbol is Mg." },
      ],
    },
    // ------------------------------------------------ shells
    {
      id: "lithium",
      part: "shells",
      say: [show("Electrons don't all sit together. They fill layers called shells, starting nearest the nucleus."), show("For the first 20 elements, the first shell holds 2 electrons, the second holds 8, and the third holds 8 before a fourth begins.")],
      goal: { p: 3, n: 4, e: 3 },
      gold: true,
      task: "Build neutral lithium: 3 protons, 4 neutrons, 3 electrons",
      line: focused("Build neutral lithium. Watch where the third electron goes."),
      then: [show("The first shell was full with 2, so the third electron started a second shell."), show("The electrons in the outermost shell are the valence electrons. They're glowing gold: lithium has 1."), show("The rings are for counting. Drag the space around the atom to turn it. Real electrons don't travel in circles, so press Show cloud any time for a truer picture.")],
    },
    { id: "beryllium", part: "shells", say: [], goal: BE, task: "Build neutral beryllium: 4 protons, 5 neutrons, 4 electrons", line: focused("One of each more, and you have beryllium. I've turned the gold off.") },
    {
      id: "valence",
      part: "shells",
      say: [],
      task: "Count beryllium's valence electrons",
      line: focused("Your turn: count only the electrons in the outermost shell."),
      ask: "This is neutral beryllium.",
      fields: [valenceField(BE)],
      then: [excited("Right. Those outer electrons are the ones that atoms gain, lose and share.")],
    },
    {
      id: "valence-again",
      again: "valence",
      part: "shells",
      say: [happy(ANOTHER)],
      load: { p: 7, n: 7, e: 7 },
      task: "Count nitrogen's valence electrons",
      line: focused("Here's nitrogen. Count only the electrons in its outermost shell."),
      ask: "This is neutral nitrogen.",
      fields: [valenceField({ p: 7, n: 7, e: 7 })],
    },
    // ------------------------------------------------ notation
    {
      id: "arrows",
      part: "notation",
      say: [
        show("Chemists write all of this around the element's symbol. It's called element notation. The card shows beryllium's, with its symbol Be. Follow the arrows to see where each number comes from.", "student"),
        show("Bottom left is the atomic number: the protons, just like on the periodic table. Top left is the mass number: protons plus neutrons.", "student"),
        show("The charge goes at the top right. This atom is neutral, so we leave that corner empty.", "student"),
      ],
      goal: { p: 5, n: 6, e: 5 },
      card: LIVE,
      task: "Add one of each particle, and watch the notation change",
      line: focused("Add one of each, one at a time. Watch which numbers move each time."),
      then: [
        show("That's boron, mass number 11. The proton moved both numbers on the left, because it counts in both.", "student"),
        show("It works backward too. Neutrons = mass number − protons. For boron, 11 − 5 = 6. That's what's in the nucleus.", "student"),
      ],
    },
    {
      id: "build-n",
      part: "notation",
      say: [],
      build: N15,
      card: { show: "target", atom: N15 },
      task: `Build ${isotopeText(N15)} from its notation, then check it`,
      line: focused("Now build this one from its notation: protons first, then neutrons, then electrons. No charge is written, so it's neutral."),
      then: [excited("Yes, that's nitrogen: 7 protons, then 15 − 7 = 8 neutrons, and 7 electrons to keep it neutral.")],
    },
    {
      id: "build-n-again",
      again: "build-n",
      part: "notation",
      say: [happy(ANOTHER)],
      build: NE22,
      card: { show: "target", atom: NE22 },
      task: `Build ${isotopeText(NE22)} from its notation, then check it`,
      line: focused("Same three steps: the protons from the bottom number, then mass number − protons, then the electrons."),
    },
    {
      id: "write-al",
      part: "notation",
      say: [],
      load: AL,
      card: { show: "write" },
      off: ["mass", "charge"],
      task: "Write aluminum's notation",
      line: focused("Now the other way around. Here's an atom of aluminum. Use the counts at the bottom to write its notation."),
      ask: "Fill in the numbers for this atom.",
      fields: notationFields(AL, false),
    },
    {
      id: "write-al-again",
      again: "write-al",
      part: "notation",
      say: [happy(ANOTHER)],
      load: AR40,
      card: { show: "write" },
      off: ["mass", "charge"],
      task: "Write argon's notation",
      line: focused("This is an atom of argon. Write its notation from the counts at the bottom."),
      ask: "Fill in the numbers for this atom.",
      fields: notationFields(AR40, false),
    },
    // ------------------------------------------------ isotopes
    {
      id: "carbon-13",
      part: "isotopes",
      say: [show("Here's an atom of carbon, with 6 protons and 6 neutrons. Its mass number is 12. But not every carbon atom has 6 neutrons.")],
      load: { p: 6, n: 6, e: 6 },
      goal: { p: 6, n: 7, e: 6 },
      card: LIVE,
      task: "Add one neutron to carbon",
      line: show("Add one neutron. Watch what changes, and what stays the same.", "neutrons"),
      then: [
        show("It's still carbon, because it still has 6 protons. It's just heavier, by about 1 amu."),
        show("Atoms of the same element with different numbers of neutrons are called isotopes. You've now seen two isotopes of carbon."),
      ],
    },
    {
      id: "carbon-14",
      part: "isotopes",
      say: [show("We name an isotope with its element, a hyphen, and its mass number. This one is carbon-13, or C-13 for short.", "student")],
      goal: { p: 6, n: 8, e: 6 },
      card: LIVE,
      task: "Add one more neutron to make carbon-14",
      line: show("Now make carbon-14: add one more neutron.", "neutrons"),
      then: [show("That's carbon-14. Neutrons = mass number − atomic number, so 14 − 6 = 8 neutrons.", "student")],
    },
    {
      id: "isotope-compare",
      part: "isotopes",
      say: [],
      task: "Compare carbon-12 and carbon-14",
      line: focused("Carbon-12 had 6 neutrons. Carbon-14 is on the table now. Compare them."),
      ask: "Compare neutral C-12 and C-14.",
      fields: [
        {
          id: "different",
          label: "Which number is different?",
          kind: "choice",
          choices: ["protons", "neutrons", "electrons"],
          right: "neutrons",
          help: (g) =>
            g === "protons"
              ? "Both have 6 protons. If the protons changed, it wouldn't be carbon anymore. The neutrons are different: 6 in C-12 and 8 in C-14."
              : "Both are neutral, so both have 6 electrons, the same as their protons. The neutrons are different: 6 in C-12 and 8 in C-14.",
        },
        {
          id: "heavier",
          label: "Which one is heavier?",
          kind: "choice",
          choices: ["C-12", "C-14", "They're the same"],
          right: "C-14",
          help: () => "Each neutron adds about 1 amu. C-14 has 2 more neutrons than C-12, so C-14 is about 2 amu heavier.",
        },
      ],
    },
    {
      id: "chlorine-37",
      part: "isotopes",
      say: [show("Now you make one from its name. Here's chlorine-35: 17 protons, 18 neutrons and 17 electrons.")],
      load: CL,
      build: CL37,
      card: { show: "named", atom: CL37 },
      task: "Build neutral chlorine-37, then check it",
      line: focused("Change it into chlorine-37. The number in the name is the mass number: protons and neutrons together."),
      then: [excited("Yes! 37 − 17 = 20 neutrons. Chlorine-35 and chlorine-37 are both isotopes of chlorine.")],
    },
    {
      id: "chlorine-37-again",
      again: "chlorine-37",
      part: "isotopes",
      say: [happy(ANOTHER)],
      load: { p: 19, n: 20, e: 19 },
      build: K41,
      card: { show: "named", atom: K41 },
      task: "Build neutral potassium-41, then check it",
      line: focused("Here's potassium-39, with 19 protons. Change it into potassium-41."),
    },
    {
      id: "atomic-mass",
      part: "isotopes",
      say: [
        show("Now for the number at the bottom of each box on the periodic table. It's the atomic mass, and chlorine's is 35.45 amu. But no single chlorine atom has that mass. In nature, chlorine is a mix of Cl-35 and Cl-37.", "student"),
        show("Atomic mass is a weighted average: the average mass of an element's isotopes, where the more common ones count more. The percent of each isotope found in nature is its percent abundance.", "student"),
        show("Follow the arrows. Write each percent as a decimal by dividing it by 100, and multiply it by that isotope's mass. That gives its relative mass.", "student"),
        show("Then add the relative masses. 26.49 + 8.962 = 35.45 amu, just like the periodic table says.", "student"),
      ],
      load: CL,
      card: { show: "average", of: CHLORINE, how: "worked" },
      task: "Explain chlorine's atomic mass",
      line: focused("Look at the two percents, then answer the question below them."),
      ask: "Chlorine's atomic mass",
      fields: [
        {
          id: "why",
          label: "Why is 35.45 closer to 35 than to 37?",
          kind: "choice",
          choices: ["Cl-35 atoms are heavier.", "Cl-35 has more protons.", "Cl-35 is more common in nature."],
          right: "Cl-35 is more common in nature.",
          help: (g) =>
            `${g.includes("heavier") ? "Cl-35 is the lighter one: 34.97 amu against 36.97 amu." : "Both isotopes have 17 protons, or they wouldn't both be chlorine."} About 76% of chlorine atoms are Cl-35, so it counts for more in the average and pulls it toward 35.`,
        },
      ],
      then: [
        show("Don't mix up these two. The mass number belongs to one isotope. It counts protons and neutrons, so it's always a whole number.", "student"),
        show("The atomic mass belongs to the element. It's the weighted average of all its isotopes, so it usually has decimals.", "student"),
      ],
    },
    {
      id: "atomic-mass-again",
      again: "atomic-mass",
      part: "isotopes",
      say: [happy(ANOTHER)],
      load: { p: 0, n: 0, e: 0 },
      task: "Compare potassium's isotopes",
      line: focused("No atom for this one. Decide which isotope the average is closer to."),
      ask: "Potassium's atomic mass is 39.10 amu.",
      fields: [
        {
          id: "common",
          label: "Its two main isotopes are K-39 and K-41. Which is more common?",
          kind: "choice",
          choices: ["K-41", "K-39", "They're equally common"],
          right: "K-39",
          help: (g) => `${g.startsWith("They") ? "Then the average would be in the middle, at about 40. " : ""}39.10 is much closer to 39 than to 41, so K-39 must count for more in the average. It's the more common one, about 93%.`,
        },
      ],
    },
    {
      id: "boron-mass",
      part: "isotopes",
      say: [],
      load: { p: 5, n: 6, e: 5 },
      card: { show: "average", of: BORON, how: "fill" },
      task: "Calculate boron's atomic mass",
      line: focused("Your turn, with boron. Do the same steps as for chlorine. You can type a calculation in a box, like 2 * 3.5, and it's worked out for you."),
      ask: "Calculate boron's atomic mass",
      fields: [relativeField(BORON, 0), relativeField(BORON, 1), averageField(BORON)],
      then: [excited("10.81 amu, the same as on the periodic table! It's closer to 11, because about 80% of boron is B-11.")],
    },
    {
      id: "boron-mass-again",
      again: "boron-mass",
      part: "isotopes",
      say: [happy(ANOTHER)],
      load: { p: 0, n: 0, e: 0 },
      card: { show: "average", of: SILVER, how: "fill" },
      task: "Calculate silver's atomic mass",
      line: focused("This time it's silver. Percents to decimals, multiply, then add."),
      ask: "Calculate silver's atomic mass",
      fields: [relativeField(SILVER, 0), relativeField(SILVER, 1), averageField(SILVER)],
    },
    {
      id: "mass-or-number",
      load: { p: 5, n: 6, e: 5 },
      part: "isotopes",
      say: [],
      task: "Tell mass number and atomic mass apart",
      line: focused("The table has one atom of boron-11. Its mass number is 11."),
      ask: "Boron-11's mass number is 11. Boron's atomic mass is 10.81 amu.",
      fields: [
        {
          id: "what",
          label: "What does 10.81 tell you?",
          kind: "choice",
          choices: ["The protons and neutrons in one boron atom", "The weighted average mass of boron's isotopes", "The mass of the most common boron atom"],
          right: "The weighted average mass of boron's isotopes",
          help: (g) =>
            g.includes("protons")
              ? "That's the mass number, and it's always a whole number. 10.81 is the atomic mass: the weighted average of B-10 and B-11."
              : "The most common boron atom is B-11, at about 11.01 amu. 10.81 is the weighted average of B-10 and B-11, so it's in between.",
        },
      ],
    },
    {
      id: "mass-or-number-again",
      again: "mass-or-number",
      part: "isotopes",
      say: [happy(ANOTHER)],
      load: CL37,
      task: "Find an atom's mass number",
      line: focused("One atom of chlorine-37 is on the table."),
      ask: "Chlorine's atomic mass is 35.45 amu.",
      fields: [
        {
          id: "which",
          label: "What is this one atom's mass number?",
          kind: "choice",
          choices: ["17", "35.45", "37"],
          right: "37",
          help: (g) => `${g === "17" ? "17 is the atomic number, the protons alone. " : g === "35.45" ? "35.45 is the atomic mass, the weighted average of chlorine's isotopes. " : ""}The mass number counts this atom's protons and neutrons: 17 + 20 = 37.`,
        },
      ],
    },
    // ------------------------------------------------ ions
    {
      id: "cation",
      part: "ions",
      load: AL,
      say: [show("Here's neutral aluminum again. Atoms can gain or lose electrons. An atom that has done that is called an ion. Its protons don't change, so it's still the same element.")],
      goal: { p: 13, n: 14, e: 10 },
      card: LIVE,
      gold: true,
      task: "Take away aluminum's 3 valence electrons",
      line: focused("Take away aluminum's 3 valence electrons: pull them out of the light, or use the − button. Watch the charge."),
      then: [
        show("13 protons − 10 electrons = +3. Losing electrons makes a positive ion: a cation. The t in cation looks like a plus sign.", "student"),
        show("The display says +3. In notation, chemists write the number first: 3+. They mean the same thing.", "student"),
        show("Look at the outermost shell now. It has 8 electrons, so it's full. Atoms are more stable with a full outermost shell."),
      ],
    },
    {
      id: "anion",
      part: "ions",
      say: [show("Here's neutral chlorine. It has 7 valence electrons, one short of a full shell of 8.")],
      load: CL,
      goal: { p: 17, n: 18, e: 18 },
      card: LIVE,
      gold: true,
      task: "Add 1 electron to fill chlorine's outermost shell",
      line: focused("Give it the one electron it's missing."),
      then: [show("17 protons − 18 electrons = −1. Gaining electrons makes a negative ion: an anion. Notice the notation says just a minus sign. The 1 isn't written.", "student")],
    },
    {
      id: "which-ion",
      part: "ions",
      say: [],
      load: { p: 12, n: 12, e: 10 },
      off: ["charge"],
      task: "Work out magnesium's charge",
      line: focused("Here's magnesium, and I've switched the charge display off. Remember, charge = protons − electrons."),
      ask: "Magnesium has lost or gained electrons.",
      fields: [
        {
          id: "charge",
          label: "Charge",
          kind: "charge",
          right: "+2",
          help: (g) => (g === "−2" ? "The size is right, but it has more protons than electrons, so it's positive: 12 − 10 = +2." : "Charge = protons − electrons. 12 − 10 = +2."),
        },
        {
          id: "kind",
          label: "What kind of ion?",
          kind: "choice",
          choices: ["cation", "anion"],
          right: "cation",
          help: () => "It lost electrons, so it's positive. A positive ion is a cation: the t looks like a plus sign.",
        },
      ],
    },
    {
      id: "which-ion-again",
      again: "which-ion",
      part: "ions",
      say: [happy(ANOTHER)],
      load: { p: 7, n: 7, e: 10 },
      off: ["charge"],
      task: "Work out nitrogen's charge",
      line: focused("Here's nitrogen, with different numbers. Charge = protons − electrons."),
      ask: "Nitrogen has lost or gained electrons.",
      fields: [
        {
          id: "charge",
          label: "Charge",
          kind: "charge",
          right: "−3",
          help: (g) => (g === "+3" ? "The size is right, but it has more electrons than protons, so it's negative: 7 − 10 = −3." : "Charge = protons − electrons. 7 − 10 = −3."),
        },
        { id: "kind", label: "What kind of ion?", kind: "choice", choices: ["cation", "anion"], right: "anion", help: () => "It gained electrons, so it's negative. A negative ion is an anion." },
      ],
    },
    {
      id: "build-s",
      part: "ions",
      say: [
        show("To find an ion's electrons, start with the atomic number. If the charge is positive, subtract it, because electrons were lost. Al³⁺ has 13 − 3 = 10.", "student"),
        show("If the charge is negative, add it, because electrons were gained. Cl⁻ has 17 + 1 = 18.", "student"),
      ],
      load: { p: 16, n: 16, e: 16 },
      build: S34,
      card: { show: "target", atom: S34 },
      task: `Build ${isotopeText(S34)} from its notation, then check it`,
      line: focused("Now build this sulfur ion. The protons are in already. Work out the neutrons and the electrons."),
      then: [excited("Exactly. 34 − 16 = 18 neutrons, and 16 + 2 = 18 electrons.")],
    },
    {
      id: "build-s-again",
      again: "build-s",
      part: "ions",
      say: [happy(ANOTHER)],
      load: { p: 20, n: 20, e: 20 },
      build: CA42,
      card: { show: "target", atom: CA42 },
      task: `Build ${isotopeText(CA42)} from its notation, then check it`,
      line: focused("This is a calcium ion, and the protons are in. Look at the sign of the charge before you change the electrons."),
    },
    {
      id: "backward",
      part: "ions",
      say: [
        show("Charge = protons − electrons, so it works backward too: protons = electrons + charge.", "student"),
        show("Say an ion has 18 electrons and a charge of −1. It has 18 + (−1) = 17 protons. Box 17 on the periodic table is chlorine.", "student"),
      ],
      load: { p: 0, n: 0, e: 0 },
      task: "Work out which element a hidden ion is",
      line: focused("This one is a real puzzle. I'm hiding an ion, and here are three clues. Start with the protons."),
      ask: "The hidden ion has 18 electrons, 16 neutrons and a charge of −3.",
      fields: [
        {
          id: "protons",
          label: "Protons",
          kind: "number",
          right: "15",
          help: (g) => `${g === "21" ? "A charge of −3 means 3 more electrons than protons, so there are fewer protons. " : g === "18" ? "18 protons would make it neutral. " : ""}Protons = electrons + charge: 18 + (−3) = 15.`,
        },
        { id: "symbol", label: "Symbol", kind: "symbol", right: "P", help: () => "The atomic number is the number of protons: 18 + (−3) = 15. Element 15 is phosphorus, P." },
        {
          id: "mass",
          label: "Mass number",
          kind: "number",
          right: "31",
          help: (g) => `${g === "34" ? "That's neutrons plus electrons. Electrons aren't counted. " : ""}Mass number = protons + neutrons: 15 + 16 = 31.`,
        },
      ],
      then: [excited("It was ³¹P³⁻, a phosphorus ion. You worked that out from three numbers.")],
    },
    // ------------------------------------------------ isoelectronic
    {
      id: "potassium",
      part: "isoelectronic",
      say: [show("Here's neutral argon: 18 protons and 18 electrons. This time, leave the electrons alone.")],
      load: { p: 18, n: 20, e: 18 },
      goal: { p: 19, n: 20, e: 18 },
      card: LIVE,
      task: "Add 1 proton to argon",
      line: show("Add one proton, and watch what changes and what doesn't.", "protons"),
    },
    {
      id: "calcium",
      part: "isoelectronic",
      say: [],
      goal: { p: 20, n: 20, e: 18 },
      card: LIVE,
      task: "Add 1 more proton",
      line: show("Now it's a potassium ion, K⁺. Add one more proton.", "protons"),
      then: [show("Argon, K⁺ and Ca²⁺ are three different elements, but each has 18 electrons. Atoms or ions with the same number of electrons are isoelectronic.")],
    },
    {
      id: "isoelectronic",
      part: "isoelectronic",
      say: [],
      task: "Find another isoelectronic one",
      line: focused("Work out how many electrons each one has, and look for 18."),
      ask: "Ar, K⁺ and Ca²⁺ each have 18 electrons.",
      fields: [
        {
          id: "also",
          label: "Which of these also has 18 electrons?",
          kind: "choice",
          choices: ["S (atomic number 16)", "Mg²⁺ (atomic number 12)", "Cl⁻ (atomic number 17)"],
          right: "Cl⁻ (atomic number 17)",
          help: (g) => `${g.startsWith("Mg") ? "" : "Neutral sulfur has 16 electrons, the same as its protons. "}${g.startsWith("S") ? "" : "Mg²⁺ lost 2 electrons: 12 − 2 = 10. "}Cl⁻ gained one: 17 + 1 = 18.`,
        },
      ],
    },
    {
      id: "isoelectronic-again",
      again: "isoelectronic",
      part: "isoelectronic",
      say: [happy(ANOTHER)],
      task: "Find one more with 18 electrons",
      line: focused("Same question, with three new choices. Work out each one's electrons."),
      ask: "Ar, K⁺ and Ca²⁺ each have 18 electrons.",
      fields: [
        {
          id: "also",
          label: "Which of these also has 18 electrons?",
          kind: "choice",
          choices: ["P³⁻ (atomic number 15)", "Si (atomic number 14)", "Al³⁺ (atomic number 13)"],
          right: "P³⁻ (atomic number 15)",
          help: (g) => `${g.startsWith("Si") ? "Neutral silicon has 14 electrons, the same as its protons." : "Al³⁺ lost 3 electrons: 13 − 3 = 10."} P³⁻ gained three: 15 + 3 = 18.`,
        },
      ],
    },
    // ------------------------------------------------ mystery atoms
    ...mysterySteps(seed),
  ];
}

