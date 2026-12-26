import type { Briefing, Line, Script } from "../core/guide";
import type { Bench } from "./model";
import type { LabStep, Say } from "./steps";

// The molecule lab's script for the shared guide (lib/labs/core/guide.ts):
// Salty's opening, then the steps (steps.ts). A step is done when the model says so.

export const MOLECULE_BRIEFING: Briefing = {
  goal: { text: "Build molecules, find which ones are polar, and see what holds them to each other." },
  why: [{ text: "Water is a liquid at room temperature and methane is a gas, though their molecules are almost the same size. By the end you'll be able to say why, starting from a Lewis structure." }],
  ideas: [
    { term: "Molecular geometry", text: "the 3D arrangement of the atoms in a molecule." },
    { term: "Electronegativity", text: "how strongly an atom attracts shared electrons." },
    { term: "Polar molecule", text: "a molecule with a slightly positive end and a slightly negative end." },
    { term: "Intermolecular force", text: "an attraction between one molecule and another." },
  ],
  plan: [{ text: "Add electron domains to an atom and see the shapes they make, compare how atoms share electrons, test molecules in an electric field, warm up pairs until they come apart, then solve seven mystery questions." }],
};

export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! Molecules are far too small to see, so this table shows big holograms of them.", mood: "happy", gesture: "wave" },
  { text: "That ball is the center atom of a molecule. We'll join other atoms to it and see where they go. Pieces go into the light from the pads along the front edge.", mood: "confident", gesture: "point", at: "viewer" },
];

export const ALL_DONE: Say = { text: "That's everything! Hand in when you're ready, and you'll see how the mystery questions went.", mood: "excited", gesture: "cheer" };
export const PART_DONE: Say = { text: "That's that part again. Your score hasn't changed. Go back to your report when you're ready.", mood: "happy" };
export const WELCOME_BACK: Say = { text: "Welcome back! Everything is just as you left it.", mood: "happy", gesture: "wave" };

export const asLine = (l: Say): Line<Bench> => ({ ...l });

/** `again`: one part practiced again after handing in. */
export const moleculeGuide = (steps: readonly LabStep[], again = false): Script<Bench> => ({
  briefing: MOLECULE_BRIEFING,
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
    { id: "hand-in", say: [], task: { label: again ? "Go back to your report" : "Hand in", done: () => false, line: asLine(again ? PART_DONE : ALL_DONE) } },
  ],
  interjections: [],
});
