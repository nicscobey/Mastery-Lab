import { io } from "next/cache";
import type { ClassWork, ClassLab, ClassPeriod, ClassUnit } from "@/lib/class-content";
import { labPeriodCounts, type LabCellStatus, type LabPeriodCounts } from "@/lib/lab-grades";
import { getLab, type LabInfo } from "@/lib/labs/registry";
import { createClient } from "@/lib/supabase/server";

// A lab's page in a class (docs/redesign-phase-7-plan.md §2): one row per
// period, and one period's results. Reads lab_gradebook_cells (the teacher's
// own periods, this school year) as the signed-in teacher. Call after
// requireTeacher(), inside <Suspense>.

export type LabResultRow = {
  studentId: string;
  name: string;
  status: LabCellStatus;
  inProgress: boolean;
  bestPct: number | null;
  gradePct: number | null;
  latePct: number | null;
  lastActivityAt: string | null;
  reportAttemptId: string | null;
  /** The student's own later deadline (graded labs), if any. */
  extendedTo: string | null;
  /** Their latest hand-in (for "Accept late work"). */
  lastHandedInAt: string | null;
  removed: boolean;
  /** Points the class's late policy took off (step 6). */
  lateDeduction: number;
  lateWaived: boolean;
  /** The class has a late and missing policy: late and missing work have a grade. */
  policyOn: boolean;
};

export type LabPeriodRow = {
  period: ClassPeriod;
  assignment: ClassLab["assignments"][number] | null;
  /** Active students only. */
  counts: LabPeriodCounts | null;
};

export type ClassLabDetail = {
  lab: ClassLab;
  info: LabInfo | null;
  unit: ClassUnit | null;
  periods: LabPeriodRow[];
  /** The period whose results are shown (an assigned one), or null. */
  selected: LabPeriodRow | null;
  results: LabResultRow[];
};

type CellRow = {
  lab_assignment_id: string;
  student_id: string;
  status: LabCellStatus;
  in_progress: boolean;
  best_pct: number | string | null;
  grade_pct: number | string | null;
  late_pct: number | string | null;
  last_activity_at: string | null;
  report_attempt_id: string | null;
  enrollment_status: "active" | "removed";
  last_handed_in_at: string | null;
  late_deduction: number | string | null;
  late_waived: boolean | null;
  policy_on: boolean | null;
};

const num = (v: number | string | null) => (v === null ? null : Number(v));

/** The lab's page, or null if the activity isn't a lab of this class. */
export async function getClassLab(content: ClassWork, activityId: string, periodId: string | null): Promise<ClassLabDetail | null> {
  const lab = content.labs.find((l) => l.activityId === activityId);
  if (!lab) return null;
  await io();
  const supabase = await createClient();
  const assignmentIds = lab.assignments.map((a) => a.id);
  const [cells, extensions] = await Promise.all([
    assignmentIds.length
      ? supabase
          .from("lab_gradebook_cells")
          .select(
            "lab_assignment_id, student_id, status, in_progress, best_pct, grade_pct, late_pct, last_activity_at, report_attempt_id, enrollment_status, last_handed_in_at, late_deduction, late_waived, policy_on",
          )
          .in("lab_assignment_id", assignmentIds)
      : Promise.resolve({ data: [] as CellRow[], error: null }),
    assignmentIds.length
      ? supabase.from("lab_student_deadlines").select("lab_assignment_id, student_id, due_at").in("lab_assignment_id", assignmentIds)
      : Promise.resolve({ data: [] as { lab_assignment_id: string; student_id: string; due_at: string }[], error: null }),
  ]);
  if (cells.error || extensions.error) throw new Error("Could not load this lab's results.");
  const rows = (cells.data ?? []) as CellRow[];

  const periods: LabPeriodRow[] = content.periods
    .filter((p) => !p.archived || lab.assignments.some((a) => a.periodId === p.id))
    .map((period) => {
      const assignment = lab.assignments.find((a) => a.periodId === period.id) ?? null;
      const mine = assignment ? rows.filter((r) => r.lab_assignment_id === assignment.id && r.enrollment_status === "active") : [];
      return {
        period,
        assignment,
        counts: assignment
          ? labPeriodCounts(mine.map((r) => ({ status: r.status, inProgress: r.in_progress, bestPct: num(r.best_pct) })))
          : null,
      };
    });

  const assigned = periods.filter((p) => p.assignment);
  const selected = assigned.find((p) => p.period.id === periodId) ?? assigned.find((p) => !p.assignment!.archived) ?? assigned[0] ?? null;
  let results: LabResultRow[] = [];
  if (selected?.assignment) {
    const mine = rows.filter((r) => r.lab_assignment_id === selected.assignment!.id);
    const ids = [...new Set(mine.map((r) => r.student_id))];
    const names = ids.length
      ? await supabase.from("profiles").select("id, display_name").in("id", ids)
      : { data: [] as { id: string; display_name: string }[], error: null };
    if (names.error) throw new Error("Could not load student names.");
    const nameFor = new Map((names.data ?? []).map((p) => [p.id as string, p.display_name as string]));
    const extendedFor = new Map(
      (extensions.data ?? []).filter((e) => e.lab_assignment_id === selected.assignment!.id).map((e) => [e.student_id as string, e.due_at as string]),
    );
    results = mine
      .map((r) => ({
        studentId: r.student_id,
        name: nameFor.get(r.student_id) ?? "Unknown student",
        status: r.status,
        inProgress: r.in_progress,
        bestPct: num(r.best_pct),
        gradePct: num(r.grade_pct),
        latePct: num(r.late_pct),
        lastActivityAt: r.last_activity_at,
        reportAttemptId: r.report_attempt_id,
        extendedTo: extendedFor.get(r.student_id) ?? null,
        lastHandedInAt: r.last_handed_in_at,
        removed: r.enrollment_status === "removed",
        lateDeduction: Number(r.late_deduction ?? 0),
        lateWaived: r.late_waived === true,
        policyOn: r.policy_on === true,
      }))
      .sort((a, b) => Number(a.removed) - Number(b.removed) || a.name.localeCompare(b.name));
  }

  return {
    lab,
    info: getLab(lab.labId) ?? null,
    unit: content.units.find((u) => u.id === lab.unitId) ?? null,
    periods,
    selected,
    results,
  };
}

/** Which lab an activity is, or null. */
export async function getActivityLabId(activityId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("activities").select("lab_id").eq("id", activityId).maybeSingle();
  return (data?.lab_id as string | null | undefined) ?? null;
}
