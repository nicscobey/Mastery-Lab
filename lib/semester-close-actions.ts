"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { NO_FILTERS } from "@/lib/grade-filters";
import { getClassGrades } from "@/lib/grades-data";
import { letterFor } from "@/lib/letters";
import { getCourseGrading } from "@/lib/letters-data";
import { CLOSABLE, type Term } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

// Closing a semester: the teacher says their grades are ready (each student's
// is worked out here, now, and saved), and an admin closes or reopens it.

type Result = { error?: string; retry?: boolean };
const isTerm = (t: unknown): t is Term => CLOSABLE.includes(t as Term);

async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, args);
  if (error) return saveError(error);
  revalidatePath("/admin", "layout");
  revalidatePath("/classes", "layout");
  return {};
}

/** Every student's grade in a semester now, as their teacher sees it: scores not shared yet count too. */
async function gradesToSave(teacherId: string, courseId: string, term: Term) {
  const grades = await getClassGrades(teacherId, courseId, { period: null, unit: "all", onlyGraded: true, semester: term, filters: NO_FILTERS });
  return grades?.toSave ?? null;
}

/** "My grades are ready", and "Save them again". */
export async function markReady(courseId: string, term: Term): Promise<Result> {
  const user = await requireTeacher();
  if (!isUuid(courseId) || !isTerm(term)) return { error: RELOAD, retry: false };
  const grades = await gradesToSave(user.id, courseId, term);
  if (!grades) return { error: RELOAD, retry: false };
  return call("mark_semester_ready", { p_course_id: courseId, p_term: term, p_grades: grades });
}

export async function undoReady(courseId: string, term: Term): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !isTerm(term)) return { error: RELOAD, retry: false };
  return call("undo_semester_ready", { p_course_id: courseId, p_term: term });
}

/** "Ask to update": this student's grade as it would be now. */
export async function askToUpdate(courseId: string, term: Term, studentId: string): Promise<Result> {
  const user = await requireTeacher();
  if (!isUuid(courseId) || !isUuid(studentId) || !isTerm(term)) return { error: RELOAD, retry: false };
  const grade = (await gradesToSave(user.id, courseId, term))?.find((g) => g.student_id === studentId);
  if (!grade) return { error: RELOAD, retry: false };
  return call("request_semester_update", { p_course_id: courseId, p_term: term, p_grade: grade });
}

/** courseId null: every class that's ready, in that school year (null: this one). */
export async function closeSemester(courseId: string | null, term: Term, schoolYear: string | null = null): Promise<Result> {
  await requireUser();
  if ((courseId !== null && !isUuid(courseId)) || !isTerm(term)) return { error: RELOAD, retry: false };
  return call("close_semester", { p_course_id: courseId, p_term: term, p_school_year: schoolYear });
}

/** courseId null: every class. */
export async function reopenSemester(courseId: string | null, term: Term, schoolYear: string | null = null): Promise<Result> {
  await requireUser();
  if ((courseId !== null && !isUuid(courseId)) || !isTerm(term)) return { error: RELOAD, retry: false };
  return call("reopen_semester", { p_course_id: courseId, p_term: term, p_school_year: schoolYear });
}

export async function decideUpdate(requestId: string, approve: boolean): Promise<Result> {
  await requireUser();
  if (!isUuid(requestId) || typeof approve !== "boolean") return { error: RELOAD, retry: false };
  return call("decide_semester_update", { p_request_id: requestId, p_approve: approve });
}

/** In a closed class: "Ask to change a grade". The letter follows from the class's scale. */
export async function askToChange(courseId: string, term: Term, studentId: string, percent: number, reason: string): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(studentId) || !isTerm(term)) return { error: RELOAD, retry: false };
  if (!Number.isFinite(percent) || percent < 0 || percent > 1000) return { error: "Type the grade as a percent, such as 88.5.", retry: false };
  if (!reason.trim()) return { error: "Say why the grade should change.", retry: false };
  const g = await getCourseGrading(courseId);
  return call("ask_to_change_grade", { p_course_id: courseId, p_term: term, p_student_id: studentId, p_percent: percent, p_letter: letterFor(percent, g.show ? g : null), p_reason: reason.trim().slice(0, 500) });
}
