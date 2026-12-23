// Printing assessments (docs/one-page-builder-design.md §11): the dialog's
// choices, what each copy and key holds, and the one-page summary grid.
// Pure: unit-tested in lib/test/print.test.ts. The papers themselves are
// drawn and saved by the database (create_print_set).

import { placedKeyText, type PlacedAsk, type PlacedSpec, type PlacedType, type MatchAsk, type MatchSpec, type OrderAsk, type OrderSpec } from "@/lib/placed-answers";
import type { PictureMap } from "@/lib/question-pictures";
import { CHOICE_LETTERS } from "@/lib/choice-letters";

export type PrintMode = "same" | "versions";
export type PrintKeys = "one" | "per_version";
export type PrintOptions = {
  /** Name, period and date lines at the top of each copy. */
  name_lines: boolean;
  instructions: boolean;
  /** Points next to each question. */
  points: boolean;
  /** Space under each question to show work. */
  work_space: boolean;
  /** The chosen reference sheets at the end of each copy. */
  sheets: boolean;
  /** A one-page grid of every version's answers, with the keys. */
  summary: boolean;
  keys: PrintKeys;
};

export const DEFAULT_PRINT_OPTIONS: PrintOptions = {
  name_lines: true,
  instructions: true,
  points: true,
  work_space: true,
  sheets: true,
  summary: false,
  keys: "per_version",
};

export const MAX_PRINT = 200;

/** A count typed in the dialog: a whole number from 1 to 200, or null. */
export function parsePrintCount(text: string): number | null {
  if (!/^\s*\d+\s*$/.test(text)) return null;
  const n = Number(text);
  return n >= 1 && n <= MAX_PRINT ? n : null;
}

/** Reads stored options, falling back to the defaults for anything missing. */
export function printOptionsOf(raw: unknown): PrintOptions {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const flag = (k: keyof Omit<PrintOptions, "keys">) => (typeof r[k] === "boolean" ? (r[k] as boolean) : DEFAULT_PRINT_OPTIONS[k]);
  return {
    name_lines: flag("name_lines"),
    instructions: flag("instructions"),
    points: flag("points"),
    work_space: flag("work_space"),
    sheets: flag("sheets"),
    summary: flag("summary"),
    keys: r.keys === "one" ? "one" : "per_version",
  };
}

/**
 * What will print, in words, for the dialog and the saved list. "Same
 * version" prints one copy: the teacher picks how many in the printer's own
 * dialog (sets saved before that may still say a bigger count; it's ignored).
 */
export function printSummary(mode: PrintMode, count: number): string {
  if (mode === "same") return "1 copy, the same version for everyone";
  return `${count} different ${count === 1 ? "version" : "versions"}, one per copy`;
}

/** Without random blocks, versions only shuffle. */
export function versionsWarning(mode: PrintMode, hasRandomBlocks: boolean): string | null {
  return mode === "versions" && !hasRandomBlocks ? "These copies only differ in order." : null;
}

/** "Same version" has one key whatever the setting; versions follow it. */
export function keyVersions(mode: PrintMode, versions: number, keys: PrintKeys): number[] {
  if (mode === "same" || keys === "one") return [1];
  return Array.from({ length: versions }, (_, i) => i + 1);
}

/** Which version each printed copy is: "same" prints one copy (version 1); copy n of a set of versions is version n. */
export function copyVersions(mode: PrintMode, count: number): number[] {
  if (mode === "same") return [1];
  return Array.from({ length: count }, (_, i) => i + 1);
}

/** The count saved with a set: 1 for "same", otherwise the number of versions (null if not 1 to 200). */
export function printCount(mode: PrintMode, versions: number | null): number | null {
  return mode === "same" ? 1 : versions;
}

export const LETTERS = CHOICE_LETTERS;
export const letter = (i: number) => LETTERS[i] ?? String(i + 1);

export type PrintedChoice = { id: string; body: string; body_html?: string | null };
export type PrintedQuestion = {
  questionId: string;
  prompt: string;
  /** The rich version (R1b), when there is one. */
  promptHtml?: string | null;
  points: number;
  choices: PrintedChoice[];
  /** Index of the right choice in print order; null if the question has no key. */
  correct: number | null;
  /** All that apply: every right choice's index in print order (null for other questions). */
  rightSet?: number[] | null;
  explanation: string | null;
  explanationHtml?: string | null;
  /**
   * A number question (no choices): whether it asks for units, the answer
   * for the summary grid ("0.250 M") and the key line (every accepted
   * answer, its window, sig figs and units).
   */
  number?: { asksUnit: boolean; short: string; full: string } | null;
  /** Fill in the blanks: each blank's menu options (null for a typed blank), the word bank, the answers, and the key in words. */
  blanks?: { options: (string[] | null)[]; bank: string[]; answers: string[]; key: string[] } | null;
  /** A question the teacher grades: the space students get, and what the teacher looks for (on the key). */
  graded?: { type: "written" | "paper"; minWords: number | null; looking: string | null } | null;
  /** Matching, order, sort, click the picture: what this version prints, and the answers. */
  placed?: { type: PlacedType; ask: PlacedAsk; spec: PlacedSpec } | null;
  /** Its pictures (the teacher's own question), by picture id. */
  pictures?: PictureMap;
  /** Its shared passage (K5), printed once before its run of questions. */
  passage?: { id: string; html: string };
};

/** On the key, as it's written on paper: a match's letters, an order's numbers, else the answer in words. */
export function placedShort({ type, ask, spec }: NonNullable<PrintedQuestion["placed"]>): string {
  if (type === "match") return (spec as MatchSpec).answers.map((a, i) => `${i + 1}${letter((ask as MatchAsk).answers.indexOf(a))}`).join(", ");
  if (type === "order") return (ask as OrderAsk).items.map((x) => (spec as OrderSpec).items.indexOf(x) + 1).join(", ");
  return placedKeyText(type, spec);
}

/** One version's answers as letters ("?" where a question has no key; a number question's answer as written). */
export function answerLetters(questions: PrintedQuestion[]): string[] {
  return questions.map((q) =>
    q.graded ? "You grade it" : q.placed ? placedShort(q.placed) : q.blanks ? q.blanks.answers.join(" / ") : q.number ? q.number.short : q.rightSet ? (q.rightSet.length ? q.rightSet.map(letter).join(", ") : "?") : q.correct === null ? "?" : letter(q.correct),
  );
}

/** The summary grid: a row per version, a column per question number. */
export function summaryGrid(versions: { number: number; questions: PrintedQuestion[] }[]) {
  const columns = Math.max(0, ...versions.map((v) => v.questions.length));
  return {
    columns,
    rows: versions.map((v) => ({ version: v.number, answers: answerLetters(v.questions) })),
  };
}

export const totalPoints = (questions: PrintedQuestion[]) => questions.reduce((sum, q) => sum + q.points, 0);

/** "1 point" / "2.5 points". */
export const pointsLabel = (n: number) => `${Number(n.toFixed(2))} ${n === 1 ? "point" : "points"}`;

/** The note on a typed paper score, as the database writes it. */
export const paperNote = (version: number | null) => (version === null ? "Paper" : `Paper, version ${version}`);
