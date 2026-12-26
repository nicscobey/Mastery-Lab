// Mole ratios: a kitchen recipe, then the equation, then solved together, then alone.
import { shell, Voice } from "../shell";
import { go, keepReading } from "../kit";
import { showIt } from "./final";
import { LINES } from "./lines";
import { equation, kitchen, notes, table, together, turn, watch } from "./parts";
import { css } from "./styles";

const PARTS = [kitchen, equation, watch, together, table, notes, turn, showIt];

export const lesson = {
  parts: ["Kitchen", "Equation", "Watch one", "Together", "Table", "Notes", "Your turn", "Show it"],
  css,
  /** Where each skill is practiced again: the part, and the place in it. */
  skills: {
    kitchen: [0, { step: "six" }],
    parts: [1, { step: "parts" }],
    ratio: [1, { step: "write" }],
    steps: [3, {}],
    back: [3, { i: 1 }],
    table: [4, { step: "fill" }],
    half: [6, { i: 0 }],
    mistake: [2, { s: 4 }],
    flip: [6, { step: "flip" }],
  },
  words: [
    ["Chemical equation", 'A recipe for a reaction, written with formulas. The arrow means "makes."'],
    ["Reactant", "What you start with. It's before the arrow."],
    ["Product", "What you make. It's after the arrow."],
    [
      "Coefficient",
      "The number in front of a formula. It tells you how many molecules, or moles, are in the recipe. If none is written, it's 1.",
    ],
    ["Subscript", "The small, low number in a formula. It tells you how many of that atom are in one molecule."],
    ["Balanced equation", "An equation with the same number of each atom on both sides."],
    ["Mole (mol)", "6.02 × 10²³ of something. That number is called Avogadro's number."],
    [
      "Mole ratio",
      "Two coefficients from a balanced equation, compared. It tells you how many moles of one chemical go with how many of another.",
    ],
    ["Conversion factor", "A fraction you multiply by to change one unit into another. A mole ratio can be one."],
    ["Stoichiometry", 'Using a balanced equation to work out amounts. You say it "stoy-kee-AH-muh-tree."'],
    ["Excess (XS)", "More than enough of a reactant, so it doesn't run out."],
    ["BCA mole table", "A table of moles Before the reaction, the Change, and After. Reactants go down, products go up."],
  ],
  wordsNote: '"Batch" is our own word, borrowed from the kitchen. It means running the equation once, exactly as it\'s written.',
  setup: keepReading,
  play(el, part, at) {
    PARTS[part](el, {
      at,
      save: (place) => shell.put(place),
      say: (id) => Voice.say(LINES[id]),
      hush: () => Voice.hush(),
      next: (label = "Continue") => go(el, label, () => shell.go(part + 1)),
      back: Boolean(shell.practicing),
      results: (skill) => shell.done(Boolean(skill)),
      tricky: (skill) => shell.tricky([skill]),
    });
  },
};
