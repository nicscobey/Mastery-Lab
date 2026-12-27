"use server";

import { saveAssessmentSettings } from "@/lib/assessment-actions";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { cleanPracticeSettings, cleanResourceText, cleanSyllabusText } from "@/lib/clean-settings";
import { RELOAD } from "@/lib/db-errors";
import { saveHandIn } from "@/lib/hand-in-actions";
import { savePracticeSettings } from "@/lib/practice-page-actions";
import { saveResource } from "@/lib/resource-actions";
import { plainToRichText } from "@/lib/rich-text";
import { sanitizeRich } from "@/lib/rich-text-levels";
import { checkRubric, type Rubric } from "@/lib/rubric";
import { saveRubric } from "@/lib/rubric-actions";
import { createClient } from "@/lib/supabase/server";
import { saveSyllabus } from "@/lib/syllabus-actions";
import { textMark } from "@/lib/text-mark";
import { saveNoteText, saveUnitOverview } from "@/lib/unit-note-actions";

// A text that saves as it's typed, open in two windows (or by two teachers of
// a class): the second to save is told, instead of quietly saving over the
// first. Each save says what this window last knew the text to be (a mark of
// it); when the text isn't that any more, nothing is saved until the teacher
// says so. The save itself is each page's own.
//
// The look and the save are two steps, so two saves in the same moment can
// still pass each other. Work students can open has its own check, inside its
// one transaction (save_open_work).

type Row = Record<string, unknown>;
type Work = {
  table: string;
  key: string;
  columns: string;
  /** The text as its page opens with it. */
  read: (row: Row) => unknown;
  /** The text as its save stores it. */
  stored: (value: never) => unknown;
  save: (courseId: string, id: string, value: never) => Promise<{ error?: string; retry?: boolean }>;
};

const written = (v: unknown) => (typeof v === "string" ? v : "");
const instructions = (plain: string) => (row: Row) => (typeof row.instructions_html === "string" ? row.instructions_html : plainToRichText(row[plain] as string | null));
const storedInstructions = (html: string) => cleanPracticeSettings({ instructions_html: html }).clean?.instructions_html;

const WORK = {
  syllabus: { table: "course_syllabi", key: "course_id", columns: "body_html", read: (r) => written(r.body_html), stored: (html: string) => cleanSyllabusText(html).clean?.html, save: (courseId, _id, html: string) => saveSyllabus(courseId, html) },
  resource: { table: "resources", key: "id", columns: "body_html", read: (r) => written(r.body_html), stored: (html: string) => cleanResourceText({ html }).clean?.html, save: (courseId, id, html: string) => saveResource(courseId, id, { html }) },
  practice: { table: "reviews", key: "id", columns: "instructions_html, description", read: instructions("description"), stored: storedInstructions, save: (courseId, id, html: string) => savePracticeSettings(courseId, id, { instructions_html: html }) },
  test: { table: "assessments", key: "id", columns: "instructions_html, instructions", read: instructions("instructions"), stored: storedInstructions, save: (courseId, id, html: string) => saveAssessmentSettings(courseId, id, { instructions_html: html }) },
  handin: { table: "hand_ins", key: "id", columns: "instructions_html, instructions", read: instructions("instructions"), stored: storedInstructions, save: (courseId, id, html: string) => saveHandIn(courseId, id, { instructions_html: html }) },
  note: { table: "unit_notes", key: "id", columns: "body_html", read: (r) => written(r.body_html), stored: (html: string) => sanitizeRich(html, "short"), save: saveNoteText },
  unit: { table: "units", key: "id", columns: "overview_html", read: (r) => written(r.overview_html), stored: (html: string) => sanitizeRich(html, "full"), save: saveUnitOverview },
  rubric: { table: "rubrics", key: "id", columns: "rubric", read: (r) => checkRubric(r.rubric), stored: (rubric: Rubric) => checkRubric(rubric), save: saveRubric },
} satisfies Record<string, Work>;

export type CarefulKind = keyof typeof WORK;
export type CarefulResult = { error?: string; retry?: boolean; /** Changed since this window last saw it. Nothing saved. */ newer?: true; /** What it is now, for the next save. */ mark?: string };

/** Saves, unless it changed since `was` (null: save it anyway). `unanswered`: what this window sent since then without an answer. `id`: the class's, for a syllabus. */
export async function saveCarefully(kind: CarefulKind, courseId: string, id: string, value: string | Rubric, was: string | null, unanswered: (string | Rubric)[] = []): Promise<CarefulResult> {
  await requireTeacher();
  const work = (Object.hasOwn(WORK, kind) ? WORK[kind] : null) as Work | null;
  if (!work || !isUuid(courseId) || !isUuid(id) || (kind === "rubric") !== (typeof value === "object") || value === null || (was !== null && typeof was !== "string")) return { error: RELOAD, retry: false };
  const next = textMark(work.stored(value as never));
  if (was !== null) {
    const { data, error } = await (await createClient()).from(work.table).select(work.columns).eq(work.key, id).maybeSingle();
    if (error) return { error: "Couldn't save. Check your connection.", retry: true };
    // The same as what this window sent: its own save, whose answer got lost.
    const now = data ? textMark(work.read(data as unknown as Row)) : was;
    const own = (v: string | Rubric) => (kind === "rubric") === (typeof v === "object") && v !== null && textMark(work.stored(v as never)) === now;
    if (now !== was && now !== next && !(Array.isArray(unanswered) && unanswered.slice(0, 10).some(own))) return { newer: true };
  }
  const saved = await work.save(courseId, id, value as never);
  return saved.error ? { error: saved.error, retry: saved.retry } : { mark: next };
}
