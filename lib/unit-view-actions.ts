"use server";

import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";
import type { UnitView } from "@/lib/unit-weeks";

// Class settings › "Students see units as" and "Let students switch views"
// (docs/units-page-design.md §3). Students get the class's view, and can
// switch only if the class lets them. The database checks the class is the
// caller's and refuses any other value.

export async function setStudentUnitView(courseId: string, view: UnitView): Promise<{ error?: string; retry?: boolean; ok?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || (view !== "list" && view !== "week")) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_student_unit_view", { p_course_id: courseId, p_view: view });
  if (error) return saveError(error);
  return { ok: true };
}

export async function setStudentUnitViewSwitch(courseId: string, allowed: boolean): Promise<{ error?: string; retry?: boolean; ok?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof allowed !== "boolean") return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_student_unit_view_switch", { p_course_id: courseId, p_allowed: allowed });
  if (error) return saveError(error);
  return { ok: true };
}
