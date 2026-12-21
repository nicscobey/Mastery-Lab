import type { AttentionTarget } from "@/lib/attention";
import { isUuid } from "@/lib/classes";
import type { createClient } from "@/lib/supabase/server";

// Shared by Dismiss and Mark as helped (server actions). Not an action file:
// these take a database client and must not be callable from the browser.

/** A target from the client, checked before it reaches the database. */
export function validTarget(target: AttentionTarget): boolean {
  if (!target || typeof target !== "object") return false;
  if (target.kind === "watch") return target.assignmentId === null || isUuid(target.assignmentId);
  if (target.kind === "missing") return isUuid(target.assignmentId);
  if (target.kind === "missing_lab") return isUuid(target.labAssignmentId);
  if (target.kind === "missing_test") return isUuid(target.periodTestId);
  if (target.kind === "missing_handin") return isUuid(target.handInAssignmentId);
  if (target.kind === "inactive") return isUuid(target.periodId);
  return false;
}

/** The RPC for a target: dismiss_watch, or dismiss_attention for missing (practice, lab or test) and inactive. */
export async function dismissTarget(supabase: Awaited<ReturnType<typeof createClient>>, studentId: string, target: AttentionTarget) {
  if (target.kind === "watch") {
    return supabase.rpc("dismiss_watch", { p_student_id: studentId, p_assignment_id: target.assignmentId });
  }
  if (target.kind === "missing_lab") {
    return supabase.rpc("dismiss_attention", {
      p_student_id: studentId,
      p_kind: "missing",
      p_assignment_id: null,
      p_class_id: null,
      p_lab_assignment_id: target.labAssignmentId,
    });
  }
  if (target.kind === "missing_handin") {
    return supabase.rpc("dismiss_hand_in_attention", { p_student_id: studentId, p_hand_in_assignment_id: target.handInAssignmentId });
  }
  if (target.kind === "missing_test") {
    return supabase.rpc("dismiss_attention", {
      p_student_id: studentId,
      p_kind: "missing",
      p_assignment_id: null,
      p_class_id: null,
      p_assessment_assignment_id: target.periodTestId,
    });
  }
  return supabase.rpc("dismiss_attention", {
    p_student_id: studentId,
    p_kind: target.kind,
    p_assignment_id: target.kind === "missing" ? target.assignmentId : null,
    p_class_id: target.kind === "inactive" ? target.periodId : null,
  });
}
