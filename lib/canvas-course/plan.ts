// What's in the Canvas course → what STEMwise suggests making from it
// (docs/canvas-course-import-plan.md §2 and §5). Each item is one row on the
// review page, and one step of the import:
//   module → unit;  question bank → skill;  quiz → assessment or practice;
//   rubric → the class's rubric;  announcement → a class news draft.

import { isSkipped, type CourseQuestion, type SkippedQuestion } from "./question";
import { needsSharing, onDay, readFrontTables, readLink, schoolYearOf, weeksBetween, type MonthDay } from "./front-table";
import { FILE_TYPES, type FileType } from "@/lib/hand-in/settings";
import { planGradeSetup, type GradeSetup, type ItemGrade } from "./grade-setup";
import { exportPath, filesUsedBy } from "./page-html";
import type { Rubric } from "@/lib/rubric";
import { TITLE_MOST } from "@/lib/class-news";
import { htmlToText } from "./html-text";
import type { CourseDoc, CourseExport, CourseQuiz } from "./read-course";
import { itemKey, rowNoteId, startsOf, tableChanges, tableUnitId, type TablePlan, type TableRowPlan } from "./table-choice";
import { studioSource, studioTitle, studioVideo, studioVideosIn } from "./studio";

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
/** A page's role (R5): what it becomes. */
export type PageRole = "page" | "front" | "assignment" | "syllabus" | "files" | "video";
/** An export file a page uses, with its size (for "1.4 GB to upload"). */
export type PageFile = { path: string; bytes: number };
/** Something about an item the teacher should know; `code` is worded in report.ts. */
export type Note = { code: string; count?: number; text?: string; total?: number };
/** U6: a heading, text or link in a unit (from a module, or a home-page table's row). */
export type NoteKind = "heading" | "text" | "link";
/** What a quiz or a Canvas assignment becomes. */
export type ItemTarget = "practice" | "assessment" | "hand_in" | "resource" | "video";
/** An item's grade in Canvas, and how students hand it in (assignments): online, on paper or in class, or neither. */
export type PlannedGrade = ItemGrade & {
  handsIn: "online" | "paper" | null;
  /** What a hand-in takes, when Canvas said; otherwise the class's default. */
  fileTypes?: FileType[];
};
export type PlannedItem = {
  kind: "unit" | "skill" | "quiz" | "page" | "note" | "rubric" | "news";
  source_id: string;
  title: string;
  /** The Canvas module (a unit item's source_id) it goes in. */
  unit_source_id: string | null;
  include: boolean;
  target: ItemTarget | null;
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
    /** A Canvas Studio video: becomes a video lesson that needs its video. `quiz`: it had questions; `points`: worth in Canvas. */
    video?: { quiz: boolean; points?: number };
    /** U6 notes: what it is; a link's address; text's words (Short level HTML and plain); a heading's days. */
    note?: NoteKind;
    url?: string;
    text?: string;
    starts_on?: string | null;
    ends_on?: string | null;
    /** U6: the front page's tables, when they can become units. */
    table?: TablePlan;
    rubric?: Rubric;
  };
  notes: Note[];
  skipped: SkippedQuestion[];
  /** U6: its place in its Canvas module, and in the home-page table (when it's in one of the table's units). */
  place?: number | null;
  table_place?: number | null;
  /** U6: published in Canvas (for "Keep what was published in Canvas"). */
  published?: boolean;
  /** Its place in Canvas's gradebook (quizzes and assignments). */
  grade?: PlannedGrade | null;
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

/** Typed, on paper or a file: only for quizzes and tests, because practice checks itself. */
export const youGrade = (q: CourseQuestion) => q.spec?.type === "written" || q.spec?.type === "paper";

/** What to know about these questions, whatever kind they are. */
function questionNotes(questions: CourseQuestion[]): Note[] {
  const notes: Note[] = [];
  const add = (code: string, some: (q: CourseQuestion) => boolean) => {
    const count = questions.filter(some).length;
    if (count) notes.push({ code, count });
  };
  add("you-grade", youGrade);
  add("click-any", (q) => q.spec?.type === "click" && "areas" in q.spec.settings && q.spec.settings.areas.length > 1);
  add("prompt-written", (q) => q.warnings.some((w) => w.startsWith("It had no question in Canvas")));
  add("explanation-left-out", (q) => q.warnings.some((w) => /the explanation was left out$/.test(w)));
  add("feedback-each", (q) => q.feedback !== undefined);
  add("feedback-left-out", (q) => q.warnings.some((w) => /feedback was left out$/.test(w)));
  return notes;
}

/** Text without a question (K6): counted in a note, not listed with the questions. */
const isTextBlock = (s: SkippedQuestion) => s.reason === "text-block";

/**
 * What the teacher should know about the passages these questions bring
 * (K6): a passage comes over with any of its questions, so say when only
 * some did, and when its links or pictures had to change.
 */
export function passageNotes(questions: CourseQuestion[], skipped: SkippedQuestion[]): Note[] {
  const came = new Map<string, { title: string; n: number; notes: string[] }>();
  for (const q of questions) {
    if (!q.passage) continue;
    const p = came.get(q.passage.ref) ?? { title: q.passage.title, n: 0, notes: q.passage.notes };
    p.n += 1;
    came.set(q.passage.ref, p);
  }
  const notes: Note[] = [];
  let links = 0;
  let pictures = 0;
  let sites = 0;
  for (const [ref, p] of came) {
    const left = skipped.filter((s) => s.passageRef === ref).length;
    if (left) notes.push({ code: "passage-partial", text: p.title, count: p.n, total: p.n + left });
    if (p.notes.includes("links")) links += 1;
    if (p.notes.some((n) => n !== "links" && n !== "site")) pictures += 1;
    if (p.notes.includes("site")) sites += 1;
  }
  if (came.size) notes.unshift({ code: "passages-come", count: came.size });
  if (links) notes.push({ code: "passage-links", count: links });
  if (pictures) notes.push({ code: "passage-pictures", count: pictures });
  if (sites) notes.push({ code: "passage-site", count: sites });
  return notes;
}

export function planCourse(course: CourseExport, { today = new Date() }: { today?: Date } = {}): PlannedItem[] {
  const units: PlannedItem[] = [];
  const items: PlannedItem[] = [];
  const unitOf = new Map<string, string>();
  /** Where each thing sits in its (first) module, and whether Canvas shows it. */
  const placeOf = new Map<string, number>();
  const publishedOf = new Map<string, boolean>();
  for (const m of course.modules) {
    units.push({
      kind: "unit", source_id: m.id, title: m.title, unit_source_id: null, include: false, target: null,
      questions: 0, content: {}, skipped: [], published: m.published,
      notes: [...(m.items.length ? [] : [{ code: "empty-module" }]), ...(m.opensOn ? [{ code: "opened-on", text: m.opensOn }] : [])],
    });
    for (const [j, i] of m.items.entries()) {
      if (i.ref && !unitOf.has(i.ref)) {
        unitOf.set(i.ref, m.id);
        placeOf.set(i.ref, j + 1);
        publishedOf.set(i.ref, i.published && m.published);
      }
    }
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
    const skipped = b.skipped.filter((s) => !isTextBlock(s));
    notes.push(...questionNotes(b.questions), ...passageNotes(b.questions, skipped));
    if (skipped.length < b.skipped.length) notes.push({ code: "text-blocks", count: b.skipped.length - skipped.length });
    items.push({
      kind: "skill", source_id: b.id, title: b.title, unit_source_id: bankUnit.get(b.id) ?? null,
      include: b.questions.length > 0, target: null, questions: b.questions.length,
      content: { questions: b.questions, pictures: pictureFiles(b.questions) }, notes, skipped,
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
          // Text and headings inside a quiz aren't questions.
          if (isTextBlock(p.question)) free += 1;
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
      questions += p.count ?? bank.questions.length + bank.skipped.filter((s) => !isTextBlock(s)).length;
    }
    const notes: Note[] = [];
    if (q.parts.length === 0) notes.push({ code: "quiz-empty" });
    else if (usable === 0) notes.push({ code: "nothing-to-bring" });
    if (missing.size) notes.push({ code: "bank-missing", count: missing.size });
    const typedIn = blocks.flatMap((b) => (b.kind === "question" ? [b.question] : []));
    notes.push(...questionNotes(typedIn), ...passageNotes(typedIn, skipped));
    if (free) notes.push({ code: "text-blocks", count: free });
    if (q.hasAccessCode) notes.push({ code: "access-code" });
    if (q.lockdown) notes.push({ code: "lockdown" });
    if (q.hides) notes.push({ code: q.hides === "answers" ? "answers-hidden" : "results-hidden" });
    if (q.sectionDates) notes.push({ code: "section-dates" });
    // Practice can't ask what a teacher grades, so a quiz of only those stays an assessment.
    const checksItself = typedIn.some((x) => !youGrade(x)) || blocks.some((b) => b.kind === "random" && bankById.get(b.bankId)?.questions.some((x) => !youGrade(x)));
    items.push({
      kind: "quiz", source_id: q.id, title: q.title, unit_source_id: unitOf.get(q.id) ?? null,
      include: usable > 0, target: looksLikePractice(q) && (checksItself || usable === 0) ? "practice" : "assessment", questions,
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
      place: placeOf.get(q.id) ?? null,
      published: publishedOf.get(q.id) ?? false,
      grade: q.grade && { ...q.grade, handsIn: null },
    });
  }
  items.push(...planPages(course, items, placeOf));
  items.push(...planModuleNotes(course, units));
  planRubrics(course, items);
  items.push(...planNews(course));

  // A module with nothing that can come over (only headings, say) would be an
  // empty unit, so it starts unticked.
  const filled = new Set(items.filter((i) => i.include && !(i.kind === "note" && i.content.note === "heading")).map((i) => i.unit_source_id));
  for (const u of units) u.include = filled.has(u.source_id);
  const all = [...units, ...items];
  return [...all, ...planFrontTable(course, all, today)];
}

/**
 * Rubrics go in the class's list, ticked. Work that Canvas scored with one
 * names it in its grade (`rubric`), and gets it once both are here
 * (private.apply_import_rubrics).
 */
function planRubrics(course: CourseExport, items: PlannedItem[]) {
  const links = new Map<string, boolean[]>();
  for (const i of items) {
    const link = i.grade?.rubric;
    if (!link) continue;
    const id = course.sameRubric.get(link.id);
    if (!id || !course.rubrics.some((r) => r.id === id && r.rubric)) {
      delete i.grade!.rubric;
      i.notes.push({ code: "rubric-not-in-file" });
      continue;
    }
    i.grade!.rubric = { ...link, id };
    links.set(id, [...(links.get(id) ?? []), Boolean(link.hidePoints)]);
  }
  for (const r of course.rubrics) {
    // Its points were hidden everywhere it was used: levels to talk about, not a score.
    const hidden = links.get(r.id)?.every(Boolean) && r.rubric?.rows.every((row) => row.kind !== "points");
    items.push({
      kind: "rubric", source_id: r.id, title: r.title, unit_source_id: null, include: r.rubric !== null, target: null, questions: 0,
      content: r.rubric ? { rubric: hidden ? { ...r.rubric, scoring: "feedback" } : r.rubric } : {}, notes: r.notes, skipped: [],
    });
  }
}

/** Announcements become class news drafts, unticked: most are about the year that's over. */
function planNews(course: CourseExport): PlannedItem[] {
  const sizeOf = new Map(course.files.map((f) => [f.path, f.bytes]));
  return course.announcements.map((a) => {
    // Its attached file, as a card under its words.
    const attached = a.attached.flatMap((href) => (exportPath(href) ? [exportPath(href)!] : []));
    const html = a.html + fileList(attached);
    const long = a.title.length > TITLE_MOST;
    return {
      kind: "news", source_id: a.id, title: long ? `${a.title.slice(0, TITLE_MOST - 1).trimEnd()}…` : a.title, unit_source_id: null, include: false,
      target: null, questions: 0,
      content: {
        html, text: htmlToText(a.html).text.replace(/\s+/g, " ").trim().slice(0, 200),
        files: filesUsedBy(html).flatMap((path) => (sizeOf.has(path) ? [{ path, bytes: sizeOf.get(path)! }] : [])),
      },
      notes: long ? [{ code: "news-title-cut" }] : [], skipped: [],
    };
  });
}

/** The Canvas address host, to tell links into Canvas from the rest. */
function canvasHostOf(course: CourseExport): string | null {
  try {
    return course.url ? new URL(course.url).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * U6 (docs/units-page-design.md §5): modules' text headers become Headings
 * and their web links Link items, in the module's order. Indents are
 * dropped. Links into Canvas are never kept (the module's unit counts them);
 * Google Docs and the like are flagged, since students must open them
 * without Canvas.
 */
function planModuleNotes(course: CourseExport, units: PlannedItem[]): PlannedItem[] {
  const host = canvasHostOf(course);
  const out: PlannedItem[] = [];
  for (const m of course.modules) {
    let dropped = 0;
    for (const [j, i] of m.items.entries()) {
      const base: Pick<PlannedItem, "unit_source_id" | "target" | "questions" | "skipped" | "place" | "published"> = {
        unit_source_id: m.id, target: null, questions: 0, skipped: [], place: j + 1, published: i.published && m.published,
      };
      if (i.type === "ContextModuleSubHeader") {
        if (!i.title.trim()) continue;
        out.push({ ...base, kind: "note", source_id: i.id, title: i.title.slice(0, 200), include: true, content: { note: "heading" }, notes: [] });
      } else if (i.type === "ExternalUrl") {
        const link = i.url ? readLink(i.url, i.title, host) : null;
        if (link?.kind !== "web") {
          if (link) dropped += 1;
          continue;
        }
        const title = (i.title.trim() || new URL(link.url).hostname).slice(0, 200);
        out.push({
          ...base, kind: "note", source_id: i.id, title, include: true, content: { note: "link", url: link.url },
          notes: needsSharing(link.url) ? [{ code: "needs-sharing" }] : [],
        });
      }
    }
    if (dropped) units.find((u) => u.source_id === m.id)?.notes.push({ code: "canvas-links-dropped", count: dropped });
  }
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The page has something the units leave out: other writing, a table or row that isn't used, or files. */
export const keepsPage = (plan: TablePlan) => plan.other || plan.unused > 0 || plan.notUnderstood > 0 || plan.files > 0;

/** Days to move a course's dates to this school year: whole weeks, so Monday stays Monday. 0 when it's this year's already. */
export function suggestedShift(schoolYear: number | null, today = new Date()): number {
  const now = schoolYearOf(today);
  return schoolYear === null || schoolYear >= now ? 0 : weeksBetween(schoolYear, now);
}

/**
 * U6: the front page's tables (docs/units-page-design.md §5). When rows link
 * to course items, each row can become a dated Heading, with its words as
 * Text, its web links as Links, and the items it links to under it, in
 * units: a bold or full-width row names a unit; without those, a change of
 * Canvas module starts one; every table starts one. Each row also gets a
 * unit of its own, unticked, for "Start a new unit here". Defaults to "Turn
 * it into units"; tables that link to nothing in the course stay on the page.
 */
function planFrontTable(course: CourseExport, items: PlannedItem[], today: Date): PlannedItem[] {
  const front = items.find((i) => i.kind === "page" && i.content.role === "front");
  if (!front?.content.html) return [];
  const read = readFrontTables(front.content.html, canvasHostOf(course));
  if (read.tables.length === 0) return [];

  // Course items by what a link names: pages by address name, assignments and quizzes by id.
  const bySlug = new Map(items.filter((i) => i.kind === "page" && i.content.slug).map((i) => [i.content.slug!.toLowerCase(), i]));
  const byId = new Map(items.filter((i) => i.kind === "page" || i.kind === "quiz").map((i) => [i.source_id, i]));
  // A page's Studio videos go where it goes, just before it.
  const lessons = new Map(items.filter((i) => i.content.role === "video").map((i) => [i.source_id, i]));
  const lessonsOf = (i: PlannedItem) => studioVideosIn(i.content.html ?? i.content.settings?.instructions ?? "").flatMap((v) => lessons.get(studioSource(v.key)) ?? []);
  const target = (kind: string, ref: string) => (kind === "page" ? bySlug.get(ref.toLowerCase()) : byId.get(ref)) ?? null;
  const moduleTitle = new Map(course.modules.map((m) => [m.id, m.title]));

  // The school year the dates are read in: the course's own, else the years the table writes, else this one.
  const written = read.tables.flatMap((t) => t.rows.flatMap((r) => (r.dates ? [r.dates.start] : []))).filter((d) => d.y !== null);
  const fromTable = written.length ? schoolYearOf(new Date(Date.UTC(written[0].y!, written[0].m - 1, written[0].d))) : null;
  const schoolYear = course.schoolYear ?? fromTable ?? schoolYearOf(today);
  const iso = (d: MonthDay | null, after?: string | null) => {
    if (!d) return null;
    let day = onDay(d, schoolYear);
    // "Jan 30 – 3": the end is in the next month.
    if (day && after && day < after) day = onDay(d.m === 12 ? { y: d.y === null ? null : d.y + 1, m: 1, d: d.d } : { ...d, m: d.m + 1 }, schoolYear);
    return day && (!after || day >= after) ? day : null;
  };

  const plan: TablePlan = {
    page: front.source_id, rows: [], homes: {}, other: read.otherWords > 4, unused: 0, notUnderstood: 0, canvasLinks: 0, files: 0, missing: 0, schoolYear,
  };
  const out: PlannedItem[] = [];
  const claimed = new Set<string>();
  let n = 0;
  let unitCount = 0;
  for (const table of read.tables) {
    const linked = table.rows.some((r) => r.links.some((l) => (l.kind === "page" || l.kind === "assignment" || l.kind === "quiz") && target(l.kind, l.ref)));
    if (!linked) {
      plan.unused += 1;
      continue;
    }
    const boundaries = table.rows.some((r) => r.boundary);
    let lastModule: string | null = null;
    let first = true;
    for (const row of table.rows) {
      if (!row.understood) {
        plan.notUnderstood += 1;
        continue;
      }
      const startsOn = iso(row.dates?.start ?? null);
      const endsOn = startsOn ? iso(row.dates?.end ?? null, startsOn) : null;
      const r: TableRowPlan = {
        n, table: row.table, title: row.title, dateText: row.dateText, startsOn, endsOn, boundary: row.boundary,
        starts: false, items: [], links: 0, flagged: 0,
      };
      const place = (slot: number) => n * 100 + slot;
      const base: Pick<PlannedItem, "unit_source_id" | "target" | "questions" | "skipped" | "published"> = {
        target: null, questions: 0, skipped: [], unit_source_id: null, published: front.published ?? false,
      };
      if (!row.boundary) {
        out.push({ ...base, kind: "note", source_id: rowNoteId(plan.page, n, "h"), title: row.title, include: true, notes: [],
          content: { note: "heading", starts_on: startsOn, ends_on: endsOn }, table_place: place(0) });
        if (row.lines.length) {
          const html = row.lines.map((l) => `<p>${l.label ? `<strong>${esc(l.label)}:</strong> ` : ""}${esc(l.text)}</p>`).join("").slice(0, 20_000);
          const text = row.lines.map((l) => (l.label ? `${l.label}: ${l.text}` : l.text)).join("\n").slice(0, 5000);
          // A text item has no title of its own: its first words name it in the review and the report.
          out.push({ ...base, kind: "note", source_id: rowNoteId(plan.page, n, "t"), title: text.replace(/\s+/g, " ").slice(0, 80) || "Text", include: true, notes: [],
            content: { note: "text", html, text }, table_place: place(1) });
        }
      }
      let modules: string | null = null;
      let web = 0;
      for (const l of row.links) {
        if (l.kind === "canvas") plan.canvasLinks += 1;
        else if (l.kind === "file") plan.files += 1;
        else if (l.kind === "web") {
          if (web >= 30) continue;
          const flagged = needsSharing(l.url);
          out.push({ ...base, kind: "note", source_id: rowNoteId(plan.page, n, `l${web}`), title: (l.text || new URL(l.url).hostname).slice(0, 200),
            include: true, notes: flagged ? [{ code: "needs-sharing" }] : [], content: { note: "link", url: l.url }, table_place: place(60 + web) });
          web += 1;
          r.links += 1;
          if (flagged) r.flagged += 1;
        } else {
          const t = target(l.kind, l.ref);
          if (!t) {
            plan.missing += 1;
            continue;
          }
          for (const i of [...lessonsOf(t), t]) {
            const key = itemKey(i.kind, i.source_id);
            if (claimed.has(key) || r.items.length >= 50) continue;
            claimed.add(key);
            r.items.push(key);
            plan.homes[key] = { unit: i.unit_source_id, include: i.include };
            i.table_place = place(2 + r.items.length);
            modules ??= i.unit_source_id;
          }
        }
      }
      // Where a unit starts, and its name.
      let unitTitle = row.boundary ?? row.title ?? row.dateText ?? "Unit";
      if (first || row.boundary) {
        r.starts = true;
        if (!row.boundary) unitTitle = table.before ?? (modules ? moduleTitle.get(modules) : null) ?? `Unit ${unitCount + 1}`;
      } else if (!boundaries && modules && lastModule && modules !== lastModule) {
        r.starts = true;
        unitTitle = moduleTitle.get(modules) ?? unitTitle;
      }
      if (modules) lastModule = modules;
      if (r.starts) unitCount += 1;
      first = false;
      out.push({
        kind: "unit", source_id: tableUnitId(plan.page, n), title: (unitTitle || "Unit").slice(0, 120), unit_source_id: null, include: false, target: null,
        questions: 0, content: {}, notes: [], skipped: [], published: front.published ?? false,
      });
      plan.rows.push(r);
      n += 1;
    }
  }
  const notes: Note[] = [];
  if (plan.unused) notes.push({ code: "table-unused", count: plan.unused });
  if (plan.rows.length === 0) {
    front.notes.push(...notes);
    return [];
  }
  if (plan.notUnderstood) notes.push({ code: "rows-not-understood", count: plan.notUnderstood });
  if (plan.other) notes.push({ code: "table-other-words" });
  if (plan.canvasLinks) notes.push({ code: "table-canvas-links", count: plan.canvasLinks });
  if (plan.missing) notes.push({ code: "links-to-missing", count: plan.missing });
  front.notes.push(...notes);
  front.content.table = plan;

  // "Turn it into units", as the review page would set it; "Both" when the
  // page has more than the units can hold, so nothing on it is lost.
  const all = [...items, ...out];
  const changes = tableChanges(
    all.map((i) => ({ kind: i.kind, sourceId: i.source_id, include: i.include, unitSourceId: i.unit_source_id, note: i.content.note ?? null })),
    plan, keepsPage(plan) ? "both" : "units", startsOf(plan),
  );
  for (const i of all) {
    const c = changes.get(itemKey(i.kind, i.source_id));
    if (c) {
      i.include = c.include;
      i.unit_source_id = c.unitSourceId;
    }
  }
  return out;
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
/** Only typed, linked or recorded: a STEMwise hand-in takes files. */
const notAFile = (submission: string | undefined) => handIn(submission) && !/online_upload/.test(submission ?? "");
/** Handed in on paper, or done in class. */
const onPaper = (submission: string | undefined) => /^(|none|on_paper)$/.test(submission ?? "");

const EXTENSIONS: Record<FileType, RegExp> = { photo: /^(jpe?g|png|hei[cf]|gif|bmp|tiff?|webp)$/, pdf: /^pdf$/, word: /^docx?$/ };

/** The files an upload took in Canvas, as a hand-in's types; `left`: kinds a hand-in can't take. No list in Canvas: any file. Teachers type the list, so it can read "pdf, docx and png." */
export function canvasFileTypes(submission: string | undefined, extensions: string | undefined): { types: FileType[] | null; left: string[] } {
  if (!/online_upload/.test(submission ?? "")) return { types: null, left: [] };
  const list = [...new Set((extensions ?? "").toLowerCase().split(/[\s,;]+/).map((e) => e.replace(/^[.*]+|\.+$/g, "")).filter((e) => e && !/^(and|or)$/.test(e)))];
  if (list.length === 0) return { types: [...FILE_TYPES], left: [] };
  const types = FILE_TYPES.filter((t) => list.some((e) => EXTENSIONS[t].test(e)));
  return { types: types.length ? types : null, left: list.filter((e) => !FILE_TYPES.some((t) => EXTENSIONS[t].test(e))) };
}

/**
 * How a Canvas assignment comes over: one that students hand in, or that has a
 * score, becomes a hand-in, the one kind of item that keeps both (a paper
 * one's score is typed in Grades). Outside tools and things that aren't graded
 * stay resources to read.
 */
function assignmentPlan(d: CourseDoc): { target: ItemTarget; handsIn: PlannedGrade["handsIn"]; fileTypes: FileType[] | null; notes: Note[] } {
  const points = d.grade?.points ?? 0;
  const handsIn = handIn(d.submission) ? "online" : onPaper(d.submission) && points > 0 && d.grade!.counts ? "paper" : null;
  const notes: Note[] = [];
  if (notAFile(d.submission)) notes.push({ code: "hand-in-not-a-file" });
  if (handsIn && d.grade && /^(pass_fail|letter_grade|gpa_scale)$/.test(d.grade.type)) notes.push({ code: "graded-by-points" });
  const { types, left } = canvasFileTypes(d.submission, d.extensions);
  if (left.length) notes.push({ code: "file-types-left", text: left.slice(0, 12).map((e) => `.${e.slice(0, 12)}`).join(", ") });
  return { target: handsIn ? "hand_in" : "resource", handsIn, fileTypes: types, notes };
}

/** An assignment that is a Studio video, not one with a video in its instructions. Scored ones had questions, whatever way they were opened. */
function studioAssignment(d: CourseDoc): { quiz: boolean; points?: number } | null {
  const video = d.tool ? studioVideo(d.tool) : null;
  if (!video) return null;
  const points = d.grade?.counts ? (d.grade.points ?? 0) : 0;
  return { quiz: video.quiz || points > 0, ...(points > 0 ? { points } : {}) };
}

/** What a video lesson still needs once it's here. */
const videoNotes = (video: { quiz: boolean; points?: number }): Note[] => [
  { code: "video-file-needed" },
  ...(video.quiz ? [{ code: "video-questions-needed", ...(video.points ? { count: video.points } : {}) }] : []),
];

const siteOf = (address: string): string => {
  try {
    return new URL(address).hostname.replace(/^www\./, "").slice(0, 100);
  } catch {
    return "";
  }
};

/** The course's grade setup, as the review page first shows it; null when the export has none. */
export const planGrades = (course: CourseExport, items: PlannedItem[]): GradeSetup | null =>
  planGradeSetup(course.grades, items.filter((i) => i.include && i.grade?.counts && i.target !== "resource").map((i) => i.grade!.group));

/**
 * R5 (docs/resources-design.md §6): pages in a module become resources in its
 * unit, ticked; pages in no module start unticked; the front page becomes a
 * pinned resource (unticked when it's only links to modules); assignments
 * become resources with their instructions; the syllabus fills the Syllabus
 * tab. Files nothing uses come in a "Files" resource in their module's unit,
 * or a pinned "Class files" one.
 */
function planPages(course: CourseExport, others: PlannedItem[], placeOf: Map<string, number>): PlannedItem[] {
  const sizeOf = new Map(course.files.map((f) => [f.path, f.bytes]));
  const withSize = (paths: string[]): PageFile[] => paths.map((path) => ({ path, bytes: sizeOf.get(path) ?? 0 }));
  const used = new Set(others.flatMap((i) => i.content.pictures ?? []).map((p) => (p.startsWith("web_resources/") ? p : `web_resources/${p}`)));
  const pages: PlannedItem[] = [];
  // Canvas shows a published assignment on its own list, in a module or not.
  const worth = new Map(course.grades.groups.map((g) => [g.id, course.grades.weighted ? g.weight : 1]));
  const graded = (d: CourseDoc) => d.role === "assignment" && d.published && Boolean(d.grade?.counts && (d.grade.points ?? 0) > 0 && worth.get(d.grade.group ?? ""));
  /** A page with nothing on it: no words, pictures, videos or files. */
  const isBlank = (d: CourseDoc) =>
    (d.role === "page" || d.role === "front") && !/<(img|iframe|video|audio|object|embed)\b/i.test(d.html) && d.html.replace(/<[^>]*>|&nbsp;|&#160;|\u00a0|\s/g, "") === "";
  const include = (d: CourseDoc) =>
    !isBlank(d) && (d.role === "syllabus" || (d.role === "front" ? !onlyModuleLinks(d.html) : d.moduleId !== null || graded(d)));
  // Studio videos in an item's text: a video lesson each, just before it. The same video in two places is one lesson.
  const lessons = new Map<string, PlannedItem>();
  const lessonsIn = (html: string, item: Pick<PlannedItem, "title" | "unit_source_id" | "include" | "place" | "published">) => {
    const here = studioVideosIn(html);
    for (const [at, v] of here.entries()) {
      const { title, ...where } = item;
      const already = lessons.get(v.key);
      if (already) {
        // Its first place may stay behind while this one comes.
        if (where.include && !already.include) Object.assign(already, where);
        continue;
      }
      const lesson: PlannedItem = {
        ...where, kind: "page", source_id: studioSource(v.key), title: studioTitle(v, title, at, here.length), target: "video", questions: 0,
        content: { role: "video", video: { quiz: v.quiz } }, notes: videoNotes({ quiz: v.quiz }), skipped: [],
      };
      lessons.set(v.key, lesson);
      pages.push(lesson);
    }
    return here.length;
  };
  for (const q of others) {
    const count = q.kind === "quiz" ? lessonsIn(q.content.settings?.instructions ?? "", q) : 0;
    // A quiz's instructions can't hold the link, so say where its video went.
    if (count) q.notes.push({ code: "video-beside", count });
  }
  for (const d of course.docs) {
    const unit = d.role === "front" || d.role === "syllabus" ? null : d.moduleId;
    lessonsIn(d.html, { title: d.title, unit_source_id: unit, include: include(d), place: placeOf.get(d.id) ?? null, published: d.published });
    const paths = filesUsedBy(d.html);
    for (const p of paths) used.add(p);
    const notes: Note[] = [];
    const video = d.role === "assignment" ? studioAssignment(d) : null;
    const assignment = video ? { target: "video" as const, handsIn: null, fileTypes: null, notes: videoNotes(video) } : d.role === "assignment" ? assignmentPlan(d) : null;
    if (assignment) notes.push(...assignment.notes);
    if (d.tool && !video) notes.push({ code: "outside-tool", text: siteOf(d.tool) });
    if (d.sectionDates) notes.push({ code: "section-dates" });
    if (d.postsByHand && assignment?.target === "hand_in") notes.push({ code: "posted-by-hand" });
    if (isBlank(d)) notes.push({ code: "blank-page" });
    if (d.role === "front" && onlyModuleLinks(d.html)) notes.push({ code: "front-only-links" });
    pages.push({
      kind: "page", source_id: d.id, title: d.title, unit_source_id: unit,
      include: include(d), target: assignment?.target ?? null, questions: 0,
      content: { role: d.role, html: d.html, files: withSize(paths.filter((p) => sizeOf.has(p))), ...(d.slug ? { slug: d.slug } : {}), ...(video ? { video } : {}) },
      notes, skipped: [], place: placeOf.get(d.id) ?? null, published: d.published,
      ...(assignment && d.grade ? { grade: { ...d.grade, handsIn: assignment.handsIn, ...(assignment.fileTypes ? { fileTypes: assignment.fileTypes } : {}) } } : {}),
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
