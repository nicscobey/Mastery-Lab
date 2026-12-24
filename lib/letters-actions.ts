"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { fromLetters, type OwnLetters } from "@/lib/letters";
import { createClient } from "@/lib/supabase/server";

// Letter grades: an admin's settings for the school or one class, and a
// teacher's switch for their class. The database checks who's asking and that
// the scale is whole.

type Result = { error?: string; retry?: boolean };

async function admin(name: string, args: Record<string, unknown>, courseId: string | null): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, { p_course_id: courseId, ...args });
  if (error) return saveError(error);
  revalidatePath("/admin", "layout");
  return {};
}

/** Saves a change, not applied yet. courseId null: the school's. */
export async function saveGradingDraft(courseId: string | null, settings: OwnLetters): Promise<Result> {
  return admin("save_grading_draft", { p_settings: fromLetters(settings) }, courseId);
}
export async function applyGrading(courseId: string | null): Promise<Result> {
  const r = await admin("apply_grading", {}, courseId);
  if (!r.error) revalidatePath("/classes", "layout");
  return r;
}
export async function undoGradingDraft(courseId: string | null): Promise<Result> {
  return admin("undo_grading_draft", {}, courseId);
}
export async function clearCourseGrading(courseId: string): Promise<Result> {
  const r = await admin("clear_course_grading", {}, courseId);
  if (!r.error) revalidatePath("/classes", "layout");
  return r;
}

/** The class's "Show letter grades". */
export async function setCourseLetters(courseId: string, on: boolean): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof on !== "boolean") return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_letters", { p_course_id: courseId, p_on: on });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}
