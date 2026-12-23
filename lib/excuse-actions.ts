"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { classPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Excused work (docs/letter-grades-semesters-design.md): one student's
// practice, lab, assessment, video or hand-in that doesn't count, whatever
// they scored. The score is kept, so "Stop excusing" brings it back.

/** inProgress: the student is partway through this assessment, so nothing changed yet; send handIn to go ahead. */
export type ExcuseResult = { error?: string; inProgress?: boolean };

export async function setWorkExcused(
  courseId: string,
  activityId: string,
  studentId: string,
  excused: boolean,
  handIn = false,
): Promise<ExcuseResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || !isUuid(studentId) || typeof excused !== "boolean" || typeof handIn !== "boolean") {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_work_excused", {
    p_activity_id: activityId,
    p_student_id: studentId,
    p_excused: excused,
    p_hand_in: handIn,
  });
  if (error) return { error: saveError(error).error };
  if ((data as { in_progress?: boolean } | null)?.in_progress) return { inProgress: true };
  revalidatePath(classPath(courseId), "layout");
  return {};
}
