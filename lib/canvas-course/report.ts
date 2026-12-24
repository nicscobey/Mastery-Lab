// Plain words for what an import will do and what it did. Pure, so the review
// page and the report say the same things.

import type { ItemTarget, Note, PageFile, PageRole, PlannedGrade } from "./plan";
import { MAX_LEVELS, MAX_ROWS } from "@/lib/rubric";
import { MAX_CHOICES, MIN_CHOICES } from "@/lib/choice-letters";
import type { Rubric } from "@/lib/rubric";
import type { SkipReason } from "./question";
import type { TablePlan } from "./table-choice";

export type ImportStatus = "uploading" | "reading" | "review" | "importing" | "done" | "failed" | "canceled";
export type ImportItem = {
  id: string;
  kind: "unit" | "skill" | "quiz" | "page" | "note" | "rubric" | "news";
  sourceId: string;
  title: string;
  canvasTitle: string;
  unitSourceId: string | null;
  include: boolean;
  target: ItemTarget | null;
  mergeInto: string | null;
  existingId: string | null;
  questions: number;
  notes: Note[];
  skipped: { type: string; reason: SkipReason; preview: string }[];
  /** Skills: the banks this quiz draws from (quizzes only). */
  banks: string[];
  /** Before the import: a quiz's own questions that can come over. In a practice they become a skill. */
  own: number;
  /** Before the import: the export files its own questions' pictures come from (P2). */
  pictures: string[];
  /** Pages (R5): what it becomes, and before the import, the export files it uses. */
  role: PageRole | null;
  files: PageFile[];
  status: "waiting" | "imported" | "skipped" | "failed";
  resultId: string | null;
  resultKind: "unit" | "skill" | "practice" | "assessment" | "resource" | "syllabus" | "note" | "hand_in" | "video" | "rubric" | "news" | null;
  imported: number;
  /** A Canvas Studio video: it can become a video lesson. */
  studio: boolean;
  /** U6: a heading, text or link, and a link's address (before the import). */
  note: "heading" | "text" | "link" | null;
  url: string | null;
  /** U6: the front page's tables, when they can become units (before the import). */
  table: TablePlan | null;
  /** Its place in Canvas's gradebook: quizzes and what were assignments. */
  grade: PlannedGrade | null;
  /** Before the import: a rubric, and an announcement's first words. */
  rubric: Rubric | null;
  preview: string | null;
};
/** The rest of the course: listed in the report, not imported. */
export type CourseContents = {
  url: string | null;
  pages: { title: string; slug: string; moduleTitle: string | null }[];
  assignments: { title: string; kind: string }[];
  counts: { files: number; links: number; tools: number; discussions: number; announcements: number; headings: number; rubrics: number; outcomes: number; assignmentGroups: number };
  hasSyllabus: boolean;
  /** U6: the school year the course's dates are from, and the days the review offers to move them by. */
  schoolYear?: number | null;
  dateShift?: number;
};

/** Questions a skill needs before it can be practiced. */
export const PRACTICE_MINIMUM = 10;

export const countOf = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const TYPE_NAMES: Record<string, string> = {
  multiple_choice_question: "Multiple choice",
  true_false_question: "True or false",
  multiple_answers_question: "Multiple answers",
  numerical_question: "Number answer",
  matching_question: "Matching",
  hot_spot_question: "Click the picture (hot spot)",
  essay_question: "Essay",
  short_answer_question: "Fill in the blank",
  fill_in_multiple_blanks_question: "Fill in the blanks",
  multiple_dropdowns_question: "Dropdowns",
  calculated_question: "Formula (changing numbers)",
  formula_question: "Formula (changing numbers)",
  file_upload_question: "File upload",
  ordering_question: "Put in order",
  categorization_question: "Sort into groups",
  text_only_question: "Text with no question",
};
/**
 * What happened to one picture file during review (P2), by its place in the
 * export: uploaded (its stored file and size), or why it can't be used.
 */
/** What happened to one file a page uses, during review (R5): the stored file, or why not. */
export type ImportFile = { id: string } | { problem: "missing" | "unusable" };
export type ImportPicture = { path: string; width: number; height: number } | { problem: "missing" | "unusable" };

/**
 * The picture files the import needs: those of the items it brings over,
 * and of the banks their quizzes draw from (a bank's skill comes along).
 */
export function neededPictures(items: Pick<ImportItem, "kind" | "sourceId" | "include" | "banks" | "pictures">[]): string[] {
  const banks = new Set(items.filter((i) => i.kind === "quiz" && i.include).flatMap((i) => i.banks));
  const files = new Set<string>();
  for (const i of items) {
    if (i.include || (i.kind === "skill" && banks.has(i.sourceId))) i.pictures.forEach((f) => files.add(f));
  }
  return [...files].sort();
}

export const typeName = (type: string) => TYPE_NAMES[type] ?? "Another kind of question";

/** Why a question stays behind: the group it's listed under. */
export function skipGroup(s: { type: string; reason: SkipReason }): string {
  switch (s.reason) {
    case "type":
      return `${typeName(s.type)}: STEMwise doesn't have this kind of question yet`;
    case "picture":
      return "Has a video, sound or picture file STEMwise can't show";
    case "formula":
      return "Has a formula STEMwise couldn't turn into text";
    case "passage":
      return "Its passage couldn't come over (it's missing, only works inside Canvas, or is too long)";
    case "text-block":
      return "Text without a question isn't brought over yet";
    case "no-text":
      return "Has no question text";
    case "too-long":
      return "Is too long for a STEMwise question";
    case "blank-choice":
      return "Has a blank answer choice";
    case "choices":
      return `Has too many or too few answer choices (STEMwise takes ${MIN_CHOICES} to ${MAX_CHOICES})`;
    case "answer":
      return "Doesn't have exactly one right answer marked in Canvas";
    case "answers":
      return "Multiple answers: its right answers couldn't be read";
    case "blanks":
      return "Fill in the blanks: its blanks couldn't be read";
    case "number-answer":
      return "Number answer: its right answer couldn't be read";
    case "picture-missing":
      return "Its picture isn't in the export";
    case "too-many-pictures":
      return "Has more than 20 pictures";
    case "choice-pictures":
      return "Has an answer choice with more pictures or words than fit in one picture";
    case "item-pictures":
      return "Has a picture or formula in one of its items or answers, which can only be words here";
    case "placed":
      return `${typeName(s.type)}: its items or answers couldn't be read`;
    case "area-shape":
      return "Click the picture: its right area has a shape STEMwise couldn't read";
  }
}

/** Every question that stays behind, grouped by why, biggest group first. */
export function skippedGroups(items: Pick<ImportItem, "title" | "canvasTitle" | "skipped">[]) {
  const groups = new Map<string, { where: string; preview: string }[]>();
  for (const item of items) {
    for (const s of item.skipped) {
      const key = skipGroup(s);
      const list = groups.get(key) ?? [];
      list.push({ where: item.canvasTitle, preview: s.preview });
      groups.set(key, list);
    }
  }
  return [...groups].map(([why, questions]) => ({ why, questions })).sort((a, b) => b.questions.length - a.questions.length || a.why.localeCompare(b.why));
}

/** A note as a sentence; null for the ones only the job uses. `attention`: the teacher has something to do. */
export function noteText(note: Note): { text: string; attention: boolean } | null {
  const n = note.count ?? 0;
  const quiet = (text: string) => ({ text, attention: false });
  const look = (text: string) => ({ text, attention: true });
  switch (note.code) {
    case "new-skill":
      return null;
    case "empty-module":
      return quiet("This module is empty in Canvas.");
    case "existing-unit":
      return quiet("Went into the unit you already had.");
    case "nothing-to-bring":
      return quiet("None of its questions can come over yet.");
    case "unused-bank":
      return quiet("No quiz in this course uses this bank.");
    case "quiz-empty":
      return look("The file has no questions for this quiz. In Canvas, export the quiz by itself, then use “Import questions from one quiz”.");
    case "bank-missing":
      return look(`${countOf(n, "question bank")} it draws from ${n === 1 ? "isn't" : "aren't"} in this course's file, so those questions are left out.`);
    case "bank-left-out":
      return look(`${countOf(n, "group")} of questions ${n === 1 ? "was" : "were"} left out, because nothing from ${n === 1 ? "its bank" : "their banks"} came over.`);
    case "passages":
      return quiet(`${countOf(n, "passage or text block", "passages or text blocks")} can't come over yet.`);
    case "passages-come":
      return quiet(`${countOf(n, "passage")} come${n === 1 ? "s" : ""} over with ${n === 1 ? "its" : "their"} questions.`);
    case "passage-partial":
      return quiet(`Passage “${note.text ?? "Passage"}”: ${n.toLocaleString("en-US")} of its ${countOf(note.total ?? n, "question")} came over.`);
    case "passage-links":
      return quiet(`${countOf(n, "passage")} had links into Canvas: they keep their words, without the link.`);
    case "passage-pictures":
      return quiet(`${countOf(n, "passage")} had pictures or videos: pictures show their description in words for now, and videos are left out.`);
    case "passage-site":
      return look(`${countOf(n, "passage")} showed another website inside Canvas. Here it's a link that opens in a new tab, which counts as leaving in a quiz, a test or full-screen practice.`);
    case "text-blocks":
      return quiet(`Text without a question isn't brought over yet (${countOf(n, "block")} of text).`);
    case "you-grade":
      return quiet(`${countOf(n, "question")} ${n === 1 ? "is" : "are"} graded by you (typed, on paper or a file). ${n === 1 ? "It works" : "They work"} in quizzes and tests, and practice leaves ${n === 1 ? "it" : "them"} out.`);
    case "click-any":
      return look(`${countOf(n, "click the picture question")} ${n === 1 ? "has" : "have"} more than one right area. A click in any of them is right. If students should click every one, choose that on the question.`);
    case "prompt-written":
      return look(`${countOf(n, "question")} had only ${n === 1 ? "its" : "their"} parts in Canvas, with no question above them. STEMwise wrote a plain one, so check ${n === 1 ? "it says" : "they say"} what you want.`);
    case "explanation-left-out":
      return look(`${countOf(n, "question")} came without ${n === 1 ? "its" : "their"} explanation, because it has a video or formula or is too long.`);
    case "feedback-each":
      return quiet(`${countOf(n, "question")} ${n === 1 ? "has" : "have"} feedback for each answer. Students see it for the answers they pick.`);
    case "feedback-left-out":
      return look(`${countOf(n, "question")} came without some of ${n === 1 ? "its" : "their"} feedback: it has a picture, video or formula, is too long, or is for one part of a question that has no choices.`);
    case "lockdown":
      return quiet("It opened in LockDown Browser in Canvas. Here it runs in full screen and tells you when a student leaves.");
    case "answers-hidden":
      return look("In Canvas, students couldn't see the right answers afterward. You choose that here when you assign it.");
    case "results-hidden":
      return look("In Canvas, students couldn't see their results afterward. You choose that here when you assign it.");
    case "section-dates":
      return look("Its dates were set for each section, and Canvas leaves those out of the file. Set them when you assign it.");
    case "posted-by-hand":
      return quiet("In Canvas, scores stayed hidden until you posted them. Here, use Hide scores in Grades.");
    case "opened-on":
      return quiet(`Canvas opened this module on ${dayText(note.text)}. A unit has no opening date, so show it when you're ready.`);
    case "blank-page":
      return quiet("It has nothing on it in Canvas, so it starts unticked.");
    case "access-code":
      return quiet("Its Canvas access code isn't copied. Set a new one in STEMwise if you want one.");
    case "picture-missing":
      return look(`${countOf(n, "question")} stayed behind: ${n === 1 ? "its picture isn't" : "their pictures aren't"} in the export.`);
    case "picture-unusable":
      return look(`${countOf(n, "question")} stayed behind: ${n === 1 ? "its picture" : "their pictures"} couldn't be used.`);
    case "instructions-changed":
      return quiet("Pictures or files in its instructions were left out.");
    case "instructions-too-long":
      return look("Its instructions are too long for STEMwise, so they were left out.");
    case "no-time-limit":
      return look("It has no time limit in Canvas. STEMwise assessments need one, so it got your class's usual limit. Check it before you assign.");
    case "fewer-questions":
      return look(`It asks for ${countOf(n, "question")} fewer than in Canvas, because some can't come over yet.`);
    case "skills-short":
      return look(`${countOf(n, "skill")} in it ${n === 1 ? "has" : "have"} fewer than ${PRACTICE_MINIMUM} questions, so you can't assign it yet. Add questions, or move some from another skill.`);
    case "own-skill":
      return quiet(`${countOf(n, "question")} written in the quiz itself became a skill of ${n === 1 ? "its" : "their"} own.`);
    case "added-as-drafts":
      return look(`${countOf(n, "question")} went into a skill you already had, as ${n === 1 ? "a draft" : "drafts"}, so nothing students practice changed. Turn ${n === 1 ? "it" : "them"} on from the skill's page.`);
    case "already-here":
      return quiet(`${countOf(n, "question")} ${n === 1 ? "was" : "were"} already here.`);
    case "quiz-already-here":
      return quiet("It was already here from an earlier import, so nothing changed.");
    case "nothing-came":
      return look("None of its questions could come over, so it wasn't made.");
    case "combined-missing":
      return look("The skill it was combined with couldn't be made, so this one wasn't either.");
    case "needs-hand-in":
      return look("In Canvas, students hand something in for this. It came over as a resource to read, so set up the hand-in in STEMwise if you still want one.");
    case "hand-in-not-a-file":
      return look("In Canvas, students typed, linked or recorded this. Here they hand in photos or files, so check the instructions.");
    case "file-types-left":
      return look(`Canvas also took ${note.text ?? "other kinds of files"}. Students can't hand those in here, so check the instructions.`);
    case "graded-by-points":
      return quiet("Canvas graded it complete or incomplete, or by letter. Here it's scored in points.");
    case "score-left-out":
      return look(`It was worth ${pointsText(n)} in Canvas. A resource has no score, so it isn't in Grades.`);
    case "no-points":
      return look("It has no points in Canvas. A hand-in needs some, so it got 10. Check them before you assign.");
    case "points-differ":
      return look(`Worth ${pointsText(note.total ?? 0)} in Canvas, and ${pointsText(n)} here: an assessment is worth what its questions add up to.`);
    case "also-a-resource":
      return look("An earlier import made a resource of this. That's still here too, so remove it if you don't need it.");
    case "front-only-links":
      return quiet("It's only links to the modules, which are your units here, so it starts unticked.");
    case "files-missing":
      return look(`${countOf(n, "file")} it uses ${n === 1 ? "isn't" : "aren't"} in the export or didn't upload, so ${n === 1 ? "its link shows" : "their links show"} only the words.`);
    case "links-to-missing":
      return quiet(`${countOf(n, "link")} to Canvas items that didn't come over ${n === 1 ? "shows" : "show"} only ${n === 1 ? "its" : "their"} words.`);
    case "canvas-links-removed":
      return quiet(`${countOf(n, "link")} into Canvas ${n === 1 ? "was" : "were"} taken out. The words stay.`);
    case "embeds-as-links":
      return quiet(`${countOf(n, "embedded page")} from another site became ${n === 1 ? "a link" : "links"}.`);
    case "video-needed":
      return look(`${countOf(n, "video")} played in Canvas's own player, which STEMwise can't show. Add ${n === 1 ? "it" : "them"} where the page says “Video needed”.`);
    case "video-file-needed":
      return look("Canvas Studio keeps the video, so it isn't in this file. In Studio, download it, put it on YouTube or Vimeo, then paste its link in the lesson.");
    case "video-questions-needed":
      return look(`Its questions stay in Studio too, so add them to the video.${n ? ` It was worth ${pointsText(n)} in Canvas.` : ""}`);
    case "video-beside":
      return quiet(`Its ${n === 1 ? "video is a lesson" : "videos are lessons"} of ${n === 1 ? "its" : "their"} own, just before it.`);
    case "video-note-plain":
      return look("Its instructions had a picture, file, table or embedded page. The lesson's note to students holds only words, so add what's missing another way.");
    case "outside-tool":
      return look(`In Canvas it opened ${note.text ? `another site (${note.text})` : "another site"}. Only its instructions come over, so add a link if students still need it.`);
    case "page-already-here":
      return quiet("It was already here from an earlier import, so it was left as it is.");
    case "syllabus-already-written":
      return quiet("Your class already has a syllabus, so it was left as it is.");
    case "page-text-failed":
      return look("Its text couldn't be saved, so it came over empty. Copy the text from Canvas.");
    // Rubrics and announcements.
    case "rubric-empty":
      return quiet("It has no rows in Canvas, so it stays behind.");
    case "rubric-too-big":
      return look("Its points are more than a rubric can hold here (1,000), so it stays behind.");
    case "rubric-rows-left":
      return look(`Its last ${countOf(n, "row")} stayed behind: a rubric here has at most ${MAX_ROWS}.`);
    case "rubric-levels-left":
      return look(`${countOf(n, "level")} in the middle of its rows stayed behind: a row here has at most ${MAX_LEVELS}.`);
    case "rubric-text-cut":
      return look(`${countOf(n, "description")} ${n === 1 ? "was" : "were"} too long and got shortened.`);
    case "rubric-rows-uncounted":
      return quiet(`${countOf(n, "row")} had no points that count in Canvas, so ${n === 1 ? "it's" : "they're"} only for comments here.`);
    case "rubric-outcomes":
      return quiet(`${countOf(n, "row")} came from Canvas outcomes. ${n === 1 ? "It's an ordinary row" : "They're ordinary rows"} here.`);
    case "rubric-not-in-file":
      return look("Canvas scored it with a rubric that isn't in this file or can't come over.");
    case "rubric-already-here":
      return quiet("Your class already has it, so it was left as it is.");
    case "rubric-list-full":
      return look("Your class already has 200 rubrics, which is the limit. Delete some, then import the course again.");
    case "rubric-sets-score":
      return quiet(`The rubric “${note.text ?? "Rubric"}” sets its score, as in Canvas.`);
    case "rubric-for-feedback":
      return quiet(`It has the rubric “${note.text ?? "Rubric"}” for feedback, as in Canvas. You type the score.`);
    case "rubric-points-differ":
      return look(`Its rubric adds up to ${pointsText(n)}, but it's worth ${pointsText(note.total ?? 0)}. So the rubric is only for feedback, and you type the score. Change either one if the rubric should set it.`);
    case "rubric-for-you":
      return look(`Canvas scored it with the rubric “${note.text ?? "Rubric"}”, which is in your class's list. A rubric goes on a hand-in, or on a typed, paper or file question.`);
    case "news-title-cut":
      return look("Its title was too long, so it got shortened.");
    case "news-already-here":
      return quiet("It was already here from an earlier import, so it was left as it is.");
    case "news-full":
      return look("You already have 200 class news drafts, which is the limit. Post or delete some, then import the course again.");
    case "news-no-period":
      return look("This class has no open periods. Choose who it's for before you post it.");
    // U6: headings, links and home-page tables.
    case "needs-sharing":
      return look("It opens a Google Doc or another site that needs sharing. Check students can open it without Canvas.");
    case "canvas-links-dropped":
      return quiet(`${countOf(n, "link")} into Canvas ${n === 1 ? "was" : "were"} left out.`);
    case "link-left-out":
      return quiet("It went into Canvas, so it was left out.");
    case "unit-left-out":
      return null;
    case "note-already-here":
      return quiet("It was already here from an earlier import, so it was left as it is.");
    case "table-unused":
      return quiet(`${countOf(n, "table")} on this page ${n === 1 ? "links" : "link"} to nothing in the course, so ${n === 1 ? "it stays" : "they stay"} on the page.`);
    case "rows-not-understood":
      return quiet(`${countOf(n, "row")} of its table had nothing to read (a picture, say), so ${n === 1 ? "it stays" : "they stay"} on the page.`);
    case "table-other-words":
      return quiet("It has more than its table, so it's kept as a page too.");
    case "table-canvas-links":
      return quiet(`${countOf(n, "link")} in its table went into Canvas, so ${n === 1 ? "it was" : "they were"} left out. The words stay.`);
    case "published-in-canvas":
      return look("It was published in Canvas. Show it from Units when you've picked periods and a due date.");
    case "failed":
      return look("It couldn't be imported. Import the course again to try it once more; what's already here won't be copied twice.");
    default:
      return null;
  }
}

/** "September 4, 2026". */
const dayText = (iso: string | undefined) =>
  /^\d{4}-\d{2}-\d{2}$/.test(iso ?? "") ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : "a set date";

/** "1 point", "12.5 points". */
export const pointsText = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${n === 1 ? "point" : "points"}`;

/** What's left to do after the import, grouped by what it is: most to do first, and one line for each thing to open. */
export function attentionGroups(items: ImportItem[]) {
  const groups = new Map<string, { title: (n: number) => string; help: string; rows: { item: ImportItem; detail: string | null }[] }>();
  const add = (key: string, title: (n: number) => string, help: string, item: ImportItem, detail: string | null) => {
    const group = groups.get(key) ?? { title, help, rows: [] };
    const row = group.rows.find((r) => r.item === item);
    if (row) row.detail = [row.detail, detail].filter(Boolean).join(" ");
    else group.rows.push({ item, detail });
    groups.set(key, group);
  };
  for (const item of items) {
    if (!item.include) continue;
    for (const note of item.notes) {
      const said = noteText(note);
      if (!said?.attention) continue;
      const n = note.count ?? 0;
      if (note.code === "skills-short") {
        add("short", (c) => `${countOf(c, "practice", "practices")} can't be assigned yet`,
          `Each skill a practice uses needs ${PRACTICE_MINIMUM} questions. Add some, or move some from another skill.`,
          item, `${countOf(n, "skill")} to fill`);
      } else if (note.code === "no-time-limit") {
        add("time", (c) => `${countOf(c, "assessment")} got your class's usual time limit`,
          "Canvas has no time limit for them, and STEMwise needs one. Check it before you assign.", item, null);
      } else if (note.code === "added-as-drafts") {
        add("drafts", (c) => `${countOf(c, "skill")} you already had got new questions`,
          "They came in as drafts, so nothing students practice changed. Turn them on from the skill's page.", item, countOf(n, "draft"));
      } else if (note.code === "section-dates") {
        add("dates", (c) => `${countOf(c, "thing")} had dates for each section`,
          "Canvas leaves those dates out of the file. Set them when you assign.", item, null);
      } else if (note.code === "answers-hidden" || note.code === "results-hidden") {
        add("hidden", (c) => `${countOf(c, "quiz", "quizzes")} hid answers or results from students`,
          "You choose what students see when you assign it.", item, note.code === "answers-hidden" ? "Right answers hidden" : "Results hidden");
      } else if (note.code === "video-file-needed") {
        add("videos", (c) => `${countOf(c, "video lesson")} still ${c === 1 ? "needs its" : "need their"} video`,
          "Canvas Studio keeps its videos and their questions, so they aren't in the file. In Studio, download each video, put it on YouTube or Vimeo, then open the lesson and paste its link.",
          item, item.notes.some((x) => x.code === "video-questions-needed") ? null : "Only the video");
      } else if (note.code === "video-questions-needed") {
        add("videos", () => "", "", item, `The video and its questions${n ? ` (${pointsText(n)} in Canvas)` : ""}`);
      } else if (note.code === "needs-sharing") {
        add("sharing", (c) => `${countOf(c, "link")} to Google Docs or similar sites`,
          "Students open these from STEMwise, not Canvas. Check each one is shared so they can open it.", item, null);
      } else if (note.code === "published-in-canvas") {
        add("published", (c) => `${countOf(c, "practice or assessment", "practices and assessments")} published in Canvas`,
          "They arrived hidden, like everything graded. Show each one from Units when you've picked periods and a due date.", item, null);
      } else if (note.code === "needs-hand-in") {
        add("hand-in", (c) => `${countOf(c, "assignment")} had students hand something in`,
          "They came over as resources to read. Set up the hand-in in STEMwise where you still want one.", item, null);
      } else if (note.code === "points-differ") {
        // Missing questions already say why.
        if (!item.notes.some((x) => ["fewer-questions", "bank-left-out", "bank-missing"].includes(x.code))) {
          add("points", (c) => `${countOf(c, "assessment")} worth different points than in Canvas`,
            "An assessment is worth what its questions add up to. Change a question's points if you want Canvas's total.",
            item, `${pointsText(note.total ?? 0)} in Canvas, ${pointsText(n)} here`);
        }
      } else if (["fewer-questions", "bank-left-out", "bank-missing"].includes(note.code)) {
        add("fewer", (c) => `${countOf(c, "quiz", "quizzes")} came over with some questions missing`,
          "Some kinds of questions can't come over yet. Add your own to fill the gap, or leave it shorter.", item, said.text);
      } else {
        add("other", (c) => `${countOf(c, "other thing")} to check`, "", item, said.text);
      }
    }
  }
  const order = ["videos", "short", "fewer", "time", "dates", "hidden", "drafts", "published", "sharing", "hand-in", "points", "other"];
  return [...groups].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([key, g]) => ({ key, title: g.title(g.rows.length), help: g.help, rows: g.rows }));
}

/** A Canvas submission type in plain words. */
export function assignmentKind(kind: string): string {
  if (/online_upload/.test(kind)) return "Students upload a file";
  if (/online_text_entry/.test(kind)) return "Students type an answer";
  if (/external_tool/.test(kind)) return "Opens another website";
  if (/on_paper/.test(kind)) return "On paper";
  if (/discussion/.test(kind)) return "Discussion";
  if (/not_graded/.test(kind)) return "Not graded";
  return "Nothing to hand in online";
}

/** False when nothing in a bank or quiz can come over yet. */
export const canCome = (item: ImportItem) => item.questions > 0 && !item.notes.some((n) => n.code === "quiz-empty" || n.code === "nothing-to-bring");

/** The skill item a bank's questions end up in, following a combine. */
export const homeOf = (item: ImportItem, byId: Map<string, ImportItem>) => (item.mergeInto ? (byId.get(item.mergeInto) ?? item) : item);

/** The questions of an item that only quizzes and tests can use, because the teacher grades them. */
const youGradeIn = (item: ImportItem) => item.notes.find((n) => n.code === "you-grade")?.count ?? 0;

/** How many questions practice can use in each skill item, with the ones combined into it. */
export function skillSizes(items: ImportItem[]): Map<string, number> {
  const byId = new Map(items.map((i) => [i.id, i]));
  const sizes = new Map<string, number>();
  for (const i of items) {
    if (i.kind !== "skill" || !i.include) continue;
    const home = homeOf(i, byId);
    sizes.set(home.id, (sizes.get(home.id) ?? 0) + i.questions - youGradeIn(i));
  }
  return sizes;
}

/** A quiz's skills as they'll be after combining, and how many are too small to practice. */
export function quizSkills(quiz: ImportItem, items: ImportItem[], sizes = skillSizes(items)) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const homes = new Set<string>();
  for (const i of items) if (i.kind === "skill" && i.include && i.questions > 0 && quiz.banks.includes(i.sourceId)) homes.add(homeOf(i, byId).id);
  const ids = [...homes];
  // A skill the class already has may have enough with the questions it has.
  const short = ids.filter((id) => (sizes.get(id) ?? 0) < PRACTICE_MINIMUM && !byId.get(id)!.existingId);
  const count = ids.length + (quiz.own > 0 ? 1 : 0);
  const own = quiz.own - youGradeIn(quiz);
  const lacking = short.length + (quiz.own > 0 && own < PRACTICE_MINIMUM ? 1 : 0);
  return { ids, short, count, lacking, ready: count > 0 && lacking === 0, total: ids.reduce((n, id) => n + (sizes.get(id) ?? 0), own) };
}

/** What Import will make, for the button and the summary. */
export function importCounts(items: ImportItem[]) {
  const on = items.filter((i) => i.include);
  const handIns = on.filter((i) => i.target === "hand_in").length;
  const videos = on.filter((i) => i.target === "video").length;
  return {
    units: on.filter((i) => i.kind === "unit").length,
    skills: on.filter((i) => (i.kind === "skill" && !i.mergeInto && !i.existingId) || (i.target === "practice" && i.own > 0)).length,
    practice: on.filter((i) => i.target === "practice").length,
    assessments: on.filter((i) => i.target === "assessment").length,
    resources: on.filter((i) => i.kind === "page" && i.role !== "syllabus").length - handIns - videos,
    handIns,
    videos,
    syllabus: on.some((i) => i.kind === "page" && i.role === "syllabus"),
    rubrics: on.filter((i) => i.kind === "rubric").length,
    news: on.filter((i) => i.kind === "news").length,
  };
}

/** "38 units, 237 skills, 58 practices and 23 assessments". */
export function countsSentence(c: { units: number; skills: number; practice: number; assessments: number; handIns?: number; videos?: number; resources?: number; syllabus?: boolean; rubrics?: number; news?: number }): string {
  const parts = [
    c.units && countOf(c.units, "unit"),
    c.skills && countOf(c.skills, "skill"),
    c.practice && countOf(c.practice, "practice", "practices"),
    c.assessments && countOf(c.assessments, "assessment"),
    c.handIns && countOf(c.handIns, "hand-in"),
    c.videos && countOf(c.videos, "video lesson"),
    c.resources && countOf(c.resources, "resource"),
    c.syllabus && "the syllabus",
    c.rubrics && countOf(c.rubrics, "rubric"),
    c.news && countOf(c.news, "class news draft"),
  ].filter(Boolean) as string[];
  if (parts.length === 0) return "nothing";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/**
 * Small skills that could be combined, unit by unit. Within a unit only: a
 * review practice draws on every unit, so combining practice by practice
 * would run most of a course together into one skill.
 */
export function smallSkillGroups(items: ImportItem[]): { unitSourceId: string; ids: string[]; questions: number }[] {
  const sizes = skillSizes(items);
  const merged = new Set(items.flatMap((i) => (i.mergeInto ? [i.mergeInto] : [])));
  const groups = new Map<string, { unitSourceId: string; ids: string[]; questions: number }>();
  for (const i of items) {
    if (i.kind !== "skill" || !i.include || i.questions === 0 || i.mergeInto || i.existingId || merged.has(i.id) || !i.unitSourceId) continue;
    const size = sizes.get(i.id) ?? 0;
    if (size >= PRACTICE_MINIMUM) continue;
    const g = groups.get(i.unitSourceId) ?? { unitSourceId: i.unitSourceId, ids: [], questions: 0 };
    g.ids.push(i.id);
    g.questions += size;
    groups.set(i.unitSourceId, g);
  }
  return [...groups.values()].filter((g) => g.ids.length > 1);
}

/** The export files the pages and announcements being imported use, each once, and their total size. */
export function neededFiles(items: Pick<ImportItem, "kind" | "include" | "files">[]): { paths: string[]; bytes: number } {
  const sizes = new Map<string, number>();
  for (const i of items) if ((i.kind === "page" || i.kind === "news") && i.include) for (const f of i.files) sizes.set(f.path, f.bytes);
  return { paths: [...sizes.keys()], bytes: [...sizes.values()].reduce((a, b) => a + b, 0) };
}

/** "1.4 GB", "820 MB", "12 KB". */
export function sizeText(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}
