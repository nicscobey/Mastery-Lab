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
import { convertCanvasPage, type ImportedFile } from "./page-html";
import type { GradeSetup } from "./grade-setup";
import { planCourse, planGrades, suggestedShift, type Note, type PlannedItem } from "./plan";
import { readCourse, type CourseExport } from "./read-course";
import { noteWords, studioSource } from "./studio";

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
    const shift = suggestedShift(course.schoolYear);
    if (items.length === 0) {
      throw new CourseImportError("That export has no modules, pages, question banks or quizzes. In Canvas, export the whole course (Course), not only part of it.");
    }
    await stage(db, importId, token, items, course, shift, planGrades(course, items));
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

async function stage(db: SupabaseClient, importId: string, token: string, items: PlannedItem[], course: CourseExport, shift: number, grades: GradeSetup | null) {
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
  // U6: the school year the course's dates are from, and the move to this one the review offers.
  const contents = {
    url: course.url, pages: course.pages, assignments: course.assignments, counts: course.counts, hasSyllabus: course.hasSyllabus,
    schoolYear: course.schoolYear, dateShift: shift,
  };
  for (const [i, batch] of batches.entries()) {
    const last = i === batches.length - 1;
    const { error } = await db.rpc("stage_course_import", {
      p_import_id: importId, p_token: token, p_items: batch, p_first: i === 0, p_last: last,
      p_course: last ? { id: course.id, title: course.title, contents, date_shift_days: shift, grade_setup: grades } : null,
    });
    if (error?.code === "54000") throw new CourseImportError("That course has too many question banks and quizzes to import at once.");
    if (error) throw new Error(`stage ${error.code ?? "network"}`);
  }
}

type Waiting = { id: string; kind: "unit" | "skill" | "quiz" | "page" | "note" | "rubric" | "news"; merge_into: string | null; role: string | null };
/** Units, then skills, then the ones combined into them, then Studio videos (each sits just before what it was in), then quizzes, then pages (which link to all of it) and headings and links. */
const turn = (i: Waiting) => (i.kind === "unit" ? 0 : i.kind === "skill" ? (i.merge_into ? 2 : 1) : i.role === "video" ? 3 : i.kind === "quiz" ? 4 : 5);
const step = (kind: Waiting["kind"]) => (kind === "page" ? "import_course_page" : kind === "rubric" ? "import_course_rubric" : kind === "note" ? "import_course_note" : "import_course_item");

async function importStep(db: SupabaseClient, importId: string, token: string, stopAt: number) {
  const items: Waiting[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("course_import_items")
      .select("id, kind, merge_into, role:content->>role")
      .eq("import_id", importId)
      .eq("status", "waiting")
      .order("position")
      .range(from, from + 999);
    if (error) return;
    items.push(...(data as Waiting[]));
    if (data.length < 1000) break;
  }
  items.sort((a, b) => turn(a) - turn(b));

  // Announcements link to the rest, so they're made last, with their words (fillStep).
  for (const item of items.filter((i) => i.kind !== "news")) {
    if (Date.now() > stopAt) return;
    for (let attempt = 1; ; attempt += 1) {
      const { error } = await db.rpc(step(item.kind), { p_import_id: importId, p_token: token, p_item_id: item.id });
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
  if (!(await fillStep(db, importId, token, stopAt))) return;
  await db.rpc("finish_course_import", { p_import_id: importId, p_token: token });
}

type PageRow = { id: string; kind: "page" | "news"; source_id: string; result_kind: string | null; html: string | null; slug: string | null };

/**
 * Pages' text (R5) and announcements, once every page, quiz and unit has its STEMwise address:
 * links between them point at what was made, the files at the uploaded
 * copies. True when all of it is done.
 */
async function fillStep(db: SupabaseClient, importId: string, token: string, stopAt: number): Promise<boolean> {
  const pages: PageRow[] = [];
  for (let from = 0; ; from += 200) {
    const { data, error } = await db
      .from("course_import_items")
      .select("id, kind, source_id, result_kind, html:content->>html, slug:content->>slug")
      .eq("import_id", importId)
      .or("and(kind.eq.page,status.in.(imported,skipped)),and(kind.eq.news,status.eq.waiting)")
      .order("position")
      .range(from, from + 199);
    if (error) return false;
    pages.push(...(data as PageRow[]));
    if (data.length < 200) break;
  }
  const todo = pages.filter((p) => p.html !== null);
  if (todo.length === 0) return true;

  const { data: job, error } = await db.from("course_imports").select("course_id, files, contents").eq("id", importId).single();
  if (error || !job) return false;
  const files = await uploadedFiles(db, job.files as Record<string, { id?: string }>);
  if (!files) return false;
  const items = await itemAddresses(db, job.course_id as string);
  if (!items) return false;
  const pageOf = new Map(pages.filter((p) => p.slug).map((p) => [p.slug!.toLowerCase(), p.source_id]));
  const url = (job.contents as { url?: string | null } | null)?.url ?? null;
  let canvasHost: string | null = null;
  try {
    canvasHost = url ? new URL(url).host.toLowerCase() : null;
  } catch {
    // No address: only instructure.com links are taken out.
  }

  for (const page of todo) {
    if (Date.now() > stopAt) return false;
    const converted = convertCanvasPage(page.html!, {
      canvasHost,
      file: (path) => files.get(path) ?? null,
      item: (kind, ref) => {
        const source = kind === "page" ? pageOf.get(ref.toLowerCase()) : ref;
        if (!source) return null;
        return items.get(`${kind === "quiz" ? "quiz" : "resource"}:${source}`) ?? null;
      },
      lesson: (key) => items.get(`resource:${studioSource(key)}`) ?? null,
    });
    // A video lesson's note to students is plain words, with any link written out.
    const video = page.result_kind === "video";
    if (video && /data-file|data-embed|<table/.test(converted.html)) converted.notes.push({ code: "video-note-plain" });
    const text = video ? noteWords(converted.html) : converted.html
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200_000);
    if (page.kind === "news") {
      const made = await makeNews(db, { p_import_id: importId, p_token: token, p_item_id: page.id }, converted.html, converted.notes);
      if (!made) return false;
      continue;
    }
    for (let attempt = 1; ; attempt += 1) {
      const { error: failed } = await db.rpc("fill_course_page", {
        p_import_id: importId, p_token: token, p_item_id: page.id, p_html: converted.html, p_text: text, p_notes: converted.notes.slice(0, 20),
      });
      if (!failed) break;
      if (failed.code === "55000" || failed.code === "42501") return false;
      const passing = !failed.code || ["57014", "40001", "40P01", "55P03"].includes(failed.code);
      if (passing && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
        continue;
      }
      // Its text can't be saved (too long, say): it stays empty and says so.
      const empty = await db.rpc("fill_course_page", {
        p_import_id: importId, p_token: token, p_item_id: page.id, p_html: "", p_text: "", p_notes: [{ code: "page-text-failed" }],
      });
      if (empty.error) return false;
      break;
    }
  }
  return true;
}

/** An announcement, as a class news draft. False when the job has to stop. */
async function makeNews(db: SupabaseClient, item: { p_import_id: string; p_token: string; p_item_id: string }, html: string, notes: Note[]): Promise<boolean> {
  for (let attempt = 1; ; attempt += 1) {
    const { error } = await db.rpc("import_course_news", { ...item, p_html: html, p_notes: notes.slice(0, 20) });
    if (!error) return true;
    if (error.code === "55000" || error.code === "42501") return false;
    if (!error.code || ["57014", "40001", "40P01", "55P03"].includes(error.code)) {
      if (attempt >= 3) return false;
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      continue;
    }
    return !(await db.rpc("fail_course_item", { ...item, p_code: "failed" })).error;
  }
}

/** The files uploaded during review, with what a card or picture shows. */
async function uploadedFiles(db: SupabaseClient, saved: Record<string, { id?: string }>): Promise<Map<string, ImportedFile> | null> {
  const byPath = Object.entries(saved ?? {}).filter(([, v]) => typeof v?.id === "string") as [string, { id: string }][];
  const ids = [...new Set(byPath.map(([, v]) => v.id))];
  const rows = new Map<string, ImportedFile>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("content_files").select("id, name, bytes, mime, width, height").in("id", ids.slice(i, i + 200));
    if (error) return null;
    for (const f of data as ImportedFile[]) rows.set(f.id, f);
  }
  return new Map(byPath.filter(([, v]) => rows.has(v.id)).map(([path, v]) => [path, rows.get(v.id)!]));
}

/**
 * Where a Canvas page, assignment or quiz went in this class, by every import
 * so far: "resource:<canvas id>" (a hand-in or video lesson too) or "quiz:<canvas id>" -> [link kind, activity].
 */
async function itemAddresses(db: SupabaseClient, courseId: string): Promise<Map<string, [string, string]> | null> {
  const { data: links, error } = await db
    .from("canvas_links")
    .select("kind, source_id, target_id")
    .eq("course_id", courseId)
    .in("kind", ["resource", "practice", "assessment", "hand_in", "video"]);
  if (error) return null;
  const { data: acts, error: actsError } = await db
    .from("activities")
    .select("id, review_id, assessment_id, resource_id, hand_in_id, video_id")
    .eq("course_id", courseId)
    .is("archived_at", null);
  if (actsError) return null;
  const activity = new Map<string, string>();
  for (const a of acts as { id: string; review_id: string | null; assessment_id: string | null; resource_id: string | null; hand_in_id: string | null; video_id: string | null }[]) {
    if (a.review_id) activity.set(`practice:${a.review_id}`, a.id);
    if (a.assessment_id) activity.set(`assessment:${a.assessment_id}`, a.id);
    if (a.resource_id) activity.set(`resource:${a.resource_id}`, a.id);
    if (a.hand_in_id) activity.set(`hand_in:${a.hand_in_id}`, a.id);
    if (a.video_id) activity.set(`video:${a.video_id}`, a.id);
  }
  const out = new Map<string, [string, string]>();
  for (const l of links as { kind: string; source_id: string; target_id: string }[]) {
    const act = activity.get(`${l.kind}:${l.target_id}`);
    if (!act) continue;
    if (l.kind === "practice" || l.kind === "assessment") out.set(`quiz:${l.source_id}`, [l.kind, act]);
    // One that's here both ways (an older import made a resource): the hand-in.
    else if (l.kind === "hand_in") out.set(`resource:${l.source_id}`, ["handin", act]);
    else if (l.kind === "video") out.set(`resource:${l.source_id}`, ["video", act]);
    else if (!["handin", "video"].includes(out.get(`resource:${l.source_id}`)?.[0] ?? "")) out.set(`resource:${l.source_id}`, ["resource", act]);
  }
  return out;
}
