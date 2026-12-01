"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Grading writes. Every rule (graded only, deadlines passed, eligibility,
// results immutable, overrides need a reason) is enforced by the RPCs.

export type FormState = { error?: string; saved?: boolean } | undefined;

export type FinalizeSummary = {
  finalized: number;
  alreadyFinalized: number;
  pending: number;
  ineligible: number;
  mismatches: number;
};

const isIso = (v: string) => v !== "" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

function refresh(assignmentId: string) {
  revalidatePath(`/assignments/${assignmentId}`);
  revalidatePath("/");
}

export async function finalizeGrades(
  assignmentId: string,
): Promise<{ ok: true; summary: FinalizeSummary } | { ok: false; error: string }> {
  if (!isUuid(assignmentId)) return { ok: false, error: "Invalid request." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("finalize_assignment", { p_assignment_id: assignmentId });
  if (error || !data) return { ok: false, error: error ? explain(error) : "Something went wrong." };
  const r = data as Record<string, number>;
  refresh(assignmentId);
  return {
    ok: true,
    summary: {
      finalized: Number(r.finalized),
      alreadyFinalized: Number(r.already_finalized),
      pending: Number(r.pending),
      ineligible: Number(r.ineligible),
      mismatches: Number(r.mismatches),
    },
  };
}

export async function extendStudentDeadline(
  assignmentId: string,
  studentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const dueAt = String(formData.get("dueAt") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!isUuid(assignmentId) || !isUuid(studentId)) return { error: "Invalid request." };
  if (!isIso(dueAt)) return { error: "Enter the new deadline." };
  if (!reason) return { error: "Enter a reason. Only you can see it." };
  if (reason.length > 1000) return { error: "Keep the reason to 1,000 characters or fewer." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("extend_student_deadline", {
    p_assignment_id: assignmentId,
    p_student_id: studentId,
    p_new_due_at: dueAt,
    p_reason: reason,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

/** Records an adjusted grade, or (clear = true) removes the adjustment. */
export async function adjustGrade(
  assignmentId: string,
  studentId: string,
  clear: boolean,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const raw = String(formData.get("pct") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  const explanation = String(formData.get("explanation") ?? "").trim();
  if (!isUuid(assignmentId) || !isUuid(studentId)) return { error: "Invalid request." };
  let pct: number | null = null;
  if (!clear) {
    pct = Number(raw);
    if (raw === "" || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      return { error: "Enter a grade from 0 to 100." };
    }
    pct = Math.round(pct * 100) / 100;
  }
  if (!reason) return { error: "Enter a reason. Only you can see it." };
  if (reason.length > 2000) return { error: "Keep the reason to 2,000 characters or fewer." };
  if (explanation.length > 2000) return { error: "Keep the note to 2,000 characters or fewer." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("override_grade", {
    p_assignment_id: assignmentId,
    p_student_id: studentId,
    p_override_pct: pct,
    p_internal_reason: reason,
    p_student_explanation: clear ? "" : explanation,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}

export async function acknowledgeFlag(
  assignmentId: string,
  studentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const note = String(formData.get("note") ?? "").trim();
  if (!isUuid(assignmentId) || !isUuid(studentId)) return { error: "Invalid request." };
  if (!note) return { error: "Enter a note about what you checked." };
  if (note.length > 2000) return { error: "Keep the note to 2,000 characters or fewer." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("acknowledge_result_discrepancy", {
    p_assignment_id: assignmentId,
    p_student_id: studentId,
    p_note: note,
  });
  if (error) return { error: explain(error) };
  refresh(assignmentId);
  return { saved: true };
}
