"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import type { MaterialKind } from "@/lib/materials";
import { isSubmitChoice, type SubmitChoice } from "@/lib/submit-by";
import { createClient } from "@/lib/supabase/server";

// What Materials, the Find box and a thing's Unit box change
// (docs/materials-design.md). Every write is a database RPC that checks the
// teacher; these check the shape of the input and turn errors into sentences.

export type MaterialResult = { error?: string; ok?: boolean };

const invalid = { error: RELOAD };

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

type Item = { id: string; refId: string; kind: MaterialKind; title: string };
const goodItem = (x: Item) => Boolean(x) && isUuid(x.id) && isUuid(x.refId) && typeof x.kind === "string" && typeof x.title === "string";

/** Runs one change for each thing, and names the ones it couldn't change. */
async function each(items: Item[], courseId: string, change: (item: Item) => Promise<string | null>): Promise<MaterialResult> {
  const failed: string[] = [];
  for (const item of items) {
    const problem = await change(item);
    if (problem) failed.push(items.length > 1 ? `${item.title.slice(0, 120)}: ${problem}` : problem);
  }
  refresh(courseId);
  return failed.length ? { error: failed.join(" ") } : { ok: true };
}

/** Puts things away, or brings them back. */
export async function archiveMaterials(courseId: string, items: Item[], archived: boolean): Promise<MaterialResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(items) || items.length === 0 || items.length > 200 || !items.every(goodItem) || typeof archived !== "boolean") return invalid;
  const supabase = await createClient();
  // A practice can't be without its skills: it's archived before them, and comes back after them.
  const skillsAt = archived ? 1 : -1;
  const inOrder = items.toSorted((a, b) => skillsAt * (Number(a.kind === "skill") - Number(b.kind === "skill")));
  return each(inOrder, courseId, async (i) => {
    const call =
      i.kind === "practice"
        ? supabase.rpc(archived ? "archive_review" : "unarchive_review", { p_review_id: i.refId })
        : i.kind === "skill"
          ? supabase.rpc(archived ? "archive_objective" : "unarchive_objective", { p_objective_id: i.refId })
          : i.kind === "test"
            ? supabase.rpc("set_test_archived", { p_assessment_id: i.refId, p_archived: archived })
            : i.kind === "handin"
              ? supabase.rpc("set_hand_in_archived", { p_hand_in_id: i.refId, p_archived: archived })
              : i.kind === "video"
                ? supabase.rpc("set_video_archived", { p_video_id: i.refId, p_archived: archived })
                : i.kind === "lab"
                  ? supabase.rpc("set_lab_activity_archived", { p_activity_id: i.id, p_archived: archived })
                  : i.kind === "rubric"
                    ? supabase.rpc("set_rubric_archived", { p_rubric_id: i.refId, p_archived: archived })
                    : null;
    if (!call) return "This can't be archived. Hide it, or remove it from its unit.";
    const { error } = await call;
    return error ? explain(error) : null;
  });
}

/** Moves things to the end of a unit, or to No unit (null). */
export async function moveMaterials(courseId: string, items: Item[], unitId: string | null): Promise<MaterialResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId)) || !Array.isArray(items) || items.length === 0 || items.length > 200 || !items.every(goodItem)) return invalid;
  const supabase = await createClient();
  return each(items, courseId, async (i) => {
    const { error } =
      i.kind === "skill"
        ? await supabase.rpc("move_skill", { p_objective_id: i.id, p_course_id: courseId, p_unit_id: unitId, p_position: null })
        : await supabase.rpc("move_activity", { p_activity_id: i.id, p_unit_id: unitId, p_position: null });
    return error ? explain(error) : null;
  });
}

/** Makes a unit at the end of the class and moves the things there. */
export async function moveToNewUnit(courseId: string, items: Item[], title: string): Promise<MaterialResult> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof title !== "string" || !Array.isArray(items) || !items.every(goodItem)) return invalid;
  const name = title.trim();
  if (!name) return { error: "Enter a unit name." };
  if (name.length > 120) return { error: "Keep the unit name to 120 characters or fewer." };
  const { data, error } = await (await createClient()).rpc("create_unit", { p_course_id: courseId, p_title: name });
  if (error || typeof data !== "string") return { error: error ? explain(error) : TRY_AGAIN };
  return moveMaterials(courseId, items, data);
}

/** "Mark as not finished": the teachers' own note on a hidden thing. */
export async function markNotFinished(courseId: string, activityId: string, notFinished: boolean): Promise<MaterialResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || typeof notFinished !== "boolean") return invalid;
  const { error } = await (await createClient()).rpc("set_not_finished", { p_activity_id: activityId, p_not_finished: notFinished });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return { ok: true };
}

/** How students submit these hand-ins, all at once (docs/how-submitted-design.md). */
export async function setSubmitBy(courseId: string, handInIds: string[], value: SubmitChoice): Promise<MaterialResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(handInIds) || handInIds.length === 0 || handInIds.length > 200 || !handInIds.every(isUuid) || !isSubmitChoice(value)) return invalid;
  const { error } = await (await createClient()).rpc("set_submit_by", { p_hand_in_ids: handInIds, p_value: value });
  if (error) return { error: explain(error) };
  refresh(courseId);
  return { ok: true };
}
