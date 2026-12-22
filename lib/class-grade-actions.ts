"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

/**
 * Any class item's gradebook category (null = Not graded), from the notice on
 * Grades. The RPC checks the item is the teacher's and the category is the
 * item's class's.
 */
export async function saveItemCategory(courseId: string, activityId: string, categoryId: string | null): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (categoryId !== null && !isUuid(categoryId))) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_category", { p_activity_id: activityId, p_category_id: categoryId });
  if (error) return { error: saveError(error).error };
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}
