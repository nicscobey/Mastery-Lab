"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import type { StaffRole } from "@/lib/class-staff";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Who teaches a class with whom (docs/co-teachers-design.md). The database
// decides who may do each of these; these check the shape of the input and
// turn errors into sentences.

export type StaffResult = { error?: string };

/** What a co-teacher or helper has: their role, periods, last day, and whether students see their name. */
export type StaffChoices = {
  role: Exclude<StaffRole, "main">;
  /** Null: every period, including ones added later. */
  periodIds: string[] | null;
  /** yyyy-mm-dd, or null for all year. */
  lastDay: string | null;
  showName: boolean;
};

const ok = (c: StaffChoices) =>
  (c.role === "co_teacher" || c.role === "helper") &&
  (c.periodIds === null || (Array.isArray(c.periodIds) && c.periodIds.length > 0 && c.periodIds.every(isUuid))) &&
  (c.lastDay === null || /^\d{4}-\d\d-\d\d$/.test(c.lastDay)) &&
  typeof c.showName === "boolean";

async function call(fn: string, args: Record<string, unknown>): Promise<StaffResult> {
  await requireTeacher();
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: explain(error) };
  // Its tabs, My Classes, the menu and Home all depend on it.
  revalidatePath("/", "layout");
  return {};
}

export async function addClassTeacher(courseId: string, teacherId: string, c: StaffChoices): Promise<StaffResult> {
  if (!isUuid(courseId) || !isUuid(teacherId) || !ok(c)) return { error: RELOAD };
  return call("add_class_teacher", {
    p_course_id: courseId,
    p_teacher_id: teacherId,
    p_role: c.role,
    p_class_ids: c.periodIds,
    p_last_day: c.lastDay,
    p_show_name: c.showName,
  });
}

export async function changeClassTeacher(staffId: string, c: StaffChoices): Promise<StaffResult> {
  if (!isUuid(staffId) || !ok(c)) return { error: RELOAD };
  return call("change_class_teacher", { p_staff_id: staffId, p_role: c.role, p_class_ids: c.periodIds, p_last_day: c.lastDay, p_show_name: c.showName });
}

export async function removeClassTeacher(staffId: string): Promise<StaffResult> {
  if (!isUuid(staffId)) return { error: RELOAD };
  return call("remove_class_teacher", { p_staff_id: staffId });
}

export async function handOverClass(courseId: string, teacherId: string): Promise<StaffResult> {
  if (!isUuid(courseId) || !isUuid(teacherId)) return { error: RELOAD };
  return call("hand_over_class", { p_course_id: courseId, p_teacher_id: teacherId });
}

export async function leaveClass(courseId: string): Promise<StaffResult> {
  if (!isUuid(courseId)) return { error: RELOAD };
  const done = await call("leave_class", { p_course_id: courseId });
  if (done.error) return done;
  redirect("/classes");
}

export async function dismissClassNotice(courseId: string): Promise<StaffResult> {
  if (!isUuid(courseId)) return { error: RELOAD };
  return call("dismiss_class_notice", { p_course_id: courseId });
}

export async function setClassWorkOnHome(courseId: string, on: boolean): Promise<StaffResult> {
  if (!isUuid(courseId) || typeof on !== "boolean") return { error: RELOAD };
  return call("set_class_work_on_home", { p_course_id: courseId, p_on: on });
}
