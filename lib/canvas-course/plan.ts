// What's in the Canvas course → what STEMwise suggests making from it
// (docs/canvas-course-import-plan.md §2 and §5). Each item is one row on the
// review page, and one step of the import:
//   module → unit;  question bank → skill;  quiz → assessment or practice.

import { isSkipped, type CourseQuestion, type SkippedQuestion } from "./question";
import type { CourseExport, CourseQuiz } from "./read-course";

export type QuizBlock =
  | { kind: "question"; question: CourseQuestion }
  | { kind: "random"; bankId: string; count: number | null; points: number | null };
export type QuizSettings = {
  instructions: string;
  minutes: number | null;
  attempts: number | null;
  shuffle_questions: boolean | null;
  shuffle_choices: boolean | null;
  one_at_a_time: boolean;
  allow_back: boolean;
  calculator: "off" | "basic" | "scientific" | null;
  attempt_counts: "highest" | "latest" | "average";
};
/** Something about an item the teacher should know; `code` is worded in report.ts. */
export type Note = { code: string; count?: number; text?: string };
export type PlannedItem = {
  kind: "unit" | "skill" | "quiz";
  source_id: string;
  title: string;
  /** The Canvas module (a unit item's source_id) it goes in. */
  unit_source_id: string | null;
  include: boolean;
  target: "practice" | "assessment" | null;
  questions: number;
  /** `pictures`: the export files its own questions show (P2), fetched by the browser during review. */
  content: { questions?: CourseQuestion[]; blocks?: QuizBlock[]; settings?: QuizSettings; pictures?: string[] };
  notes: Note[];
  skipped: SkippedQuestion[];
};

/**
 * Practice-style: as many tries as a student wants, with no clock and no
 * access code. Unlimited tries alone isn't enough: teachers also give timed,
 * code-locked tests that can be retaken. The teacher can switch any of them.
 */
export const looksLikePractice = (q: CourseQuiz) => q.attempts === null && q.minutes === null && !q.hasAccessCode;

/** The export files these questions' pictures come from, each once. */
export function pictureFiles(questions: CourseQuestion[]): string[] {
  return [...new Set(questions.flatMap((q) => (q.pictures ?? []).flatMap((p) => (p.file ? [p.file] : []))))];
}

export function planCourse(course: CourseExport): PlannedItem[] {
  const units: PlannedItem[] = [];
  const items: PlannedItem[] = [];
  const unitOf = new Map<string, string>();
  for (const m of course.modules) {
    units.push({
      kind: "unit", source_id: m.id, title: m.title, unit_source_id: null, include: false, target: null,
      questions: 0, content: {}, notes: m.items.length ? [] : [{ code: "empty-module" }], skipped: [],
    });
    for (const i of m.items) if (i.ref && !unitOf.has(i.ref)) unitOf.set(i.ref, m.id);
  }

  // A bank's skill goes where the bank is first used.
  const bankUnit = new Map<string, string>();
  const used = new Set<string>();
  const groups = course.quizzes.flatMap((q) => q.parts.flatMap((p) => (p.kind === "group" ? [{ bank: p.bank, quiz: q }] : [])));
  for (const q of course.quizzes) {
    const unit = unitOf.get(q.id);
    for (const p of q.parts) {
      const id = p.kind === "bank" ? p.bankId : p.kind === "group" ? p.bank.id : null;
      if (!id) continue;
      used.add(id);
      if (unit && !bankUnit.has(id)) bankUnit.set(id, unit);
    }
  }
  const banks = [...course.banks, ...groups.map((g) => g.bank)];
  const bankById = new Map(banks.map((b) => [b.id, b]));
  const place = new Map(course.modules.map((m, i) => [m.id, i]));
  const placed = banks
    .filter((b, i) => bankById.get(b.id) === b || banks.findIndex((x) => x.id === b.id) === i)
    .map((b, i) => ({ b, i, at: place.get(bankUnit.get(b.id) ?? "") ?? Infinity }))
    .sort((x, y) => x.at - y.at || x.i - y.i);
  for (const { b } of placed) {
    const notes: Note[] = [];
    if (b.questions.length === 0) notes.push({ code: "nothing-to-bring" });
    if (!used.has(b.id)) notes.push({ code: "unused-bank" });
    items.push({
      kind: "skill", source_id: b.id, title: b.title, unit_source_id: bankUnit.get(b.id) ?? null,
      include: b.questions.length > 0, target: null, questions: b.questions.length,
      content: { questions: b.questions, pictures: pictureFiles(b.questions) }, notes, skipped: b.skipped,
    });
  }

  for (const q of course.quizzes) {
    const blocks: QuizBlock[] = [];
    const skipped: SkippedQuestion[] = [];
    const missing = new Set<string>();
    let usable = 0;
    let questions = 0;
    let free = 0;
    for (const p of q.parts) {
      if (p.kind === "question") {
        if (isSkipped(p.question)) {
          // Passages and headings inside a quiz aren't questions.
          if (p.question.type === "text_only_question") free += 1;
          else skipped.push(p.question);
        } else {
          blocks.push({ kind: "question", question: p.question });
          questions += 1;
          usable += 1;
        }
        continue;
      }
      const bankId = p.kind === "bank" ? p.bankId : p.bank.id;
      const bank = bankById.get(bankId);
      if (!bank) {
        missing.add(bankId);
        continue;
      }
      blocks.push({ kind: "random", bankId, count: p.count, points: p.points });
      usable += bank.questions.length;
      questions += p.count ?? bank.questions.length + bank.skipped.length;
    }
    const notes: Note[] = [];
    if (q.parts.length === 0) notes.push({ code: "quiz-empty" });
    else if (usable === 0) notes.push({ code: "nothing-to-bring" });
    if (missing.size) notes.push({ code: "bank-missing", count: missing.size });
    if (free) notes.push({ code: "passages", count: free });
    if (q.hasAccessCode) notes.push({ code: "access-code" });
    items.push({
      kind: "quiz", source_id: q.id, title: q.title, unit_source_id: unitOf.get(q.id) ?? null,
      include: usable > 0, target: looksLikePractice(q) ? "practice" : "assessment", questions,
      content: {
        blocks,
        pictures: pictureFiles(blocks.flatMap((b) => (b.kind === "question" ? [b.question] : []))),
        settings: {
          instructions: q.descriptionHtml,
          minutes: q.minutes === null ? null : Math.min(300, q.minutes),
          attempts: q.attempts === null ? null : Math.min(10, q.attempts),
          shuffle_questions: q.shuffleQuestions,
          shuffle_choices: q.shuffleChoices,
          one_at_a_time: q.oneAtATime,
          allow_back: q.allowBack,
          calculator: q.calculator,
          attempt_counts: q.scoreToKeep,
        },
      },
      notes, skipped,
    });
  }
  // A module with nothing that can come over yet (only pages, files or links)
  // would be an empty unit, so it starts unticked.
  const filled = new Set(items.filter((i) => i.include).map((i) => i.unit_source_id));
  for (const u of units) u.include = filled.has(u.source_id);
  return [...units, ...items];
}
