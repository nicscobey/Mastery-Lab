"use server";

import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import type { ScoreLine } from "@/lib/grading-together";
import { createClient } from "@/lib/supabase/server";

/** Says whose work I have open (null: nobody's), and answers who else has which student's: student id to name. */
export async function sayGrading(activityId: string, studentId: string | null): Promise<Record<string, string>> {
  await requireTeacher();
  if (!isUuid(activityId) || (studentId !== null && !isUuid(studentId))) return {};
  const { data, error } = await (await createClient()).rpc("grading_open", { p_activity_id: activityId, p_student_id: studentId });
  // Only a courtesy: grading goes on without it.
  if (error) return {};
  return Object.fromEntries(((data ?? []) as { student_id: string; name: string }[]).map((r) => [r.student_id, r.name]));
}

/** Every change to a hand-in's score, oldest first; null if it didn't load. */
export async function handInHistory(versionId: string): Promise<ScoreLine[] | null> {
  await requireTeacher();
  if (!isUuid(versionId)) return null;
  const { data, error } = await (await createClient()).rpc("hand_in_history", { p_version_id: versionId });
  if (error) return null;
  return ((data ?? []) as (Omit<ScoreLine, "total"> & { total: number | null })[]).map((l) => ({ ...l, total: l.total === null ? null : Number(l.total) }));
}
