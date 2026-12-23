import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Gradebook reads for a graded assignment (teacher only; RLS: their classes).
// Grades come from the database: final_pct is the best overall mastery reached
// by the student's effective deadline, re-graded from the frozen answer keys
// at finalization (design §10). The latest override, if any, wins.

export type GradeStatus = "not_due" | "ready" | "finalized" | "not_graded";

export type GradebookRow = {
  studentId: string;
  name: string;
  enrollment: "active" | "removed";
  status: GradeStatus;
  effectiveDueAt: string | null;
  individualDeadline: boolean;
  currentPct: number | null;
  bestPctBeforeDue: number | null;
  finalPct: number | null;
  adjustedPct: number | null;
  /** The grade that counts: the adjustment if any, else the class late policy's grade (past Due), else the finalized grade. */
  gradePct: number | null;
  /** Points the class's late policy took off (step 6). */
  lateDeduction: number;
  /** Late work raised the grade, under a class policy. */
  late: boolean;
  lateWaived: boolean;
  /** The class has a late and missing policy applied. */
  policyOn: boolean;
  hasAdjustment: boolean;
  /** Excused: it doesn't count, and whatever they scored is kept (keptPct). */
  excused: boolean;
  keptPct: number | null;
  studentExplanation: string | null;
  internalReason: string | null;
  flagged: boolean;
  reviewed: boolean;
  discrepancies: { kind: string; detail: string }[];
  reviews: { note: string; reviewedAt: string }[];
};

export type Gradebook = {
  rows: GradebookRow[];
  firstFinalizedAt: string | null;
  counts: { finalized: number; ready: number; notDue: number; flagged: number; unreviewed: number };
};

const KIND_TEXT: Record<string, string> = {
  regrade: "An answer was graded differently when re-checked against the answer key",
  missing_snapshot: "A progress snapshot was missing for an answer",
  snapshot_overall: "Stored overall proficiency differed from the recalculation",
  snapshot_objectives: "Stored objective proficiency differed from the recalculation",
  best_score: "The stored best score differed from the recalculation",
  progress_best: "The progress record's best score differed from the recalculation",
  response_order: "Answers were recorded out of order",
};

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export async function getGradebook(assignmentId: string, classId: string): Promise<Gradebook> {
  if (!isUuid(assignmentId) || !isUuid(classId)) return { rows: [], firstFinalizedAt: null, counts: emptyCounts() };
  await io();
  const supabase = await createClient();
  const [grades, results, assignment, discrepancies, reviews, events] = await Promise.all([
    supabase
      .from("student_assignment_grades")
      .select(
        "student_id, student_display_name, enrollment_status, effective_due_at, has_individual_deadline, current_pct, best_pct_before_due, final_pct, adjusted_pct, effective_pct, student_explanation, internal_reason, policy_grade_pct, late_deduction, late_waived, excused",
      )
      .eq("assignment_id", assignmentId),
    supabase.from("assignment_results").select("student_id, verification_mismatch").eq("assignment_id", assignmentId),
    supabase.from("assignments").select("first_finalized_at, opens_at").eq("id", assignmentId).maybeSingle(),
    supabase
      .from("assignment_result_discrepancies")
      .select("student_id, kind, objective_id, response_id")
      .eq("assignment_id", assignmentId)
      .order("id"),
    supabase
      .from("result_discrepancy_reviews")
      .select("student_id, note, reviewed_at")
      .eq("assignment_id", assignmentId)
      .order("reviewed_at"),
    supabase
      .from("class_enrollment_events")
      .select("student_id, event, occurred_at, id")
      .eq("class_id", classId)
      .order("id"),
  ]);
  if (grades.error || results.error || assignment.error || discrepancies.error || reviews.error || events.error) {
    throw new Error("Could not load grades.");
  }
  const flaggedFor = new Map((results.data ?? []).map((r) => [r.student_id, r.verification_mismatch]));
  const finalizedIds = new Set((results.data ?? []).map((r) => r.student_id));
  const now = Date.now();
  const firstFinalizedAt = assignment.data?.first_finalized_at ?? null;
  const opensAt = assignment.data ? Date.parse(assignment.data.opens_at) : null;

  const rows: GradebookRow[] = (grades.data ?? [])
    // Removed students appear only if they have a grade or progress.
    .filter((g) => g.enrollment_status === "active" || finalizedIds.has(g.student_id) || g.current_pct !== null)
    .map((g) => {
      const due = g.effective_due_at ? Date.parse(g.effective_due_at) : null;
      const finalized = finalizedIds.has(g.student_id);
      // Finalization grades a student whose deadline has passed only if they
      // were enrolled at some moment in [opens_at, deadline] (design §4.5).
      const eligible =
        due !== null &&
        opensAt !== null &&
        wasEnrolledDuring(
          (events.data ?? []).filter((e) => e.student_id === g.student_id),
          opensAt,
          due,
        );
      const status: GradeStatus = finalized
        ? "finalized"
        : due !== null && due > now
          ? "not_due"
          : eligible
            ? "ready"
            : "not_graded";
      const studentReviews = (reviews.data ?? [])
        .filter((r) => r.student_id === g.student_id)
        .map((r) => ({ note: r.note, reviewedAt: r.reviewed_at }));
      const flagged = Boolean(flaggedFor.get(g.student_id));
      return {
        studentId: g.student_id,
        name: g.student_display_name ?? "Unknown student",
        enrollment: g.enrollment_status,
        status,
        effectiveDueAt: g.effective_due_at,
        individualDeadline: Boolean(g.has_individual_deadline),
        currentPct: num(g.current_pct),
        bestPctBeforeDue: num(g.best_pct_before_due),
        finalPct: num(g.final_pct),
        adjustedPct: num(g.adjusted_pct),
        gradePct: g.policy_grade_pct !== null && g.policy_grade_pct !== undefined ? num(g.policy_grade_pct) : num(g.effective_pct),
        lateDeduction: Number(g.late_deduction ?? 0),
        late: (num(g.policy_grade_pct) ?? 0) > (num(g.best_pct_before_due) ?? 0) && g.adjusted_pct === null && g.excused !== true,
        lateWaived: g.late_waived === true,
        policyOn: g.policy_grade_pct !== null && g.policy_grade_pct !== undefined,
        hasAdjustment: g.adjusted_pct !== null,
        excused: g.excused === true,
        keptPct: num(g.adjusted_pct) ?? num(g.final_pct) ?? num(g.best_pct_before_due) ?? num(g.current_pct),
        studentExplanation: g.student_explanation,
        internalReason: g.internal_reason,
        flagged,
        reviewed: flagged && studentReviews.length > 0,
        discrepancies: (discrepancies.data ?? [])
          .filter((d) => d.student_id === g.student_id)
          .map((d) => ({ kind: d.kind, detail: KIND_TEXT[d.kind] ?? d.kind })),
        reviews: studentReviews,
      };
    })
    .sort((a, b) => Number(a.enrollment === "removed") - Number(b.enrollment === "removed") || a.name.localeCompare(b.name));

  return {
    rows,
    firstFinalizedAt,
    counts: {
      finalized: rows.filter((r) => r.status === "finalized").length,
      ready: rows.filter((r) => r.status === "ready").length,
      notDue: rows.filter((r) => r.status === "not_due").length,
      flagged: rows.filter((r) => r.flagged).length,
      unreviewed: rows.filter((r) => r.flagged && !r.reviewed).length,
    },
  };
}

function emptyCounts() {
  return { finalized: 0, ready: 0, notDue: 0, flagged: 0, unreviewed: 0 };
}

/**
 * Mirrors private.was_enrolled_during: replays joined / removed / restored
 * events in order and reports whether any enrolled period overlaps [from, to].
 */
function wasEnrolledDuring(
  events: { event: string; occurred_at: string }[],
  from: number,
  to: number,
): boolean {
  let activeSince: number | null = null;
  for (const e of events) {
    const at = Date.parse(e.occurred_at);
    if (e.event === "joined" || e.event === "restored") {
      activeSince = at;
    } else if (e.event === "removed" && activeSince !== null) {
      if (activeSince <= to && at >= from) return true;
      activeSince = null;
    }
  }
  return activeSince !== null && activeSince <= to;
}
