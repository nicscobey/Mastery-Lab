import { io } from "next/cache";
import { notesByStudent, toNote, type StudentNote } from "@/lib/student-notes";
import { createClient } from "@/lib/supabase/server";

// Private notes about students (docs/co-teachers-design.md §6). The table
// can't be read; these functions answer each teacher with what they may see.

async function ask(fn: string, args: Record<string, string>) {
  await io();
  const { data, error } = await (await createClient()).rpc(fn, args);
  if (error) throw new Error("Could not load your notes.");
  return data ?? [];
}

export const getStudentNotes = async (courseId: string, studentId: string): Promise<StudentNote[]> =>
  ((await ask("student_notes_of", { p_course_id: courseId, p_student_id: studentId })) as Parameters<typeof toNote>[0][]).map(toNote);

/** How many I can read on each student of a class. */
export const getNoteCounts = async (courseId: string): Promise<Record<string, number>> =>
  Object.fromEntries(((await ask("student_note_counts", { p_course_id: courseId })) as { student_id: string; notes: number }[]).map((r) => [r.student_id, Number(r.notes)]));

/** The notes I asked to see while I grade, by student. */
export const getGradingNotes = async (courseId: string): Promise<Record<string, StudentNote[]>> =>
  notesByStudent((await ask("notes_while_grading", { p_course_id: courseId })) as Parameters<typeof notesByStudent>[0]);
