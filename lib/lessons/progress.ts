import { getLesson } from "./catalog";
import { FINAL_COUNT } from "./types";

// How a lesson's place and score read, everywhere they show. Safe in client components.

/** "Table, part 5 of 8": where a student's attempt in progress is, from its saved place. */
export function lessonProgress(lessonId: string, resume: unknown): { label: string; percent: number } {
  const parts = getLesson(lessonId)?.lesson.parts ?? [];
  const part = typeof resume === "object" && resume !== null && "part" in resume ? resume.part : null;
  const n = Math.max(0, parts.indexOf(typeof part === "string" ? part : ""));
  return { label: parts.length ? `${parts[n]}, part ${n + 1} of ${parts.length}` : "Started", percent: parts.length ? Math.round((n / parts.length) * 100) : 0 };
}

/** How many of the six a stored score stands for. */
export const rightOfSix = (percent: number) => Math.round((percent / 100) * FINAL_COUNT);
/** "4 of 6" */
export const sixText = (percent: number) => `${rightOfSix(percent)} of ${FINAL_COUNT}`;
