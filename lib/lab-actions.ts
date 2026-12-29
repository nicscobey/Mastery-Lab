"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { listNow, pickFirstList } from "@/lib/labs/dissection/class-list";
import { usesBoneList } from "@/lib/labs/dissection/labs";
import { getLab } from "@/lib/labs/registry";
import { classUnitsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { assignTo, checkPeriodWho, type PeriodWho } from "@/lib/who-assign";

// Labs in a class (docs/redesign-phase-7-plan.md): adding a lab from the
// catalog to a unit, assigning it to periods, archiving or removing it, and
// per-student extensions. Every rule (the teacher's own class and periods, a
// lab nobody has started, graded locked after the first attempt) is enforced
// by the database RPCs; these check the shape of the input and turn errors
// into sentences. Times arrive as ISO strings (the browser converts the
// teacher's local date-time inputs).

/** `assignedIds`: the period rows just made, for Undo. `boneList`: the class's list a bone lab just added uses, in words. */
export type LabFormState = { error?: string; saved?: boolean; assignedIds?: string[]; boneList?: string | null } | undefined;

const invalid = { error: RELOAD };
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

type Dates = { opensAt: string; dueAt: string | null; graded: boolean; completion: boolean } | { error: string };
type Schedule = { opensAt: string; dueAt: string | null; graded: boolean; completion: boolean; periodIds: string[] };

/** The Grade choice: "graded" (on the score), "completion" (graded on completion) or "not_graded". */
function readDates(formData: FormData): Dates {
  const grade = String(formData.get("graded") ?? "");
  const completion = grade === "completion";
  const graded = grade === "graded" || completion;
  const opensAt = String(formData.get("opensAt") ?? "");
  const dueAt = String(formData.get("dueAt") ?? "");
  if (opensAt !== "" && !isIso(opensAt)) return { error: "Enter a valid opening time." };
  if (dueAt !== "" && !isIso(dueAt)) return { error: "Enter a valid due date." };
  if (graded && dueAt === "") return { error: "Graded work needs a due date." };
  const opens = opensAt || new Date().toISOString();
  if (dueAt !== "" && Date.parse(dueAt) <= Date.parse(opens)) return { error: "The due date must be after the opening time." };
  return { opensAt: opens, dueAt: dueAt || null, graded, completion };
}

/** The ticked periods and one set of dates, checked. */
function readSchedule(formData: FormData): Schedule | { error: string } {
  const periodIds = [...new Set(formData.getAll("periodId").map(String))];
  if (periodIds.length === 0 || !periodIds.every(isUuid)) return { error: "Choose at least one period." };
  const dates = readDates(formData);
  if ("error" in dates) return dates;
  return { ...dates, periodIds };
}

/**
 * One create_lab_assignment per period. If one fails, the others are still
 * assigned; `problem` is what to tell the teacher (which periods didn't and
 * why), or null when every period has it.
 */
async function assignToPeriods(activityId: string, schedule: Schedule, who: Record<string, PeriodWho> = {}): Promise<{ problem: string | null; assignedIds: string[] }> {
  const supabase = await createClient();
  const { data: periods } = await supabase.from("classes").select("id, name, section").in("id", schedule.periodIds);
  const labelFor = new Map((periods ?? []).map((p) => [p.id as string, (p.section as string | null) ?? (p.name as string)]));
  const notAssigned: string[] = [];
  const notes: string[] = [];
  const assignedIds: string[] = [];
  for (const periodId of schedule.periodIds) {
    const { id, error, datesError } = await assignTo(supabase, "lab", activityId, periodId, checkPeriodWho(who[periodId] ?? {})!, () =>
      supabase.rpc("create_lab_assignment", {
        p_activity_id: activityId,
        p_class_id: periodId,
        p_opens_at: schedule.opensAt,
        p_due_at: schedule.dueAt,
        p_graded: schedule.graded,
        p_completion: schedule.completion,
      }),
    );
    if (error) notAssigned.push(`${labelFor.get(periodId) ?? "A period"}: ${explain(error)}`);
    if (id) assignedIds.push(id);
    if (datesError) notes.push(datesError);
  }
  if (notAssigned.length === 0 && notes.length > 0) return { problem: notes[0], assignedIds };
  if (notAssigned.length === 0) return { problem: null, assignedIds };
  const total = schedule.periodIds.length;
  const problem = [`Assigned to ${total - notAssigned.length} of ${total} periods.`, ...notAssigned.map((n) => `Not assigned: ${n}`)].join(" ");
  return { problem, assignedIds };
}

/** Assign the lab to one or more of the class's periods, with the same dates. */
export async function createLabAssignments(
  courseId: string,
  activityId: string,
  formData: FormData,
  who: Record<string, PeriodWho> = {},
): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(activityId) || !who || typeof who !== "object" || !Object.values(who).every((w) => checkPeriodWho(w ?? {}))) return invalid;
  const schedule = readSchedule(formData);
  if ("error" in schedule) return schedule;
  const { problem, assignedIds } = await assignToPeriods(activityId, schedule, who);
  refresh(courseId);
  return problem ? { error: problem, assignedIds } : { saved: true, assignedIds };
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/**
 * The lab picker's Add: the lab goes at the end of the unit (null = No
 * unit). With "Assign now" (assign=1) it's also assigned to the ticked
 * periods with one set of dates. The form is checked before adding; a period
 * that can't have it is named, and the lab stays in the unit.
 */
export async function addLabToUnit(courseId: string, unitId: string | null, formData: FormData): Promise<LabFormState> {
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const lab = getLab(String(formData.get("labId") ?? ""));
  if (!lab) return invalid;
  if (lab.status !== "available") return { error: `${lab.name} isn't available yet.` };
  const schedule = formData.get("assign") === "1" ? readSchedule(formData) : null;
  if (schedule && "error" in schedule) return schedule;
  const categoryId = String(formData.get("categoryId") ?? "");
  if (categoryId !== "" && !isUuid(categoryId)) return invalid;
  // The class's first bone lab brings its list, saved before any student could start.
  const list = usesBoneList(lab.id) ? formData.get("boneList") : null;
  if (typeof list === "string") {
    const { error } = await pickFirstList(courseId, parsed(list));
    if (error) return { error };
  }
  const { data, error } = await rpc("add_lab_activity", { p_course_id: courseId, p_unit_id: unitId, p_lab_id: lab.id });
  if (error || typeof data !== "string") {
    refresh(courseId);
    return { error: error ?? TRY_AGAIN };
  }
  // The category picked for it, before it's graded anywhere.
  if (schedule?.graded && categoryId) {
    const picked = await rpc("set_item_category", { p_activity_id: data, p_category_id: categoryId });
    if (picked.error) {
      refresh(courseId);
      return { saved: true, error: `${lab.name} was added, but not assigned. ${picked.error}` };
    }
  }
  const { problem, assignedIds } = schedule ? await assignToPeriods(data, schedule) : { problem: null, assignedIds: [] };
  // Read once it's in: the list may have changed since the box was opened.
  const boneList = usesBoneList(lab.id) ? await listNow(courseId) : null;
  refresh(courseId);
  if (problem) return { saved: true, error: `${lab.name} was added. ${problem}`, assignedIds, boneList };
  return { saved: true, assignedIds, boneList };
}

/** Change one period's dates (and Score / Completion / Not graded until the first attempt). */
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
    p_completion: dates.completion,
  });
  if (error) return { error };
  refresh(courseId);
  return { saved: true };
}

/**
 * "Accept late work" on a Late lab: the student's deadline moves to just
 * after their latest hand-in, so it counts as on time (Complete, or their
 * score). Labs have no grade adjustment yet (docs/roadmap.md).
 */
export async function acceptLateLabWork(courseId: string, labAssignmentId: string, studentId: string): Promise<LabFormState> {
  if (!isUuid(courseId) || !isUuid(labAssignmentId) || !isUuid(studentId)) return invalid;
  const supabase = await createClient();
  const { data } = await supabase
    .from("lab_gradebook_cells")
    .select("status, last_handed_in_at")
    .eq("lab_assignment_id", labAssignmentId)
    .eq("student_id", studentId)
    .maybeSingle();
  const last = data?.last_handed_in_at as string | null | undefined;
  if (!data || data.status !== "late" || !last) return { error: "There's no late hand-in to accept." };
  const { error } = await rpc("set_lab_student_deadline", {
    p_lab_assignment_id: labAssignmentId,
    p_student_id: studentId,
    p_due_at: new Date(Date.parse(last) + 1000).toISOString(),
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
