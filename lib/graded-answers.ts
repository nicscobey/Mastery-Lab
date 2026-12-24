// Questions a teacher grades (docs/review/question-types.md, part 5): Typed
// answer ("written") and Paper or file ("paper"). What the teacher sets for
// one, and what a student gave. The database checks the same rules
// (private.valid_question_spec, private.valid_given). Safe on both sides.

import { cleanFileTypes, FIRST_FILE_TYPES, type FileType } from "@/lib/hand-in/settings";
import { checkRubric, readRubric, rubricTotal, type QuestionRubric, type Rubric } from "@/lib/rubric";
import { plainToRichText, richTextToPlain, sanitizeRichText } from "@/lib/rich-text";

export const MAX_WORDS = 2000;

/** What a student is told: null when there's no limit. */
export type WrittenAsk = { min: number | null; max: number | null; spell: boolean };
export type PaperAsk = { how: "paper" | "file"; file_types?: FileType[]; /** On paper: photos of it are added after submitting. */ upload?: true };
/** What the teacher sets; `looking` is for them alone. */
export type WrittenSpec = WrittenAsk & { looking: string | null; /** Scored with this instead of one number. */ rubric?: QuestionRubric };
export type PaperSpec = PaperAsk & { looking: string | null; rubric?: QuestionRubric };
export type GradedSpec = WrittenSpec | PaperSpec;
export type GradedType = "written" | "paper";

export const isGraded = (type: string | null | undefined): type is GradedType => type === "written" || type === "paper";
/** For lists of what practice can ask: PostgREST's `.not("answer_type", "in", …)`. */
export const GRADED_TYPES = "(written,paper)";

export const FIRST_WRITTEN: WrittenSpec = { min: null, max: null, spell: true, looking: null };
export const FIRST_PAPER: PaperSpec = { how: "paper", looking: null };

const words = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_WORDS ? v : null);

export const writtenAsk = (v: unknown): WrittenAsk => {
  const o = (v ?? {}) as Record<string, unknown>;
  return { min: words(o.min), max: words(o.max), spell: o.spell === true };
};
export const paperAsk = (v: unknown): PaperAsk => {
  const o = (v ?? {}) as Record<string, unknown>;
  return o.how === "file" ? { how: "file", file_types: cleanFileTypes(o.file_types) ?? FIRST_FILE_TYPES } : { how: "paper", ...(o.upload === true && { upload: true as const }) };
};

/** The rubric under a question, when the teacher shows it: in what the student is asked. */
export const askedRubric = (ask: unknown): Rubric | null => {
  const r = (ask as { rubric?: unknown } | null | undefined)?.rubric;
  return r ? readRubric(r) : null;
};
/** The same, from the question's own settings (a teacher's preview). */
export const previewRubric = (spec: unknown): { rubric?: Rubric } => {
  const r = questionRubric(spec);
  return r?.before ? { rubric: r.rubric } : {};
};
/** A question's rubric, from its settings; null when it's scored with one number. */
export function questionRubric(spec: unknown): QuestionRubric | null {
  const v = (spec as { rubric?: Partial<QuestionRubric> } | null | undefined)?.rubric;
  const rubric = v ? readRubric(v.rubric) : null;
  return v && rubric ? { rubric, from: v.from ?? null, before: v.before !== false } : null;
}

/** The editor's form ("spec", as JSON), or what to fix. */
export function readGradedSpec(type: GradedType, raw: unknown): GradedSpec | string {
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(String(raw)) as Record<string, unknown>;
  } catch {
    return "Reload the page and try again.";
  }
  if (!v || typeof v !== "object") return "Reload the page and try again.";
  const looking = typeof v.looking === "string" && v.looking.trim() ? v.looking.trim() : null;
  if (looking && looking.length > 5000) return "Keep what you're looking for to 5,000 characters or fewer.";
  let scored: { rubric?: QuestionRubric } = {};
  if (v.rubric) {
    const r = v.rubric as Partial<QuestionRubric>;
    const rubric = checkRubric(r.rubric);
    if (typeof rubric === "string") return rubric;
    if (rubric.scoring !== "points" || rubricTotal(rubric) <= 0) return "A question's rubric needs a row with points.";
    scored = { rubric: { rubric, from: typeof r.from === "string" ? r.from : null, before: r.before !== false } };
  }
  if (type === "paper") {
    if (v.how === "file" && !cleanFileTypes(v.file_types)) return "Tick at least one kind of file.";
    return { ...paperAsk({ how: v.how, file_types: v.file_types }), looking, ...scored };
  }
  for (const n of [v.min, v.max]) if (n !== null && n !== undefined && words(n) === null) return `A number of words is a whole number from 1 to ${MAX_WORDS.toLocaleString("en-US")}.`;
  const ask = writtenAsk(v);
  if (ask.min !== null && ask.max !== null && ask.min > ask.max) return "“At least” can't be more than “At most”.";
  return { ...ask, looking, ...scored };
}

/** Words as a student would count them: runs of characters with a letter or a number in them. */
export const countWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

const wordsText = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "word" : "words"}`;

/** Under the box: "32 words. Write at least 40." `short`: something is written, and it's outside the limits. */
export function wordLine(n: number, ask: WrittenAsk): { text: string; off: boolean } {
  const under = ask.min !== null && n < ask.min;
  const over = ask.max !== null && n > ask.max;
  const rule = under ? ` Write at least ${ask.min}.` : over ? ` Write ${ask.max} or fewer.` : "";
  return { text: `${wordsText(n)}.${rule}`, off: n > 0 && (under || over) };
}

/** What the question asks for, before anything is written: "40 to 120 words". */
export function wordsAsked(ask: WrittenAsk): string | null {
  if (ask.min !== null && ask.max !== null) return ask.min === ask.max ? wordsText(ask.min) : `${ask.min} to ${wordsText(ask.max)}`;
  if (ask.min !== null) return `At least ${wordsText(ask.min)}`;
  return ask.max !== null ? `At most ${wordsText(ask.max)}` : null;
}

/** One line about its settings, for the teacher's lists. */
export function gradedSummary(type: GradedType, spec: unknown): string {
  if (type === "written") return wordsAsked(writtenAsk(spec)) ?? "Any length";
  return paperAsk(spec).how === "file" ? "Students hand in a file" : "Students answer on paper";
}

/** On the submit check: "Question 3 is short (12 of 40 words)." */
export function shortAnswers(answers: { number: number; words: number; min: number | null }[]): string | null {
  const short = answers.filter((a) => a.min !== null && a.words > 0 && a.words < a.min);
  if (!short.length) return null;
  if (short.length === 1) return `Question ${short[0].number} is short: ${short[0].words} of at least ${short[0].min} words.`;
  const n = short.map((a) => a.number);
  return `Questions ${n.slice(0, -1).join(", ")} and ${n.at(-1)} are shorter than asked.`;
}

/** What a student gave, as it's saved. */
export type WrittenGiven = { text: string; html: string | null };
/** `files`: how many pages were handed in (the database counts them itself). */
export type Given = WrittenGiven | { done: true } | { files: number };

/** A student's formatting: bold, lists and the like, without links or pictures. */
export const answerHtml = (html: string | null | undefined) => sanitizeRichText(sanitizeRichText(html).replace(/<\/?(?:a|img)\b[^>]*>/g, ""));

/** From the browser: only what an answer can hold. Null when there's nothing in it. */
export function readGiven(v: unknown): Given | null {
  const o = (v ?? {}) as Record<string, unknown>;
  if (o.done === true) return { done: true };
  if (typeof o.files === "number" && Number.isInteger(o.files) && o.files > 0) return { files: o.files };
  if (typeof o.html !== "string" && typeof o.text !== "string") return null;
  const html = answerHtml(typeof o.html === "string" ? o.html : plainToRichText(o.text as string));
  const text = richTextToPlain(html);
  return text ? { text, html } : null;
}
