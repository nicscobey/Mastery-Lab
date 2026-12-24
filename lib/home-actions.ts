"use server";

import { revalidatePath } from "next/cache";
import type { AttentionTarget } from "@/lib/attention";
import { validTarget } from "@/lib/attention-dismiss";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// "Dismiss" and "Put back" on Home (docs/home-news-design.md §3). The RPCs
// check that the student is the teacher's, and that a dismissal is the
// person's own.

export type DismissResult = { id: string; error?: undefined } | { id?: undefined; error: string };

const asJson = (t: AttentionTarget) => {
  switch (t.kind) {
    case "watch":
      return { kind: "watch", assignment_id: t.assignmentId };
    case "missing":
      return { kind: "missing", assignment_id: t.assignmentId };
    case "missing_lab":
      return { kind: "missing", lab_assignment_id: t.labAssignmentId };
    case "missing_test":
      return { kind: "missing", assessment_assignment_id: t.periodTestId };
    case "missing_handin":
      return { kind: "missing", hand_in_assignment_id: t.handInAssignmentId };
    case "inactive":
      return { kind: "inactive", class_id: t.periodId };
  }
};

const text = (v: unknown, most: number) => (typeof v === "string" ? v.slice(0, most) : "");

/** Everything listed about one student in one group. */
export async function dismissStudent(row: { group: "help" | "check"; key: string; studentId: string; name: string; where: string; why: string; href: string; targets: AttentionTarget[] }): Promise<DismissResult> {
  if (!row || (row.group !== "help" && row.group !== "check") || !isUuid(row.studentId) || typeof row.key !== "string") return { error: RELOAD };
  if (!Array.isArray(row.targets) || row.targets.length === 0 || row.targets.length > 200 || !row.targets.every(validTarget)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dismiss_student_from_home", {
    p_group: row.group,
    p_student_id: row.studentId,
    p_item_key: row.key.slice(0, 200),
    p_targets: row.targets.map(asJson),
    p_shown: { name: text(row.name, 200), where: text(row.where, 300), why: text(row.why, 600) },
  });
  if (error || typeof data !== "string") return { error: error ? explain(error) : RELOAD };
  revalidatePath("/", "layout");
  return { id: data };
}

/** Work to grade (a teacher's), a score or practice (a student's), or what an observer was shown about their student. */
export async function dismissItem(kind: "grading" | "score" | "practice" | "observed", key: string): Promise<DismissResult> {
  if (!["grading", "score", "practice", "observed"].includes(kind) || typeof key !== "string" || !key || key.length > 200) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("dismiss_from_home", { p_kind: kind, p_item_key: key, p_shown: {} });
  if (error || typeof data !== "string") return { error: error ? explain(error) : RELOAD };
  revalidatePath("/", "layout");
  return { id: data };
}

export async function putBack(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("put_back_on_home", { p_id: id });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}
