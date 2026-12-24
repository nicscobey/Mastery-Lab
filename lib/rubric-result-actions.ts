"use server";

import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
import { feedbackByVersion, readDetail, type RubricDetail } from "@/lib/hand-in/feedback";
import { createClient } from "@/lib/supabase/server";

/** How each rubric row went on one hand-in, when its score is opened on Grades. `studentId`: the student an observer is looking at. Null: no rubric. */
export async function getRubricOnScore(courseId: string, assignmentId: string, studentId: string | null): Promise<{ detail?: RubricDetail | null; error?: string }> {
  await requireUser();
  if (!isUuid(courseId) || !isUuid(assignmentId) || (studentId !== null && !isUuid(studentId))) return { error: RELOAD };
  const supabase = await createClient();
  if (studentId === null) {
    const { data, error } = await supabase.rpc("my_hand_in_feedback", { p_assignment_id: assignmentId });
    // Newest first.
    return error ? { error: explain(error) } : { detail: [...feedbackByVersion(data).values()][0]?.detail ?? null };
  }
  const { data, error } = await supabase.rpc("observer_hand_in_rubric", { p_student_id: studentId, p_course_id: courseId, p_assignment_id: assignmentId });
  if (error) return { error: explain(error) };
  const score = data as { total?: number | string | null; points?: number | string } | null;
  return { detail: readDetail(data, score?.total == null ? null : Number(score.total), Number(score?.points ?? 0)) };
}
