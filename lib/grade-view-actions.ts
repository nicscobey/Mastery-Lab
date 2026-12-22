"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { COURSE_GRADE_VIEWS, type CourseGradeView, type GradeView } from "@/lib/grade-view";
import { createClient } from "@/lib/supabase/server";

type Result = { error?: string; retry?: boolean; ok?: boolean };

/** The class's default for the Grades page. The database checks the class is the caller's. */
export async function setCourseGradeView(courseId: string, view: CourseGradeView): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !COURSE_GRADE_VIEWS.some((v) => v.id === view)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_grade_view", { p_course_id: courseId, p_view: view });
  if (error) return saveError(error);
  return { ok: true };
}

/** Whether the Grades page groups students by period. */
export async function setGradesByPeriod(courseId: string, on: boolean): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof on !== "boolean") return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_course_grades_by_period", { p_course_id: courseId, p_on: on });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}/grades`);
  return { ok: true };
}

/** One item's own choice; the class's default clears it. */
export async function setItemGradeView(courseId: string, activityId: string, view: GradeView): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (view !== "percent" && view !== "points")) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_grade_view", { p_activity_id: activityId, p_view: view });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}/grades`);
  return { ok: true };
}
