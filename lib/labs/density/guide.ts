import type { Line as GuideLine, Script } from "@/lib/labs/core/guide";
import type { Bench } from "./model";
import { BRIEFING, CALCULATIONS_LINE, DENSITY_BRIEFING, DONE_LINE, DROPPED_LINE, QUESTIONS_LINE, type Line } from "./script";
import { STEPS } from "./steps";

// Density's script for the shared guide (lib/labs/core/guide.ts): Salty's
// opening, the bench steps (steps.ts), then the notebook. It follows the
// bench: the step is always the first one not done.

/** What the guide sees: the bench, and whether the notebook's parts are filled in. */
export type DensitySnapshot = Bench & { calcsDone: boolean; questionsDone: boolean };

/** A line of script.ts as the guide takes it. */
export const asLine = (l: Line): GuideLine<DensitySnapshot> => ({ text: l.text, mood: l.mood ?? "happy" });

const NOTEBOOK = "notebook";

export const DENSITY_GUIDE: Script<DensitySnapshot> = {
  briefing: DENSITY_BRIEFING,
  followsBench: true,
  steps: [
    { id: "opening", say: BRIEFING.map(asLine) },
    ...STEPS,
    { id: "calculations", part: NOTEBOOK, say: [], task: { label: "Do the calculations in the notebook", done: (s) => s.calcsDone, line: asLine(CALCULATIONS_LINE) } },
    { id: "questions", part: NOTEBOOK, say: [], task: { label: "Answer the questions in the notebook", done: (s) => s.questionsDone, line: asLine(QUESTIONS_LINE) } },
    // Never done here: handing in ends the run.
    { id: "hand-in", part: NOTEBOOK, say: [], task: { label: "Hand in", done: () => false, line: asLine(DONE_LINE) } },
  ],
  interjections: [
    // A sample dropped in, not slid: said at once. It's one of the script's
    // own reactions (not a reply from the page) because the drop also
    // finishes the step, and moving to the next step clears replies; this
    // way he says it first and the next step's line comes after.
    {
      id: "dropped",
      when: (s, before) => s.splashed !== null && before.splashed === null,
      once: false,
      urgent: true,
      say: [asLine(DROPPED_LINE)],
    },
  ],
};
