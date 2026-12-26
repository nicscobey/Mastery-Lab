import { getLesson } from "./catalog";

// How a lesson's place and score read, everywhere they show. Safe in client components.

/** "Table, part 5 of 8": where a student's attempt in progress is, from its saved place. */
export function lessonProgress(lessonId: string, resume: unknown): { label: string; percent: number } {
  const parts = getLesson(lessonId)?.lesson.parts ?? [];
  const part = typeof resume === "object" && resume !== null && "part" in resume ? resume.part : null;
  const n = Math.max(0, parts.indexOf(typeof part === "string" ? part : ""));
  return { label: parts.length ? `${parts[n]}, part ${n + 1} of ${parts.length}` : "Started", percent: parts.length ? Math.round((n / parts.length) * 100) : 0 };
}

export { rightOfSix, sixText } from "./kind";
