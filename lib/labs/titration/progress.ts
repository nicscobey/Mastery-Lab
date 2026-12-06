import { SALTY_SCRIPT } from "./salty-script";
import type { ResumeState } from "./saved";

// Where a saved attempt is, for the Continue card and "Your attempts"
// ("Trial 2 of 3"), from its saved bench (docs/labs-dashboard-design.md).
// Guided step ids end in the record's trial number: 1 is the rough trial,
// 2–4 the three accurate trials (salty-script.ts).

export type Progress = {
  /** "Getting set up", "Rough trial", "Trial 2 of 3", "Results sheet"; free play: trials recorded. */
  label: string;
  /** How far through the guided steps, 0–100; null in free play. */
  percent: number | null;
};

const ACCURATE = 3;

export function progressOf(mode: "guided" | "free_play", resume: ResumeState | null, trialsFinished: number): Progress {
  if (mode === "free_play") {
    return { label: trialsFinished === 0 ? "No trials finished yet" : `${trialsFinished} ${trialsFinished === 1 ? "trial" : "trials"} finished`, percent: null };
  }
  const steps = SALTY_SCRIPT.steps;
  if (!resume) return { label: "Getting set up", percent: 0 };
  if (resume.stepId === null || resume.stepId === "wrap-up") return { label: "Results sheet", percent: 100 };
  const index = steps.findIndex((s) => s.id === resume.stepId);
  const percent = index < 0 ? 0 : Math.round((index / steps.length) * 100);
  const trial = Number(/-(\d+)$/.exec(resume.stepId)?.[1]);
  if (!trial) return { label: "Getting set up", percent };
  if (trial === 1) return { label: "Rough trial", percent };
  return { label: `Trial ${trial - 1} of ${ACCURATE}`, percent };
}
