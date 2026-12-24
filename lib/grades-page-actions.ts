"use server";

import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD, saveError } from "@/lib/db-errors";
import { toComparison, type ScoreComparison } from "@/lib/score-comparison";
import { createClient } from "@/lib/supabase/server";

// The Grades page's own actions (docs/grades-page-design.md). The database
// checks who's asking: a student reads their own classes, an observer only
// those of a student they're linked to.

/** How the class did on one score: five numbers, never anyone's score. `studentId`: the student an observer is looking at. */
export async function getScoreComparison(courseId: string, activityId: string, studentId: string | null): Promise<{ comparison?: ScoreComparison; error?: string }> {
  await requireUser();
  if (!isUuid(courseId) || !isUuid(activityId) || (studentId !== null && !isUuid(studentId))) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } =
    studentId === null
      ? await supabase.rpc("my_score_comparison", { p_course_id: courseId, p_activity_id: activityId })
      : await supabase.rpc("observer_score_comparison", { p_student_id: studentId, p_course_id: courseId, p_activity_id: activityId });
  if (error) return { error: explain(error) };
  return { comparison: toComparison(data) };
}

/** Hides or shows class comparisons on every score, for the person asking only. */
export async function setHideComparisons(hide: boolean): Promise<{ error?: string }> {
  await requireUser();
  if (typeof hide !== "boolean") return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_hide_comparisons", { p_hide: hide });
  return error ? { error: explain(error) } : {};
}

/** The student has seen their scores: nothing here is "New" next time. */
export async function markGradesSeen(courseId: string): Promise<void> {
  await requireUser();
  if (!isUuid(courseId)) return;
  const supabase = await createClient();
  await supabase.rpc("mark_grades_seen", { p_course_id: courseId });
}

/** Whether a class shows how it did on each score. The database checks the class is the caller's. */
export async function setScoreComparison(courseId: string, on: boolean): Promise<{ error?: string; retry?: boolean; ok?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof on !== "boolean") return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_score_comparison", { p_course_id: courseId, p_on: on });
  if (error) return saveError(error);
  return { ok: true };
}
