// Files and photos handed in with a quiz or test (docs/review/question-types.md,
// part 6). Safe on both sides.

import type { Sharpness } from "@/lib/hand-in/settings";

export type AnswerPage = {
  id: string;
  /** Null: a photo of the paper answers, for all of them. */
  questionId: string | null;
  kind: "image" | "pdf";
  url: string | null;
  thumbUrl: string | null;
  /** Made from this Word file; the teacher can download it. */
  original: { name: string; url: string | null } | null;
};

export type PaperPhotosInfo = {
  /** The last moment a photo can be added. */
  until: string;
  serverNow: string;
  photoCheck: Sharpness;
  questions: { number: number; prompt: string }[];
};

export const MAX_ANSWER_PAGES = 20;
export const PAPER_MINUTES = 10;

/** "Question 12" / "Questions 12, 13 and 14". */
export function questionsText(numbers: number[]): string {
  if (numbers.length < 2) return `Question ${numbers[0] ?? ""}`.trim();
  return `Questions ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
}

/** Whole minutes left, never 0 while there's time. */
export const minutesLeft = (until: number, now: number) => Math.max(0, Math.ceil((until - now) / 60_000));

/** "1 to 120", or null. */
export function toPaperMinutes(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 120 ? v : null;
}
