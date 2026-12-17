"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { AttentionTarget } from "@/lib/attention";
import { dismissTarget, validTarget } from "@/lib/attention-dismiss";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { classStudentsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// The Students tab and one student's page (docs/redesign-phase-4-plan.md).
// Every write goes through a database function that checks the class is the
// teacher's.

export type StudentState = { error?: string; saved?: boolean } | undefined;

/** Every class page and Home show students (roster, needs attention). */
function refresh() {
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/** Extra time on every test in this class: "" (None), "1.5" or "2". */
export async function setExtraTime(
  courseId: string,
  studentId: string,
  _previous: StudentState,
  formData: FormData,
): Promise<StudentState> {
  if (!isUuid(courseId) || !isUuid(studentId)) return { error: "Invalid request." };
  const value = String(formData.get("extraTime") ?? "");
  if (!["", "1.5", "2"].includes(value)) return { error: "Choose None, 1.5× or 2×." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_extra_time", {
    p_course_id: courseId,
    p_student_id: studentId,
    p_multiplier: value === "" ? null : Number(value),
  });
  if (error) return { error: explain(error) };
  refresh();
  return { saved: true };
}

/** Moves the student from one period of the class to another (practices both have continue there; the old record stays). */
export async function changePeriod(
  courseId: string,
  studentId: string,
  fromPeriodId: string,
  _previous: StudentState,
  formData: FormData,
): Promise<StudentState> {
  const to = String(formData.get("period") ?? "");
  if (![courseId, studentId, fromPeriodId].every(isUuid) || !isUuid(to)) return { error: "Choose a period." };
  if (to === fromPeriodId) return undefined;
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_student_period", {
    p_student_id: studentId,
    p_from_class_id: fromPeriodId,
    p_to_class_id: to,
  });
  if (error) return { error: explain(error) };
  refresh();
  return { saved: true };
}

/** Removes the student from every period of the class they're active in. Their work is kept. */
export async function removeFromClass(courseId: string, studentId: string): Promise<StudentState> {
  if (!isUuid(courseId) || !isUuid(studentId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { data: periods, error: readError } = await supabase.from("classes").select("id").eq("course_id", courseId);
  if (readError) return { error: "That couldn't be saved. Please try again." };
  const { data: active } = await supabase
    .from("class_enrollments")
    .select("class_id")
    .eq("student_id", studentId)
    .eq("status", "active")
    .in("class_id", (periods ?? []).map((p) => p.id));
  for (const row of active ?? []) {
    const { error } = await supabase.rpc("remove_student", { p_class_id: row.class_id, p_student_id: studentId });
    if (error) return { error: explain(error) };
  }
  refresh();
  redirect(classStudentsPath(courseId));
}

/** Adds a removed student back to the period they left. */
export async function restoreToPeriod(courseId: string, periodId: string, studentId: string): Promise<StudentState> {
  if (![courseId, periodId, studentId].every(isUuid)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("restore_student", { p_class_id: periodId, p_student_id: studentId });
  if (error) return { error: explain(error) };
  refresh();
  return undefined;
}

/**
 * Mark as helped: clears the flags showing now (phase 4 decision 3), watch
 * flags and missing or inactive alike. Each is dismissed as "Dismiss" does,
 * so a new flag later still appears.
 */
export async function markHelped(courseId: string, studentId: string, targets: AttentionTarget[]): Promise<StudentState> {
  if (!isUuid(courseId) || !isUuid(studentId) || !Array.isArray(targets) || !targets.every(validTarget)) {
    return { error: "Invalid request." };
  }
  const supabase = await createClient();
  const seen = new Set<string>();
  for (const target of targets) {
    const key = JSON.stringify(target);
    if (seen.has(key)) continue;
    seen.add(key);
    const { error } = await dismissTarget(supabase, studentId, target);
    if (error) return { error: "That couldn't be saved. Please try again." };
  }
  refresh();
  return undefined;
}
