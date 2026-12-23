"use server";

import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

/** Class settings › "Feedback for each answer": how the switch starts on a new question. */
export async function saveAnswerFeedback(courseId: string, on: boolean): Promise<{ error?: string; retry?: boolean; ok?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof on !== "boolean") return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_answer_feedback", { p_course_id: courseId, p_on: on });
  if (error) return saveError(error);
  return { ok: true };
}
