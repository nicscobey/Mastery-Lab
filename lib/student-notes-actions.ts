"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { classPath } from "@/lib/paths";
import { NOTE_MAX, type StudentNote } from "@/lib/student-notes";
import { createClient } from "@/lib/supabase/server";

// Private notes about a student. The database decides who may, and who sees them.

export type NoteResult = { error?: string };

async function call(courseId: string, fn: string, args: Record<string, unknown>): Promise<NoteResult> {
  await requireTeacher();
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: explain(error) };
  revalidatePath(classPath(courseId), "layout");
  return {};
}

/** `again`: a deleted note put back, with the time it had. */
export async function addNote(courseId: string, studentId: string, body: string, shared: boolean, again?: Pick<StudentNote, "createdAt" | "pinned">): Promise<NoteResult> {
  if (!isUuid(courseId) || !isUuid(studentId) || typeof body !== "string" || typeof shared !== "boolean") return { error: RELOAD };
  if (!body.trim()) return { error: "Write the note first." };
  if (body.trim().length > NOTE_MAX) return { error: `A note can be up to ${NOTE_MAX.toLocaleString("en-US")} characters.` };
  if (again && (typeof again.pinned !== "boolean" || Number.isNaN(Date.parse(again.createdAt)))) return { error: RELOAD };
  return call(courseId, "add_student_note", {
    p_course_id: courseId,
    p_student_id: studentId,
    p_body: body,
    p_shared: shared,
    p_pinned: again?.pinned ?? false,
    p_written_at: again?.createdAt ?? null,
  });
}

export async function deleteNote(courseId: string, noteId: string): Promise<NoteResult> {
  if (!isUuid(courseId) || !isUuid(noteId)) return { error: RELOAD };
  return call(courseId, "delete_student_note", { p_note_id: noteId });
}

export async function showNoteWhileGrading(courseId: string, noteId: string, on: boolean): Promise<NoteResult> {
  if (!isUuid(courseId) || !isUuid(noteId) || typeof on !== "boolean") return { error: RELOAD };
  return call(courseId, "show_note_while_grading", { p_note_id: noteId, p_on: on });
}
