import { isReadLab } from "./labs/read";
import { isLesson, sixText } from "./lessons/kind";
// Labs in a class (docs/redesign-phase-7-plan.md): what a lab's status and
// score say on the teacher's and the student's screens. Pure, so it's unit
// tested (lib/test/lab-grades.test.ts) and safe to import anywhere. The rules
// themselves (best score by the deadline, late, Missing) live in the
// lab_gradebook_cells and my_lab_assignments views.

/** A lab_gradebook_cells status. */
/**
 * score_pending: handed in by the deadline, its score not stored yet (it's
 * stored when someone opens the report). late_score_pending: graded, nothing
 * scored by the deadline, and a hand-in after it isn't scored yet; once
 * scored it's Late. late: handed in only after the deadline (grade 0 until
 * the teacher accepts it). complete: a completion lab handed in by the
 * deadline (docs/lab-mvp-plan.md). excused: the teacher excused it, so it
 * doesn't count, whatever was scored.
 */
export type LabCellStatus =
  | "not_started"
  | "in_progress"
  | "handed_in"
  | "score_pending"
  | "late_score_pending"
  | "complete"
  | "graded"
  | "late"
  | "missing"
  | "excused";

/** A my_lab_assignments status. */
export type MyLabStatus = "not_started" | "in_progress" | "done" | "score_pending" | "late_score_pending" | "late" | "missing";

/** "86%", "87.5%". */
export const formatScore = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

/** A lab handed in whose score isn't stored yet: never Missing, not in averages. */
export const SCORE_PENDING = "Handed in · score pending";
/** The same, handed in after the deadline. */
export const LATE_SCORE_PENDING = "Handed in late · score pending";

/** The same, for a lab whose proof the teacher reads: what the student is told. */
const WAITS_FOR_TEACHER = "Handed in · your teacher reads it next";
const LATE_WAITS_FOR_TEACHER = "Handed in late · your teacher reads it next";

/** Either kind of pending score: out of averages until it's stored. */
export const scorePending = (status: string) => status === "score_pending" || status === "late_score_pending";

/** The teacher's words for one student's lab status (a period's results). */
export function labStatusText(status: LabCellStatus, lesson = false, read = false): string {
  switch (status) {
    case "excused":
      return "Excused";
    case "missing":
      return "Missing";
    case "late":
      return "Late";
    case "complete":
      return "Complete";
    case "score_pending":
      return read ? "Handed in · proof to read" : SCORE_PENDING;
    case "late_score_pending":
      return read ? "Handed in late · proof to read" : LATE_SCORE_PENDING;
    case "graded":
    case "handed_in":
      return lesson ? "Finished" : "Handed in";
    case "in_progress":
      return "In progress";
    default:
      return "Not started";
  }
}

/** Handed in counts as done (late too); a graded cell past the deadline is done if it has a grade that isn't Missing. */
export const labDone = (status: LabCellStatus) =>
  status === "handed_in" || status === "score_pending" || status === "graded" || status === "complete" || status === "late" || status === "late_score_pending";

export type LabPeriodCounts = { students: number; done: number; inProgress: number; notStarted: number; missing: number; average: number | null };

/**
 * A period's summary strip: done x of N, in progress, not started, and the
 * average best score of those who handed something in (a score that's
 * pending leaves that student out until it's stored). Excused students are
 * out of all of it.
 */
export function labPeriodCounts(all: { status: LabCellStatus; inProgress: boolean; bestPct: number | null }[]): LabPeriodCounts {
  const rows = all.filter((r) => r.status !== "excused");
  const done = rows.filter((r) => labDone(r.status));
  const scores = rows
    .filter((r) => !scorePending(r.status))
    .map((r) => r.bestPct)
    .filter((n): n is number => n !== null);
  return {
    students: rows.length,
    done: done.length,
    inProgress: rows.filter((r) => !labDone(r.status) && r.inProgress).length,
    notStarted: rows.filter((r) => r.status === "not_started").length,
    missing: rows.filter((r) => r.status === "missing").length,
    average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
  };
}

/** "Done 12 of 28 · 5 in progress · 11 not started · average 84%". */
export function labCountsText(c: LabPeriodCounts): string {
  const parts = [`Done ${c.done} of ${c.students}`];
  if (c.inProgress) parts.push(`${c.inProgress} in progress`);
  if (c.notStarted) parts.push(`${c.notStarted} not started`);
  if (c.missing) parts.push(`${c.missing} missing`);
  if (c.average !== null) parts.push(`average ${formatScore(Math.round(c.average * 10) / 10)}`);
  return parts.join(" · ");
}

/** A lesson's score is how many of the six; a lab's is a percent. */
const bestText = (lab: { bestPct: number | null; labId?: string }) => (isLesson(lab.labId) ? sixText(lab.bestPct!) : formatScore(lab.bestPct!));

/**
 * The student's row (Home, Unit work): what the button or status says.
 * Done shows the best score; Resume shows how far the attempt in progress is.
 */
export function myLabAction(lab: { status: MyLabStatus; bestPct: number | null; inProgressLabel: string | null; completion?: boolean; labId?: string }): {
  kind: "button" | "done" | "past_due";
  text: string;
} {
  switch (lab.status) {
    case "done":
      // Graded on completion: no % (the score isn't the grade; it's in the report).
      return { kind: "done", text: lab.bestPct === null || lab.completion ? "Done" : `Done · ${bestText(lab)}` };
    case "score_pending":
      return { kind: "done", text: isReadLab(lab.labId) ? WAITS_FOR_TEACHER : SCORE_PENDING };
    case "late_score_pending":
      return { kind: "done", text: isReadLab(lab.labId) ? LATE_WAITS_FOR_TEACHER : LATE_SCORE_PENDING };
    case "late":
      return { kind: "done", text: lab.bestPct === null || lab.completion ? (isLesson(lab.labId) ? "Finished late" : "Handed in late") : `Late · ${bestText(lab)}` };
    case "missing":
      return { kind: "past_due", text: "Past due" };
    case "in_progress":
      return { kind: "button", text: "Resume" };
    default:
      return { kind: "button", text: "Start" };
  }
}

/** The line under a lab's name: "Trial 2 of 3", "Best score 86%", or nothing yet. */
export function myLabProgressText(lab: { status: MyLabStatus; bestPct: number | null; inProgressLabel: string | null; labId?: string }): string | null {
  if (lab.inProgressLabel) return lab.inProgressLabel;
  if (scorePending(lab.status)) return isReadLab(lab.labId) ? "Your score comes once your teacher has read it" : "Your score will show soon";
  if (lab.bestPct !== null) return isLesson(lab.labId) ? `Best ${sixText(lab.bestPct)}` : `Best score ${formatScore(lab.bestPct)}`;
  return null;
}
