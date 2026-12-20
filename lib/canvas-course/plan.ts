// What's in the Canvas course → what STEMwise suggests making from it
// (docs/canvas-course-import-plan.md §2 and §5). Each item is one row on the
// review page, and one step of the import:
//   module → unit;  question bank → skill;  quiz → assessment or practice.

import { isSkipped, type CourseQuestion, type SkippedQuestion } from "./question";
import { filesUsedBy } from "./page-html";
import type { CourseDoc, CourseExport, CourseQuiz } from "./read-course";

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
/** A page's role (R5): what it becomes. */
export type PageRole = "page" | "front" | "assignment" | "syllabus" | "files";
/** An export file a page uses, with its size (for "1.4 GB to upload"). */
export type PageFile = { path: string; bytes: number };
export type PlannedItem = {
  kind: "unit" | "skill" | "quiz" | "page";
  source_id: string;
  title: string;
  /** The Canvas module (a unit item's source_id) it goes in. */
  unit_source_id: string | null;
  include: boolean;
  target: "practice" | "assessment" | null;
  questions: number;
  /** `pictures`: the export files its own questions show (P2), fetched by the browser during review. */
  content: {
    questions?: CourseQuestion[];
    blocks?: QuizBlock[];
    settings?: QuizSettings;
    pictures?: string[];
    /** Pages (R5): resource, pinned front page, assignment instructions, the syllabus, or a list of files. */
    role?: PageRole;
    html?: string;
    files?: PageFile[];
    slug?: string;
  };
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
  items.push(...planPages(course, items));

  // A module with nothing that can come over (only links, say) would be an
  // empty unit, so it starts unticked.
  const filled = new Set(items.filter((i) => i.include).map((i) => i.unit_source_id));
  for (const u of units) u.include = filled.has(u.source_id);
  return [...units, ...items];
}

/** Canvas's front page is often only links to the modules, which STEMwise's Units already are. */
export function onlyModuleLinks(html: string): boolean {
  const words = html
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ")
    .replace(/<[^>]+>|&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/gi)].map((m) => m[1]);
  // A heading like "Welcome" is fine; a paragraph of its own is something to keep.
  return words.split(" ").filter(Boolean).length <= 4 && links.length > 0 && links.every((h) => /\$CANVAS_COURSE_REFERENCE\$\/modules|\/modules\b/.test(h));
}

/** Students hand in something of their own (not a quiz, not on paper). */
const handIn = (submission: string | undefined) => /online_upload|online_text_entry|online_url|media_recording/.test(submission ?? "");

/**
 * R5 (docs/resources-design.md §6): pages in a module become resources in its
 * unit, ticked; pages in no module start unticked; the front page becomes a
 * pinned resource (unticked when it's only links to modules); assignments
 * become resources with their instructions; the syllabus fills the Syllabus
 * tab. Files nothing uses come in a "Files" resource in their module's unit,
 * or a pinned "Class files" one.
 */
function planPages(course: CourseExport, others: PlannedItem[]): PlannedItem[] {
  const sizeOf = new Map(course.files.map((f) => [f.path, f.bytes]));
  const withSize = (paths: string[]): PageFile[] => paths.map((path) => ({ path, bytes: sizeOf.get(path) ?? 0 }));
  const used = new Set(others.flatMap((i) => i.content.pictures ?? []).map((p) => (p.startsWith("web_resources/") ? p : `web_resources/${p}`)));
  const pages: PlannedItem[] = [];
  const include = (d: CourseDoc) =>
    d.role === "syllabus" || (d.role === "front" ? !onlyModuleLinks(d.html) : d.moduleId !== null);
  for (const d of course.docs) {
    const paths = filesUsedBy(d.html);
    for (const p of paths) used.add(p);
    const notes: Note[] = [];
    if (d.role === "assignment" && handIn(d.submission)) notes.push({ code: "needs-hand-in" });
    if (d.role === "front" && onlyModuleLinks(d.html)) notes.push({ code: "front-only-links" });
    pages.push({
      kind: "page", source_id: d.id, title: d.title, unit_source_id: d.role === "front" || d.role === "syllabus" ? null : d.moduleId,
      include: include(d), target: null, questions: 0,
      content: { role: d.role, html: d.html, files: withSize(paths.filter((p) => sizeOf.has(p))), ...(d.slug ? { slug: d.slug } : {}) },
      notes, skipped: [],
    });
  }
  // Files nothing above uses (and that aren't Canvas's own course picture).
  const spare = course.files.filter((f) => !used.has(f.path) && !/^web_resources\/course_image\//.test(f.path));
  const byModule = new Map<string | null, string[]>();
  for (const f of spare) byModule.set(f.moduleId, [...(byModule.get(f.moduleId) ?? []), f.path]);
  for (const m of course.modules) {
    const list = byModule.get(m.id);
    if (!list) continue;
    pages.push({
      kind: "page", source_id: `files:${m.id}`.slice(0, 100), title: "Files", unit_source_id: m.id, include: true, target: null, questions: 0,
      content: { role: "files", html: fileList(list), files: withSize(list) }, notes: [], skipped: [],
    });
  }
  const rest = byModule.get(null);
  if (rest) {
    pages.push({
      // Often hundreds of old files: they stay behind unless the teacher ticks them.
      kind: "page", source_id: "files:class", title: "Class files", unit_source_id: null, include: false, target: null, questions: 0,
      content: { role: "files", html: fileList(rest), files: withSize(rest) }, notes: [], skipped: [],
    });
  }
  return pages;
}

/** A "Files" resource's text: each file's card (page-html makes them). */
const fileList = (paths: string[]) =>
  paths
    .map((p) => `<p><a data-stemwise-card="" href="$IMS-CC-FILEBASE$/${p.replace(/^web_resources\//, "").split("/").map(encodeURIComponent).join("/")}">file</a></p>`)
    .join("");
