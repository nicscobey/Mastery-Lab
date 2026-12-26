// Balancing equations: why, counting, then the four steps with more help, and less.
import { shell } from "../shell";
import { T } from "../steps/chem-text";
import { finalPart } from "../steps/final";
import { notesPart, runPart } from "../steps/run";
import { PARTS } from "./parts";
import { css } from "./styles";

const WORDS = [
  ["Law of conservation of matter", "Matter can't be created or destroyed in a physical or chemical change."],
  ["Chemical equation", "A model of a reaction. It uses formulas and an arrow."],
  ["Reactant", "What you start with, on the left of the arrow."],
  ["Product", "What you make, on the right of the arrow."],
  ["Balanced", "Has the same number of each kind of atom on both sides."],
  ["Coefficient", "The big number in front of a formula, such as the 2 in {2CO}. It tells how many molecules (or moles)."],
  ["Subscript", "The small number after an element, such as the 2 in {CO2}. It tells how many atoms are in one molecule."],
  [
    "Molecule",
    "Atoms bonded together, such as {CO2}. For ionic compounds, such as {NaCl}, the smallest piece is called a formula unit. You count it the same way.",
  ],
  ["Element", "One kind of atom, such as {O} or {Fe}."],
  ["Substance", "One chemical, with its own formula."],
  ["Polyatomic ion", "A group of atoms with one charge that stays together, such as {SO4^2-}, {NO3^-}, {PO4^3-} or {OH^-}."],
  ["Acid", "Here, a compound that starts with {H}, such as {HNO3}. It gives away {H^+}."],
  ["Base", "Here, a compound with {OH}, such as {Ba(OH)2}."],
  ["Combustion", "Burning. A fuel reacts with {O2} and makes {CO2} and {H2O}."],
  ["Hydrocarbon", "A compound of only carbon and hydrogen, such as {C2H2}."],
  ["Verify", "Check that it's right."],
  ["Denominator", "The bottom number of a fraction."],
];

export const lesson = {
  parts: PARTS.map((p) => p.name),
  css,
  words: WORDS.map(([word, meaning]) => [word, T(meaning)]),
  /** Where each skill is practiced again: the part, and the screen in it. */
  skills: {
    coef: [0, { i: 3 }],
    paren: [1, { i: 2 }],
    two: [1, { i: 4 }],
    check: [2, { i: 1 }],
    start: [4, { i: 3 }],
    bal: [4, { i: 3 }],
    lcm: [4, { i: 4 }],
    unit: [5, { i: 1 }],
    water: [5, { i: 3 }],
    odd: [6, { i: 2 }],
    fuel: [8, { i: 1 }],
    sub: [3, { i: 1 }],
  },
  play(el, n, at) {
    const part = PARTS[n];
    if (part.notes) notesPart(el, part);
    else if (part.items) runPart(el, part, at);
    else if (n === shell.lastPart()) finalPart(el, part);
  },
};
