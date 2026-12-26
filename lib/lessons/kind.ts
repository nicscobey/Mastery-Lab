import { FINAL_COUNT } from "./types";

// What's a lesson among the things kept as labs, and its word. Small on
// purpose: pages' code in the browser uses it without loading every lesson.

/** Whether something kept as a lab is a lesson. The database's functions use the same rule: the id starts "lesson-". */
export const isLesson = (labId: string | null | undefined): boolean => typeof labId === "string" && labId.startsWith("lesson-");
/** "Lesson" or "Lab", for what's kept as a lab. */
export const labWord = (labId: string | null | undefined): "Lesson" | "Lab" => (isLesson(labId) ? "Lesson" : "Lab");
/** Set on a row whose kind is "lab" when it's a lesson, for rows that don't carry the lab's id. */
export type LessonMark = { lesson?: true };
export const lessonMark = (labId: string | null | undefined): LessonMark => (isLesson(labId) ? { lesson: true } : {});
/** A row's kind as people see it: "lesson" for a lesson, else its own. */
export const shownKind = <K extends string>(row: { kind: K } & LessonMark): K | "lesson" => (row.lesson ? "lesson" : row.kind);

/** How many of the six a stored score stands for. */
export const rightOfSix = (percent: number) => Math.round((percent / 100) * FINAL_COUNT);
/** "4 of 6" */
export const sixText = (percent: number) => `${rightOfSix(percent)} of ${FINAL_COUNT}`;
