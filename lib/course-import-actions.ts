"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { uploadPath } from "@/lib/canvas-course/job";
import type { ImportFile, ImportPicture } from "@/lib/canvas-course/report";
import type { GradeSetup } from "@/lib/canvas-course/grade-setup";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// The Canvas course import page's buttons (docs/canvas-course-import-plan.md).
// The database checks that the class and the import are the teacher's own;
// these check the shape of what's sent and put errors in plain words.

type Failure = { error: string; retry?: boolean };
const TRY_AGAIN: Failure = { error: "Couldn't reach STEMwise. Try again in a moment." };
const invalid: Failure = { error: "Reload the page and try again.", retry: false };

function explainImport(error: { code?: string; message: string }): Failure {
  const m = error.message;
  if (error.code === "42501") return { error: "This class isn't yours to import into.", retry: false };
  if (m.includes("class is archived")) return { error: "This class is archived. Reopen it before importing.", retry: false };
  if (m.includes("still running")) return { error: "An import is still running in this class. Wait for it to finish.", retry: false };
  if (m.includes("a lot of imports")) return { error: "You've started 30 imports today, which is the limit. Try again tomorrow.", retry: false };
  if (m.includes("at least one thing")) return { error: "Choose at least one thing to import.", retry: false };
  if (m.includes("a name is 1 to 200")) return { error: "A name is 1 to 200 characters (120 for a unit).", retry: false };
  if (m.includes("another skill to combine")) return { error: "Choose another skill to combine it with.", retry: false };
  if (error.code === "55000") return { error: "This import has moved on. Reload the page to see where it is.", retry: false };
  return TRY_AGAIN;
}

/** A new import, and where the browser puts its file. */
export async function startCourseImport(courseId: string, fileName: string): Promise<{ importId: string; path: string; token: string } | Failure> {
  if (!isUuid(courseId) || typeof fileName !== "string") return invalid;
  const user = await requireTeacher();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_course_import", { p_course_id: courseId, p_file_name: fileName.slice(0, 255) });
  if (error || typeof data !== "string") return error ? explainImport(error) : TRY_AGAIN;
  const path = uploadPath(user.id, data);
  // Files an earlier, unfinished upload left behind.
  const bucket = supabase.storage.from("course-imports");
  const old = await bucket.list(user.id);
  if (old.data?.length) await bucket.remove(old.data.map((f) => `${user.id}/${f.name}`));
  // A signed address for this one file: the upload goes straight to storage.
  const signed = await bucket.createSignedUploadUrl(path);
  if (signed.error) return TRY_AGAIN;
  return { importId: data, path, token: signed.data.token };
}

async function call(courseId: string, importId: string, fn: string, refresh = true): Promise<Failure | { ok: true }> {
  if (!isUuid(courseId) || !isUuid(importId)) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, { p_import_id: importId });
  if (error) return explainImport(error);
  if (refresh) revalidatePath(`/classes/${courseId}/import`);
  return { ok: true };
}

export const courseImportUploaded = async (courseId: string, importId: string) => call(courseId, importId, "course_import_uploaded");
export const beginCourseImport = async (courseId: string, importId: string) => call(courseId, importId, "begin_course_import");
export const cancelCourseImport = async (courseId: string, importId: string) => call(courseId, importId, "cancel_course_import");

export type ImportChoice = {
  ids: string[];
  set: Partial<{ include: boolean; title: string; target: "practice" | "assessment" | "hand_in" | "resource" | "video"; merge_into: string | null; existing_id: string | null; unit_source_id: string | null }>;
};
// unit_source_id: R5's "Put in unit" for pages.
const KEYS = new Set(["include", "title", "target", "merge_into", "existing_id", "unit_source_id"]);

/** Changes made on the review page, in the order they were made. */
export async function saveImportChoices(importId: string, changes: ImportChoice[]): Promise<Failure | { ok: true }> {
  const valid =
    isUuid(importId) && Array.isArray(changes) && changes.length <= 500 &&
    changes.every((c) => Array.isArray(c?.ids) && c.ids.every(isUuid) && typeof c.set === "object" && c.set !== null && Object.keys(c.set).every((k) => KEYS.has(k)));
  if (!valid) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  for (const c of changes) {
    const { error } = await supabase.rpc("save_course_import_choices", { p_import_id: importId, p_item_ids: c.ids, p_set: c.set });
    if (error) return explainImport(error);
  }
  return { ok: true };
}

/** Where each picture file of the review went (P2), a batch at a time. */
export async function saveImportPictures(importId: string, pictures: Record<string, ImportPicture>): Promise<Failure | { ok: true }> {
  const entries = pictures && typeof pictures === "object" ? Object.entries(pictures) : [];
  const valid =
    isUuid(importId) && entries.length >= 1 && entries.length <= 200 &&
    entries.every(([file, p]) =>
      typeof file === "string" && file.startsWith("web_resources/") && file.length <= 1000 && p !== null && typeof p === "object" &&
      ("problem" in p ? p.problem === "missing" || p.problem === "unusable" : typeof p.path === "string" && Number.isInteger(p.width) && Number.isInteger(p.height)));
  if (!valid) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_import_pictures", { p_import_id: importId, p_pictures: pictures });
  if (error) return explainImport(error);
  return { ok: true };
}

/** Where each file the pages use went (R5), a batch at a time. */
export async function saveImportFiles(importId: string, files: Record<string, ImportFile>): Promise<Failure | { ok: true }> {
  const entries = files && typeof files === "object" ? Object.entries(files) : [];
  const valid =
    isUuid(importId) && entries.length >= 1 && entries.length <= 200 &&
    entries.every(([file, f]) =>
      typeof file === "string" && file.startsWith("web_resources/") && file.length <= 1000 && f !== null && typeof f === "object" &&
      ("problem" in f ? f.problem === "missing" || f.problem === "unusable" : isUuid(f.id)));
  if (!valid) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_import_files", { p_import_id: importId, p_files: files });
  if (error) return explainImport(error);
  return { ok: true };
}

/** U6: "Keep what was published in Canvas", and the days a home-page table's dates move by. */
export async function saveImportOptions(importId: string, options: { keepPublished?: boolean; dateShift?: number }): Promise<Failure | { ok: true }> {
  const keep = options?.keepPublished;
  const shift = options?.dateShift;
  const valid =
    isUuid(importId) && (keep === undefined || typeof keep === "boolean") &&
    (shift === undefined || (Number.isInteger(shift) && Math.abs(shift) <= 3660));
  if (!valid) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_import_options", {
    p_import_id: importId, p_keep_published: keep ?? null, p_date_shift_days: shift ?? null,
  });
  if (error) return explainImport(error);
  return { ok: true };
}

/** The grade setup's choices: each Canvas group's category, and what else comes. */
export async function saveImportGrades(importId: string, setup: GradeSetup): Promise<Failure | { ok: true }> {
  const flags = [setup?.use_late, setup?.use_points, setup?.use_due];
  const valid =
    isUuid(importId) && flags.every((f) => typeof f === "boolean") && Array.isArray(setup.categories) && setup.categories.length <= 200 &&
    setup.categories.every(
      (c) =>
        typeof c?.source_id === "string" && typeof c.include === "boolean" && typeof c.name === "string" && c.name.trim() !== "" && c.name.length <= 60 &&
        typeof c.weight === "number" && c.weight >= 0 && c.weight <= 100 && (c.existing_id === null || isUuid(c.existing_id)),
    );
  if (!valid) return invalid;
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_import_grades", {
    p_import_id: importId,
    p_set: {
      use_late: setup.use_late, use_points: setup.use_points, use_due: setup.use_due,
      categories: setup.categories.map(({ source_id, include, name, weight, existing_id }) => ({ source_id, include, name, weight, existing_id })),
    },
  });
  if (error) return explainImport(error);
  return { ok: true };
}
