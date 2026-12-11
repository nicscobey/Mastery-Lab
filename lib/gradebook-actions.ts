"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { DEFAULTS_KINDS, MAX_CATEGORIES, type DefaultsKind } from "@/lib/gradebook";
import { classSettingsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Class settings › Gradebook & defaults (docs/one-page-builder-design.md §9).
// These save as the teacher edits (no Save button), so they don't refresh the
// page: the page keeps what was typed and shows the saved state. Every write
// is an RPC that checks the class is the teacher's.

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type GradebookResult = { error?: string; retry?: boolean; ok?: boolean; message?: string };

/** "mastery_lab: a weight is 0 to 100" → "A weight is 0 to 100."; anything unexpected gets a generic sentence. */
function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

export type SavedCategory = { id: string; name: string; weight: number };

/** The whole list, in order. `moves` says where a removed category's items go (null = Not graded). */
export async function saveCategories(
  courseId: string,
  weighted: boolean,
  categories: { id: string | null; name: string; weight: number }[],
  moves: Record<string, string | null> = {},
): Promise<GradebookResult & { categories?: SavedCategory[] }> {
  await requireTeacher();
  if (
    !isUuid(courseId) ||
    typeof weighted !== "boolean" ||
    !Array.isArray(categories) ||
    categories.length > MAX_CATEGORIES ||
    categories.some((c) => (c.id !== null && !isUuid(c.id)) || typeof c.name !== "string" || typeof c.weight !== "number") ||
    Object.entries(moves).some(([from, to]) => !isUuid(from) || (to !== null && !isUuid(to)))
  ) {
    return { error: "Invalid request.", retry: false };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_gradebook_categories", {
    p_course_id: courseId,
    p_weighted: weighted,
    p_categories: categories,
    p_moves: moves,
  });
  if (error) return plain(error);
  if (Object.keys(moves).length > 0) revalidatePath(classSettingsPath(courseId));
  return {
    ok: true,
    categories: (data as { id: string; name: string; weight: number }[]).map((c) => ({ id: c.id, name: c.name, weight: Number(c.weight) })),
  };
}

/** One or more of a kind's course defaults. */
export async function saveCourseDefaults(courseId: string, kind: DefaultsKind, settings: Record<string, unknown>): Promise<GradebookResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !DEFAULTS_KINDS.includes(kind) || typeof settings !== "object" || settings === null) {
    return { error: "Invalid request.", retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_course_defaults", { p_course_id: courseId, p_kind: kind, p_settings: settings });
  if (error) return plain(error);
  return { ok: true };
}

/** "Apply to those drafts too": a kind's drafts get the current defaults. */
export async function applyDefaultsToDrafts(courseId: string, kind: DefaultsKind): Promise<GradebookResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !DEFAULTS_KINDS.includes(kind)) return { error: "Invalid request.", retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_course_defaults_to_drafts", { p_course_id: courseId, p_kind: kind });
  if (error) return plain(error);
  revalidatePath(classSettingsPath(courseId));
  const n = Number(data);
  return { ok: true, message: n === 1 ? "Applied to 1 draft." : `Applied to ${n} drafts.` };
}
