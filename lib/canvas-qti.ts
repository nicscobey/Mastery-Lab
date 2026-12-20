// Reads a Canvas quiz export (QTI 1.2 .zip, as produced by New Quizzes →
// Build → Exports) in the BROWSER and extracts the multiple-choice and
// true/false questions. Everything else is reported as skipped, with a reason.
//
// Browser-only: uses DOMParser, which parses XML and HTML without fetching
// anything or running scripts. Nothing from the file is ever rendered as HTML;
// question text is converted to plain text here.

import { readZip } from "@/lib/zip-reader";

import { BLANK_TYPES, canvasBlanks, type BlankPayload, type CanvasBlankResponse } from "@/lib/canvas-blanks";
import { canvasRightSet, rightPositions } from "@/lib/canvas-choices";
import { canvasNumberSpec, type Cond } from "@/lib/canvas-number";
import { LIMITS } from "@/lib/import-limits";
import type { NumberSpec } from "@/lib/number-answer";

export type ImportQuestion = {
  /** Canvas item id, for de-duplication within one file. */
  sourceId: string;
  prompt: string;
  choices: string[];
  /** 1-based index into `choices`. */
  correctIndex: number;
  explanation: string;
  /** Things the teacher may want to check after importing. */
  warnings: string[];
  /** A number question (Canvas "Numerical"): its key. It has no choices, and `correctIndex` is 0. */
  number?: NumberSpec;
  /** All that apply (Canvas "Multiple answers", K2): every right choice, 1-based; `correctIndex` is the first. */
  correctSet?: number[];
  /** Fill in the blanks (K4): each blank's key, in the order its "[blank n]" appears in the prompt. No choices; `correctIndex` is 0. */
  blanks?: BlankPayload[];
};

export type SkippedQuestion = { sourceId: string; preview: string; reason: string };

export type ImportBank = {
  title: string;
  questions: ImportQuestion[];
  skipped: SkippedQuestion[];
};

export type ParseResult = { banks: ImportBank[] };

const TYPE_NAMES: Record<string, string> = {
  numerical_question: "Number answer",
  matching_question: "Matching",
  hot_spot_question: "Hot spot",
  essay_question: "Essay",
  short_answer_question: "Fill in the blank",
  fill_in_multiple_blanks_question: "Fill in multiple blanks",
  multiple_dropdowns_question: "Multiple dropdowns",
  calculated_question: "Formula",
  formula_question: "Formula",
  file_upload_question: "File upload",
  text_only_question: "Text only (no question)",
  ordering_question: "Ordering",
  categorization_question: "Categorization",
};

const SUPPORTED = new Set(["multiple_choice_question", "true_false_question", "numerical_question", "multiple_answers_question", ...BLANK_TYPES]);

/** An element as the shared Canvas number reader takes it (lib/canvas-number.ts). */
const condOf = (el: Element): Cond => ({
  op: el.localName,
  text: Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(""),
  children: Array.from(el.children).map(condOf),
});

/** Unzips and parses a Canvas export. Throws an Error with a readable message. */
export function parseCanvasExport(zip: Uint8Array): ParseResult {
  if (zip.byteLength > LIMITS.zipBytes) {
    throw new Error("That file is larger than 100 MB. Export fewer questions at a time.");
  }
  let files: Record<string, Uint8Array>;
  try {
    // Only the XML files are needed; images and other media are never read.
    files = readZip(zip, (name, size) => /\.(xml|qti)$/i.test(name) && size <= LIMITS.xmlBytes);
  } catch {
    throw new Error("That doesn't look like a .zip file. Upload the file Canvas exported, without unzipping it.");
  }

  const decoder = new TextDecoder();
  const banks: ImportBank[] = [];
  const seen = new Set<string>();

  for (const [name, bytes] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (/(^|\/)(imsmanifest|assessment_meta)\.xml$/i.test(name)) continue;
    const doc = new DOMParser().parseFromString(decoder.decode(bytes), "application/xml");
    if (doc.getElementsByTagName("parsererror").length > 0) continue;

    // Item banks (objectbank) and questions added directly to a quiz (assessment).
    for (const container of [...byTag(doc, "objectbank"), ...byTag(doc, "assessment")]) {
      const items = byTag(container, "item");
      if (items.length === 0) continue;
      const title =
        metadata(container, "bank_title") ??
        container.getAttribute("title") ??
        "Imported questions";
      const bank: ImportBank = { title: title.trim() || "Imported questions", questions: [], skipped: [] };

      for (const item of items) {
        const sourceId =
          metadata(item, "assessment_question_identifierref") ?? item.getAttribute("ident") ?? crypto.randomUUID();
        if (seen.has(sourceId)) continue;
        seen.add(sourceId);
        const result = parseItem(item, sourceId);
        if ("reason" in result) bank.skipped.push(result);
        else bank.questions.push(result);
      }
      banks.push(bank);
    }
  }

  if (banks.length === 0) {
    throw new Error(
      "No Canvas questions were found in that file. Export the quiz from New Quizzes (Build → Exports → Create Export) and upload the .zip it gives you.",
    );
  }
  return { banks };
}

function parseItem(item: Element, sourceId: string): ImportQuestion | SkippedQuestion {
  const type = metadata(item, "question_type") ?? "unknown";
  const presentation = child(item, "presentation");
  const promptEl = presentation ? child(presentation, "material") : null;
  const prompt = promptEl ? toText(promptEl) : { text: "", media: false, warnings: [] };
  const preview = prompt.text.slice(0, 140) || "(no question text)";
  const skip = (reason: string): SkippedQuestion => ({ sourceId, preview, reason });

  if (!SUPPORTED.has(type)) {
    return skip(`${TYPE_NAMES[type] ?? type.replace(/_/g, " ")} questions aren't supported yet`);
  }
  if (prompt.media) return skip("Contains an image, equation or other media, which isn't supported yet");
  if (!prompt.text) return skip("Has no question text");
  if (prompt.text.length > LIMITS.prompt) return skip(`Question text is longer than ${LIMITS.prompt} characters`);

  if (type === "numerical_question") {
    const rules: Cond[] = [];
    for (const cond of byTag(item, "respcondition")) {
      const setvar = child(cond, "setvar");
      if (!setvar || Number(setvar.textContent) < 100 || (setvar.getAttribute("action") ?? "Set") !== "Set") continue;
      const conditionvar = child(cond, "conditionvar");
      if (conditionvar) rules.push(condOf(conditionvar));
    }
    const number = canvasNumberSpec(rules);
    if (!number) return skip("Its right answer couldn't be read");
    const fb = feedbackOf(item);
    if (fb.explanation.length > LIMITS.explanation) return skip(`Feedback is longer than ${LIMITS.explanation} characters`);
    return {
      sourceId,
      prompt: prompt.text,
      choices: [],
      correctIndex: 0,
      explanation: fb.explanation,
      warnings: [...new Set([...prompt.warnings, ...fb.warnings])],
      number,
    };
  }

  if (BLANK_TYPES.has(type)) {
    // Fill in the blanks (K4): lib/canvas-blanks.ts reads every form Canvas writes.
    const responses: CanvasBlankResponse[] = [];
    const found = presentation ? [...byTag(presentation, "response_lid"), ...byTag(presentation, "response_str")] : [];
    for (const r of found) {
      const labels = [];
      for (const l of byTag(r, "response_label")) {
        const t = toText(l);
        if (t.media) return skip("An answer contains an image, equation or other media");
        const distance = Number(l.getAttribute("levenshtein_distance"));
        const ignore = l.getAttribute("ignore_case");
        labels.push({
          ident: (l.getAttribute("ident") ?? "").trim(),
          text: t.text,
          answerType: l.getAttribute("answer_type"),
          scoring: l.getAttribute("scoring_algorithm"),
          ignoreCase: ignore === null ? null : ignore.toLowerCase() === "true",
          distance: l.hasAttribute("levenshtein_distance") && Number.isFinite(distance) ? distance : null,
        });
      }
      const material = child(r, "material");
      responses.push({ ident: (r.getAttribute("ident") ?? "").trim(), name: material ? toText(material).text : "", labels });
    }
    const read = canvasBlanks({ type, prompt: prompt.text, responses, right: rightValues(item) });
    if (!read) return skip("Its blanks couldn't be read");
    if (read.prompt.length > LIMITS.prompt) return skip(`Question text is longer than ${LIMITS.prompt} characters`);
    const fb = feedbackOf(item);
    if (fb.explanation.length > LIMITS.explanation) return skip(`Feedback is longer than ${LIMITS.explanation} characters`);
    return {
      sourceId,
      prompt: read.prompt,
      choices: [],
      correctIndex: 0,
      explanation: fb.explanation,
      warnings: [...new Set([...prompt.warnings, ...read.warnings, ...fb.warnings])],
      blanks: read.blanks,
    };
  }

  const labels = presentation ? byTag(presentation, "response_label") : [];
  const choices: { ident: string; text: string }[] = [];
  const warnings = [...prompt.warnings];
  for (const label of labels) {
    const t = toText(label);
    if (t.media) return skip("An answer choice contains an image, equation or other media");
    if (!t.text) return skip("An answer choice is blank");
    if (t.text.length > LIMITS.choice) return skip(`An answer choice is longer than ${LIMITS.choice} characters`);
    warnings.push(...t.warnings);
    choices.push({ ident: label.getAttribute("ident") ?? "", text: t.text });
  }
  if (choices.length < LIMITS.minChoices || choices.length > LIMITS.maxChoices) {
    return skip(`Has ${choices.length} answer choices; STEMwise needs ${LIMITS.minChoices} to ${LIMITS.maxChoices}`);
  }

  if (type === "multiple_answers_question") {
    // All that apply: the one full-marks rule lists every right choice.
    const rules: Cond[] = [];
    for (const cond of byTag(item, "respcondition")) {
      const setvar = child(cond, "setvar");
      if (!setvar || Number(setvar.textContent) < 100 || (setvar.getAttribute("action") ?? "Set") !== "Set") continue;
      const conditionvar = child(cond, "conditionvar");
      if (conditionvar) rules.push(condOf(conditionvar));
    }
    const set = canvasRightSet(rules);
    const correctSet = set ? rightPositions(choices.map((c) => c.ident), set) : null;
    if (!correctSet) return skip("Its right answers couldn't be read");
    const fb = feedbackOf(item);
    warnings.push(...fb.warnings);
    if (fb.explanation.length > LIMITS.explanation) return skip(`Feedback is longer than ${LIMITS.explanation} characters`);
    return {
      sourceId,
      prompt: prompt.text,
      choices: choices.map((c) => c.text),
      correctIndex: correctSet[0],
      correctSet,
      explanation: fb.explanation,
      warnings: [...new Set(warnings)],
    };
  }

  // The correct choice: the condition that sets SCORE to 100 with a single,
  // positive varequal.
  const correctIdents = new Set<string>();
  for (const cond of byTag(item, "respcondition")) {
    const setvar = child(cond, "setvar");
    if (!setvar || Number(setvar.textContent) < 100 || (setvar.getAttribute("action") ?? "Set") !== "Set") continue;
    const conditionvar = child(cond, "conditionvar");
    const direct = conditionvar ? children(conditionvar, "varequal") : [];
    if (direct.length === 1) correctIdents.add((direct[0].textContent ?? "").trim());
  }
  const correctIndex = choices.findIndex((c) => correctIdents.has(c.ident));
  if (correctIdents.size !== 1 || correctIndex < 0) return skip("Couldn't find exactly one correct answer");

  const fb = feedbackOf(item);
  warnings.push(...fb.warnings);
  const explanation = fb.explanation;
  if (explanation.length > LIMITS.explanation) return skip(`Feedback is longer than ${LIMITS.explanation} characters`);

  return {
    sourceId,
    prompt: prompt.text,
    choices: choices.map((c) => c.text),
    correctIndex: correctIndex + 1,
    explanation,
    warnings: [...new Set(warnings)],
  };
}

// ---------------------------------------------------------------------------
// HTML → plain text
// ---------------------------------------------------------------------------

const BLOCK = new Set([
  "p", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "table",
  "blockquote", "pre", "section", "article", "header", "footer", "figure", "figcaption", "dl", "dt", "dd",
]);
const MEDIA = new Set(["img", "video", "audio", "iframe", "object", "embed", "svg", "math", "canvas", "picture"]);
const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎" };

type Text = { text: string; media: boolean; warnings: string[] };

/** Plain text of every mattext under `el` (HTML or plain). */
function toText(el: Element): Text {
  const parts: string[] = [];
  let media = false;
  const warnings: string[] = [];
  for (const mt of byTag(el, "mattext")) {
    const raw = mt.textContent ?? "";
    if ((mt.getAttribute("texttype") ?? "").toLowerCase() === "text/html") {
      const r = htmlToText(raw);
      media ||= r.media;
      warnings.push(...r.warnings);
      parts.push(r.text);
    } else {
      parts.push(raw.trim());
    }
  }
  if (byTag(el, "matimage").length > 0) media = true;
  return { text: parts.filter(Boolean).join("\n\n").trim(), media, warnings };
}

function htmlToText(html: string): Text {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let media = false;
  const warnings = new Set<string>();
  let out = "";

  const newline = (n: number) => {
    out = out.replace(/[ \t]+$/, "");
    const have = out.match(/\n*$/)?.[0].length ?? 0;
    if (out.length > 0 && have < n) out += "\n".repeat(n - have);
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\s+/g, " ");
      if (out.endsWith("\n") || out === "") out += text.replace(/^ /, "");
      else out += text;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === "script" || tag === "style") return;
    if (MEDIA.has(tag)) {
      media = true;
      return;
    }
    if (tag === "br") {
      out = out.replace(/[ \t]+$/, "") + "\n";
      return;
    }
    if (tag === "sup" || tag === "sub") {
      const map = tag === "sup" ? SUP : SUB;
      const inner = (el.textContent ?? "").trim();
      if ([...inner].every((ch) => ch in map)) {
        out += [...inner].map((ch) => map[ch]).join("");
      } else {
        out += tag === "sup" ? `^(${inner})` : `_(${inner})`;
        warnings.add("Some superscripts or subscripts couldn't be converted and were written as ^(…) or _(…)");
      }
      return;
    }
    if (tag === "table") warnings.add("Contained a table, converted to plain text");
    const block = BLOCK.has(tag);
    if (block) newline(tag === "p" || tag === "table" || tag === "pre" ? 2 : 1);
    if (tag === "li") out += "• ";
    for (const c of Array.from(el.childNodes)) {
      walk(c);
      if (tag === "tr" && c.nodeType === Node.ELEMENT_NODE && (c as Element).nextElementSibling) out += " | ";
    }
    if (block) newline(tag === "p" || tag === "table" || tag === "pre" ? 2 : 1);
  };

  walk(doc.body);
  const text = out
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text, media, warnings: [...warnings] };
}

// ---------------------------------------------------------------------------
// XML helpers (namespace-agnostic)
// ---------------------------------------------------------------------------

/** Feedback: STEMwise shows one explanation after any answer. Use the general feedback, then the feedback for wrong answers. */
function feedbackOf(item: Element): { explanation: string; warnings: string[] } {
  const feedback: string[] = [];
  const warnings: string[] = [];
  for (const ident of ["general_fb", "general_incorrect_fb"]) {
    const fb = byTag(item, "itemfeedback").find((f) => f.getAttribute("ident") === ident);
    if (!fb) continue;
    const t = toText(fb);
    if (t.media) warnings.push("Feedback contained an image or equation, which was left out");
    if (t.text) feedback.push(t.text);
  }
  return { explanation: feedback.join("\n\n"), warnings };
}

/**
 * What each scoring rule that gives points matches, by response: every
 * <varequal> in its conditions that isn't inside a <not>.
 */
function rightValues(item: Element): { respident: string; value: string }[] {
  const out: { respident: string; value: string }[] = [];
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (c.localName === "not") continue;
      if (c.localName === "varequal") out.push({ respident: (c.getAttribute("respident") ?? "").trim(), value: (c.textContent ?? "").trim() });
      else walk(c);
    }
  };
  for (const cond of byTag(item, "respcondition")) {
    const setvar = child(cond, "setvar");
    if (!setvar || !(Number(setvar.textContent) > 0)) continue;
    const conditionvar = child(cond, "conditionvar");
    if (conditionvar) walk(conditionvar);
  }
  return out;
}

function byTag(root: Document | Element, local: string): Element[] {
  return Array.from(root.getElementsByTagNameNS("*", local));
}

function child(el: Element, local: string): Element | null {
  return Array.from(el.children).find((c) => c.localName === local) ?? null;
}

function children(el: Element, local: string): Element[] {
  return Array.from(el.children).filter((c) => c.localName === local);
}

/** Value of a qtimetadatafield directly under `el`'s own metadata. */
function metadata(el: Element, label: string): string | null {
  for (const field of byTag(el, "qtimetadatafield")) {
    // Ignore metadata that belongs to nested items.
    if (field.closest("item") !== (el.localName === "item" ? el : null)) continue;
    const l = child(field, "fieldlabel")?.textContent?.trim();
    if (l === label) {
      const v = child(field, "fieldentry")?.textContent?.trim();
      return v ? v : null;
    }
  }
  return null;
}
