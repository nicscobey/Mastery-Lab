"use server";

import { getTogether } from "@/lib/grading-together-data";
import { whoText } from "@/lib/grading-together";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import type { Entry } from "@/lib/grade-entry";
import { historyLines, type HistoryRow } from "@/lib/grade-history";
import type { ShownAs } from "@/lib/grades";
import { sanitizeRich } from "@/lib/rich-text-levels";
import { createClient } from "@/lib/supabase/server";

// Typing grades and statuses in the gradebook (docs/gradebook-typing-design.md).
// The database checks who may, and saves all of it or none of it. Nothing is
// revalidated here: the page asks for itself again once the teacher pauses,
// instead of after every score.

export type EntryRow = { activityId: string; studentId: string; entry: Entry };
/** `partway`: a student has an assessment open that this would excuse. Nothing was saved. */
export type EntryResult = { error?: string; partway?: boolean };

export async function enterGrades(rows: EntryRow[]): Promise<EntryResult> {
  await requireTeacher();
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > 500) return { error: RELOAD };
  if (rows.some((r) => !isUuid(r?.activityId) || !isUuid(r?.studentId) || typeof r.entry !== "object" || r.entry === null)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_grade_entries", {
    p_rows: rows.map(({ activityId, studentId, entry }) => ({
      ...entry,
      ...(typeof entry.note === "string" ? { note: sanitizeRich(entry.note, "short") || null } : {}),
      activity_id: activityId,
      student_id: studentId,
    })),
  });
  if (error?.code === "MLPRG") return { partway: true };
  return error ? { error: saveError(error).error } : {};
}

/** The note and the history of one student's grade on one item. */
export async function gradeDetails(courseId: string, activityId: string, studentId: string, show: ShownAs): Promise<{ note: string | null; history: { at: string; text: string; who: string | null }[] } | { error: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || !isUuid(studentId)) return { error: RELOAD };
  const supabase = await createClient();
  const [mark, log, together] = await Promise.all([
    supabase.from("grade_marks").select("note").eq("activity_id", activityId).eq("student_id", studentId).maybeSingle(),
    supabase.from("grade_log").select("kind, value, logged_at, teacher_id").eq("activity_id", activityId).eq("student_id", studentId).order("id", { ascending: false }).limit(100),
    getTogether(courseId),
  ]);
  if (mark.error || log.error) return { error: "Couldn't load the note and history. Check your connection, then close this and open it again." };
  return { note: (mark.data?.note as string | null | undefined) ?? null, history: historyLines((log.data ?? []) as HistoryRow[], show).map(({ at, text, by }) => ({ at, text, who: whoText(together, by) })) };
}
