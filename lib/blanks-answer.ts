// Fill in the blanks (K3, docs/canvas-import-phase-2-design.md step 2): the
// blanks as the editor holds them, the words a student sees, and the same
// check the database runs (private.check_blanks_answer), for the teacher's
// Try it. The database decides right and wrong and the points; nothing here
// ever reaches a student with the key in it.
//
// Pure: runs on the server and in the browser (unit tests: lib/test/blanks-answer.test.ts).

import { RELOAD } from "@/lib/db-errors";
import { decOf, inWindow, readNumber, windowText, type NumberAnswer } from "@/lib/number-answer";

export const MAX_BLANKS = 20;
export const MAX_BLANK_ANSWERS = 10;
export const MAX_BLANK_OPTIONS = 20;
export const MAX_BLANK_NEVER = 20;
/** Answers this short allow no typo: Co and Cu, or ion and iron, are different answers. */
export const TYPO_MIN_LENGTH = 5;

export type BlankRule = "exact" | "typo" | "contains";
/** How close a number blank's answer must be. */
export type BlankClose = "exact" | "percent" | "absolute";

/** One blank in the editor. A typed blank whose answers are all plain numbers is checked as a number. */
export type BlankSpec = {
  kind: "typed" | "dropdown" | "bank";
  /** Typed: the right answer first, then any others accepted. */
  answers: string[];
  rule: BlankRule;
  matchCase: boolean;
  /** Typed: answers that are always wrong, even when a typo or a whole sentence would let them through. */
  never: string[];
  /** Number blanks: how close counts, and the percent or amount. */
  close: BlankClose;
  tolerance: string;
  /** Word bank: the extra wrong words (the right one is the first answer). */
  extra: string[];
  /** Dropdown: the options, and which one is right (0-based). */
  options: string[];
  correct: number | null;
  shuffle: boolean;
};

/** A blank as stored (question_blank_keys), as the teacher reads it. */
export type BlankKey = {
  position: number;
  kind: "typed" | "number" | "dropdown" | "bank";
  answers: string[];
  correct_option: number | null;
  rule: BlankRule;
  match_case: boolean;
  shuffle: boolean;
  never: string[];
  tolerance_kind: BlankClose;
  tolerance: number | string | null;
};

/** What to read from question_blank_keys for a BlankKey. */
export const BLANK_KEY_COLUMNS = "question_id, position, kind, answers, correct_option, rule, match_case, shuffle, never, tolerance_kind, tolerance";

/** What a student's page gets to draw a blank: never its answers. */
export type BlankLayout = { n: number; kind: "typed" | "number" | "dropdown" | "bank"; width: number | null; options: string[] | null };

export const RULE_LABEL: Record<BlankRule, string> = {
  exact: "Spelling must be exact",
  typo: "Allow one typo",
  contains: "Answer contains the word",
};

export const newBlank = (): BlankSpec => ({ kind: "typed", answers: [""], rule: "exact", matchCase: false, never: [], close: "exact", tolerance: "", extra: [], options: ["", ""], correct: 0, shuffle: true });

/** A blank made from a word selected in the question: that word is its right answer. */
export const blankFromWord = (word: string): BlankSpec => ({ ...newBlank(), answers: [blankText(word)], matchCase: capitalsMatter(word) });

/** The editor's blank from the stored key. */
export function specFromKey(k: BlankKey): BlankSpec {
  if (k.kind === "bank") return { ...newBlank(), kind: "bank", answers: k.answers.slice(0, 1), extra: k.answers.slice(1) };
  if (k.kind === "dropdown") {
    return { ...newBlank(), kind: "dropdown", options: k.answers, correct: (k.correct_option ?? 1) - 1, shuffle: k.shuffle };
  }
  return {
    ...newBlank(),
    answers: k.answers.length ? k.answers : [""],
    rule: k.rule,
    matchCase: k.match_case,
    never: k.never,
    close: k.tolerance_kind,
    tolerance: k.tolerance === null ? "" : String(k.tolerance),
  };
}

/** A word bank blank's right word (first, even when it's empty), then its extra wrong words. */
const bankWords = (b: BlankSpec) => [blankText(b.answers[0]), ...b.extra.map(blankText).filter(Boolean)];

/** The question's word bank: every bank blank's words, once each, in alphabetical order. */
export const wordBank = (specs: BlankSpec[]): string[] =>
  [...new Set(specs.filter((b) => b.kind === "bank").flatMap(bankWords))].filter(Boolean).sort((a, b) => a.localeCompare(b));

/** What's wrong with the word bank as a whole, or null. */
export const bankProblem = (specs: BlankSpec[]): string | null =>
  specs.some((b) => b.kind === "bank") && wordBank(specs).length < 2 ? "The word bank needs at least 2 different words. Add an extra wrong word." : null;

/** What the database takes (create_blanks_question's p_blanks). */
export function blanksPayload(specs: BlankSpec[]) {
  return specs.map((b) =>
    b.kind === "dropdown"
      ? { kind: "dropdown", options: b.options.map(blankText), correct: b.correct === null ? null : b.correct + 1, shuffle: b.shuffle }
      : b.kind === "bank"
      ? { kind: "bank", options: bankWords(b), correct: 1 }
      : {
          kind: "typed",
          answers: b.answers.map(blankText).filter(Boolean),
          rule: b.rule,
          match_case: b.matchCase,
          never: isNumberBlank(b) ? [] : b.never.map(blankText).filter(Boolean),
          tolerance_kind: isNumberBlank(b) ? b.close : "exact",
          tolerance: isNumberBlank(b) && b.close !== "exact" ? blankNumber(b.tolerance) : null,
        },
  );
}

/** Spaces at the start and end never matter, and runs of spaces count as one. */
export const blankText = (t: string | null | undefined) => (t ?? "").replace(/[\s\u00a0]+/g, " ").trim();

const SMALL: Record<string, string> = {
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "-",
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "-",
};

/** Raised numbers as "^2", lowered ones as plain numbers, and one kind of minus and quote. */
const plainMarks = (t: string) =>
  t
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+/g, (run) => `^${[...run].map((c) => SMALL[c]).join("")}`)
    .replace(/\^\^/g, "^")
    .replace(/[₀₁₂₃₄₅₆₇₈₉₊₋]/g, (c) => SMALL[c])
    .replace(/[−–‑]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');

/**
 * Text for comparing: small raised and lowered numbers count as ordinary
 * ones, so H₂O is H2O and SO₄²⁻ is SO4^2- or SO42-. Powers of ten keep
 * their ^ (10³ isn't 103).
 */
export function foldText(t: string): string {
  const x = plainMarks(blankText(t));
  return /10 ?\^/.test(x) ? x : x.replace(/\^/g, "");
}

/**
 * A plain number, in the form the database compares ("4.0", "1200", "6.02e23"),
 * or null. Reads 4, 4., .5, +3, 1,200, 6.02e23, 6.02 x 10^23, 6.02 × 10²³ and 10^-3.
 */
export function blankNumber(t: string): string | null {
  const x = plainMarks(blankText(t)).replace(/ /g, "");
  if (x.length > 100 || !/^[-+.,0-9eEx×*·^]+$/.test(x)) return null;
  const r = readNumber(x);
  return r && !r.unit ? r.plain : null;
}

/** The accepted answer as a number answer, with the blank's "How close". */
function numberAnswer(b: BlankSpec, answer: string): NumberAnswer | null {
  const written = blankNumber(answer);
  if (!written) return null;
  if (b.close === "exact") return { kind: "exact", written };
  const tolerance = blankNumber(b.tolerance);
  return tolerance && !tolerance.startsWith("-") ? { kind: b.close, written, tolerance } : null;
}

/** "accepts 2.6334 to 2.6866" for a number blank's right answer, or null when it isn't complete. */
export function blankWindow(b: BlankSpec): string | null {
  const a = numberAnswer(b, b.answers.find((x) => blankText(x)) ?? "");
  return a && windowText(a);
}

/** Every accepted answer is a plain number: STEMwise checks it as a number. */
export const isNumberBlank = (b: BlankSpec) => b.kind === "typed" && b.answers.some((a) => blankText(a)) && b.answers.filter((a) => blankText(a)).every((a) => blankNumber(a) !== null);

/** In chemistry Co and CO are different: a capital after the first letter turns "Capitals must match" on. */
export const capitalsMatter = (answer: string) => /^.+[A-Z]/u.test(blankText(answer));

/** Edit distance, up to a limit (enough for "one typo"). */
function levenshtein(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i += 1) {
    const cur = [i];
    for (let j = 1; j <= y.length; j += 1) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

/** Words with single spaces between, for finding whole words: a hyphen joins ("non-polar"), and so does a point or comma inside a number. */
const wordsOf = (t: string) =>
  t
    .replace(/(?<![0-9])[.,]|[.,](?![0-9])/g, " ")
    .replace(/[\s;:!?()[\]{}"'/\\=<>|—…]+/g, " ")
    .trim();

/** The answer is in the text as whole words (or their plural): "polar" is in "it is polar.", not in "nonpolar" or "non-polar". */
function hasWords(text: string, answer: string): boolean {
  const a = wordsOf(answer);
  if (!a) return text === answer;
  const x = ` ${wordsOf(text)} `;
  return ["", "s", "es"].some((end) => x.includes(` ${a}${end} `));
}

/**
 * What a typo can never change: the digits, a charge in parentheses (iron(II)
 * isn't iron(III)), and a charge's sign (SO42- isn't SO42+). A hyphen inside a
 * word stays forgiving: a minus counts only at the end of a word or between digits.
 */
const fixedParts = (t: string) =>
  [t.replace(/[^0-9]/g, ""), ...[/\([ivx]+\)/g, /\+|-(?![\p{L}\p{N}])|(?<=[0-9])-(?=[0-9])/gu].map((r) => (t.toLowerCase().match(r) ?? []).join(""))].join("|");

/** Text as this blank compares it: capitals count only when they must match. */
const foldFor = (b: BlankSpec) => (t: string) => (b.matchCase ? foldText(t) : foldText(t).toLowerCase());

/** One blank, as the database checks it. */
export function blankRight(b: BlankSpec, given: string): boolean {
  const g = blankText(given);
  if (!g) return false;
  if (b.kind === "bank") return g === blankText(b.answers[0]);
  if (b.kind === "dropdown") return b.correct !== null && g === blankText(b.options[b.correct]);
  const answers = b.answers.map(blankText).filter(Boolean);
  if (isNumberBlank(b)) {
    const v = blankNumber(g);
    if (v === null) return false;
    return answers.some((raw) => {
      const a = numberAnswer(b, raw);
      return a !== null && inWindow(decOf(v)!, a);
    });
  }
  const same = foldFor(b);
  const x = same(g);
  const never = b.never.map(same).filter(Boolean);
  if (never.some((n) => (b.rule === "contains" ? hasWords(x, n) : x === n))) return false;
  return answers.map(same).some((a) => {
    if (b.rule === "exact") return x === a;
    if (b.rule === "contains") return hasWords(x, a);
    if (x === a) return true;
    const letters = [...a].length;
    return letters >= TYPO_MIN_LENGTH && letters <= 255 && [...x].length <= 255 && fixedParts(x) === fixedParts(a) && levenshtein(x, a) <= 1;
  });
}

/** Every blank: each right or wrong. */
export function checkBlanks(specs: BlankSpec[], answers: string[]) {
  const results = specs.map((b, i) => blankRight(b, answers[i] ?? ""));
  const right = results.filter(Boolean).length;
  return { results, right, total: specs.length, isCorrect: specs.length > 0 && right === specs.length };
}

/** The right answer shown for a blank. */
export const shownAnswer = (b: BlankSpec) => (b.kind === "dropdown" ? (b.correct === null ? "" : b.options[b.correct]) : (b.answers.map(blankText).find(Boolean) ?? ""));

/** Rounded widths, so a box doesn't give the answer's length away (the database's blank_layout). */
export function blankWidth(b: BlankSpec): number | null {
  if (b.kind === "dropdown" || b.kind === "bank") return null;
  const longest = Math.max(0, ...b.answers.map((a) => [...blankText(a)].length));
  return [6, 10, 16, 24, 36].find((w) => w >= longest + 2) ?? null;
}

/** For the teacher's Try it: the layout a student would get (options in the teacher's order). */
export const layoutOf = (specs: BlankSpec[]): BlankLayout[] =>
  specs.map((b, i) => ({
    n: i + 1,
    kind: b.kind === "dropdown" || b.kind === "bank" ? b.kind : isNumberBlank(b) ? "number" : "typed",
    width: blankWidth(b),
    options: b.kind === "dropdown" ? b.options.map(blankText) : b.kind === "bank" ? wordBank(specs) : null,
  }));

/** "Not quite. 2 of 3 blanks are right." */
export function blanksLine(right: number, total: number): string {
  return `Not quite. ${right} of ${total} ${total === 1 ? "blank is" : "blanks are"} right.`;
}

/** A test's part points: right blanks / blanks of the points, to 2 places (the database's grading counts). */
export const blanksPoints = (points: number, right: number, total: number) => (total > 0 ? Math.round((points * right * 100) / total) / 100 : 0);

/** The layout with each menu's options shuffled when the teacher asked (a word bank stays in alphabetical order). */
export const shuffledLayout = (specs: BlankSpec[], shuffle: (list: string[]) => string[]): BlankLayout[] =>
  layoutOf(specs).map((l, i) => (l.kind === "dropdown" && l.options && specs[i].shuffle ? { ...l, options: shuffle(l.options) } : l));

/** What's missing before a blank can be saved, in words; null when it's ready. */
export function blankProblem(b: BlankSpec, n: number): string | null {
  if (b.kind === "dropdown") {
    const opts = b.options.map(blankText);
    if (opts.length < 2 || opts.length > MAX_BLANK_OPTIONS) return `Blank ${n} needs 2 to 20 options.`;
    if (opts.some((o) => !o)) return `Fill in every option of blank ${n}, or remove the empty ones.`;
    if (new Set(opts).size !== opts.length) return `Blank ${n} has the same option twice.`;
    if (b.correct === null || b.correct >= opts.length) return `Mark the right option for blank ${n}.`;
    return null;
  }
  if (b.kind === "bank") {
    const words = bankWords(b);
    if (!words[0]) return `Blank ${n} needs a right answer.`;
    if (words.length > MAX_BLANK_OPTIONS) return `Blank ${n} can have up to 19 extra words.`;
    if (new Set(words).size !== words.length) return `Blank ${n} has the same word twice.`;
    return null;
  }
  if (!b.answers.some((a) => blankText(a))) return `Blank ${n} needs a right answer.`;
  if (b.answers.filter((a) => blankText(a)).length > MAX_BLANK_ANSWERS) return `Blank ${n} can accept up to 10 answers.`;
  if (isNumberBlank(b)) {
    if (b.close === "exact") return null;
    const tolerance = blankNumber(b.tolerance);
    if (!tolerance || tolerance.startsWith("-")) return `Type how close counts for blank ${n} as a number of 0 or more.`;
    if (b.close === "percent" && Number(tolerance) > 100) return `Blank ${n} can be within 100% at most.`;
    return null;
  }
  const never = b.never.map(blankText).filter(Boolean);
  if (never.length > MAX_BLANK_NEVER) return `Blank ${n} can have up to 20 words it never accepts.`;
  const same = foldFor(b);
  const both = b.answers.map(blankText).filter(Boolean).find((a) => never.some((x) => same(x) === same(a)));
  if (both) return `Blank ${n} both accepts and never accepts “${both}”. Take it out of one of them.`;
  return null;
}

/** The blank numbers in a plain question text ("[blank 2]"), in order. */
export const blankNumbers = (plain: string) => [...plain.matchAll(/\[blank (\d{1,2})\]/g)].map((m) => Number(m[1]));

/** Fill in the blanks with a word: how a printout or a plain list shows a typed blank. */
export const BLANK_LINE = "__________";

/** "Blank 1: hydroxide (or hydroxyl) · Allow one typo · Capitals must match", for the question list. */
export function blankKeyLine(k: BlankKey): string {
  if (k.kind === "dropdown") return `Blank ${k.position}: ${k.answers[(k.correct_option ?? 1) - 1]} (from ${k.answers.join(" / ")})`;
  const [first, ...rest] = k.answers;
  if (k.kind === "bank") return `Blank ${k.position}: ${first} (from the word bank${rest.length ? `; extra words: ${rest.join(", ")}` : ""})`;
  const also = rest.length ? ` (or ${rest.join(", ")})` : "";
  if (isNumberBlank(specFromKey(k))) {
    const window = k.tolerance_kind === "exact" ? null : blankWindow(specFromKey(k));
    return `Blank ${k.position}: ${first}${also} · Checked as a number${window ? ` (${window})` : ""}`;
  }
  const never = k.never.length ? ` · Never accepts ${k.never.join(", ")}` : "";
  return `Blank ${k.position}: ${first}${also} · ${RULE_LABEL[k.rule]}${k.match_case ? " · Capitals must match" : ""}${never}`;
}

/** Saving a question of another type with blanks still in it. */
export const BLANKS_LEFT = "The question has blanks in it. Choose Fill in the blanks, or take the blanks out of the question.";

/** The blanks a form posted (JSON, in order), or null if they can't be read. */
export function readBlanks(formData: FormData): unknown[] | null {
  try {
    const list = JSON.parse(String(formData.get("blanks") ?? ""));
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

/** A plain message for the blanks before anything is sent, or null. */
export function blanksProblem(prompt: string, blanks: unknown[] | null): string | null {
  if (!blanks) return RELOAD;
  const numbers = blankNumbers(prompt);
  if (numbers.length === 0) return "Add a blank to the question: put the cursor where the student fills something in and choose Make a blank.";
  if (numbers.length !== blanks.length) return RELOAD;
  return null;
}

/** On paper (plain text): each "[blank N]" as a line to write on, or a menu's options "(a / b / c)". */
export function printedBlanks(prompt: string, options: (string[] | null)[]): string {
  return prompt.replace(/\[blank (\d{1,2})\]/g, (_, n: string) => {
    const o = options[Number(n) - 1];
    return o && o.length ? `(${o.join(" / ")})` : BLANK_LINE;
  });
}
