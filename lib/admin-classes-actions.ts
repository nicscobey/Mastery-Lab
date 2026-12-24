"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Admin › Classes: moving classes, and the new teacher's "is now yours". The
// database checks who may, and that no period is taking a test.

/** One move for all of them; `batch` undoes it. */
export async function moveClasses(courseIds: string[], teacherId: string): Promise<{ batch?: string; error?: string }> {
  if (!Array.isArray(courseIds) || courseIds.length === 0 || courseIds.length > 200 || !courseIds.every(isUuid) || !isUuid(teacherId)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_move_classes", { p_course_ids: courseIds, p_teacher_id: teacherId });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return { batch: data as string };
}

export async function undoMove(batch: string): Promise<{ error?: string }> {
  if (!isUuid(batch)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_undo_move", { p_batch_id: batch });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}

export async function setMovesSeen(ids: number[], seen: boolean): Promise<{ error?: string }> {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 500 || !ids.every(Number.isSafeInteger)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_moves_seen", { p_move_ids: ids, p_seen: seen === true });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}
