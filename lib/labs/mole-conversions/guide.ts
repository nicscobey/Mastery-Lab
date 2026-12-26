import type { Briefing, Script } from "../core/guide";
import { isDone, type Bench } from "./model";
import type { LabStep, Say } from "./steps";

// Mole conversions' script for the shared guide (lib/labs/core/guide.ts):
// Salty's opening, then the steps (steps.ts). A step is done when the model says so.

export const MOLE_BRIEFING: Briefing = {
  goal: { text: "Weigh real samples, and convert between their mass, their moles and their number of particles." },
  why: [{ text: "Nobody can count atoms one at a time. The mole lets you count them with a balance, and every calculation in chemistry from here on uses it." }],
  ideas: [
    { term: "Mole (mol)", text: "a counting unit, like a dozen: 6.02 × 10²³ particles." },
    { term: "Representative particle", text: "what a substance is made of: atoms, molecules or formula units." },
    { term: "Molar mass", text: "the mass of one mole of a substance, in g/mol." },
    { term: "Conversion factor", text: "two equal amounts written as a fraction, used to change units." },
  ],
  plan: [{ text: "Weigh out one mole of three substances, learn each conversion and test it on the balance, then solve a seven-question challenge. Have a calculator ready." }],
};

export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to count atoms, trillions and trillions of them, using nothing but a balance.", mood: "happy", gesture: "wave" },
  { text: "Drag things on the table to use them, or click them. And grab a calculator, because we'll need one soon.", mood: "confident" },
];

export const ALL_DONE: Say = { text: "That's everything! Hand in when you're ready, and you'll see how the challenge went.", mood: "excited", gesture: "cheer" };
export const WELCOME_BACK: Say = { text: "Welcome back! Everything is just as you left it.", mood: "happy", gesture: "wave" };

export const moleGuide = (steps: readonly LabStep[]): Script<Bench> => ({
  briefing: MOLE_BRIEFING,
  steps: [
    { id: "opening", say: OPENING },
    ...steps.map((s) => ({
      id: s.id,
      say: s.say,
      task: { label: s.task, done: (b: Bench) => isDone(s, b), line: s.line },
      then: s.then,
      skip: (b: Bench) => isDone(s, b),
    })),
    // Never done here: handing in ends the run.
    { id: "hand-in", say: [], task: { label: "Hand in", done: () => false, line: ALL_DONE } },
  ],
  interjections: [],
});
