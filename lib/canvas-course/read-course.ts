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

import { COURSE_LIMITS, CourseImportError } from "./limits";
import { readPassage, type CoursePassage } from "./passage";
import { isSkipped, metadata, readQuestion, type CourseQuestion, type SkippedQuestion } from "./question";
import { below, child, childrenNamed, parseXml, textOf, type XmlNode } from "./xml";

export type CourseModule = { id: string; title: string; items: { type: string; ref: string | null; title: string }[] };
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
};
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
};

type Stimuli = Map<string, CoursePassage | null>;

const clip = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n).trim();
const yes = (s: string) => s === "true";
const positive = (s: string | undefined) => {
  const n = Number(s);
  return s && Number.isFinite(n) && n > 0 ? n : null;
};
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
      items: childrenNamed(child(m, "items"), "item")
        .map((item, j) => ({ item, position: Number(textOf(item, "position")) || j + 1 }))
        .sort((a, b) => a.position - b.position)
        .map(({ item }) => ({ type: textOf(item, "content_type"), ref: textOf(item, "identifierref") || null, title: clip(textOf(item, "title"), 200) })),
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
  for (const name of files.keys()) {
    if (/^[^/]+\.xml$/.test(name) && name !== "imsmanifest.xml") {
      const root = open(name)!;
      if (root.name === "topicMeta" && textOf(root, "type") === "announcement") {
        counts.announcements += 1;
        counts.discussions = Math.max(0, counts.discussions - 1);
      }
    }
  }
  pages.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }));

  const assignments: CourseExport["assignments"] = [];
  for (const name of files.keys()) {
    if (!/^[^/]+\/assignment_settings\.xml$/.test(name)) continue;
    const a = open(name)!;
    assignments.push({ title: clip(textOf(a, "title"), 200) || "Assignment", kind: textOf(a, "submission_types") });
  }
  assignments.sort((a, b) => a.title.localeCompare(b.title, "en", { numeric: true }));

  return {
    id: clip(canvasId || settings.attrs.identifier || "", 100),
    title: clip(textOf(settings, "title") || textOf(context, "course_name"), 200) || "Canvas course",
    url, modules, banks, quizzes, pages, assignments, counts, hasSyllabus,
  };
}
