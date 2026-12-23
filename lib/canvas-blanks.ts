// Canvas fill-in questions → STEMwise Fill in the blanks (K4). Shared by the
// course import (lib/canvas-course/question.ts) and the one-quiz import
// (lib/canvas-qti.ts), which read the XML differently but hand the parts over
// in the same shape.
//
// The forms Canvas writes (docs/canvas-import-phase-2-design.md, "Canvas
// import of all three"):
// - New Quizzes `fill_in_multiple_blanks_question`: each blank is a
//   <response_lid ident="response_<id>"> and "[<id>]" in the question text.
//   Its <response_label>s say answer_type="openEntry" (typed: one label per
//   accepted answer, with scoring_algorithm TextEquivalence, TextCloseEnough
//   or TextContainsAnswer, and ignore_case / levenshtein_distance) or
//   answer_type="dropdown" (the options; the right one is named by a scoring
//   rule).
// - Classic `fill_in_multiple_blanks_question` and `multiple_dropdowns_question`:
//   <response_lid ident="response_<name>"> with the name as its material, and
//   "[<name>]" in the text. Labels are the accepted answers (or the options);
//   a scoring rule names each right one. Classic quizzes ignore capitals.
// - Classic `short_answer_question`: one blank with no marker in the text
//   (a <response_str>); the accepted answers are the scoring rules' values.
//   The blank goes at the end of the question.
// In every form a scoring rule names a right answer as
// <varequal respident="response_…">label ident (or, for short answer, the text)</varequal>.

import { blankNumber, blankText, MAX_BLANK_ANSWERS, MAX_BLANK_OPTIONS, MAX_BLANKS, type BlankRule } from "@/lib/blanks-answer";
import { lookAlikes } from "@/lib/look-alike-words";

export type CanvasBlankLabel = {
  ident: string;
  text: string;
  /** New Quizzes: "openEntry" or "dropdown". Classic: none. */
  answerType: string | null;
  scoring: string | null;
  ignoreCase: boolean | null;
  distance: number | null;
};

export type CanvasBlankResponse = {
  /** "response_<id>" (or "response1" for a classic short answer). */
  ident: string;
  /** Its material: a classic blank's name. */
  name: string;
  labels: CanvasBlankLabel[];
};

export type CanvasBlankInput = {
  type: string;
  /** The question's plain text, with Canvas's markers still in it. */
  prompt: string;
  responses: CanvasBlankResponse[];
  /** Every value a scoring rule that gives points matches, by response. */
  right: { respident: string; value: string }[];
};

/** What create_blanks_question takes for one blank. */
export type BlankPayload =
  | { kind: "typed"; answers: string[]; rule: BlankRule; match_case: boolean; never?: string[] }
  | { kind: "dropdown"; options: string[]; correct: number; shuffle: boolean };

export type CanvasBlanks = { prompt: string; blanks: BlankPayload[]; warnings: string[] };

export const BLANK_TYPES = new Set(["fill_in_multiple_blanks_question", "multiple_dropdowns_question", "short_answer_question"]);

const MAX_TEXT = 200;
const MARKER = /\[blank \d{1,2}\]/;

const RULES: Record<string, BlankRule> = {
  TextEquivalence: "exact",
  TextCloseEnough: "typo",
  TextContainsAnswer: "contains",
};

/**
 * The question's text with each blank as "[blank n]" (numbered in the order
 * they appear), and each blank's key. Null when the blanks can't be read
 * safely: a blank isn't in the text (or is twice), a right answer isn't
 * named, a rule STEMwise doesn't have, too many or too few, or the text
 * already says "[blank 2]" itself.
 */
export function canvasBlanks(input: CanvasBlankInput): CanvasBlanks | null {
  const { responses } = input;
  if (responses.length === 0 || responses.length > MAX_BLANKS) return null;
  if (MARKER.test(input.prompt)) return null;
  const warnings = new Set<string>();

  // Where each blank is in the text.
  let prompt = input.prompt;
  const placed: { response: CanvasBlankResponse; marker: string; at: number }[] = [];
  if (input.type === "short_answer_question") {
    if (responses.length !== 1) return null;
    placed.push({ response: responses[0], marker: "", at: prompt.length });
  } else {
    for (const r of responses) {
      const id = r.ident.startsWith("response_") ? r.ident.slice("response_".length) : r.ident;
      const marker = [id, r.name.trim()].filter(Boolean).map((m) => `[${m}]`).find((m) => prompt.includes(m));
      if (!marker) return null;
      if (prompt.indexOf(marker) !== prompt.lastIndexOf(marker)) return null;
      if (placed.some((p) => p.marker === marker)) return null;
      placed.push({ response: r, marker, at: prompt.indexOf(marker) });
    }
    placed.sort((a, b) => a.at - b.at);
  }

  const blanks: BlankPayload[] = [];
  for (const [i, { response, marker }] of placed.entries()) {
    const blank = blankOf(input, response, warnings);
    if (!blank) return null;
    blanks.push(blank);
    if (marker) prompt = prompt.replace(marker, `[blank ${i + 1}]`);
  }
  if (input.type === "short_answer_question") prompt = `${prompt.trimEnd()}\n\n[blank 1]`;
  return { prompt, blanks, warnings: [...warnings] };
}

function blankOf(input: CanvasBlankInput, r: CanvasBlankResponse, warnings: Set<string>): BlankPayload | null {
  const right = new Set(input.right.filter((x) => x.respident === r.ident).map((x) => x.value.trim()));
  const dropdown = input.type === "multiple_dropdowns_question" || r.labels.some((l) => l.answerType === "dropdown");

  if (dropdown) {
    const options = r.labels.map((l) => blankText(l.text));
    if (options.length < 2 || options.length > MAX_BLANK_OPTIONS) return null;
    if (options.some((o) => !o || o.length > MAX_TEXT) || new Set(options).size !== options.length) return null;
    const correct = r.labels.flatMap((l, i) => (right.has(l.ident) ? [i] : []));
    if (correct.length !== 1) return null;
    return { kind: "dropdown", options, correct: correct[0] + 1, shuffle: true };
  }

  // Typed: the labels a scoring rule names; a classic short answer's labels
  // are empty, and its rules hold the answers themselves.
  const named = r.labels.filter((l) => right.has(l.ident));
  const fromRules = r.labels.every((l) => !blankText(l.text));
  const answers = fromRules ? [...right].map(blankText) : named.map((l) => blankText(l.text));
  const unique = [...new Set(answers)];
  if (unique.length === 0 || unique.some((a) => !a || a.length > MAX_TEXT)) return null;
  if (unique.length > MAX_BLANK_ANSWERS) return null;

  const scoring = new Set(named.map((l) => l.scoring).filter((s): s is string => !!s));
  if (scoring.size > 1) return null;
  const algorithm = [...scoring][0];
  const rule: BlankRule | undefined = algorithm ? RULES[algorithm] : "exact";
  if (!rule) return null;
  const newQuizzes = named.some((l) => l.answerType === "openEntry");
  const distance = Math.max(0, ...named.map((l) => l.distance ?? 0));
  if (rule === "typo" && distance > 1) {
    warnings.add(`Canvas allowed up to ${distance} typos in a blank; STEMwise allows one`);
  }
  // New Quizzes' exact match minds capitals unless told not to; classic
  // quizzes, "close enough" and "contains" never did.
  const matchCase = newQuizzes && rule === "exact" && !named.some((l) => l.ignoreCase === true);
  const numbers = unique.every((a) => blankNumber(a) !== null);
  if (numbers) return { kind: "typed", answers: unique, rule: "exact", match_case: false };
  // Canvas takes "sulfite" as a typo of "sulfate"; STEMwise never does.
  const never = rule === "typo" ? lookAlikes(unique) : [];
  return { kind: "typed", answers: unique, rule, match_case: matchCase, ...(never.length ? { never } : {}) };
}
