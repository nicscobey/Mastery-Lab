"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { allowedSheets } from "@/lib/reference-sheets/registry";
import { createClient } from "@/lib/supabase/server";

// Times arrive as ISO strings: the browser converts the teacher's local
// date-time inputs before submitting. Every rule (published review, pool
// size, graded deadlines only move later, settings locked after the first
// attempt) is enforced by the database RPCs.

export type FormState = { error?: string; saved?: boolean } | undefined;

const isIso = (v: string) => v !== "" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

function refresh(assignment: { id?: string; classId?: string; reviewId?: string }) {
  if (assignment.id) revalidatePath(`/assignments/${assignment.id}`);
  if (assignment.classId) revalidatePath(`/classes/${assignment.classId}`);
  if (assignment.reviewId) revalidatePath(`/reviews/${assignment.reviewId}`);
}

/** The checked "Reference sheets allowed" boxes; ids not in the registry are dropped. */
function readReferenceSheets(formData: FormData) {
  return allowedSheets(formData.getAll("referenceSheets"));
}

function readQuestionsPerAttempt(formData: FormData): number | null {
  const n = Number(formData.get("questionsPerAttempt"));
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
}

export async function createAssignment(
  reviewId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const classId = String(formData.get("classId") ?? "");
  const mode = String(formData.get("mode") ?? "");
  const opensAt = String(formData.get("opensAt") ?? "");
  const dueAt = String(formData.get("dueAt") ?? "");
  const perAttempt = readQuestionsPerAttempt(formData);
  const sheets = readReferenceSheets(formData);

  if (!isUuid(reviewId)) return { error: "Invalid request." };
  if (!isUuid(classId)) return { error: "Choose a class." };
  if (mode !== "formative" && mode !== "graded") return { error: "Choose practice or graded." };
  if (opensAt !== "" && !isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  if (mode === "graded" && dueAt === "") return { error: "Graded assignments need a due date." };
  if (perAttempt === null) return { error: "Questions per attempt must be a whole number from 1 to 50." };
  const opens = opensAt || new Date().toISOString();
  if (dueAt !== "" && Date.parse(dueAt) <= Date.parse(opens)) {
    return { error: "The due date must be after the opening time." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_assignment", {
    p_review_id: reviewId,
    p_class_id: classId,
    p_mode: mode,
    p_opens_at: opens,
    p_due_at: dueAt || null,
    p_questions_per_attempt: perAttempt,
  });
  if (error || typeof data !== "string") return { error: error ? explain(error) : "Something went wrong." };
  if (sheets.length > 0) {
    // A second call (create_assignment is unchanged). If it fails, the
    // assignment still exists and its page shows no sheets allowed, to set there.
    await supabase.rpc("set_assignment_reference_sheets", { p_assignment_id: data, p_sheet_ids: sheets });
  }
  refresh({ id: data, classId, reviewId });
  redirect(`/assignments/${data}`);
}

export async function updateAssignment(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const opensAt = String(formData.get("opensAt") ?? "");
  const perAttempt = readQuestionsPerAttempt(formData);
  if (!isUuid(assignmentId)) return { error: "Invalid request." };
  if (!isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (perAttempt === null) return { error: "Questions per attempt must be a whole number from 1 to 50." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_assignment", {
    p_assignment_id: assignmentId,
    p_opens_at: opensAt,
    p_questions_per_attempt: perAttempt,
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  return { saved: true };
}

/** Which reference sheets students may open while practicing (any time while live). */
export async function setReferenceSheets(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  if (!isUuid(assignmentId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_assignment_reference_sheets", {
    p_assignment_id: assignmentId,
    p_sheet_ids: readReferenceSheets(formData),
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  return { saved: true };
}

/** Practice assignments only: the due date is a guide and can move either way or be cleared. */
export async function setPracticeDueDate(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const dueAt = String(formData.get("dueAt") ?? "");
  if (!isUuid(assignmentId)) return { error: "Invalid request." };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_formative_due_date", {
    p_assignment_id: assignmentId,
    p_due_at: dueAt || null,
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  return { saved: true };
}

/** Graded assignments: move the class deadline later, with a reason (audited). */
export async function extendDeadline(
  assignmentId: string,
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const dueAt = String(formData.get("dueAt") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!isUuid(assignmentId)) return { error: "Invalid request." };
  if (!isIso(dueAt)) return { error: "Enter the new deadline." };
  if (!reason) return { error: "Enter a reason. Only you can see it." };
  if (reason.length > 1000) return { error: "Keep the reason to 1,000 characters or fewer." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("extend_deadline", {
    p_assignment_id: assignmentId,
    p_new_due_at: dueAt,
    p_reason: reason,
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  return { saved: true };
}

/** Adds objectives to an assignment (rules: docs/assignment-objectives-design.md). */
export async function addAssignmentObjectives(assignmentId: string, objectiveIds: string[]): Promise<FormState> {
  if (!isUuid(assignmentId) || !Array.isArray(objectiveIds) || objectiveIds.length === 0 || !objectiveIds.every(isUuid)) {
    return { error: "Choose at least one objective." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("add_assignment_objectives", {
    p_assignment_id: assignmentId,
    p_objective_ids: objectiveIds,
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  revalidatePath("/");
  return { saved: true };
}

export async function removeAssignmentObjective(assignmentId: string, objectiveId: string): Promise<FormState> {
  if (!isUuid(assignmentId) || !isUuid(objectiveId)) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_assignment_objective", {
    p_assignment_id: assignmentId,
    p_objective_id: objectiveId,
  });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId });
  return undefined;
}

type AssignmentOp = "archive" | "unarchive" | "delete";

const rpcFor: Record<AssignmentOp, string> = {
  archive: "archive_assignment",
  unarchive: "unarchive_assignment",
  delete: "delete_assignment",
};

export async function assignmentAction(
  op: AssignmentOp,
  assignmentId: string,
  classId: string,
  reviewId: string,
): Promise<FormState> {
  if (!(op in rpcFor) || !isUuid(assignmentId) || !isUuid(classId) || !isUuid(reviewId)) {
    return { error: "Invalid request." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc(rpcFor[op], { p_assignment_id: assignmentId });
  if (error) return { error: explain(error) };
  refresh({ id: assignmentId, classId, reviewId });
  if (op === "delete") redirect(`/reviews/${reviewId}`);
  return undefined;
}
