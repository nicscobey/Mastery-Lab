// One Canvas question (a QTI 1.2 <item> with Canvas's extensions; classic
// quizzes and New Quizzes write the same) → a STEMwise question, or the reason
// it can't come over yet.

import { BLANK_TYPES, canvasBlanks, type BlankPayload, type CanvasBlankResponse } from "@/lib/canvas-blanks";
import { canvasRightSet, rightPositions } from "@/lib/canvas-choices";
import { canvasNumberSpec, type Cond } from "@/lib/canvas-number";
import { MAX_CHOICE_FEEDBACK } from "@/lib/choice-feedback";
import { LIMITS } from "@/lib/import-limits";
import type { NumberSpec } from "@/lib/number-answer";
import { FILE_TYPES } from "@/lib/hand-in/settings";
import { MAX_WORDS, readGradedSpec, type GradedSpec, type GradedType } from "@/lib/graded-answers";
import { LIMITS as PLACED_LIMITS, readPlacedSpec, type Area, type PlacedSpec, type PlacedType } from "@/lib/placed-answers";
import { pictureMarker, plainText, textParts } from "@/lib/question-pictures";
import { joinedName, type JoinedPiece } from "./joined-pictures";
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
   * Matching, put in order, sort into groups, click the picture, typed answer,
   * and paper or file: its settings, as the editor sends them. No choices;
   * `correct` is 0.
   */
  spec?: { type: PlacedType | GradedType; settings: PlacedSpec | GradedSpec };
  /** Feedback for each answer: one entry per choice, in order, "" where there are none. */
  feedback?: string[];
  /** False when Canvas gives points only for a wholly right answer. */
  partPoints?: false;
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
  | "choice-pictures"
  | "item-pictures"
  | "placed"
  | "area-shape";

export type SkippedQuestion = { sourceId: string; type: string; reason: SkipReason; preview: string; passageRef?: string };

const SUPPORTED = new Set(["multiple_choice_question", "true_false_question", "numerical_question", "multiple_answers_question", ...BLANK_TYPES]);
/** Canvas's kinds that keep their settings in one place here (`spec`). */
const SPEC_TYPES: Record<string, PlacedType | GradedType> = {
  matching_question: "match",
  ordering_question: "order",
  categorization_question: "sort",
  hot_spot_question: "click",
  essay_question: "written",
  file_upload_question: "paper",
};

/** Canvas allows these with nothing written above the parts. The parts say what to do, so STEMwise writes the question. */
const PLAIN_PROMPTS: Record<string, string> = {
  matching_question: "Match each item with its answer.",
  ordering_question: "Put these in order.",
  categorization_question: "Put each item in its group.",
};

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

/** A choice of several pictures with a few words between them, as one picture; null when it's more than that. */
function joinChoice(text: string, found: CoursePicture[]): CoursePicture | null {
  const pieces: JoinedPiece[] = [];
  for (const p of textParts(text)) {
    const file = p.kind === "picture" ? found.find((f) => f.id === p.id)?.file : null;
    if (p.kind === "text") pieces.push({ kind: "words", text: p.text });
    else if (file) pieces.push({ kind: "file", name: file });
    else return null;
  }
  const words = pieces.reduce((n, p) => n + (p.kind === "words" ? p.text.length : 0), 0);
  const file = joinedName(pieces);
  // The database takes file names of up to 1,000 characters.
  return found.length <= 4 && words <= 40 && file.length <= 1000 && pieces[0].kind === "file" ? { id: found[0].id, file, alt: "" } : null;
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
  // A hot spot's words are inside its picture's part.
  const asked = child(presentation, "material") ?? (type === "hot_spot_question" ? child(below(presentation, "response_xy")[0], "material") : undefined);
  const prompt = toText(asked, sink(pictures));
  const preview = plainText(prompt.text).replace(/\s+/g, " ").slice(0, 140);
  const skip = (reason: SkipReason): SkippedQuestion => ({ sourceId, type, reason, preview });

  if (type === "text_only_question") return skip("text-block");
  const kind = SPEC_TYPES[type];
  if (!SUPPORTED.has(type) && !kind) return skip("type");
  if (prompt.media) return skip("picture");
  if (prompt.formula) return skip("formula");
  const written = prompt.text ? null : (PLAIN_PROMPTS[type] ?? null);
  if (written) prompt.text = written;
  if (!prompt.text) return skip("no-text");
  if (pictures.length > MAX_PICTURES) return skip("too-many-pictures");
  if (prompt.text.length > LIMITS.prompt) return skip("too-long");

  const warnings = new Set(prompt.warnings);
  if (written) warnings.add(`It had no question in Canvas, so STEMwise wrote “${written}”`);

  if (kind) {
    const read =
      kind === "match" ? matching(item, presentation)
      : kind === "order" ? ordering(item, presentation)
      : kind === "sort" ? sorting(item, presentation, meta)
      : kind === "click" ? clicking(presentation, sink(pictures))
      : graded(kind, item, presentation, meta);
    if (typeof read === "string") return skip(read);
    if ("areas" in read.settings && read.settings.areas.length > 1) warnings.add("It has more than one right area. A click in any of them is right; turn on a click in every area if you want that");
    const points = Number(meta.get("points_possible"));
    // Students never see an explanation on a question the teacher grades; `graded` kept its words.
    const explanation = kind === "written" || kind === "paper" ? "" : explanationOf(item, warnings, pictures, sink);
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
      spec: { type: kind, settings: read.settings },
      ...(read.whole ? { partPoints: false as const } : {}),
      ...(pictures.length ? { pictures } : {}),
    };
  }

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
    // A choice keeps one picture: several become one, side by side.
    if (pictures.length - before > 1) {
      const joined = joinChoice(t.text, pictures.splice(before));
      if (!joined) return skip("choice-pictures");
      pictures.push(joined);
      t.text = pictureMarker(joined.id);
    }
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

  const feedback = feedbackOf(item, choices.map((c) => c.ident), correctSet ? null : correct, warnings);
  const explanation = explanationOf(item, warnings, pictures, sink, feedback.read);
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
    ...(feedback.said.some(Boolean) ? { feedback: feedback.said } : {}),
    ...(pictures.length ? { pictures } : {}),
  };
}

/** A question's settings, or why it stays behind. `whole`: Canvas gives its points only when all of it is right. */
type SpecRead = { settings: PlacedSpec | GradedSpec; whole?: boolean } | SkipReason;

/** An item's or answer's words on one line; null when they have a picture, video or formula in them. */
function words(node: XmlNode | undefined): string | null {
  const t = toText(node);
  return t.media || t.formula ? null : plainText(t.text).replace(/\s+/g, " ").trim();
}

/** Checked as the editor's settings are: anything it would refuse stays behind. */
function placed(type: PlacedType, settings: object, whole = false): SpecRead {
  const spec = readPlacedSpec(type, JSON.stringify(settings));
  return typeof spec === "string" ? "placed" : { settings: spec, whole };
}

/** Every label's words by its ident; null when one isn't only words. */
function labelWords(node: XmlNode | undefined): Map<string, string> | null {
  const out = new Map<string, string>();
  for (const label of below(node, "response_label")) {
    const text = words(label);
    if (text === null) return null;
    out.set((label.attrs.ident ?? "").trim(), text);
  }
  return out;
}

const allOrNothing = (meta: string | undefined) => /all_or_nothing|allornothing|deepequals/i.test(meta ?? "");

/** Matching: one <response_lid> for each item, all with the same answers; an answer no item uses is an extra wrong one. */
function matching(item: XmlNode, presentation: XmlNode | undefined): SpecRead {
  const right = new Map(rightValues(item).map((r) => [r.respident, r.value]));
  const items: string[] = [];
  const answers: string[] = [];
  const offered = new Set<string>();
  for (const row of below(presentation, "response_lid")) {
    const name = words(child(row, "material"));
    const labels = labelWords(row);
    if (name === null || !labels) return "item-pictures";
    const answer = labels.get(right.get((row.attrs.ident ?? "").trim()) ?? "");
    if (!name || !answer) return "placed";
    items.push(name);
    answers.push(answer);
    for (const text of labels.values()) if (text) offered.add(text);
  }
  return placed("match", { items, answers, extra: [...offered].filter((x) => !answers.includes(x)) }, allOrNothing(metadata(item).get("scoring_algorithm")));
}

/** Put in order: the one full-marks rule lists every step, first to last. Canvas gives no part points. */
function ordering(item: XmlNode, presentation: XmlNode | undefined): SpecRead {
  const labels = labelWords(presentation);
  if (!labels) return "item-pictures";
  const order = rightValues(item).map((r) => r.value);
  if (order.length !== labels.size || order.some((id) => !labels.get(id))) return "placed";
  const end = (position: string) => {
    const text = words(below(presentation, "material").find((m) => m.attrs.position === position));
    return text ? text.slice(0, PLACED_LIMITS.end) : null;
  };
  return placed("order", { items: order.map((id) => labels.get(id)), top: end("top"), bottom: end("bottom") }, true);
}

/** Sort into groups: one <response_lid> for each group, all with the same items; an item in no group fits none. */
function sorting(item: XmlNode, presentation: XmlNode | undefined, meta: Map<string, string>): SpecRead {
  const right = rightValues(item);
  const rows = below(presentation, "response_lid");
  const labels = labelWords(presentation);
  if (!labels) return "item-pictures";
  const groups: { name: string; items: string[] }[] = [];
  const used = new Set<string>();
  for (const row of rows) {
    const name = words(child(row, "material"));
    if (name === null) return "item-pictures";
    const ids = right.filter((r) => r.respident === (row.attrs.ident ?? "").trim()).map((r) => r.value);
    if (!name || ids.some((id) => !labels.get(id) || used.has(id))) return "placed";
    ids.forEach((id) => used.add(id));
    groups.push({ name, items: ids.map((id) => labels.get(id)!) });
  }
  return placed("sort", { groups, extra: [...labels].filter(([id]) => !used.has(id)).map(([, text]) => text) }, allOrNothing(meta.get("score_method")));
}

/**
 * Click the picture: areas as parts of the picture, 0 to 1. A box is two
 * corners and an outline its points; how Canvas writes an oval isn't known, so
 * one stays behind rather than land in the wrong place. The file doesn't say
 * whether several areas each need a click, so one click counts, with a warning.
 */
function clicking(presentation: XmlNode | undefined, picture: PictureSink): SpecRead {
  const hotspot = below(presentation, "render_hotspot")[0];
  const uri = below(hotspot, "matimage")[0]?.attrs.uri;
  if (!uri) return "picture-missing";
  const areas: Area[] = [];
  const percent = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 100_000) / 1000;
  for (const label of childrenNamed(hotspot, "response_label")) {
    const n = label.text.split(/[\s,]+/).filter(Boolean).map(Number);
    const shape = (label.attrs.rarea ?? "").toLowerCase();
    if (n.some((x) => !Number.isFinite(x) || x < -0.01 || x > 1.01)) return "area-shape";
    if (shape === "rectangle" && n.length === 4) {
      const [x1, x2] = [percent(Math.min(n[0], n[2])), percent(Math.max(n[0], n[2]))];
      const [y1, y2] = [percent(Math.min(n[1], n[3])), percent(Math.max(n[1], n[3]))];
      areas.push({ shape: "box", x: x1, y: y1, w: Math.round((x2 - x1) * 1000) / 1000, h: Math.round((y2 - y1) * 1000) / 1000 });
    } else if (shape === "bounded" && n.length >= 6 && n.length % 2 === 0) {
      areas.push({ shape: "outline", points: Array.from({ length: n.length / 2 }, (_, i) => [percent(n[2 * i]), percent(n[2 * i + 1])]) });
    } else return "area-shape";
  }
  if (areas.length === 0) return "area-shape";
  return placed("click", { picture: picture(uri, ""), areas, every: false });
}

/** Typed answer, and file upload: what Canvas set, and what the teacher looks for (grading notes, or the feedback students got). */
function graded(kind: GradedType, item: XmlNode, presentation: XmlNode | undefined, meta: Map<string, string>): SpecRead {
  const notes = meta.get("grading_notes")?.trim();
  const said = childrenNamed(item, "itemfeedback").find((f) => f.attrs.ident === "general_fb");
  const looking = (notes ? htmlToText(notes).text : toText(said).text).slice(0, 5000);
  const box = below(presentation, "response_str")[0]?.attrs ?? {};
  const on = (v: string | undefined) => /^(yes|true)$/i.test(v ?? "");
  const limit = (v: string | undefined) => (on(box.word_limit_enabled) && Number(v) >= 1 ? Math.min(MAX_WORDS, Math.floor(Number(v))) : null);
  const spec = readGradedSpec(
    kind,
    JSON.stringify(
      kind === "paper"
        ? { how: "file", file_types: FILE_TYPES, looking }
        : { min: limit(box.word_limit_min), max: limit(box.word_limit_max), spell: box.spell_check === undefined || on(box.spell_check), looking },
    ),
  );
  return typeof spec === "string" ? "placed" : { settings: spec };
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

const FEEDBACK_LEFT = "Some of its feedback was left out";

/**
 * Feedback for each answer: Canvas keeps it as "<the choice's ident>_fb", and
 * what it says after a right answer as "correct_fb", which belongs to the one
 * right choice (`right`). `read`: the pieces it took.
 */
function feedbackOf(item: XmlNode, idents: string[], right: number | null, warnings: Set<string>): { said: string[]; read: Set<string> } {
  const read = new Set<string>();
  const words = (ident: string) => {
    const node = childrenNamed(item, "itemfeedback").find((f) => f.attrs.ident === ident);
    if (!node) return "";
    read.add(ident);
    const t = toText(node);
    // Words only: one with a picture, video or formula would lose its point.
    if (!t.media && !t.formula && t.text.length <= MAX_CHOICE_FEEDBACK) return t.text;
    warnings.add(FEEDBACK_LEFT);
    return "";
  };
  const said = idents.map((ident) => words(`${ident}_fb`));
  if (right !== null) said[right] = [said[right], words("correct_fb")].filter(Boolean).join("\n\n").slice(0, MAX_CHOICE_FEEDBACK);
  return { said, read };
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
  /** Feedback already read for its answers; any other is said to be left out. */
  read: Set<string> = new Set(),
): string {
  const general = ["general_fb", "general_incorrect_fb"];
  for (const f of childrenNamed(item, "itemfeedback")) {
    const ident = f.attrs.ident ?? "";
    if (general.includes(ident) || read.has(ident)) continue;
    const t = toText(f);
    if (t.text || t.media || t.formula) warnings.add(FEEDBACK_LEFT);
  }
  const feedback: string[] = [];
  const found: CoursePicture[] = [];
  for (const ident of general) {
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
