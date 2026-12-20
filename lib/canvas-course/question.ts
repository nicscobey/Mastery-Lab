// One Canvas question (a QTI 1.2 <item> with Canvas's extensions; classic
// quizzes and New Quizzes write the same) → a STEMwise question, or the reason
// it can't come over yet.

import { canvasNumberSpec, type Cond } from "@/lib/canvas-number";
import { LIMITS } from "@/lib/import-limits";
import type { NumberSpec } from "@/lib/number-answer";
import { htmlToText, type PlainText } from "./html-text";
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
};

/** Why a question stays behind. The wording is in report.ts. */
export type SkipReason =
  | "type"
  | "picture"
  | "formula"
  | "passage"
  | "no-text"
  | "too-long"
  | "blank-choice"
  | "choices"
  | "answer"
  | "number-answer";

export type SkippedQuestion = { sourceId: string; type: string; reason: SkipReason; preview: string };

const SUPPORTED = new Set(["multiple_choice_question", "true_false_question", "numerical_question"]);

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

function toText(node: XmlNode | undefined): PlainText {
  const parts: string[] = [];
  const warnings = new Set<string>();
  let media = below(node, "matimage").length > 0;
  let formula = false;
  for (const t of below(node, "mattext")) {
    if ((t.attrs.texttype ?? "").toLowerCase() === "text/html") {
      const r = htmlToText(t.text);
      media ||= r.media;
      formula ||= r.formula;
      r.warnings.forEach((w) => warnings.add(w));
      parts.push(r.text);
    } else parts.push(t.text.trim());
  }
  return { text: parts.filter(Boolean).join("\n\n").trim(), media, formula, warnings: [...warnings] };
}

/** Choices that talk about each other ("All of the above") keep their order. */
const ORDERED = /\b(all|none|both|neither) of (the )?(above|these|those)\b|\b(the )?above\b|\b(both )?[a-f] (and|or|&) [a-f]\b|\bchoices? [a-f]\b/i;

export function readQuestion(item: XmlNode): CourseQuestion | SkippedQuestion {
  const meta = metadata(item);
  const type = meta.get("question_type") || "unknown";
  const sourceId = (meta.get("assessment_question_identifierref") || item.attrs.ident || "").slice(0, 100);
  const presentation = child(item, "presentation");
  const prompt = toText(child(presentation, "material"));
  const preview = prompt.text.replace(/\s+/g, " ").slice(0, 140);
  const skip = (reason: SkipReason): SkippedQuestion => ({ sourceId, type, reason, preview });

  if (!SUPPORTED.has(type)) return skip("type");
  if (meta.get("parent_stimulus_item_ident")) return skip("passage");
  if (prompt.media) return skip("picture");
  if (prompt.formula) return skip("formula");
  if (!prompt.text) return skip("no-text");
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
    return {
      sourceId,
      points: Number.isFinite(points) && points > 0 ? points : null,
      prompt: prompt.text,
      choices: [],
      correct: 0,
      explanation: explanationOf(item, warnings),
      shuffle: false,
      warnings: [...warnings],
      number,
    };
  }

  const choices: { ident: string; text: string }[] = [];
  let blank = false;
  for (const label of below(presentation, "response_label")) {
    const t = toText(label);
    if (t.media) return skip("picture");
    if (t.formula) return skip("formula");
    if (!t.text) blank = true;
    if (t.text.length > LIMITS.choice) return skip("too-long");
    t.warnings.forEach((w) => warnings.add(w));
    choices.push({ ident: label.attrs.ident ?? "", text: t.text });
  }
  if (blank) return skip("blank-choice");
  if (choices.length < LIMITS.minChoices || choices.length > LIMITS.maxChoices) return skip("choices");

  // The right answer: the rule that sets the score to 100 for one choice.
  const right = new Set<string>();
  for (const rule of below(child(item, "resprocessing"), "respcondition")) {
    const score = child(rule, "setvar");
    if (!score || !(Number(score.text) >= 100) || (score.attrs.action ?? "Set") !== "Set") continue;
    const matches = childrenNamed(child(rule, "conditionvar"), "varequal");
    if (matches.length === 1) right.add(matches[0].text.trim());
  }
  const correct = choices.findIndex((c) => right.has(c.ident));
  if (right.size !== 1 || correct < 0) return skip("answer");

  const explanation = explanationOf(item, warnings);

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
  };
}

/**
 * STEMwise shows one explanation after any answer: the general feedback,
 * then the feedback for a wrong answer. An explanation that loses its
 * picture or formula would mislead, so it's left out and the teacher is told.
 */
function explanationOf(item: XmlNode, warnings: Set<string>): string {
  const feedback: string[] = [];
  for (const ident of ["general_fb", "general_incorrect_fb"]) {
    const found = childrenNamed(item, "itemfeedback").find((f) => f.attrs.ident === ident);
    const t = toText(found);
    if (t.media || t.formula) {
      warnings.add("Its explanation has a picture or formula, so the explanation was left out");
      continue;
    }
    t.warnings.forEach((w) => warnings.add(w));
    if (t.text) feedback.push(t.text);
  }
  const explanation = feedback.join("\n\n");
  if (explanation.length > LIMITS.explanation) {
    warnings.add("Its explanation is too long, so the explanation was left out");
    return "";
  }
  return explanation;
}

export const isSkipped = (q: CourseQuestion | SkippedQuestion): q is SkippedQuestion => "reason" in q;
