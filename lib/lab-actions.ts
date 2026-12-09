"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { getLab } from "@/lib/labs/registry";
import { classUnitsPath, labActivityPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Labs in a class (docs/redesign-phase-7-plan.md): adding a lab from the
// catalog to a unit, assigning it to periods, archiving or removing it, and
// per-student extensions. Every rule (the teacher's own class and periods, a
// lab nobody has started, graded locked after the first attempt) is enforced
// by the database RPCs; these check the shape of the input and turn errors
// into sentences. Times arrive as ISO strings (the browser converts the
// teacher's local date-time inputs).

export type LabFormState = { error?: string; saved?: boolean } | undefined;

const invalid = { error: "Invalid request." };
const isIso = (v: string) => v !== "" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

/** Everything under the class, Home, and the students' pages. */
function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  revalidatePath("/labs", "layout");
}

async function rpc(fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(fn, args);
  return { data, error: error ? explain(error) : null };
}

/** + New → Lab and + Add to unit → Lab: the lab goes at the end of the unit (null = No unit). */
export async function addLabActivity(courseId: string, unitId: string | null, labId: string): Promise<LabFormState> {
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const lab = getLab(labId);
  if (!lab) return invalid;
  if (lab.status !== "available") return { error: `${lab.name} isn't available yet.` };
  const { error } = await rpc("add_lab_activity", { p_course_id: courseId, p_unit_id: unitId, p_lab_id: labId });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** Removes a lab nobody has started (decision 10), then goes back to the Units tab. */
export async function removeLabActivity(courseId: string, activityId: string): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(activityId)) return invalid;
  const { error } = await rpc("remove_lab_activity", { p_activity_id: activityId });
  if (error) return { error };
  refresh(courseId);
  redirect(classUnitsPath(courseId));
}

export async function setLabActivityArchived(courseId: string, activityId: string, archived: boolean): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(activityId) || typeof archived !== "boolean") return invalid;
  const { error } = await rpc("set_lab_activity_archived", { p_activity_id: activityId, p_archived: archived });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

type Dates = { opensAt: string; dueAt: string | null; graded: boolean } | { error: string };

function readDates(formData: FormData): Dates {
  const graded = String(formData.get("graded") ?? "") === "graded";
  const opensAt = String(formData.get("opensAt") ?? "");
  const dueAt = String(formData.get("dueAt") ?? "");
  if (opensAt !== "" && !isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  if (graded && dueAt === "") return { error: "A graded lab needs a due date." };
  const opens = opensAt || new Date().toISOString();
  if (dueAt !== "" && Date.parse(dueAt) <= Date.parse(opens)) return { error: "The due date must be after the opening time." };
  return { opensAt: opens, dueAt: dueAt || null, graded };
}

/** Assign the lab to one or more of the class's periods, with the same dates. */
export async function createLabAssignments(
  courseId: string,
  activityId: string,
  _previous: LabFormState,
  formData: FormData,
): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(activityId)) return invalid;
  const periodIds = [...new Set(formData.getAll("periodId").map(String))];
  if (periodIds.length === 0 || !periodIds.every(isUuid)) return { error: "Choose at least one period." };
  const dates = readDates(formData);
  if ("error" in dates) return dates;

  const supabase = await createClient();
  const failed: string[] = [];
  for (const periodId of periodIds) {
    const { error } = await supabase.rpc("create_lab_assignment", {
      p_activity_id: activityId,
      p_class_id: periodId,
      p_opens_at: dates.opensAt,
      p_due_at: dates.dueAt,
      p_graded: dates.graded,
    });
    if (error) failed.push(explain(error));
  }
  refresh(courseId);
  if (failed.length) {
    return { error: `Assigned to ${periodIds.length - failed.length} of ${periodIds.length} periods. ${[...new Set(failed)].join(" ")}` };
  }
  redirect(labActivityPath(courseId, activityId));
}

/** Change one period's dates (and Graded / Not graded until the first attempt). */
export async function updateLabAssignment(
  courseId: string,
  labAssignmentId: string,
  _previous: LabFormState,
  formData: FormData,
): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(labAssignmentId)) return invalid;
  const dates = readDates(formData);
  if ("error" in dates) return dates;
  const { error } = await rpc("update_lab_assignment", {
    p_lab_assignment_id: labAssignmentId,
    p_opens_at: dates.opensAt,
    p_due_at: dates.dueAt,
    p_graded: dates.graded,
  });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

export async function setLabAssignmentArchived(courseId: string, labAssignmentId: string, archived: boolean): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(labAssignmentId) || typeof archived !== "boolean") return invalid;
  const { error } = await rpc("set_lab_assignment_archived", { p_lab_assignment_id: labAssignmentId, p_archived: archived });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/** A later deadline for one student on a graded lab; an empty date removes it. */
export async function setLabStudentDeadline(
  courseId: string,
  labAssignmentId: string,
  studentId: string,
  _previous: LabFormState,
  formData: FormData,
): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(labAssignmentId) || !isUuid(studentId)) return invalid;
  const dueAt = String(formData.get("dueAt") ?? "");
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid date." };
  const { error } = await rpc("set_lab_student_deadline", {
    p_lab_assignment_id: labAssignmentId,
    p_student_id: studentId,
    p_due_at: dueAt || null,
  });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}
