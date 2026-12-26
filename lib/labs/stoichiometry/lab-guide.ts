import type { Briefing, Line, Script } from "../core/guide";
import type { LabStep, Say } from "./lesson";
import type { Run } from "./run";

// The playable lab's script for the shared guide (lib/labs/core/guide.ts):
// Salty's opening, then the steps (lesson.ts).

export const BRIEFING: Briefing = {
  goal: { text: "Predict how much salt a reaction should make. Then make it, weigh it, and see how close you got." },
  why: [{ text: "Every factory and pharmacy works this way: a balanced equation says how much product to expect, and percent yield says how well it went." }],
  ideas: [
    { term: "Mole ratio", text: "compares the moles of two substances. It comes from the coefficients in the balanced equation." },
    { term: "BCA mole table", text: "the moles of everything Before, the Change, and After." },
    { term: "Limiting reactant", text: "the reactant that runs out first and stops the reaction." },
    { term: "Theoretical yield", text: "the most product the reaction can make." },
    { term: "Percent yield", text: "how much of that you really got." },
  ],
  plan: [{ text: "Weigh a powder, predict the salt it can make, add acid until the fizzing stops, dry the salt and weigh it, then solve three problems on your own. You'll want a calculator and paper." }],
};

export const OPENING: Say[] = [
  { text: "Hey, I'm Salty, your lab partner today! We're going to make something close to my heart: salt. Sodium chloride, NaCl.", mood: "happy", gesture: "wave" },
  { text: "A balanced equation is like a recipe. It tells us how much salt to expect before we even start. Let's predict it, make it, and see how close we get. Click things on the bench to use them.", mood: "confident", gesture: "point", at: "dish" },
];
export const ALL_DONE: Say = { text: "That's everything! Hand in when you're ready to see how the three problems went.", mood: "excited", gesture: "cheer" };
export const WELCOME_BACK: Say = { text: "Welcome back! The bench is just as you left it.", mood: "happy", gesture: "wave" };

export const asLine = ({ text, mood, gesture, at }: Say): Line<Run> => ({ text: typeof text === "function" ? (r: Run) => text(r.bench) : text, mood, gesture, at });

export const labGuide = (steps: readonly LabStep[]): Script<Run> => ({
  briefing: BRIEFING,
  steps: [
    { id: "opening", say: OPENING.map(asLine) },
    ...steps.map((s) => ({
      id: s.id,
      say: s.say.map(asLine),
      task: { label: s.task, done: (r: Run) => r.done.includes(s.id), line: asLine(s.line) },
      then: s.then?.map(asLine),
      skip: (r: Run) => r.done.includes(s.id),
    })),
    { id: "hand-in", say: [], task: { label: "Hand in", done: () => false, line: asLine(ALL_DONE) } },
  ],
  interjections: [],
});
