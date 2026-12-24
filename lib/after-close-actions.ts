"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Whether students still see the questions on tests and quizzes once the
// class closes (docs/school-years-design.md §7): the class's answer, and one
// test's own. Both can change after it has closed.

async function save(fn: string, args: Record<string, unknown>, courseId: string): Promise<{ error?: string }> {
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: explain(error) };
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}

export async function showQuestionsAfterClose(courseId: string, show: boolean) {
  await requireTeacher();
  if (!isUuid(courseId) || typeof show !== "boolean") return { error: RELOAD };
  return save("show_questions_after_close", { p_course_id: courseId, p_show: show }, courseId);
}

/** null: the same as the class. */
export async function showTestQuestionsAfterClose(courseId: string, testId: string, show: boolean | null) {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || (show !== null && typeof show !== "boolean")) return { error: RELOAD };
  return save("show_test_questions_after_close", { p_assessment_id: testId, p_show: show }, courseId);
}
