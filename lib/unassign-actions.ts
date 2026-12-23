"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Taking an assignment back (docs/safer-assign-design.md): Undo right after
// assigning, and a period's Unassign button. The database refuses once a
// student has started (unassign_period).

export type WorkKind = "practice" | "test" | "lab" | "video" | "handin";
const KINDS: readonly WorkKind[] = ["practice", "test", "lab", "video", "handin"];

/** Takes the work back from each of these assigned periods; says which couldn't be and why. */
export async function unassignPeriods(courseId: string, kind: WorkKind, assignmentIds: string[]): Promise<{ error?: string } | undefined> {
  await requireTeacher();
  if (!isUuid(courseId) || !KINDS.includes(kind) || !Array.isArray(assignmentIds) || assignmentIds.length === 0 || assignmentIds.length > 50 || !assignmentIds.every(isUuid)) {
    return { error: RELOAD };
  }
  const supabase = await createClient();
  const failed: string[] = [];
  for (const id of assignmentIds) {
    const { error } = await supabase.rpc("unassign_period", { p_kind: kind, p_assignment_id: id });
    if (error) failed.push(explain(error));
  }
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  revalidatePath("/labs", "layout");
  if (failed.length === 0) return undefined;
  const lead = assignmentIds.length > 1 && failed.length < assignmentIds.length ? `${failed.length} of ${assignmentIds.length} periods still ${failed.length === 1 ? "has" : "have"} it. ` : "";
  return { error: `${lead}${[...new Set(failed)].join(" ")}` };
}

const TARGET = { practice: "review_id", test: "assessment_id", video: "video_id", handin: "hand_in_id", lab: "id" } as const;

/** Is this item's unit hidden from students right now? Assigning doesn't show the unit. */
export async function unitHidden(courseId: string, kind: WorkKind, itemId: string): Promise<boolean> {
  await requireTeacher();
  if (!isUuid(courseId) || !KINDS.includes(kind) || !isUuid(itemId)) return false;
  const supabase = await createClient();
  const { data } = await supabase.from("activities").select("units(hidden, shows_at)").eq("course_id", courseId).eq(TARGET[kind], itemId).maybeSingle();
  const unit = data?.units as unknown as { hidden: boolean; shows_at: string | null } | null | undefined;
  return Boolean(unit && (unit.hidden || (unit.shows_at && Date.parse(unit.shows_at) > Date.now())));
}
