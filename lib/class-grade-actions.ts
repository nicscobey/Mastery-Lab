"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Any class item's gradebook category (null = Not graded, refused while it's
 * graded in a period), from the notice on Grades and the item's own page. The RPC checks the item is the teacher's and the category is the
 * item's class's.
 */
export async function saveItemCategory(courseId: string, activityId: string, categoryId: string | null): Promise<{ error?: string; retry?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (categoryId !== null && !isUuid(categoryId))) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_category", { p_activity_id: activityId, p_category_id: categoryId });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}

/** What a practice or a lab is worth in the class grade. Every other kind has its own points. */
export async function saveItemPoints(courseId: string, activityId: string, points: number): Promise<{ error?: string; retry?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || !Number.isFinite(points)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_points", { p_activity_id: activityId, p_points: points });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}
