// The background job (docs/canvas-course-import-plan.md §4). It runs after the
// response that started it, signed in as the teacher: every read and write
// goes through row security and functions that check the teacher owns the
// class, so this code has no power of its own.
//
// The database hands the import to one job at a time. A job that's cut off
// loses it after a minute, and the next one carries on from the first item
// that isn't made.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { sanitizeRichText } from "@/lib/rich-text";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { openCourseExport } from "./archive";
import { CourseImportError } from "./limits";
import { planCourse, type PlannedItem } from "./plan";
import { readCourse, type CourseExport } from "./read-course";

const BUCKET = "course-imports";
/** Stop before the server's own limit (300 s), so a step is never cut in half. */
const TIME_BUDGET_MS = 240_000;
const INSTRUCTIONS_MAX = 20_000;
/** Instructions as Canvas wrote them, before cleaning. */
const SOURCE_MAX = 100_000;

export const uploadPath = (teacherId: string, importId: string) => `${teacherId}/${importId}.zip`;

/** The teacher's own access, fixed for the job: it can't refresh (and so can't disturb) their sign-in. */
export function jobClient(accessToken: string): SupabaseClient {
  const { url, publishableKey } = getSupabaseEnv();
  return createClient(url, publishableKey, { accessToken: async () => accessToken });
}

export async function runCourseImport(db: SupabaseClient, teacherId: string, importId: string): Promise<void> {
  const stopAt = Date.now() + TIME_BUDGET_MS;
  const { data: claimed, error } = await db.rpc("claim_course_import", { p_import_id: importId });
  if (error || !claimed) return;
  const { token, status } = claimed as { token: string; status: string };
  if (status === "reading") await readStep(db, teacherId, importId, token);
  else await importStep(db, importId, token, stopAt);
}

async function readStep(db: SupabaseClient, teacherId: string, importId: string, token: string) {
  const path = uploadPath(teacherId, importId);
  let message: string | null = null;
  try {
    const file = await db.storage.from(BUCKET).download(path);
    if (file.error) throw new CourseImportError("The upload didn't arrive. Choose the file again.");
    const course = readCourse(await openCourseExport(new Uint8Array(await file.data.arrayBuffer())));
    const items = planCourse(course).map(cleanInstructions);
    if (items.length === 0) {
      throw new CourseImportError("That export has no modules, question banks or quizzes. In Canvas, export the whole course (Course), not only part of it.");
    }
    await stage(db, importId, token, items, course);
  } catch (error) {
    if (error instanceof CourseImportError) message = error.message;
    else {
      // The kind of error only: never anything from the teacher's file.
      console.error("course import: reading failed", error instanceof Error ? error.name : "unknown");
      message = "Something in that file stopped the import. Download the export from Canvas again and try once more.";
    }
  }
  if (message) await db.rpc("fail_course_import", { p_import_id: importId, p_token: token, p_message: message });
  // Everything needed is in the database now, so the file goes at once.
  await db.storage.from(BUCKET).remove([path]);
}

/** Quiz instructions are the only HTML kept: cleaned exactly as the editor's. Canvas's pictures and file links don't work outside it. */
export function cleanInstructions(item: PlannedItem): PlannedItem {
  const settings = item.content.settings;
  if (!settings) return item;
  const source = settings.instructions;
  const notes = [...item.notes];
  const tooLong = source.length > SOURCE_MAX;
  let html = tooLong ? "" : sanitizeRichText(source.replace(/<img\b[^>]*>/gi, ""));
  if (/<(img|iframe|video|audio|object|embed)\b|\$(IMS|CANVAS)/i.test(source)) notes.push({ code: "instructions-changed" });
  if (tooLong || html.length > INSTRUCTIONS_MAX) {
    html = "";
    notes.push({ code: "instructions-too-long" });
  }
  return { ...item, notes, content: { ...item.content, settings: { ...settings, instructions: html } } };
}

async function stage(db: SupabaseClient, importId: string, token: string, items: PlannedItem[], course: CourseExport) {
  const batches: PlannedItem[][] = [[]];
  let size = 0;
  for (const item of items) {
    const bytes = JSON.stringify(item).length;
    const batch = batches[batches.length - 1];
    if (batch.length > 0 && (batch.length >= 100 || size + bytes > 700_000)) {
      batches.push([item]);
      size = bytes;
    } else {
      batch.push(item);
      size += bytes;
    }
  }
  const contents = { url: course.url, pages: course.pages, assignments: course.assignments, counts: course.counts, hasSyllabus: course.hasSyllabus };
  for (const [i, batch] of batches.entries()) {
    const last = i === batches.length - 1;
    const { error } = await db.rpc("stage_course_import", {
      p_import_id: importId, p_token: token, p_items: batch, p_first: i === 0, p_last: last,
      p_course: last ? { id: course.id, title: course.title, contents } : null,
    });
    if (error?.code === "54000") throw new CourseImportError("That course has too many question banks and quizzes to import at once.");
    if (error) throw new Error(`stage ${error.code ?? "network"}`);
  }
}

type Waiting = { id: string; kind: "unit" | "skill" | "quiz"; merge_into: string | null };
/** Units, then skills, then the ones combined into them, then what uses them. */
const turn = (i: Waiting) => (i.kind === "unit" ? 0 : i.kind === "skill" ? (i.merge_into ? 2 : 1) : 3);

async function importStep(db: SupabaseClient, importId: string, token: string, stopAt: number) {
  const items: Waiting[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("course_import_items")
      .select("id, kind, merge_into")
      .eq("import_id", importId)
      .eq("status", "waiting")
      .order("position")
      .range(from, from + 999);
    if (error) return;
    items.push(...(data as Waiting[]));
    if (data.length < 1000) break;
  }
  items.sort((a, b) => turn(a) - turn(b));

  for (const item of items) {
    if (Date.now() > stopAt) return;
    for (let attempt = 1; ; attempt += 1) {
      const { error } = await db.rpc("import_course_item", { p_import_id: importId, p_token: token, p_item_id: item.id });
      if (!error) break;
      // Another job has it now.
      if (error.code === "55000" || error.code === "42501") return;
      // The connection, or a busy moment: try again. A step that did finish answers at once.
      const passing = !error.code || ["57014", "40001", "40P01", "55P03"].includes(error.code);
      if (passing && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      if (passing) return;
      const code = error.message.includes("combined with wasn't imported") ? "combined-missing" : "failed";
      const failed = await db.rpc("fail_course_item", { p_import_id: importId, p_token: token, p_item_id: item.id, p_code: code });
      if (failed.error) return;
      break;
    }
  }
  await db.rpc("finish_course_import", { p_import_id: importId, p_token: token });
}
