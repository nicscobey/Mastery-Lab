import type { Briefing, Line, Script } from "../core/guide";
import type { Bench } from "./model";
import type { LabStep, Say } from "./steps";

// Atomic structure's script for the shared guide (lib/labs/core/guide.ts):
// Salty's opening, then the steps (steps.ts). A step is done when the model says so.

export const ATOMIC_BRIEFING: Briefing = {
  goal: { text: "Build atoms from their three particles, and work out what each particle decides." },
  why: [{ text: "Every element, charge and chemical symbol in this unit comes down to three numbers: how many protons, neutrons and electrons an atom has." }],
  ideas: [
    { term: "Nucleus", text: "the center of the atom, where the protons and neutrons are." },
    { term: "Electron cloud", text: "the region around the nucleus, where the electrons are." },
    { term: "Element notation", text: "a symbol that shows an atom's mass number, atomic number and charge." },
    { term: "Isotopes", text: "atoms of the same element with different numbers of neutrons." },
    { term: "Ion", text: "an atom that has gained or lost electrons." },
  ],
  plan: [{ text: "Add particles one at a time, record what each one changes, read and write element notation, compare isotopes, make ions, then solve seven mystery questions." }],
};

export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! An atom is the smallest unit of an element, and real ones are far too small to see.", mood: "happy", gesture: "wave" },
  { text: "So we have this hologram table. It shows an atom big enough to work on with your hands: drag particles in, pull them out, and turn it around.", mood: "confident", gesture: "point", at: "builder" },
];

export const ALL_DONE: Say = { text: "That's everything! Hand in when you're ready, and you'll see how the mystery questions went.", mood: "excited", gesture: "cheer" };
export const WELCOME_BACK: Say = { text: "Welcome back! The table is just as you left it.", mood: "happy", gesture: "wave" };

export const asLine = (l: Say): Line<Bench> => ({ ...l });

export const atomicGuide = (steps: readonly LabStep[]): Script<Bench> => ({
  briefing: ATOMIC_BRIEFING,
  steps: [
    { id: "opening", say: OPENING.map(asLine) },
    ...steps.map((s) => ({
      id: s.id,
      say: s.say.map(asLine),
      task: { label: s.task, done: (b: Bench) => b.done.includes(s.id), line: asLine(s.line) },
      then: s.then?.map(asLine),
      skip: (b: Bench) => b.done.includes(s.id),
    })),
    // Never done here: handing in ends the run.
    { id: "hand-in", say: [], task: { label: "Hand in", done: () => false, line: asLine(ALL_DONE) } },
  ],
  interjections: [],
});
