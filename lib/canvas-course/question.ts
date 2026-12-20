// One Canvas question (a QTI 1.2 <item> with Canvas's extensions; classic
// quizzes and New Quizzes write the same) → a STEMwise question, or the reason
// it can't come over yet.

import { BLANK_TYPES, canvasBlanks, type BlankPayload, type CanvasBlankResponse } from "@/lib/canvas-blanks";
import { canvasRightSet, rightPositions } from "@/lib/canvas-choices";
import { canvasNumberSpec, type Cond } from "@/lib/canvas-number";
import { LIMITS } from "@/lib/import-limits";
import type { NumberSpec } from "@/lib/number-answer";
import { plainText } from "@/lib/question-pictures";
import type { PassageNote } from "./passage";
import { htmlToText, type PictureSink, type PlainText } from "./html-text";
import { safePath } from "./zip-directory";
import { below, child, childrenNamed, textOf, type XmlNode } from "./xml";

export type CourseQuestion = {
  sourceId: string;
  points: number | null;
  prompt: string;
  choices: string[];
  /** 1-based. */
  correct: number;
  explanation: string;
  shuffle: boolean;
  warnings: string[];
  /** A number question (Canvas "Numerical"): its key. It has no choices, and `correct` is 0. */
  number?: NumberSpec;
  /** All that apply (Canvas "Multiple answers", K2): every right choice, 1-based. `correct` is the first of them. */
  correctSet?: number[];
  /**
   * Fill in the blanks (Canvas fill-in questions, K4): each blank's key, in
   * the order its "[blank n]" appears in the prompt. No choices; `correct` is 0.
   */
  blanks?: BlankPayload[];
  /**
   * Its pictures (P2): each has a [[picture:<id>]] line in the prompt, a
   * choice or the explanation. `file` is where it is in the export, or null
   * when it isn't in it (a link to another website).
   */
  pictures?: CoursePicture[];
  /** The passage it is about (K6): the stimulus item's ident in the export. */
  passageRef?: string;
  /** That passage, attached by read-course.ts once the stimulus has been read. */
  passage?: { ref: string; title: string; html: string; text: string; notes: PassageNote[] };
};

export type CoursePicture = { id: string; file: string | null; alt: string };

/** A question can have at most this many pictures (set_question_pictures). */
export const MAX_PICTURES = 20;

/** Why a question stays behind. The wording is in report.ts. */
export type SkipReason =
  | "type"
  | "picture"
  | "formula"
  | "passage"
  | "text-block"
  | "no-text"
  | "too-long"
  | "blank-choice"
  | "choices"
  | "answer"
  | "answers"
  | "blanks"
  | "number-answer"
  | "picture-missing"
  | "too-many-pictures"
  | "choice-pictures";

export type SkippedQuestion = { sourceId: string; type: string; reason: SkipReason; preview: string; passageRef?: string };

const SUPPORTED = new Set(["multiple_choice_question", "true_false_question", "numerical_question", "multiple_answers_question", ...BLANK_TYPES]);

/** An XML node as the shared Canvas number reader takes it. */
const condOf = (n: XmlNode): Cond => ({ op: n.name, text: n.text, children: n.children.map(condOf) });

/** A question or quiz's own settings ("question_type", "points_possible"…). */
export function metadata(node: XmlNode): Map<string, string> {
  const out = new Map<string, string>();
  const holders = node.name === "item" ? childrenNamed(node, "itemmetadata") : [node];
  for (const holder of holders) {
    for (const meta of childrenNamed(holder, "qtimetadata")) {
      for (const field of childrenNamed(meta, "qtimetadatafield")) {
        const label = textOf(field, "fieldlabel");
        if (label && !out.has(label)) out.set(label, textOf(field, "fieldentry"));
      }
    }
  }
  return out;
}

/**
 * Where a picture's src points in the export: Canvas writes
 * "$IMS-CC-FILEBASE$/Uploaded Media/a.png" for web_resources/Uploaded Media/a.png.
 * Null for anything else (another website, a Canvas link).
 */
export function exportFile(src: string): string | null {
  const m = /^(?:\$IMS-CC-FILEBASE\$|%24IMS-CC-FILEBASE%24)\/([^?#]+)/i.exec(src.trim());
  if (!m) return null;
  let path: string;
  try {
    path = decodeURIComponent(m[1]);
  } catch {
    return null;
  }
  const file = `web_resources/${path.replace(/^\/+/, "")}`;
  return safePath(file) ? file : null;
}

/**
 * A picture id that is the same each time the same export is read, so the
 * plan doesn't change between readings: the question's Canvas id and the
 * picture's place in it, hashed into the uuid form markers use.
 */
export function pictureId(sourceId: string, n: number): string {
  const text = `${sourceId}\u0000${n}`;
  const words = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    for (let w = 0; w < 4; w += 1) words[w] = Math.imul(words[w] ^ c, 0x01000193 + 2 * w) >>> 0;
  }
  for (let w = 0; w < 4; w += 1) words[w] = Math.imul(words[w] ^ (words[(w + 1) % 4] >>> 15), 0x2c1b3c6d) >>> 0;
  const hex = words.map((w) => w.toString(16).padStart(8, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Collects a question's pictures as its text is read. */
function pictureSink(into: CoursePicture[], sourceId: string, counter: { n: number }): PictureSink {
  return (src, alt) => {
    counter.n += 1;
    const id = pictureId(sourceId, counter.n);
    into.push({ id, file: exportFile(src), alt: alt.replace(/\s+/g, " ").trim().slice(0, 300) });
    return id;
  };
}

function toText(node: XmlNode | undefined, sink?: PictureSink): PlainText {
  const parts: string[] = [];
  const warnings = new Set<string>();
  let media = below(node, "matimage").length > 0;
  let formula = false;
  for (const t of below(node, "mattext")) {
    if ((t.attrs.texttype ?? "").toLowerCase() === "text/html") {
      const r = htmlToText(t.text, sink);
      media ||= r.media;
      formula ||= r.formula;
      r.warnings.forEach((w) => warnings.add(w));
      parts.push(r.text);
    } else parts.push(t.text.trim());
  }
  return { text: parts.filter(Boolean).join("\n\n").trim(), media, formula, warnings: [...warnings] };
}

/** Choices that talk about each other ("All of the above") keep their order. */
const ORDERED = /\b(all|none|both|neither) of (the )?(above|these|those)\b|\b(the )?above\b|\b(both )?[a-t] (and|or|&) [a-t]\b|\bchoices? [a-t]\b/i;

export function readQuestion(item: XmlNode): CourseQuestion | SkippedQuestion {
  const q = readOne(item);
  const ref = metadata(item).get("parent_stimulus_item_ident")?.trim().slice(0, 100);
  return ref ? { ...q, passageRef: ref } : q;
}

function readOne(item: XmlNode): CourseQuestion | SkippedQuestion {
  const meta = metadata(item);
  const type = meta.get("question_type") || "unknown";
  const sourceId = (meta.get("assessment_question_identifierref") || item.attrs.ident || "").slice(0, 100);
  const presentation = child(item, "presentation");
  const pictures: CoursePicture[] = [];
  const counter = { n: 0 };
  const sink = (into: CoursePicture[]) => pictureSink(into, sourceId, counter);
  const prompt = toText(child(presentation, "material"), sink(pictures));
  const preview = plainText(prompt.text).replace(/\s+/g, " ").slice(0, 140);
  const skip = (reason: SkipReason): SkippedQuestion => ({ sourceId, type, reason, preview });

  if (type === "text_only_question") return skip("text-block");
  if (!SUPPORTED.has(type)) return skip("type");
  if (prompt.media) return skip("picture");
  if (prompt.formula) return skip("formula");
  if (!prompt.text) return skip("no-text");
  if (pictures.length > MAX_PICTURES) return skip("too-many-pictures");
  if (prompt.text.length > LIMITS.prompt) return skip("too-long");

  const warnings = new Set(prompt.warnings);

  if (type === "numerical_question") {
    // Every rule that gives full marks is a right answer (lib/canvas-number.ts).
    const rules: Cond[] = [];
    for (const rule of below(child(item, "resprocessing"), "respcondition")) {
      const score = child(rule, "setvar");
      if (!score || !(Number(score.text) >= 100) || (score.attrs.action ?? "Set") !== "Set") continue;
      const conditions = child(rule, "conditionvar");
      if (conditions) rules.push(condOf(conditions));
    }
    const number = canvasNumberSpec(rules);
    if (!number) return skip("number-answer");
    const points = Number(meta.get("points_possible"));
    const explanation = explanationOf(item, warnings, pictures, sink);
    const pictureProblem = picturesProblem(pictures);
    if (pictureProblem) return skip(pictureProblem);
    return {
      sourceId,
      points: Number.isFinite(points) && points > 0 ? points : null,
      prompt: prompt.text,
      choices: [],
      correct: 0,
      explanation,
      shuffle: false,
      warnings: [...warnings],
      number,
      ...(pictures.length ? { pictures } : {}),
    };
  }

  if (BLANK_TYPES.has(type)) {
    // Fill in the blanks (K4): lib/canvas-blanks.ts reads every form Canvas writes.
    const responses: CanvasBlankResponse[] = [];
    for (const r of [...below(presentation, "response_lid"), ...below(presentation, "response_str")]) {
      const labels = [];
      for (const l of below(r, "response_label")) {
        const t = toText(l);
        if (t.media) return skip("picture");
        if (t.formula) return skip("formula");
        const distance = Number(l.attrs.levenshtein_distance);
        labels.push({
          ident: (l.attrs.ident ?? "").trim(),
          text: plainText(t.text),
          answerType: l.attrs.answer_type ?? null,
          scoring: l.attrs.scoring_algorithm ?? null,
          ignoreCase: l.attrs.ignore_case === undefined ? null : l.attrs.ignore_case.toLowerCase() === "true",
          distance: Number.isFinite(distance) ? distance : null,
        });
      }
      responses.push({ ident: (r.attrs.ident ?? "").trim(), name: plainText(toText(child(r, "material")).text), labels });
    }
    const read = canvasBlanks({ type, prompt: prompt.text, responses, right: rightValues(item) });
    if (!read) return skip("blanks");
    if (read.prompt.length > LIMITS.prompt) return skip("too-long");
    read.warnings.forEach((w) => warnings.add(w));
    const points = Number(meta.get("points_possible"));
    const explanation = explanationOf(item, warnings, pictures, sink);
    const pictureProblem = picturesProblem(pictures);
    if (pictureProblem) return skip(pictureProblem);
    return {
      sourceId,
      points: Number.isFinite(points) && points > 0 ? points : null,
      prompt: read.prompt,
      choices: [],
      correct: 0,
      explanation,
      shuffle: false,
      warnings: [...warnings],
      blanks: read.blanks,
      ...(pictures.length ? { pictures } : {}),
    };
  }

  const choices: { ident: string; text: string }[] = [];
  let blank = false;
  for (const label of below(presentation, "response_label")) {
    const before = pictures.length;
    const t = toText(label, sink(pictures));
    // The editor keeps one picture to a choice.
    if (pictures.length - before > 1) return skip("choice-pictures");
    if (t.media) return skip("picture");
    if (t.formula) return skip("formula");
    if (!t.text) blank = true;
    if (t.text.length > LIMITS.choice) return skip("too-long");
    t.warnings.forEach((w) => warnings.add(w));
    choices.push({ ident: label.attrs.ident ?? "", text: t.text });
  }
  if (blank) return skip("blank-choice");
  if (choices.length < LIMITS.minChoices || choices.length > LIMITS.maxChoices) return skip("choices");

  // All that apply: the one full-marks rule lists every right choice.
  let correctSet: number[] | null = null;
  if (type === "multiple_answers_question") {
    const rules: Cond[] = [];
    for (const rule of below(child(item, "resprocessing"), "respcondition")) {
      const score = child(rule, "setvar");
      if (!score || !(Number(score.text) >= 100) || (score.attrs.action ?? "Set") !== "Set") continue;
      const conditions = child(rule, "conditionvar");
      if (conditions) rules.push(condOf(conditions));
    }
    const set = canvasRightSet(rules);
    correctSet = set ? rightPositions(choices.map((c) => c.ident), set) : null;
    if (!correctSet) return skip("answers");
  }

  // The right answer: the rule that sets the score to 100 for one choice.
  const right = new Set<string>();
  for (const rule of below(child(item, "resprocessing"), "respcondition")) {
    const score = child(rule, "setvar");
    if (!score || !(Number(score.text) >= 100) || (score.attrs.action ?? "Set") !== "Set") continue;
    const matches = childrenNamed(child(rule, "conditionvar"), "varequal");
    if (matches.length === 1) right.add(matches[0].text.trim());
  }
  const correct = correctSet ? correctSet[0] - 1 : choices.findIndex((c) => right.has(c.ident));
  if (!correctSet && (right.size !== 1 || correct < 0)) return skip("answer");

  const explanation = explanationOf(item, warnings, pictures, sink);
  const pictureProblem = picturesProblem(pictures);
  if (pictureProblem) return skip(pictureProblem);

  const texts = choices.map((c) => c.text);
  const points = Number(meta.get("points_possible"));
  return {
    sourceId,
    points: Number.isFinite(points) && points > 0 ? points : null,
    prompt: prompt.text,
    choices: texts,
    correct: correct + 1,
    explanation,
    shuffle: type !== "true_false_question" && !texts.some((t) => ORDERED.test(t)),
    warnings: [...warnings],
    ...(correctSet ? { correctSet } : {}),
    ...(pictures.length ? { pictures } : {}),
  };
}

/**
 * What each scoring rule that gives points matches, by response: every
 * <varequal> in its conditions that isn't inside a <not>.
 */
function rightValues(item: XmlNode): { respident: string; value: string }[] {
  const out: { respident: string; value: string }[] = [];
  const walk = (n: XmlNode) => {
    for (const c of n.children) {
      if (c.name === "not") continue;
      if (c.name === "varequal") out.push({ respident: (c.attrs.respident ?? "").trim(), value: c.text.trim() });
      else walk(c);
    }
  };
  for (const rule of below(child(item, "resprocessing"), "respcondition")) {
    const score = child(rule, "setvar");
    if (!score || !(Number(score.text) > 0)) continue;
    const conditions = child(rule, "conditionvar");
    if (conditions) walk(conditions);
  }
  return out;
}

/**
 * STEMwise shows one explanation after any answer: the general feedback,
 * then the feedback for a wrong answer. Its pictures come too (P2). An
 * explanation that would lose a video or formula would mislead, so it's
 * left out and the teacher is told.
 */
function explanationOf(
  item: XmlNode,
  warnings: Set<string>,
  pictures: CoursePicture[],
  sink: (into: CoursePicture[]) => PictureSink,
): string {
  const feedback: string[] = [];
  const found: CoursePicture[] = [];
  for (const ident of ["general_fb", "general_incorrect_fb"]) {
    const node = childrenNamed(item, "itemfeedback").find((f) => f.attrs.ident === ident);
    const mine: CoursePicture[] = [];
    const t = toText(node, sink(mine));
    if (t.media || t.formula) {
      warnings.add("Its explanation has a video or formula, so the explanation was left out");
      continue;
    }
    t.warnings.forEach((w) => warnings.add(w));
    if (t.text) {
      feedback.push(t.text);
      found.push(...mine);
    }
  }
  const explanation = feedback.join("\n\n");
  if (explanation.length > LIMITS.explanation) {
    warnings.add("Its explanation is too long, so the explanation was left out");
    return "";
  }
  pictures.push(...found);
  return explanation;
}

/** A picture that isn't in the export (another website's), or too many. */
const picturesProblem = (pictures: CoursePicture[]): SkipReason | null =>
  pictures.some((p) => !p.file) ? "picture-missing" : pictures.length > MAX_PICTURES ? "too-many-pictures" : null;

export const isSkipped = (q: CourseQuestion | SkippedQuestion): q is SkippedQuestion => "reason" in q;
