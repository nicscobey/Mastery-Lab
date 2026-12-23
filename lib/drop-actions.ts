"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { countGradeChanges } from "@/lib/drop-data";
import { MAX_DROPS } from "@/lib/drop-lowest";
import { createClient } from "@/lib/supabase/server";

// Class settings › Drop the lowest: saved as it's typed, as a change that
// waits; no grade changes until "Apply to N grades".

type Result = { error?: string; retry?: boolean };

/** How many to drop, by category. Returns how many students' grades applying would change. */
export async function saveDrops(courseId: string, drops: Record<string, number>): Promise<Result & { changes?: number }> {
  const user = await requireTeacher();
  if (
    !isUuid(courseId) ||
    typeof drops !== "object" ||
    drops === null ||
    Object.entries(drops).some(([id, n]) => !isUuid(id) || !Number.isInteger(n) || n < 0 || n > MAX_DROPS)
  ) {
    return { error: RELOAD, retry: false };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_drop_draft", { p_course_id: courseId, p_drops: drops });
  if (error) return saveError(error);
  return { changes: await countGradeChanges(user.id, courseId, { drops }) };
}

export async function applyDrops(courseId: string): Promise<Result> {
  return change("apply_drops", courseId);
}
export async function undoDrops(courseId: string): Promise<Result> {
  return change("undo_drops", courseId);
}

async function change(name: "apply_drops" | "undo_drops", courseId: string): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, { p_course_id: courseId });
  if (error) return saveError(error);
  revalidatePath("/classes", "layout");
  return {};
}
