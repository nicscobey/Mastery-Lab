"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { toLatePolicyState, type LatePolicy, type LatePolicyState } from "@/lib/late-policy";
import { classPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Class settings › Late and missing work (docs/one-page-builder-design.md §8.1,
// §9.2) and per-student waivers. The form saves as it's typed, as a draft that
// changes no grade; "Apply to N grades" is the one explicit Apply in the app.

export type LatePolicyResult = { error?: string; retry?: boolean; state?: LatePolicyState };

function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

const validPolicy = (p: LatePolicy) =>
  p &&
  typeof p.missing_on === "boolean" &&
  typeof p.late_on === "boolean" &&
  [p.missing_percent, p.late_percent, p.lowest_percent].every((n) => typeof n === "number" && Number.isFinite(n)) &&
  (p.late_interval === "day" || p.late_interval === "hour");

/** Saves the form as a draft (no grade changes). Returns the new state, with how many grades an Apply would change. */
export async function saveLatePolicyDraft(courseId: string, policy: LatePolicy): Promise<LatePolicyResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !validPolicy(policy)) return { error: "Invalid request.", retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_late_policy_draft", {
    p_course_id: courseId,
    p_policy: {
      missing_on: policy.missing_on,
      missing_percent: policy.missing_percent,
      late_on: policy.late_on,
      late_percent: policy.late_percent,
      late_interval: policy.late_interval,
      lowest_percent: policy.lowest_percent,
    },
  });
  if (error) return plain(error);
  return { state: toLatePolicyState(data) };
}

/** "Undo changes": forgets the draft. */
export async function discardLatePolicyDraft(courseId: string): Promise<LatePolicyResult> {
  await requireTeacher();
  if (!isUuid(courseId)) return { error: "Invalid request.", retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("discard_late_policy_draft", { p_course_id: courseId });
  if (error) return plain(error);
  return { state: toLatePolicyState(data) };
}

/** "Apply to N grades": the draft becomes the class policy; every grade page shows it at once. */
export async function applyLatePolicy(courseId: string): Promise<LatePolicyResult> {
  await requireTeacher();
  if (!isUuid(courseId)) return { error: "Invalid request.", retry: false };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("apply_late_policy", { p_course_id: courseId });
  if (error) return plain(error);
  revalidatePath(classPath(courseId), "layout");
  return { state: toLatePolicyState(data) };
}

export type WaiverKind = "practice" | "lab" | "assessment" | "video";

/** Waive (or stop waiving) the late deduction for one student on one item in a period. */
export async function setLateWaiver(
  courseId: string,
  kind: WaiverKind,
  itemId: string,
  studentId: string,
  waived: boolean,
): Promise<{ error?: string; ok?: boolean }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(itemId) || !isUuid(studentId) || !["practice", "lab", "assessment", "video"].includes(kind) || typeof waived !== "boolean") {
    return { error: "Invalid request." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_late_waiver", {
    p_kind: kind,
    p_item_id: itemId,
    p_student_id: studentId,
    p_waived: waived,
  });
  if (error) return { error: plain(error).error };
  revalidatePath(classPath(courseId), "layout");
  return { ok: true };
}
