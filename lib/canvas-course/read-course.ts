// The files of a Canvas course export → what's in the course. Pure: no
// database and no STEMwise rules (those are in plan.ts).
//
// Canvas's own layout:
//   imsmanifest.xml                       every page, file and link
//   course_settings/module_meta.xml       modules and what's in them, in order
//   <quiz>/assessment_meta.xml            a quiz's name and settings
//   non_cc_assessments/<quiz>.xml.qti     its questions and "pick N from a bank" groups
//   non_cc_assessments/<bank>.xml.qti     a question bank (classic or New Quizzes)
//   <assignment>/assignment_settings.xml  an assignment
//   course_settings/rubrics.xml           its rubrics
//   <topic>.xml, <topic's settings>.xml   an announcement or a discussion

import { readCanvasGrades, readItemGrade, type CanvasGrades, type ItemGrade } from "./grade-setup";
import { COURSE_LIMITS, CourseImportError } from "./limits";
import { readPassage, type CoursePassage } from "./passage";
import { isSkipped, metadata, readQuestion, type CourseQuestion, type SkippedQuestion } from "./question";
import { readCanvasRubrics, type CourseRubric } from "./rubrics";
import { below, child, childrenNamed, parseXml, textOf, type XmlNode } from "./xml";
import { SIZES_FILE } from "./zip-directory";

/**
 * A module item. U6: text headers (ContextModuleSubHeader) and web links
 * (ExternalUrl, with their `url`) come over too; `published` is Canvas's
 * cloud icon. Indents are read and dropped.
 */
export type ModuleItem = { id: string; type: string; ref: string | null; title: string; url: string | null; published: boolean };
export type CourseModule = {
  id: string;
  title: string;
  published: boolean;
  /** The day Canvas opened it ("2026-09-04"); null: open from the start. */
  opensOn?: string | null;
  items: ModuleItem[];
};
export type CourseBank = { id: string; title: string; questions: CourseQuestion[]; skipped: SkippedQuestion[] };
export type QuizPart =
  | { kind: "question"; question: CourseQuestion | SkippedQuestion }
  /** `count` null: every question in the bank. */
  | { kind: "bank"; bankId: string; count: number | null; points: number | null }
  /** A group whose questions are inside the quiz. */
  | { kind: "group"; bank: CourseBank; count: number | null; points: number | null };
export type CourseQuiz = {
  id: string;
  title: string;
  descriptionHtml: string;
  /** null: unlimited. */
  attempts: number | null;
  minutes: number | null;
  hasAccessCode: boolean;
  shuffleQuestions: boolean | null;
  shuffleChoices: boolean | null;
  oneAtATime: boolean;
  allowBack: boolean;
  calculator: "off" | "basic" | "scientific" | null;
  scoreToKeep: "highest" | "latest" | "average";
  parts: QuizPart[];
  /** What students couldn't see afterward: the right answers, or anything. */
  hides: "answers" | "results" | null;
  /** It opened only in LockDown Browser. */
  lockdown: boolean;
  /** Due dates set for each section, which the export leaves out. */
  sectionDates: boolean;
  /** Its place in Canvas's gradebook; null: a practice quiz or survey, which has none. */
  grade: ItemGrade | null;
};
/**
 * A page of text from the course (R5): a page, the front page, an
 * assignment's instructions, or the syllabus. Its HTML is as Canvas wrote it
 * (page-html.ts converts it).
 */
export type CourseDoc = {
  /** Canvas's id for it (the manifest's identifier); "syllabus" for the syllabus. */
  id: string;
  role: "page" | "front" | "assignment" | "syllabus";
  title: string;
  html: string;
  /** The module it's in (the first, if several); null: none. */
  moduleId: string | null;
  /** Assignments: how students hand it in, as Canvas says ("online_upload,online_text_entry"). */
  submission?: string;
  /** Assignments that opened an outside tool: its address. */
  tool?: string;
  /** The file endings an upload took ("doc,docx,pdf"); empty: any file. */
  extensions?: string;
  /** Assignments: group, points and due date. */
  grade?: ItemGrade | null;
  /** Assignments: due dates set for each section, which the export leaves out. */
  sectionDates?: boolean;
  /** Assignments: grades stayed hidden until the teacher posted them. */
  postsByHand?: boolean;
  /** A page's address name in Canvas (links between pages use it). */
  slug?: string;
  /** Published in Canvas (U6): its module item's state, else its own. */
  published: boolean;
};
/** An announcement. The file doesn't say when it was posted. */
export type CourseAnnouncement = { id: string; title: string; html: string; /** Its attached file, as an address in the export. */ attached: string[] };
/** A file in the export (web_resources). */
export type CourseFile = { id: string; path: string; name: string; bytes: number; moduleId: string | null };

export type CourseExport = {
  id: string;
  title: string;
  /** The course's address in Canvas, when the file says. */
  url: string | null;
  modules: CourseModule[];
  banks: CourseBank[];
  quizzes: CourseQuiz[];
  pages: { title: string; slug: string; moduleTitle: string | null }[];
  assignments: { title: string; kind: string }[];
  counts: { files: number; links: number; tools: number; discussions: number; announcements: number; headings: number; rubrics: number; outcomes: number; assignmentGroups: number };
  hasSyllabus: boolean;
  /** The school year the course's own dates fall in (by the year it starts), or null when it has none (U6). */
  schoolYear: number | null;
  /** Pages, assignments and the syllabus, in module order, then the rest by title (R5). */
  docs: CourseDoc[];
  /** Every file in the export, by path (R5). */
  files: CourseFile[];
  /** Assignment groups, their weights, and the late policy. */
  grades: CanvasGrades;
  /** Each rubric once, and where each copy's id leads. */
  rubrics: CourseRubric[];
  sameRubric: Map<string, string>;
  /** Newest first, as far as the file says. */
  announcements: CourseAnnouncement[];
};

/** The longest page kept, as Canvas wrote it. */
export const DOC_MAX = 500_000;
const bodyOf = (html: string) => (/<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? html).trim();
const titleOf = (html: string) =>
  decodeText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "")
    .replace(/\s+/g, " ")
    .trim();
const metaOf = (html: string, name: string) => new RegExp(`<meta[^>]*name="${name}"[^>]*content="([^"]*)"`, "i").exec(html)?.[1] ?? null;
function decodeText(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
const utf8 = new TextDecoder();
type Stimuli = Map<string, CoursePassage | null>;

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n).trim();
const yes = (s: string) => s === "true";
const positive = (s: string | undefined) => {
  const n = Number(s);
  return s && Number.isFinite(n) && n > 0 ? n : null;
};
/** Given to some sections or students, with no due date in the file: Canvas leaves those out of an export. */
const datesLeftOut = (node: XmlNode | undefined, dueAt: string | null | undefined) => yes(textOf(node, "only_visible_to_overrides")) && !dueAt;
/**
 * What a quiz hid from students afterward. New Quizzes says it in its own
 * fields (and always writes show_correct_answers as false); an old quiz has
 * no calculator_type.
 */
function hiddenAfter(meta: XmlNode): CourseQuiz["hides"] {
  if (child(meta, "calculator_type")) {
    if (!yes(textOf(meta, "result_view_restricted"))) return null;
    if (!yes(textOf(meta, "display_item_response"))) return "results";
    return yes(textOf(meta, "display_item_correct_answer")) ? null : "answers";
  }
  if (textOf(meta, "hide_results") === "always") return "results";
  return child(meta, "show_correct_answers") && !yes(textOf(meta, "show_correct_answers")) ? "answers" : null;
}
const whole = (s: string | undefined) => {
  const n = positive(s);
  return n === null ? null : Math.floor(n);
};

export function readCourse(files: Map<string, Uint8Array>): CourseExport {
  const open = (name: string) => {
    const bytes = files.get(name);
    return bytes ? parseXml(bytes) : undefined;
  };
  const manifest = open("imsmanifest.xml");
  if (!manifest) throw new CourseImportError("That file isn't a Canvas course export.");
  const settings = open("course_settings/course_settings.xml");
  if (!settings) {
    throw new CourseImportError(
      "That file isn't a whole Canvas course. If it's one quiz's export, use “Import questions from one quiz” instead.",
    );
  }
  const context = open("course_settings/context.xml");
  const domain = textOf(context, "canvas_domain").toLowerCase();
  const canvasId = textOf(context, "course_id");
  const url =
    /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) && /^\d{1,25}$/.test(canvasId) ? `https://${domain}/courses/${canvasId}` : null;

  // ---- Banks and quizzes ------------------------------------------------
  let questionCount = 0;
  /**
   * The New Quizzes stimuli (K6) among a bank's or a quiz's items: those other
   * items name as their parent. Each is read once, as a passage (null when it
   * has nothing to show); every other item is a question.
   */
  const stimuliOf = (items: XmlNode[]): Stimuli => {
    const parents = new Set<string>();
    for (const item of items) {
      const ref = metadata(item).get("parent_stimulus_item_ident")?.trim();
      if (ref) parents.add(ref.slice(0, 100));
    }
    const passages = new Map<string, CoursePassage | null>();
    for (const item of items) {
      const ident = (item.attrs.ident ?? "").slice(0, 100);
      if (ident && parents.has(ident) && !passages.has(ident)) passages.set(ident, readPassage(item));
    }
    return passages;
  };
  const isStimulus = (item: XmlNode, stimuli: Stimuli) => stimuli.has((item.attrs.ident ?? "").slice(0, 100));
  const read = (item: XmlNode, stimuli: Stimuli): CourseQuestion | SkippedQuestion => {
    questionCount += 1;
    if (questionCount > COURSE_LIMITS.questions) {
      throw new CourseImportError(`That course has more than ${COURSE_LIMITS.questions.toLocaleString("en-US")} questions, which is too many to import at once.`);
    }
    const q = readQuestion(item);
    if (!q.passageRef || isSkipped(q)) return q;
    // A question about a passage comes with it, or not at all.
    const p = stimuli.get(q.passageRef);
    if (!p) return { sourceId: q.sourceId, type: metadata(item).get("question_type") || "unknown", reason: "passage", preview: q.prompt.replace(/\s+/g, " ").slice(0, 140), passageRef: q.passageRef };
    return { ...q, passage: { ref: p.sourceId, title: p.title, html: p.html, text: p.text, notes: p.notes } };
  };
  const bankFrom = (id: string, title: string, items: XmlNode[], scope?: Stimuli): CourseBank => {
    const bank: CourseBank = { id, title, questions: [], skipped: [] };
    const stimuli = scope ?? stimuliOf(items);
    const seen = new Set<string>();
    for (const item of items) {
      if (isStimulus(item, stimuli)) continue;
      const q = read(item, stimuli);
      if (q.sourceId && seen.has(q.sourceId)) continue;
      seen.add(q.sourceId);
      if (isSkipped(q)) bank.skipped.push(q);
      else bank.questions.push(q);
    }
    return bank;
  };

  const banks: CourseBank[] = [];
  const papers = new Map<string, XmlNode>();
  for (const name of files.keys()) {
    const other = /^non_cc_assessments\/([^/]+?)\.xml(\.qti)?$/i.exec(name);
    const own = /^([^/]+)\/assessment_qti\.xml$/i.exec(name);
    if (!other && !own) continue;
    const root = open(name)!;
    const bank = child(root, "objectbank");
    const paper = child(root, "assessment");
    if (bank) {
      const id = clip(bank.attrs.ident || other?.[1] || name, 100);
      banks.push(bankFrom(id, clip(metadata(bank).get("bank_title") ?? bank.attrs.title ?? "", 200) || "Question bank", below(bank, "item")));
      if (banks.length > COURSE_LIMITS.banks) throw new CourseImportError("That course has too many question banks to import at once.");
    } else if (paper) {
      // Canvas's own copy has everything; the standard copy is often empty.
      const id = (other ?? own)![1];
      if (other || !papers.has(id)) papers.set(id, paper);
    }
  }
  banks.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }) || a.id.localeCompare(b.id));

  const quizzes: CourseQuiz[] = [];
  for (const name of files.keys()) {
    const id = /^([^/]+)\/assessment_meta\.xml$/i.exec(name)?.[1];
    if (!id) continue;
    const meta = open(name)!;
    const title = clip(textOf(meta, "title"), 200) || "Quiz";
    const parts: QuizPart[] = [];
    const paper = papers.get(id) ?? papers.get(meta.attrs.identifier ?? "");
    const stimuli = stimuliOf(below(paper, "item"));
    const walk = (node: XmlNode) => {
      for (const part of node.children) {
        if (part.name === "item") {
          if (!isStimulus(part, stimuli)) parts.push({ kind: "question", question: read(part, stimuli) });
        }
        else if (part.name === "section") {
          const pick = child(child(part, "selection_ordering"), "selection");
          const bankId = textOf(pick, "sourcebank_ref");
          const count = whole(textOf(pick, "selection_number"));
          const points = positive(textOf(child(pick, "selection_extension"), "points_per_item"));
          if (bankId) parts.push({ kind: "bank", bankId: clip(bankId, 100), count, points });
          else if (pick) {
            const label = clip(part.attrs.title ?? "", 90);
            parts.push({
              kind: "group",
              bank: bankFrom(clip(part.attrs.ident || `${id}-${parts.length}`, 100), clip(label ? `${title}: ${label}` : title, 200), below(part, "item"), stimuli),
              count,
              points,
            });
          } else walk(part);
        }
      }
    };
    if (paper) walk(paper);
    const attempts = Number(textOf(meta, "allowed_attempts") || "1");
    const calculator = textOf(meta, "calculator_type");
    const keep = textOf(meta, "scoring_policy");
    const flag = (key: string) => (child(meta, key) && textOf(meta, key) ? yes(textOf(meta, key)) : null);
    // A quiz's own <assignment> has its group; the quiz itself always has its points and due date.
    const inGradebook = readItemGrade(child(meta, "assignment"));
    const own = readItemGrade(meta);
    quizzes.push({
      id: clip(id, 100),
      title,
      descriptionHtml: textOf(meta, "description"),
      attempts: attempts < 0 ? null : Math.max(1, Math.floor(attempts) || 1),
      minutes: whole(textOf(meta, "time_limit")),
      hasAccessCode: textOf(meta, "access_code") !== "",
      shuffleQuestions: flag("shuffle_questions"),
      shuffleChoices: flag("shuffle_answers"),
      oneAtATime: yes(textOf(meta, "one_question_at_a_time")),
      allowBack: !yes(textOf(meta, "cant_go_back")),
      calculator: calculator === "none" ? "off" : calculator === "basic" || calculator === "scientific" ? calculator : null,
      scoreToKeep: keep === "keep_latest" ? "latest" : keep === "keep_average" ? "average" : "highest",
      parts,
      hides: hiddenAfter(meta),
      lockdown: yes(textOf(meta, "require_lockdown_browser")),
      sectionDates: datesLeftOut(meta, inGradebook?.dueAt ?? own?.dueAt) || datesLeftOut(child(meta, "assignment"), inGradebook?.dueAt ?? own?.dueAt),
      grade: inGradebook && { ...inGradebook, points: inGradebook.points ?? own!.points, dueAt: inGradebook.dueAt ?? own!.dueAt },
    });
    if (quizzes.length > COURSE_LIMITS.quizzes) throw new CourseImportError("That course has too many quizzes to import at once.");
  }

  // ---- Modules ----------------------------------------------------------
  const modules: CourseModule[] = childrenNamed(open("course_settings/module_meta.xml"), "module")
    .map((m, i) => ({ m, i, position: Number(textOf(m, "position")) || i + 1 }))
    .sort((a, b) => a.position - b.position || a.i - b.i)
    .map(({ m, i }) => ({
      id: clip(m.attrs.identifier || `module-${i + 1}`, 100),
      title: clip(textOf(m, "title"), 120) || `Unit ${i + 1}`,
      published: textOf(m, "workflow_state") !== "unpublished",
      opensOn: /^\d{4}-\d{2}-\d{2}/.exec(textOf(m, "unlock_at").trim())?.[0] ?? null,
      items: childrenNamed(child(m, "items"), "item")
        .map((item, j) => ({ item, j, position: Number(textOf(item, "position")) || j + 1 }))
        .sort((a, b) => a.position - b.position || a.j - b.j)
        .map(({ item, j }) => ({
          id: clip(item.attrs.identifier || `${m.attrs.identifier || `module-${i + 1}`}-${j + 1}`, 100),
          type: textOf(item, "content_type"),
          ref: textOf(item, "identifierref") || null,
          title: clip(textOf(item, "title"), 200),
          url: textOf(item, "url").trim().slice(0, 2000) || null,
          published: textOf(item, "workflow_state") !== "unpublished",
        })),
    }));
  if (modules.length > COURSE_LIMITS.modules) throw new CourseImportError("That course has too many modules to import at once.");
  const inModule = new Map<string, { title: string; moduleTitle: string }>();
  for (const m of modules) for (const i of m.items) if (i.ref && !inModule.has(i.ref)) inModule.set(i.ref, { title: i.title, moduleTitle: m.title });

  // In the order a teacher sees them: by module, then by name.
  const order = new Map<string, number>();
  for (const m of modules) for (const i of m.items) if (i.ref && !order.has(i.ref)) order.set(i.ref, order.size);
  quizzes.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) || a.title.localeCompare(b.title, "en", { numeric: true }));

  // ---- Everything else, for the report ------------------------------------
  const pages: CourseExport["pages"] = [];
  const counts: CourseExport["counts"] = {
    files: 0, links: 0, tools: 0, discussions: 0, announcements: 0,
    headings: modules.reduce((n, m) => n + m.items.filter((i) => i.type === "ContextModuleSubHeader").length, 0),
    rubrics: childrenNamed(open("course_settings/rubrics.xml"), "rubric").length,
    outcomes: below(open("course_settings/learning_outcomes.xml"), "learningOutcome").length,
    assignmentGroups: childrenNamed(open("course_settings/assignment_groups.xml"), "assignmentGroup").length,
  };
  let hasSyllabus = false;
  for (const r of childrenNamed(child(manifest, "resources"), "resource")) {
    const href = r.attrs.href || child(r, "file")?.attrs.href || "";
    const id = r.attrs.identifier ?? "";
    const page = /^wiki_content\/([^/]+)\.html?$/i.exec(href);
    if (page) {
      const known = inModule.get(id);
      const slug = page[1].slice(0, 200);
      const spoken = clip(slug.replace(/-/g, " "), 200);
      pages.push({ title: known?.title || spoken.charAt(0).toUpperCase() + spoken.slice(1), slug, moduleTitle: known?.moduleTitle ?? null });
    } else if (href.startsWith("web_resources/")) counts.files += 1;
    else if (/^imswl_/.test(r.attrs.type ?? "")) counts.links += 1;
    else if (/^imsbasiclti_/.test(r.attrs.type ?? "")) counts.tools += 1;
    else if (/^imsdt_/.test(r.attrs.type ?? "")) counts.discussions += 1;
    if (r.attrs.intendeduse === "syllabus") hasSyllabus = true;
  }
  // An announcement is two files: its settings (topicMeta), and its words, named after topic_id.
  const metas = new Map<string, XmlNode>();
  for (const name of files.keys()) {
    if (/^[^/]+\.xml$/.test(name) && name !== "imsmanifest.xml") {
      const root = open(name)!;
      if (root.name === "topicMeta" && textOf(root, "type") === "announcement") {
        counts.announcements += 1;
        counts.discussions = Math.max(0, counts.discussions - 1);
        metas.set(textOf(root, "topic_id") || (root.attrs.identifier ?? name), root);
      }
    }
  }
  // The manifest lists them oldest first.
  const listed = childrenNamed(child(manifest, "resources"), "resource").map((r) => r.attrs.identifier ?? "");
  const announcements = [...metas]
    .map(([id, settings]) => ({ id, settings, at: listed.indexOf(id) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, COURSE_LIMITS.announcements)
    .map(({ id, settings: meta }): CourseAnnouncement => {
      const topic = open(`${id}.xml`);
      return {
        id: clip(id, 100),
        title: textOf(meta, "title").replace(/\s+/g, " ").trim() || textOf(topic, "title").replace(/\s+/g, " ").trim() || "Announcement",
        html: textOf(topic, "text").slice(0, DOC_MAX),
        attached: childrenNamed(child(topic, "attachments"), "attachment").flatMap((x) => (x.attrs.href ? [x.attrs.href.slice(0, 1000)] : [])),
      };
    });
  pages.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }));

  // ---- Pages, assignments, the syllabus and files (R5) --------------------
  const moduleOf = new Map<string, string>();
  for (const m of modules) for (const i of m.items) if (i.ref && !moduleOf.has(i.ref)) moduleOf.set(i.ref, m.id);
  // Published in Canvas: the module item's cloud, where it has one.
  const shown = new Map<string, boolean>();
  for (const m of modules) for (const i of m.items) if (i.ref && !shown.has(i.ref)) shown.set(i.ref, i.published && m.published);
  const text = (name: string) => {
    const bytes = files.get(name);
    return bytes ? utf8.decode(bytes) : null;
  };
  const docs: CourseDoc[] = [];
  const fileList: CourseFile[] = [];
  // The export's own files and their sizes (zip-directory.ts SIZES_FILE): they aren't uploaded.
  const sizes = new Map<string, number>();
  try {
    const listed = JSON.parse(text(SIZES_FILE) ?? "{}") as unknown;
    if (listed && typeof listed === "object") {
      for (const [name, n] of Object.entries(listed)) if (typeof n === "number" && Number.isFinite(n) && n >= 0) sizes.set(name, n);
    }
  } catch {
    // No sizes: the pages' files count as missing.
  }
  const hrefOf = new Map<string, string>();
  for (const r of childrenNamed(child(manifest, "resources"), "resource")) {
    const href = r.attrs.href || child(r, "file")?.attrs.href || "";
    const id = clip(r.attrs.identifier ?? "", 100);
    if (!id) continue;
    hrefOf.set(id, href);
    if (/^wiki_content\/[^/]+\.html?$/i.test(href)) {
      const raw = text(href);
      if (raw === null) continue;
      const known = inModule.get(id);
      const slug = href.replace(/^wiki_content\//i, "").replace(/\.html?$/i, "");
      const spoken = clip(slug.replace(/-/g, " "), 200);
      docs.push({
        id,
        role: metaOf(raw, "front_page") === "true" ? "front" : "page",
        title: clip(known?.title || titleOf(raw) || spoken.charAt(0).toUpperCase() + spoken.slice(1), 200) || "Page",
        html: bodyOf(raw).slice(0, DOC_MAX),
        moduleId: moduleOf.get(id) ?? null,
        slug: slug.slice(0, 200),
        published: shown.get(id) ?? (metaOf(raw, "workflow_state") ?? "active") !== "unpublished",
      });
    } else if (href.startsWith("web_resources/")) {
      let path = href;
      try {
        path = decodeURIComponent(href);
      } catch {
        // Keep it as written.
      }
      const name = path.split("/").pop() || "file";
      const known = sizes.has(path) ? path : sizes.has(href) ? href : null;
      // Not in the export: pages that use it say so.
      if (!known) continue;
      fileList.push({ id, path: known, name: clip(name, 200), bytes: sizes.get(known)!, moduleId: moduleOf.get(id) ?? null });
    }
  }
  for (const name of files.keys()) {
    const folder = /^([^/]+)\/assignment_settings\.xml$/.exec(name)?.[1];
    if (!folder) continue;
    const a = open(name)!;
    const kind = textOf(a, "submission_types");
    // Quizzes and discussions come over (or are listed) as themselves.
    if (/online_quiz|discussion_topic/.test(kind)) continue;
    const id = clip(a.attrs.identifier || folder, 100);
    const href = hrefOf.get(id) ?? [...files.keys()].find((f) => f.startsWith(`${folder}/`) && /\.html?$/i.test(f)) ?? "";
    const raw = text(href) ?? "";
    docs.push({
      id,
      role: "assignment",
      title: clip(textOf(a, "title"), 200) || "Assignment",
      html: bodyOf(raw).slice(0, DOC_MAX),
      moduleId: moduleOf.get(id) ?? null,
      submission: clip(kind, 200),
      ...(/external_tool/.test(kind) ? { tool: clip(textOf(a, "external_tool_url"), 2000) } : {}),
      extensions: clip(textOf(a, "allowed_extensions"), 500),
      grade: readItemGrade(a),
      sectionDates: datesLeftOut(a, readItemGrade(a)?.dueAt),
      postsByHand: yes(textOf(child(a, "post_policy"), "post_manually")),
      published: shown.get(id) ?? textOf(a, "workflow_state") === "published",
    });
  }
  const syllabusHtml = text("course_settings/syllabus.html");
  if (syllabusHtml !== null && bodyOf(syllabusHtml).replace(/<[^>]+>|&nbsp;|\s/g, "") !== "") {
    docs.push({ id: "syllabus", role: "syllabus", title: "Syllabus", html: bodyOf(syllabusHtml).slice(0, DOC_MAX), moduleId: null, published: false });
  }
  const docOrder = (d: CourseDoc) => order.get(d.id) ?? Infinity;
  docs.sort((a, b) => docOrder(a) - docOrder(b) || a.title.localeCompare(b.title, "en", { numeric: true }));
  fileList.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));

  const assignments: CourseExport["assignments"] = [];
  for (const name of files.keys()) {
    if (!/^[^/]+\/assignment_settings\.xml$/.test(name)) continue;
    const a = open(name)!;
    assignments.push({ title: clip(textOf(a, "title"), 200) || "Assignment", kind: textOf(a, "submission_types") });
  }
  assignments.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }));

  // The school year the course ran in, from its own dates (U6): start, due and unlock dates.
  const years = new Map<number, number>();
  const note = (iso: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
    if (!m) return;
    const y = Number(m[2]) >= 8 ? Number(m[1]) : Number(m[1]) - 1;
    years.set(y, (years.get(y) ?? 0) + 1);
  };
  note(textOf(settings, "start_at"));
  for (const m of childrenNamed(open("course_settings/module_meta.xml"), "module")) note(textOf(m, "unlock_at"));
  for (const name of files.keys()) {
    if (!/^[^/]+\/(assignment_settings|assessment_meta)\.xml$/.test(name)) continue;
    const a = open(name)!;
    for (const key of ["due_at", "unlock_at", "lock_at"]) note(textOf(a, key));
  }
  const schoolYear = [...years].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? null;

  const { rubrics, same: sameRubric } = readCanvasRubrics(open("course_settings/rubrics.xml"));

  return {
    id: clip(canvasId || settings.attrs.identifier || "", 100),
    title: clip(textOf(settings, "title") || textOf(context, "course_name"), 200) || "Canvas course",
    url, modules, banks, quizzes, pages, assignments, counts, hasSyllabus, schoolYear, docs, files: fileList, rubrics, sameRubric, announcements,
    grades: readCanvasGrades(open("course_settings/assignment_groups.xml"), open("course_settings/late_policy.xml"), settings),
  };
}
