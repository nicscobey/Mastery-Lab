"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { skillPath } from "@/lib/paths";
import { madeWith, sentBefore } from "@/lib/sent-before";
import { createClient } from "@/lib/supabase/server";

// Units, placing practice and skills, and sharing and copying skills
// (docs/navigation-redesign-tech.md, phase 2). Every write is a database RPC
// that checks ownership and the same-class rules; these validate the shape
// of the input and turn errors into sentences.

export type UnitState = { error?: string; saved?: boolean } | undefined;

/** Everything under the class (Overview, Units, skills, periods) and My Classes. */
function refresh(...courseIds: string[]) {
  for (const id of courseIds) revalidatePath(`/classes/${id}`, "layout");
  revalidatePath("/classes");
}

const ok = (...ids: (string | null)[]) => ids.every((id) => id === null || isUuid(id));
const invalid = { error: RELOAD };

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  return { data, error: error ? explain(error) : null };
}

function readTitle(formData: FormData): string | { error: string } {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return { error: "Enter a unit name." };
  if (title.length > 120) return { error: "Keep the unit name to 120 characters or fewer." };
  return title;
}

export async function createUnit(courseId: string, _previous: UnitState, formData: FormData): Promise<UnitState> {
  if (!ok(courseId)) return invalid;
  const title = readTitle(formData);
  if (typeof title !== "string") return title;
  // Try again, after the first try made it and its answer got lost.
  const since = sentBefore(formData);
  const made = since ? await madeWith(await createClient(), "units", { course_id: courseId, title }, since) : [];
  if (!made.length) {
    const { error } = await rpc("create_unit", { p_course_id: courseId, p_title: title });
    if (error) return { error };
  }
  refresh(courseId);
  return { saved: true };
}

export async function renameUnit(courseId: string, unitId: string, _previous: UnitState, formData: FormData): Promise<UnitState> {
  if (!ok(courseId, unitId)) return invalid;
  const title = readTitle(formData);
  if (typeof title !== "string") return title;
  const { error } = await rpc("rename_unit", { p_unit_id: unitId, p_title: title });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Its things move to the end of another unit, or to No unit (null). */
export async function deleteUnit(courseId: string, unitId: string, intoUnitId: string | null): Promise<UnitState> {
  if (!ok(courseId, unitId, intoUnitId)) return invalid;
  const { error } = await rpc("delete_unit_into", { p_unit_id: unitId, p_into_unit_id: intoUnitId });
  if (error) return { error };
  refresh(courseId);
  return undefined;
}

export async function reorderUnits(courseId: string, unitIds: string[]): Promise<UnitState> {
  if (!ok(courseId) || !Array.isArray(unitIds) || !unitIds.every(isUuid)) return invalid;
  const { error } = await rpc("reorder_units", { p_course_id: courseId, p_unit_ids: unitIds });
  if (error) return { error };
  refresh(courseId);
  return undefined;
}

/** Null unit: no unit is marked Current. */
export async function setCurrentUnit(courseId: string, unitId: string | null): Promise<UnitState> {
  if (!ok(courseId, unitId)) return invalid;
  const { error } = await rpc("set_current_unit", { p_course_id: courseId, p_unit_id: unitId });
  if (error) return { error };
  refresh(courseId);
  return undefined;
}

/** Null unit = No unit; null position = last. */
export async function moveActivity(
  courseId: string,
  activityId: string,
  unitId: string | null,
  position: number | null,
): Promise<UnitState> {
  if (!ok(courseId, activityId, unitId) || (position !== null && !Number.isInteger(position))) return invalid;
  const { error } = await rpc("move_activity", { p_activity_id: activityId, p_unit_id: unitId, p_position: position });
  if (error) return { error };
  refresh(courseId);
  return undefined;
}

export async function moveSkill(
  courseId: string,
  skillId: string,
  unitId: string | null,
  position: number | null,
): Promise<UnitState> {
  if (!ok(courseId, skillId, unitId) || (position !== null && !Number.isInteger(position))) return invalid;
  const { error } = await rpc("move_skill", {
    p_objective_id: skillId,
    p_course_id: courseId,
    p_unit_id: unitId,
    p_position: position,
  });
  if (error) return { error };
  refresh(courseId);
  return undefined;
}

// Sharing and copying ----------------------------------------------------------

/** Form field "course": the class to share with. It lands in that class's No unit. */
export async function shareSkill(courseId: string, skillId: string, _previous: UnitState, formData: FormData): Promise<UnitState> {
  const target = String(formData.get("course") ?? "");
  if (!ok(courseId, skillId) || !isUuid(target)) return { error: "Choose a class." };
  const { error } = await rpc("share_skill", { p_objective_id: skillId, p_course_id: target, p_unit_id: null });
  if (error) return { error };
  refresh(courseId, target);
  return { saved: true };
}

/** Stop sharing with one class. From that class's own page, go back to the skill's home. */
export async function unshareSkill(courseId: string, skillId: string, fromCourseId: string, homeCourseId: string): Promise<UnitState> {
  if (!ok(courseId, skillId, fromCourseId, homeCourseId)) return invalid;
  const { error } = await rpc("unshare_skill", { p_objective_id: skillId, p_course_id: fromCourseId });
  if (error) return { error };
  refresh(courseId, fromCourseId, homeCourseId);
  if (fromCourseId === courseId) redirect(skillPath(homeCourseId, skillId));
  return undefined;
}

/** Form field "course": the class to copy into. Opens the copy. */
export async function copySkill(courseId: string, skillId: string, _previous: UnitState, formData: FormData): Promise<UnitState> {
  const target = String(formData.get("course") ?? "");
  if (!ok(courseId, skillId) || !isUuid(target)) return { error: "Choose a class." };
  const { data, error } = await rpc("copy_skill", { p_objective_id: skillId, p_course_id: target, p_unit_id: null });
  if (error || typeof data !== "string") return { error: error ?? TRY_AGAIN };
  refresh(courseId, target);
  redirect(skillPath(target, data));
}
