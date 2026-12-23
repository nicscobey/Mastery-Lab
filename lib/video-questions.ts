// Questions on a video's timeline (docs/unit-videos-design.md, V2): the
// pure rules shared by the teacher's editor, the student's question panel
// and the tests (lib/test/video-questions.test.ts). No server or browser APIs.

import type { NumberSpec, OffPart, ShownAnswer } from "@/lib/number-answer";
import { textParts, type EditorPicture, type PictureMap } from "@/lib/question-pictures";
import { richFromPlain, richPictureIds } from "@/lib/question-rich";
import { formatTime } from "@/lib/videos";

export type QuestionKind = "choice" | "reflection" | "number";

/** Multiple choice and number questions are scored; written ones never are. */
export const isScored = (kind: QuestionKind) => kind !== "reflection";
export type LaterTryCredit = "full" | "half" | "none";

/** A question as the teacher edits it (the right answer included). */
export type TeacherQuestion = {
  id: string;
  at: number;
  kind: QuestionKind;
  graded: boolean;
  prompt: string;
  /** The rich version (R1b); null: the plain text is all there is. */
  promptHtml: string | null;
  points: number;
  objectiveId: string | null;
  /** Set by hand; null = the default (previous question, or the start). */
  rewatchFrom: number | null;
  feedback: string;
  feedbackHtml: string | null;
  choices: { id: string; body: string; body_html?: string | null }[];
  /** 0-based; null for a reflection or a number question. */
  correctIndex: number | null;
  /** A number question's key; null otherwise. */
  number: NumberSpec | null;
  bankQuestionId: string | null;
  /** How many students have answered it (score-changing edits then wait as "not applied yet"). */
  answered: number;
  /** Changes waiting to be applied (correctIndex 0-based); null: none. */
  pending: { points?: number; graded?: boolean; correctIndex?: number } | null;
  /** Its pictures (question, choices, feedback), with links, for the editor. */
  pictures: EditorPicture[];
};

/** What a student sends for one try. A number is the plain form the page read. */
export type VideoAnswerInput = { choiceId: string } | { text: string } | { number: string; unit: string | null };

/** One try, as the student sees it. */
export type StudentTry = {
  try: number;
  choiceId: string | null;
  /** A written answer, or a number try's number (the plain form). */
  text: string | null;
  /** A number try: the unit typed, and which part was off. */
  unit: string | null;
  offPart: OffPart | null;
  correct: boolean | null;
  at: string;
};

/** A question as the student sees it (my_video_questions): never the key before it may be shown. */
export type StudentQuestion = {
  id: string;
  at: number;
  kind: QuestionKind;
  graded: boolean;
  points: number;
  prompt: string;
  promptHtml: string | null;
  rewatchFrom: number;
  choices: { id: string; body: string; body_html?: string | null }[];
  /** null: unlimited (or a reflection). */
  triesAllowed: number | null;
  tries: StudentTry[];
  done: boolean;
  feedback: string | null;
  /** Like feedback: only after a wrong try. */
  feedbackHtml: string | null;
  rightChoiceId: string | null;
  /** A number question: whether it asks for units, and the right answer once it may be shown. */
  asksUnit: boolean;
  rightNumber: ShownAnswer | null;
  /** Its pictures, with short-lived links made on the server (the database decides which: feedback ones after a wrong try). */
  pictures?: PictureMap;
};

export type StudentQuestions = {
  finished: boolean;
  finishedAt: string | null;
  earned: number;
  possible: number;
  done: number;
  total: number;
  laterTryCredit: LaterTryCredit;
  showAnswerAfter: boolean;
  rewatchWithAnswers: boolean;
  questions: StudentQuestion[];
};

/** Reads my_video_questions' (or answer_video_question's) JSON into types, defensively. */
export function toStudentQuestion(raw: Record<string, unknown>): StudentQuestion {
  const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    id: String(raw.id),
    at: Number(raw.at),
    kind: raw.kind === "reflection" || raw.kind === "number" ? raw.kind : "choice",
    graded: raw.graded === true,
    points: Number(raw.points ?? 0),
    prompt: String(raw.prompt ?? ""),
    promptHtml: typeof raw.prompt_html === "string" ? raw.prompt_html : null,
    rewatchFrom: Number(raw.rewatchFrom ?? 0),
    choices: arr(raw.choices).map((c) => ({ id: String(c.id), body: String(c.body ?? ""), body_html: typeof c.body_html === "string" ? c.body_html : null })),
    triesAllowed: raw.triesAllowed === null || raw.triesAllowed === undefined ? null : Number(raw.triesAllowed),
    tries: arr(raw.tries).map((t) => ({
      try: Number(t.try),
      choiceId: (t.choiceId as string | null) ?? null,
      text: (t.text as string | null) ?? null,
      unit: (t.unit as string | null) ?? null,
      offPart: t.offPart === "number" || t.offPart === "sig_figs" || t.offPart === "units" ? t.offPart : null,
      correct: t.correct === null || t.correct === undefined ? null : t.correct === true,
      at: String(t.at ?? ""),
    })),
    done: raw.done === true,
    feedback: (raw.feedback as string | null) ?? null,
    feedbackHtml: typeof raw.feedback_html === "string" ? raw.feedback_html : null,
    rightChoiceId: (raw.rightChoiceId as string | null) ?? null,
    asksUnit: raw.asksUnit === true,
    rightNumber: shownOfRaw(raw.rightNumber),
  };
}

function shownOfRaw(v: unknown): ShownAnswer | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  const kind = (["exact", "absolute", "percent", "range"] as const).find((k) => k === r.kind);
  return kind ? { written: str(r.written), kind, low: str(r.low), high: str(r.high), unit: str(r.unit) } : null;
}

export function toStudentQuestions(raw: Record<string, unknown>): StudentQuestions {
  return {
    finished: raw.finished === true,
    finishedAt: (raw.finishedAt as string | null) ?? null,
    earned: Number(raw.earned ?? 0),
    possible: Number(raw.possible ?? 0),
    done: Number(raw.done ?? 0),
    total: Number(raw.total ?? 0),
    laterTryCredit: (["full", "half", "none"] as const).find((c) => c === raw.laterTryCredit) ?? "full",
    showAnswerAfter: raw.showAnswerAfter !== false,
    rewatchWithAnswers: raw.rewatchWithAnswers !== false,
    questions: (Array.isArray(raw.questions) ? (raw.questions as Record<string, unknown>[]) : []).map(toStudentQuestion),
  };
}

// ---------------------------------------------------------------------------
// Settings

export const TRIES_CHOICES: [string, string][] = [
  ["1", "1"],
  ["2", "2"],
  ["3", "3"],
  ["unlimited", "Unlimited"],
];

export const triesValue = (n: number | null) => (n === null ? "unlimited" : String(n));
export const triesFromValue = (v: string): number | null => (v === "unlimited" ? null : Number(v));

export const CREDIT_LABELS: Record<LaterTryCredit, string> = {
  full: "Full points",
  half: "Half points",
  none: "No points",
};

/** The design's defaults for the try settings. */
export const QUESTION_DEFAULTS = { triesPerQuestion: 2 as number | null, laterTryCredit: "full" as LaterTryCredit, showAnswerAfter: true, rewatchWithAnswers: true };

/** "2 tries", "1 try", "Unlimited tries". */
export const triesLabel = (n: number | null) => (n === null ? "Unlimited tries" : `${n} ${n === 1 ? "try" : "tries"}`);

/** Points as people write them: 1, 2.5. */
export const pointsText = (n: number) => String(Math.round(n * 100) / 100);

/** "1 point", "2.5 points". */
export const pointsLabel = (n: number) => `${pointsText(n)} ${n === 1 ? "point" : "points"}`;

/** "4 questions · 3 points" for the student's header and the unit list. */
export function questionsLabel(total: number, possible: number): string | null {
  if (total === 0) return null;
  const q = `${total} ${total === 1 ? "question" : "questions"}`;
  return possible > 0 ? `${q} · ${pointsLabel(possible)}` : q;
}

/** The Settings tab's "counts toward the grade" sentence. */
export function gradedText(graded: number, total: number, source: string): string {
  if (source === "drive") return "Not graded: Google Drive videos can't have questions.";
  if (source === "needed" && total === 0) return "Not graded yet: add its video, then its questions.";
  if (total === 0) return "Not graded: it has no questions yet. Watching alone earns nothing.";
  if (graded === 0) return "Not graded: none of its questions are graded. Watching alone earns nothing.";
  return `Counts toward the grade: points from ${graded} graded ${graded === 1 ? "question" : "questions"}. Watching alone earns nothing.`;
}

// ---------------------------------------------------------------------------
// The timeline

/** Where a question's "rewatch" starts by default: the previous question's time, or the start. */
export function defaultRewatchFrom(questions: { id: string; at: number }[], id: string, start: number): number {
  const me = questions.find((q) => q.id === id);
  if (!me) return start;
  const before = questions.filter((q) => q.id !== id && q.at < me.at).map((q) => q.at);
  return before.length ? Math.max(...before) : start;
}

/** "Rewatch 3:10–4:05". */
export const rewatchLabel = (from: number, to: number) => `Rewatch ${formatTime(from)}–${formatTime(to)}`;

/** Questions sorted by time (then as added). */
export const byTime = <T extends { at: number }>(qs: T[]) => [...qs].sort((a, b) => a.at - b.at);

/**
 * The question the player should stop at while playing from `prev` to
 * `now`: the first one not done whose time was crossed. With a fresh start
 * (`prev` null), one within half a second of `now`.
 */
export function questionCrossed<T extends { at: number; done: boolean }>(questions: T[], prev: number | null, now: number): T | null {
  for (const q of byTime(questions)) {
    if (q.done) continue;
    if (prev === null ? Math.abs(now - q.at) <= 0.5 : q.at > prev - 0.05 && q.at <= now + 0.05) return q;
  }
  return null;
}

/** A seek from `from` to `to` that would jump over a question not done stops at it. */
export function questionInTheWay<T extends { at: number; done: boolean }>(questions: T[], from: number, to: number): T | null {
  if (to <= from) return null;
  return byTime(questions).find((q) => !q.done && q.at > from + 0.05 && q.at < to - 0.05) ?? null;
}

/** A time typed in the editor ("4:05"), kept inside the part students watch. */
export function clampAt(at: number, range: { start: number; end: number | null }): number {
  const lo = range.start;
  const hi = range.end ?? Number.POSITIVE_INFINITY;
  return Math.round(Math.min(Math.max(at, lo), hi));
}

// ---------------------------------------------------------------------------
// Choices and tries

/**
 * Choices in a new order for each try after the first (the design: shuffled
 * on the next try). The same question and try always give the same order.
 */
export function choicesForTry<T extends { id: string }>(choices: T[], questionId: string, tryNumber: number): T[] {
  if (tryNumber <= 1 || choices.length < 2) return choices;
  let seed = 0;
  for (const ch of `${questionId}:${tryNumber}`) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const out = [...choices];
  for (let i = out.length - 1; i > 0; i -= 1) {
    seed = (seed * 1103515245 + 12345) >>> 0;
    const j = seed % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  // Never the same order as the last try when it can differ.
  if (out.every((c, i) => c.id === choices[i].id)) out.push(out.shift()!);
  return out;
}

/** "1 try left", "No tries left", null when unlimited. */
export function triesLeftText(q: Pick<StudentQuestion, "triesAllowed" | "tries">): string | null {
  if (q.triesAllowed === null) return null;
  const left = Math.max(0, q.triesAllowed - q.tries.length);
  return left === 0 ? "No tries left" : `${left} ${left === 1 ? "try" : "tries"} left`;
}

/** What a question earned, for the receipt. */
export function questionEarned(q: StudentQuestion, credit: LaterTryCredit): number {
  if (!isScored(q.kind) || !q.graded) return 0;
  const right = q.tries.find((t) => t.correct);
  if (!right) return 0;
  if (right.try === 1 || credit === "full") return q.points;
  return credit === "half" ? q.points / 2 : 0;
}

/** The receipt's line for one question: "Right on the first try", "Right on try 2", "Not right", "Answered". */
export function questionResultText(q: StudentQuestion): string {
  if (q.kind === "reflection") return q.tries.length ? "Answered" : "Not answered yet";
  const right = q.tries.find((t) => t.correct);
  if (right) return right.try === 1 ? "Right on the first try" : `Right on try ${right.try}`;
  return q.done ? "Not right" : "Not answered yet";
}

/** "3 of 4 points" (or "Not graded" when there's nothing to earn). */
export const scoreText = (earned: number, possible: number) =>
  possible > 0 ? `${pointsText(earned)} of ${pointsLabel(possible)}` : "Not graded";

/** Checks the teacher's question before it's sent; a plain sentence, or null. */
export function questionProblem(q: {
  kind: QuestionKind;
  prompt: string;
  choices: string[];
  correctIndex: number | null;
  points: number;
  /** A number question's key, null until it's complete. */
  number?: NumberSpec | null;
}): string | null {
  if (q.prompt.trim() === "") return "Write the question.";
  if (q.kind === "reflection") return null;
  if (q.kind === "number") {
    if (!q.number) return "Finish the number answer: type the right answer and how close counts.";
    if (!(q.points > 0) || q.points > 100) return "Points are more than 0, up to 100.";
    return null;
  }
  const filled = q.choices.map((c) => c.trim());
  if (filled.length < 2) return "Add at least 2 choices.";
  if (filled.some((c) => c === "")) return "Fill in every choice, or remove the empty one.";
  if (q.correctIndex === null || q.correctIndex >= filled.length) return "Choose the right answer.";
  if (!(q.points > 0) || q.points > 100) return "Points are more than 0, up to 100.";
  return null;
}

// ---------------------------------------------------------------------------
// Pictures in the editor (docs/review/video-question-pictures.md)

const PICTURE_NODE = /<div data-picture="([0-9a-f-]{36})"><\/div>/g;

/**
 * A saved choice as the editor holds it: its picture (shown above its words,
 * as in the question bank) and its words as rich text without the picture.
 * Text written before rich text keeps its picture in a [[picture:<id>]] line.
 */
export function choiceWithPicture(body: string, bodyHtml: string | null | undefined): { picture: string | null; html: string } {
  if (bodyHtml) {
    const ids = [...bodyHtml.matchAll(PICTURE_NODE)].map((m) => m[1]);
    return { picture: ids[0] ?? null, html: bodyHtml.replace(PICTURE_NODE, "") };
  }
  const parts = textParts(body);
  const picture = parts.find((p) => p.kind === "picture");
  const words = parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("\n");
  return { picture: picture?.kind === "picture" ? picture.id : null, html: richFromPlain(picture ? words : body, "short") };
}

/** A choice as saved: its picture (by id) first, then its words (as the question bank saves one). */
export const choiceHtmlWithPicture = (picture: string | null, html: string) => (picture ? `<div data-picture="${picture}"></div>` : "") + html;

/**
 * The pictures a question being edited uses, in order: the question's, the
 * choices' (a multiple choice question only: other kinds save no choices),
 * and the feedback's. These are the pictures saved with it.
 */
export function draftPictureIds(d: { kind: QuestionKind; prompt: string; choicePictures: (string | null)[]; feedback: string }): string[] {
  return [
    ...richPictureIds(d.prompt),
    ...(d.kind === "choice" ? d.choicePictures.filter((p): p is string => p !== null) : []),
    ...richPictureIds(d.feedback),
  ];
}
