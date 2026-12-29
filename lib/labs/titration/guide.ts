import type { IndicatorId } from "./indicators";
import type { TrialData } from "./attempt";

// The guide: Salty walks the student through the lab, one step at a time.
// A step has lines Salty says (the student moves on with Next), then usually
// a task: something to do in the lab, checked against a snapshot of the lab
// each time it changes. When the task is done, Salty says the step's closing
// lines and the next step begins. Interjections are short reactions to
// things the student does (an overshoot, a stopcock left open); they wait
// until Salty has finished his current line, so he never talks over himself.
// A mistake that matters (handling chemicals without goggles, running NaOH
// in before the trial is set up) is urgent: Salty stops mid-line to call it
// out, and the student has to put it right (a "fix") before he carries on
// from where he left off.
//
// The engine is shared by every lab (lib/labs/core/guide.ts); this file
// gives it titration's snapshot, targets and highlights. The script itself
// is in salty-script.ts.

import type * as Core from "@/lib/labs/core/guide";
export type { Mood, Gesture } from "@/lib/labs/core/guide";
import { startGuide as startCore } from "@/lib/labs/core/guide";
export { BRIEFING_STEP, briefingStep, currentLine, currentTask, resolve, advance, observe, enqueue, restartAt, openAt } from "@/lib/labs/core/guide";
/** Things in the lab Salty can point or look at. */
export type Target = "student" | "burette" | "flask" | "goggles" | "computer" | "indicator" | "stopcock" | "naoh" | "hcl";
/** On-screen controls the guide can draw attention to. */
export type Highlight = "view-overview" | "view-burette" | "view-flask" | "view-monitor" | "stopcock" | "swirl" | "new-trial";
/** "titrate": the close-up the bench eases to while the stopcock is open; "indicators": the dropper bottles, close up. */
export type View = "overview" | "burette" | "flask" | "monitor" | "titrate" | "indicators";

/** What the guide can see of the lab. */
export type LabSnapshot = {
  view: View;
  goggles: boolean;
  /** Indicator in the flask, if any. */
  indicator: IndicatorId | null;
  stopcockOpen: boolean;
  /** The burette has NaOH in it (it starts empty, for the student to fill). */
  buretteFilled: boolean;
  /** The flask holds its 25.00 mL of unknown HCl and stands under the burette (until then, a waste beaker does). */
  sampleIn: boolean;
  /** The student is swirling the flask (it's in their hand). */
  swirling: boolean;
  /** NaOH in the flask, mL (since the last fresh flask). */
  landedML: number;
  /** NaOH needed to reach equivalence for this unknown, mL (Salty knows it; the student doesn't). */
  equivalenceML: number;
  /** Burette reading now, mL (negative: the meniscus is above the 0.00 line, off the scale). */
  readingML: number;
  /** The burette has run dry (filled, but nothing left to run out). */
  buretteEmpty: boolean;
  /** Rows of the results table (trial 1 = Rough, 2–4 = trials 1–3). */
  trials: TrialData[];
  /** Trials whose titre has been calculated. */
  calculated: number[];
};

export type Line = Core.Line<LabSnapshot, Target>;
export type Task = Core.Task<LabSnapshot, Target, Highlight>;
export type Step = Core.Step<LabSnapshot, Target, Highlight>;
export type Interjection = Core.Interjection<LabSnapshot, Target, Highlight>;
export type BriefingPoint = Core.BriefingPoint<Target>;
export type Briefing = Core.Briefing<Target>;
export type Script = Core.Script<LabSnapshot, Target, Highlight>;
export type GuideState = Core.GuideState<LabSnapshot, Target, Highlight>;

export const startGuide = (): GuideState => startCore();

// ---------------------------------------------------------------- helpers for the script

export const trialRow = (s: LabSnapshot, trial: number) => s.trials.find((t) => t.trial === trial);
export const titreOf = (s: LabSnapshot, trial: number) => {
  const t = trialRow(s, trial);
  return t && t.initialReadingML !== null && t.finalReadingML !== null ? t.finalReadingML - t.initialReadingML : null;
};
/** How far past equivalence the flask is, mL (negative: not there yet). */
export const pastEquivalence = (s: LabSnapshot) => s.landedML - s.equivalenceML;
/**
 * The indicator has changed color for good: past equivalence, with phenolphthalein in.
 * Exactly at equivalence (which always falls on a drop) the flask is neutral and still
 * colorless; a thousandth of a mL past it is enough to turn it.
 */
export const atEndpoint = (s: LabSnapshot) => s.indicator !== null && pastEquivalence(s) > 0.001;
/** A fresh sample under the burette: acid in, nothing added yet. */
export const freshFlask = (s: LabSnapshot) => s.sampleIn && s.landedML === 0 && s.indicator === null;
export const fmt = (mL: number) => mL.toFixed(2);
