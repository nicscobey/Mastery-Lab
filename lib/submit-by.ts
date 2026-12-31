// How each assignment is submitted (docs/how-submitted-design.md): one short
// word, the same everywhere a piece of work is listed. Everything students do
// in STEMwise is online by itself; on a hand-in the teacher chooses. Pure, so
// it's tested without a page.

/** What a teacher can choose for a hand-in. */
export const SUBMIT_CHOICES = ["online", "paper", "either", "class"] as const;
export type SubmitChoice = (typeof SUBMIT_CHOICES)[number];
/** "both": a quiz or test with answers on paper that the teacher collects. */
export type SubmitBy = SubmitChoice | "both";

export const SUBMIT_WORDS: Record<SubmitBy, string> = {
  online: "Online",
  paper: "On paper",
  either: "Online or on paper",
  class: "In class",
  both: "Online and on paper",
};

/** Where no heading says what the word is about. */
export const SUBMIT_PHRASES: Record<SubmitBy, string> = {
  online: "Submit online",
  paper: "Submit on paper",
  either: "Submit online or on paper",
  class: "Done in class",
  both: "Submit online and on paper",
};

/** The choice in a hand-in's Settings, and what it means there. */
export const SUBMIT_LABELS: Record<SubmitChoice, string> = { online: "Online", paper: "On paper", either: "Either one", class: "In class" };
export const SUBMIT_HINTS: Record<SubmitChoice, string> = {
  online: "Students add photos or files here.",
  paper: "Students give you the paper, and you check it in. Nothing to upload.",
  either: "Students add photos or files here, or give you the paper.",
  class: "A presentation or work done in class. Nothing to submit.",
};

export const SUBMIT_NOTE_MAX = 200;

export const isSubmitChoice = (v: unknown): v is SubmitChoice => (SUBMIT_CHOICES as readonly unknown[]).includes(v);
/** A hand-in's own setting, as saved. */
export const submitChoiceOf = (v: unknown): SubmitChoice => (isSubmitChoice(v) ? v : "online");
export const isSubmitBy = (v: unknown): v is SubmitBy => v === "both" || isSubmitChoice(v);
/** Papers come to the teacher, who checks them in. */
export const takesPaper = (v: SubmitBy | null | undefined) => v === "paper" || v === "either";
/** Files can be added here. */
export const takesFiles = (v: SubmitBy | null | undefined) => v !== "paper" && v !== "class";

/**
 * How a thing in a class is submitted, or null for something nobody submits
 * (a resource, a link, a file, notes, a heading). `way`: what the database
 * says when it isn't simply online.
 */
export function submitByOf(kind: string, way?: string | null): SubmitBy | null {
  if (isSubmitBy(way)) return way;
  return ["practice", "lab", "lesson", "video", "handin", "test", "quiz"].includes(kind) ? "online" : null;
}

/** What's known about a paper: checked in, marked missing by the teacher, or not checked yet. */
export type PaperState = "in" | "missing" | null;

/**
 * Past due and not checked in yet: the paper may well be with the teacher, so
 * it isn't Missing until they say so.
 */
export const isAwaiting = (h: { submitBy: SubmitBy; paper: PaperState; handedIn: boolean; dueAt: string | null }, now: number) =>
  takesPaper(h.submitBy) && !h.handedIn && h.paper === null && h.dueAt !== null && Date.parse(h.dueAt) < now;
