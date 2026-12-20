// Fill in the blanks (K3, docs/canvas-import-phase-2-design.md step 2): the
// blanks as the editor holds them, the words a student sees, and the same
// check the database runs (private.check_blanks_answer), for the teacher's
// Try it. The database decides right and wrong and the points; nothing here
// ever reaches a student with the key in it.
//
// Pure: runs on the server and in the browser (unit tests: lib/test/blanks-answer.test.ts).

import { RELOAD } from "@/lib/db-errors";

export const MAX_BLANKS = 20;
export const MAX_BLANK_ANSWERS = 10;
export const MAX_BLANK_OPTIONS = 20;

export type BlankRule = "exact" | "typo" | "contains";

/** One blank in the editor. A typed blank whose answers are all plain numbers is checked as a number. */
export type BlankSpec = {
  kind: "typed" | "dropdown";
  /** Typed: the right answer first, then any others accepted. */
  answers: string[];
  rule: BlankRule;
  matchCase: boolean;
  /** Dropdown: the options, and which one is right (0-based). */
  options: string[];
  correct: number | null;
  shuffle: boolean;
};

/** A blank as stored (question_blank_keys), as the teacher reads it. */
export type BlankKey = {
  position: number;
  kind: "typed" | "number" | "dropdown";
  answers: string[];
  correct_option: number | null;
  rule: BlankRule;
  match_case: boolean;
  shuffle: boolean;
};

/** What a student's page gets to draw a blank: never its answers. */
export type BlankLayout = { n: number; kind: "typed" | "number" | "dropdown"; width: number | null; options: string[] | null };

export const RULE_LABEL: Record<BlankRule, string> = {
  exact: "Spelling must be exact",
  typo: "Allow one typo",
  contains: "Answer contains the word",
};

export const newBlank = (): BlankSpec => ({ kind: "typed", answers: [""], rule: "exact", matchCase: false, options: ["", ""], correct: 0, shuffle: true });

/** The editor's blank from the stored key. */
export function specFromKey(k: BlankKey): BlankSpec {
  if (k.kind === "dropdown") {
    return { kind: "dropdown", answers: [""], rule: "exact", matchCase: false, options: k.answers, correct: (k.correct_option ?? 1) - 1, shuffle: k.shuffle };
  }
  return { kind: "typed", answers: k.answers.length ? k.answers : [""], rule: k.rule, matchCase: k.match_case, options: ["", ""], correct: 0, shuffle: true };
}

/** What the database takes (create_blanks_question's p_blanks). */
export function blanksPayload(specs: BlankSpec[]) {
  return specs.map((b) =>
    b.kind === "dropdown"
      ? { kind: "dropdown", options: b.options.map(blankText), correct: b.correct === null ? null : b.correct + 1, shuffle: b.shuffle }
      : { kind: "typed", answers: b.answers.map(blankText).filter(Boolean), rule: b.rule, match_case: b.matchCase },
  );
}

/** Spaces at the start and end never matter, and runs of spaces count as one. */
export const blankText = (t: string | null | undefined) => (t ?? "").replace(/[\s\u00a0]+/g, " ").trim();

/** A plain number ("4", "4.0", "-0.5", ".5", "+3"), or null. */
export function blankNumber(t: string): number | null {
  const x = blankText(t).replace(/ /g, "");
  if (!/^[+-]?(\d{1,30}(\.\d{0,30})?|\.\d{1,30})$/.test(x)) return null;
  return Number(x);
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

/** One blank, as the database checks it. */
export function blankRight(b: BlankSpec, given: string): boolean {
  const g = blankText(given);
  if (!g) return false;
  if (b.kind === "dropdown") return b.correct !== null && g === blankText(b.options[b.correct]);
  const answers = b.answers.map(blankText).filter(Boolean);
  if (isNumberBlank(b)) {
    const v = blankNumber(g);
    return v !== null && answers.some((a) => blankNumber(a) === v);
  }
  const x = b.matchCase ? g : g.toLowerCase();
  return answers.some((raw) => {
    const a = b.matchCase ? raw : raw.toLowerCase();
    if (b.rule === "exact") return x === a;
    if (b.rule === "contains") return x.includes(a);
    return x === a || ([...x].length <= 255 && [...a].length <= 255 && levenshtein(x, a) <= 1);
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
  if (b.kind === "dropdown") return null;
  const longest = Math.max(0, ...b.answers.map((a) => [...blankText(a)].length));
  return [6, 10, 16, 24, 36].find((w) => w >= longest + 2) ?? null;
}

/** For the teacher's Try it: the layout a student would get (options in the teacher's order). */
export const layoutOf = (specs: BlankSpec[]): BlankLayout[] =>
  specs.map((b, i) => ({
    n: i + 1,
    kind: b.kind === "dropdown" ? "dropdown" : isNumberBlank(b) ? "number" : "typed",
    width: blankWidth(b),
    options: b.kind === "dropdown" ? b.options.map(blankText) : null,
  }));

/** "Not quite. 2 of 3 blanks are right." */
export function blanksLine(right: number, total: number): string {
  return `Not quite. ${right} of ${total} ${total === 1 ? "blank is" : "blanks are"} right.`;
}

/** A test's part points: right blanks / blanks of the points, to 2 places (the database's grading counts). */
export const blanksPoints = (points: number, right: number, total: number) => (total > 0 ? Math.round((points * right * 100) / total) / 100 : 0);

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
  if (!b.answers.some((a) => blankText(a))) return `Blank ${n} needs a right answer.`;
  if (b.answers.filter((a) => blankText(a)).length > MAX_BLANK_ANSWERS) return `Blank ${n} can accept up to 10 answers.`;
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
  const also = rest.length ? ` (or ${rest.join(", ")})` : "";
  if (k.kind === "number") return `Blank ${k.position}: ${first}${also} · Checked as a number`;
  return `Blank ${k.position}: ${first}${also} · ${RULE_LABEL[k.rule]}${k.match_case ? " · Capitals must match" : ""}`;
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
  if (numbers.length === 0) return "Add a blank to the question: put the cursor where the student fills something in and choose Add a blank.";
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
