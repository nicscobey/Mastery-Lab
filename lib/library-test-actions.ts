"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Questions picked from the library, while the teacher reads them
// (docs/library-design.md §8). The database picks, and checks whose test it is.
// Pressed twice, or changed in another window: nothing more happens, and the
// page shows what's on the test now.

/** `id`: the question that came. */
export type PickResult = { id?: string; error?: string };
const CHANGED = "These questions were just changed in another window. What’s here now is up to date.";

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
}

async function pick(courseId: string, fn: "swap_library_question" | "draw_library_question", args: Record<string, unknown>): Promise<PickResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { error: explain(error) };
  refresh(courseId);
  return typeof data === "string" ? { id: data } : { error: CHANGED };
}

/** Another of its skill in a question's place. */
export async function swapPicked(courseId: string, testId: string, questionId: string): Promise<PickResult> {
  await requireTeacher();
  if (![courseId, testId, questionId].every(isUuid)) return { error: RELOAD };
  return pick(courseId, "swap_library_question", { p_assessment_id: testId, p_question_id: questionId });
}

/** One more on a skill, which has `have` now. */
export async function onePicked(courseId: string, testId: string, libraryTest: string, skill: number, have: number): Promise<PickResult> {
  await requireTeacher();
  if (![courseId, testId].every(isUuid) || typeof libraryTest !== "string" || !Number.isInteger(skill) || !Number.isInteger(have)) return { error: RELOAD };
  return pick(courseId, "draw_library_question", { p_assessment_id: testId, p_test_id: libraryTest, p_skill: skill, p_have: have });
}

/** "The questions look good", said of the ones on the page. */
export async function confirmPicked(courseId: string, testId: string, shown: string[]): Promise<{ error?: string }> {
  await requireTeacher();
  if (![courseId, testId].every(isUuid) || !Array.isArray(shown) || !shown.every(isUuid)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("confirm_library_questions", { p_assessment_id: testId, p_question_ids: shown });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return data === true ? {} : { error: "Another window added questions here. They’re on the page now. Read them, then press “The questions look good” again." };
}
