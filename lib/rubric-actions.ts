"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { plainError } from "@/lib/hand-in/errors";
import { checkRubric, cleanStart, type Rubric, type RubricStart } from "@/lib/rubric";
import { getRubricChoices, type RubricChoices, type SharedWith } from "@/lib/rubric-data";
import { createClient } from "@/lib/supabase/server";

// A class's rubrics: making, saving, copying and sharing them. Every write is
// a database function that checks the rubric is the teacher's (20270701120000).

export type RubricResult<T = undefined> = { ok: true; value: T; error?: undefined; retry?: undefined } | { ok?: undefined; value?: undefined; error: string; retry?: boolean };

const invalid = { error: "Something on this page is out of date. Reload the page and try again.", retry: false } as const;
const refresh = (courseId: string) => revalidatePath(`/classes/${courseId}/rubrics`, "layout");

async function call<T>(name: string, args: Record<string, unknown>, courseId: string | null): Promise<RubricResult<T>> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) return plainError(error);
  if (courseId) refresh(courseId);
  return { ok: true, value: data as T };
}

/** Returns the new rubric's id. `start`: "Start my next rubric this way". */
export async function createRubric(courseId: string, value: Rubric, start: RubricStart | null): Promise<RubricResult<string>> {
  await requireTeacher();
  if (!isUuid(courseId)) return invalid;
  const rubric = checkRubric(value);
  if (typeof rubric === "string") return { error: rubric, retry: false };
  return call("create_rubric", { p_course_id: courseId, p_rubric: rubric, p_start: start ? cleanStart(start) : null }, courseId);
}

export async function saveRubric(courseId: string, id: string, value: Rubric): Promise<RubricResult> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId)) return invalid;
  const rubric = checkRubric(value);
  if (typeof rubric === "string") return { error: rubric, retry: false };
  return call("save_rubric", { p_rubric_id: id, p_rubric: rubric }, courseId);
}

/** A copy in each class; returns the copies' ids. */
export async function copyRubric(courseId: string, id: string, courseIds: string[]): Promise<RubricResult<string[]>> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId) || !Array.isArray(courseIds) || courseIds.length === 0 || !courseIds.every(isUuid)) return invalid;
  return call("copy_rubric", { p_rubric_id: id, p_course_ids: courseIds }, courseId);
}

export async function shareRubric(courseId: string, id: string, shared: SharedWith, teachers: string[]): Promise<RubricResult> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId) || !["none", "school", "some"].includes(shared) || !Array.isArray(teachers) || !teachers.every(isUuid)) return invalid;
  return call("share_rubric", { p_rubric_id: id, p_shared: shared, p_teacher_ids: shared === "some" ? teachers : [] }, courseId);
}

export async function setRubricArchived(courseId: string, id: string, archived: boolean): Promise<RubricResult> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId) || typeof archived !== "boolean") return invalid;
  return call("set_rubric_archived", { p_rubric_id: id, p_archived: archived }, courseId);
}

export async function deleteRubric(courseId: string, id: string): Promise<RubricResult> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId)) return invalid;
  return call("delete_rubric", { p_rubric_id: id }, courseId);
}

/** Puts the rubric as it is now on the work that uses it. Returns how many changed. */
export async function updateRubricUses(courseId: string, id: string): Promise<RubricResult<number>> {
  await requireTeacher();
  if (!isUuid(id) || !isUuid(courseId)) return invalid;
  const done = await call<number>("update_rubric_uses", { p_rubric_id: id }, courseId);
  if (done.ok) revalidatePath(`/classes/${courseId}`, "layout");
  return done;
}

export async function rubricChoices(courseId: string): Promise<RubricResult<RubricChoices>> {
  await requireTeacher();
  if (!isUuid(courseId)) return invalid;
  try {
    return { ok: true, value: await getRubricChoices(courseId) };
  } catch {
    return { error: "Couldn't load your rubrics. Check your connection and try again." };
  }
}
