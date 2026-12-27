"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { sameCategories, type KnownCategories } from "@/lib/category-merge";
import { countGradeChanges } from "@/lib/drop-data";
import { DEFAULTS_KINDS, MAX_CATEGORIES, type DefaultsKind } from "@/lib/gradebook";
import { classSettingsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Class settings › Gradebook & defaults (docs/one-page-builder-design.md §9).
// These save as the teacher edits (no Save button), so they don't refresh the
// page: the page keeps what was typed and shows the saved state. Every write
// is an RPC that checks the class is the teacher's.

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type GradebookResult = { error?: string; retry?: boolean; ok?: boolean; message?: string };

/** `weight`: the one grades use. `draft`: a new one waiting to be used. */
export type SavedCategory = { id: string; name: string; weight: number; draft: number | null };

/**
 * The whole list as typed, in order. Names and order are used at once; new
 * weights, and weighting turned on or off, wait for applyWeights. A new
 * category may `start` at a weight (the starting set; Undo after removing one).
 * `moves` says where a removed category's items go (null = Not graded).
 * Returns how many students' grades the waiting weights would change.
 */
export async function saveCategories(
  courseId: string,
  weighted: boolean,
  categories: { id: string | null; name: string; weight: number; start?: number }[],
  /** The list as this window last knew it: if it changed since, nothing is saved, and `now` is the list as it is. */
  known: KnownCategories,
  moves: Record<string, string | null> = {},
): Promise<GradebookResult & { categories?: SavedCategory[]; changes?: number; now?: KnownCategories }> {
  await requireTeacher();
  if (
    !isUuid(courseId) ||
    typeof weighted !== "boolean" ||
    !Array.isArray(known?.list) ||
    !Array.isArray(categories) ||
    categories.length > MAX_CATEGORIES ||
    categories.some(
      (c) =>
        (c.id !== null && !isUuid(c.id)) ||
        typeof c.name !== "string" ||
        typeof c.weight !== "number" ||
        (c.start !== undefined && typeof c.start !== "number"),
    ) ||
    Object.entries(moves).some(([from, to]) => !isUuid(from) || (to !== null && !isUuid(to)))
  ) {
    return { error: RELOAD, retry: false };
  }
  const supabase = await createClient();
  const now = await categoriesNow(supabase, courseId);
  if (!now) return saveError({ message: "" });
  if (!sameCategories(known, now)) return { now };
  const { data, error } = await supabase.rpc("save_categories", {
    p_course_id: courseId,
    p_weighted: weighted,
    p_categories: categories,
    p_moves: moves,
  });
  if (error) return saveError(error);
  if (Object.keys(moves).length > 0) revalidatePath(classSettingsPath(courseId));
  const saved = (data as { id: string; name: string; weight: number; draft: number | null }[]).map((c) => ({
    id: c.id,
    name: c.name,
    weight: Number(c.weight),
    draft: c.draft === null ? null : Number(c.draft),
  }));
  const weights = Object.fromEntries(saved.flatMap((c) => (c.draft === null ? [] : [[c.id, c.draft]])));
  return { ok: true, categories: saved, changes: await weightChanges(supabase, courseId, weights, weighted) };
}

async function categoriesNow(supabase: Awaited<ReturnType<typeof createClient>>, courseId: string): Promise<KnownCategories | null> {
  const [course, draft, list, items] = await Promise.all([
    supabase.from("courses").select("weighted_categories").eq("id", courseId).maybeSingle(),
    supabase.from("course_weight_drafts").select("weighted").eq("course_id", courseId).maybeSingle(),
    supabase.from("gradebook_categories").select("id, name, weight, weight_draft").eq("course_id", courseId).order("position"),
    supabase.from("activities").select("category_id").eq("course_id", courseId).not("category_id", "is", null).limit(5000),
  ]);
  if (course.error || draft.error || list.error || items.error || !course.data) return null;
  return {
    weighted: Boolean(draft.data?.weighted ?? course.data.weighted_categories),
    list: list.data.map((c) => ({
      id: c.id as string,
      name: c.name as string,
      weight: Number(c.weight_draft ?? c.weight),
      used: Number(c.weight),
      items: items.data.filter((i) => i.category_id === c.id).length,
    })),
  };
}

/** The list is saved by now: a count that can't be made says 0 rather than "Not saved". */
async function weightChanges(supabase: Awaited<ReturnType<typeof createClient>>, courseId: string, weights: Record<string, number>, weighted: boolean) {
  const { data } = await supabase.from("course_weight_drafts").select("weighted").eq("course_id", courseId).maybeSingle();
  if (!data && Object.keys(weights).length === 0) return 0;
  try {
    return await countGradeChanges(courseId, { weights, weighted });
  } catch {
    return 0;
  }
}

/** "Use these weights", and Cancel. */
export async function applyWeights(courseId: string): Promise<GradebookResult> {
  return settleWeights("apply_weights", courseId);
}
export async function undoWeights(courseId: string): Promise<GradebookResult> {
  return settleWeights("undo_weights", courseId);
}

async function settleWeights(name: "apply_weights" | "undo_weights", courseId: string): Promise<GradebookResult> {
  await requireTeacher();
  if (!isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, { p_course_id: courseId });
  if (error) return saveError(error);
  revalidatePath("/classes", "layout");
  return { ok: true };
}

/** One or more of a kind's course defaults. */
export async function saveCourseDefaults(courseId: string, kind: DefaultsKind, settings: Record<string, unknown>): Promise<GradebookResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !DEFAULTS_KINDS.includes(kind) || typeof settings !== "object" || settings === null) {
    return { error: RELOAD, retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_defaults", { p_course_id: courseId, p_kind: kind, p_settings: settings });
  if (error) return saveError(error);
  return { ok: true };
}

/** "Apply to those drafts too": a kind's drafts get the current defaults. */
export async function applyDefaultsToDrafts(courseId: string, kind: DefaultsKind): Promise<GradebookResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !DEFAULTS_KINDS.includes(kind)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_course_defaults_to_drafts", { p_course_id: courseId, p_kind: kind });
  if (error) return saveError(error);
  revalidatePath(classSettingsPath(courseId));
  const n = Number(data);
  return { ok: true, message: n === 1 ? "Applied to 1 draft." : `Applied to ${n} drafts.` };
}
