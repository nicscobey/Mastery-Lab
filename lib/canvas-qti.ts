// Reads a Canvas quiz export (QTI 1.2 .zip, as produced by New Quizzes →
// Build → Exports) in the BROWSER for the single-quiz import (Skills › Import
// from Canvas). Each question is read by the course import's reader
// (lib/canvas-course/question.ts), so both imports bring the same kinds of
// question the same way, pictures included (P2): a picture becomes a
// [[picture:<id>]] line, and the question notes which file in the export it
// comes from. Everything that can't come over is listed, with a reason.
//
// Nothing from the file is ever rendered as HTML: question text is plain text.

import type { BlankPayload } from "@/lib/canvas-blanks";
import { joinedName, joinedPieces } from "@/lib/canvas-course/joined-pictures";
import type { CourseQuestion } from "@/lib/canvas-course/question";
import { isSkipped, metadata, readQuestion, type SkipReason } from "@/lib/canvas-course/question";
import { below, parseXml, type XmlNode } from "@/lib/canvas-course/xml";
import { LIMITS } from "@/lib/import-limits";
import type { NumberSpec } from "@/lib/number-answer";
import { plainText } from "@/lib/question-pictures";
import { readZip } from "@/lib/zip-reader";

/** A picture in an imported question: its marker's id, its file in the export, and Canvas's description of it. */
export type QuizPicture = { id: string; file: string; alt: string };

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
  /** Feedback for each answer: one entry per choice, in order. */
  feedback?: string[];
  /** Fill in the blanks (K4): each blank's key, in the order its "[blank n]" appears in the prompt. No choices; `correctIndex` is 0. */
  blanks?: BlankPayload[];
  /** Matching, order, sort, click the picture, typed, and paper or file: its settings. No choices; `correctIndex` is 0. */
  spec?: CourseQuestion["spec"];
  /** False: points only for a wholly right answer, as in Canvas. */
  partPoints?: false;
  /** Its pictures: each has a [[picture:<id>]] line in the prompt, a choice or the explanation. */
  pictures?: QuizPicture[];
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

/** Why a question stays behind, in this page's words. */
export function skipReason(reason: SkipReason, type: string): string {
  switch (reason) {
    case "type":
    case "text-block":
      return `${TYPE_NAMES[type] ?? type.replace(/_/g, " ")} questions aren't supported yet`;
    case "picture":
      return "Has a video, sound or picture file STEMwise can't show";
    case "formula":
      return "Has a formula STEMwise couldn't turn into text";
    case "passage":
      return "Its passage couldn't come over";
    case "no-text":
      return "Has no question text";
    case "too-long":
      return "Its text is too long for a STEMwise question";
    case "blank-choice":
      return "An answer choice is blank";
    case "choices":
      return `Has too many or too few answer choices; STEMwise needs ${LIMITS.minChoices} to ${LIMITS.maxChoices}`;
    case "answer":
      return "Couldn't find exactly one correct answer";
    case "answers":
      return "Its right answers couldn't be read";
    case "blanks":
      return "Its blanks couldn't be read";
    case "number-answer":
      return "Its right answer couldn't be read";
    case "picture-missing":
      return "Its picture isn't in the export";
    case "too-many-pictures":
      return "Has more than 20 pictures";
    case "choice-pictures":
      return "Has an answer choice with more pictures or words than fit in one picture";
    case "item-pictures":
      return "Has a picture or formula in one of its items or answers";
    case "placed":
      return "Its items or answers couldn't be read";
    case "area-shape":
      return "Its right area has a shape STEMwise couldn't read";
  }
}

/** A question whose picture file the browser couldn't open or shrink stays behind with this reason. */
export const UNUSABLE_PICTURE = "Its picture couldn't be used";

/** The export's file names; one Canvas wrote with other capitals or accents still matches (as in the course import). */
function fileFinder(names: string[]): (name: string) => string | undefined {
  const exact = new Set(names);
  const loose = new Map(names.map((n) => [n.normalize("NFC").toLowerCase(), n]));
  return (name) => (exact.has(name) ? name : loose.get(name.normalize("NFC").toLowerCase()));
}

const previewOf = (prompt: string) => plainText(prompt).replace(/\s+/g, " ").trim().slice(0, 140) || "(no question text)";

/** Unzips and parses a Canvas export. Throws an Error with a readable message. */
export function parseCanvasExport(zip: Uint8Array): ParseResult {
  if (zip.byteLength > LIMITS.zipBytes) {
    throw new Error("That file is larger than 100 MB. Export fewer questions at a time.");
  }
  let files: Record<string, Uint8Array>;
  const names: string[] = [];
  try {
    // Only the XML files are unpacked here. Pictures are unpacked later, one at a time, and only those questions use.
    files = readZip(zip, (name, size) => {
      names.push(name);
      return /\.(xml|qti)$/i.test(name) && size <= LIMITS.xmlBytes;
    });
  } catch {
    throw new Error("That doesn't look like a .zip file. Upload the file Canvas exported, without unzipping it.");
  }
  const find = fileFinder(names);

  const banks: ImportBank[] = [];
  const seen = new Set<string>();

  for (const [name, bytes] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
    if (/(^|\/)(imsmanifest|assessment_meta)\.xml$/i.test(name)) continue;
    let root: XmlNode;
    try {
      root = parseXml(bytes);
    } catch {
      continue;
    }

    // Item banks (objectbank) and questions added directly to a quiz (assessment).
    const self = (kind: string) => (root.name === kind ? [root] : []);
    const containers = [...self("objectbank"), ...below(root, "objectbank"), ...self("assessment"), ...below(root, "assessment")];
    for (const container of containers) {
      const items = below(container, "item");
      if (items.length === 0) continue;
      const title = metadata(container).get("bank_title") || container.attrs.title || "Imported questions";
      const bank: ImportBank = { title: title.trim() || "Imported questions", questions: [], skipped: [] };

      for (const item of items) {
        const read = readQuestion(item);
        const sourceId = read.sourceId || item.attrs.ident || `item-${seen.size + 1}`;
        if (seen.has(sourceId)) continue;
        seen.add(sourceId);
        if (isSkipped(read)) {
          bank.skipped.push({ sourceId, preview: read.preview || "(no question text)", reason: skipReason(read.reason, read.type) });
          continue;
        }
        // Each picture's file as the export names it. A question whose picture isn't there stays behind now.
        const pictures: QuizPicture[] = [];
        for (const p of read.pictures ?? []) {
          const pieces = p.file ? joinedPieces(p.file) : null;
          const found = pieces?.map((x) => (x.kind === "file" ? { ...x, name: find(x.name) ?? "" } : x));
          const file = found ? (found.every((x) => x.kind === "words" || x.name) ? joinedName(found) : undefined) : p.file ? find(p.file) : undefined;
          if (file) pictures.push({ id: p.id, file, alt: p.alt });
        }
        if (pictures.length < (read.pictures?.length ?? 0)) {
          bank.skipped.push({ sourceId, preview: previewOf(read.prompt), reason: skipReason("picture-missing", "") });
          continue;
        }
        bank.questions.push({
          sourceId,
          prompt: read.prompt,
          choices: read.choices,
          correctIndex: read.correct,
          explanation: read.explanation,
          warnings: read.warnings,
          ...(read.number ? { number: read.number } : {}),
          ...(read.correctSet ? { correctSet: read.correctSet } : {}),
          ...(read.feedback ? { feedback: read.feedback } : {}),
          ...(read.blanks ? { blanks: read.blanks } : {}),
          ...(read.spec ? { spec: read.spec } : {}),
          ...(read.partPoints === false ? { partPoints: false as const } : {}),
          ...(pictures.length ? { pictures } : {}),
        });
      }
      banks.push(bank);
    }
  }

  if (banks.length === 0) {
    throw new Error(
      "No Canvas questions were found in that file. Upload the .zip Canvas gives you. New Quizzes: open the quiz, then Build → Exports → Create Export. Old quizzes: course Settings → Export Course Content → Quiz.",
    );
  }
  return { banks };
}

/** The picture files a bank's questions use, each once. */
export const bankPictureFiles = (questions: ImportQuestion[]): string[] =>
  [...new Set(questions.flatMap((q) => (q.pictures ?? []).map((p) => p.file)))].sort();
