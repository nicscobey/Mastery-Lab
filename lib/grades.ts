// The Grades tab's rules in one place (docs/redesign-phase-5-plan.md; labs:
// docs/redesign-phase-7-plan.md): what a cell says, what counts in an
// average, and the CSV. Pure functions, safe in client components; the data
// comes from the gradebook_cells and lab_gradebook_cells views.

import type { GradeView } from "@/lib/grade-view";
import { markOf, type ScoreChange } from "@/lib/score-changes";
import type { Place } from "@/lib/semesters";

/**
 * handed_in: a lab with a score before its deadline (or one that isn't graded).
 * score_pending: a lab handed in by its deadline whose score isn't stored yet;
 * late_score_pending: the same, handed in after it (nothing scored by it).
 * complete: a completion lab handed in by its deadline (100 once past it).
 * submitted: a test handed in (its score counts once the window closes).
 * late: work handed in (practice: answered) only after the deadline; its
 * grade is 0 until the teacher adjusts it (practice) or accepts it (labs).
 * excused: the teacher excused it: no grade, not Missing or Late, not in averages. Its score is kept (keptPct).
 */
export type CellStatus =
  | "not_started"
  | "in_progress"
  | "proficient"
  | "handed_in"
  | "score_pending"
  | "late_score_pending"
  | "complete"
  | "graded"
  | "late"
  | "missing"
  | "submitted"
  | "excused";

/** One student's work on one practice, lab, test, video or hand-in in one period (a gradebook_cells, lab_gradebook_cells, test_gradebook_cells, video_gradebook_cells or hand_in_gradebook_cells row). */
export type GradeCell = {
  kind: "practice" | "lab" | "test" | "video" | "handin";
  /** Kept as a lab, and called a lesson: scored by how many of its six end questions were right. */
  lesson?: true;
  /** A lab with a written part that the teacher reads for its last points. */
  read?: true;
  /** The practice's or the lab's assignment in that period. */
  assignmentId: string;
  periodId: string;
  /** Practice only. */
  reviewId: string | null;
  /** Labs only: the attempt "View report" opens (the one that counts). */
  reportAttemptId: string | null;
  mode: "formative" | "graded";
  status: CellStatus;
  /** The grade once past the student's deadline (Missing: 0); null before it. */
  gradePct: number | null;
  /** Practice: the score now, with part credit. Labs: the best score so far (0 if none). */
  currentPct: number;
  /** Set when work after the deadline raised the share. */
  latePct: number | null;
  skillsProficient: number;
  skillsTotal: number;
  /** For choosing between periods for a moved student: the latest one wins. */
  opensAt: string;
  /** Labs graded on completion (docs/lab-mvp-plan.md). */
  completion?: boolean;
  /** Tests: the points ("17 / 20") and the attempt "View paper" opens. */
  points?: { earned: number; possible: number } | null;
  testAttemptId?: string | null;
  /** Tests: the teacher set the score (8c). */
  overridden?: boolean;
  /** Points the class's late policy took off (step 6); 0 or missing without one. */
  lateDeduction?: number;
  /** Videos: every question answered. */
  finished?: boolean;
  /** Hand-ins: a newer version waits to be graded (the score shown is the earlier one's). */
  toGrade?: boolean;
  /** The class has a late and missing policy applied: late work counts (reduced) and Missing has its grade. */
  policyOn?: boolean;
  /** Excused, and scored: what it would count as. Null with no score. */
  keptPct?: number | null;
  /** Scored, and the student can't see it yet: not in their averages until it's shared. */
  unshared?: boolean;
  /** What the teacher entered (lib/score-changes.ts), and what it counts as then: null when it doesn't. */
  change?: ScoreChange | null;
  changed?: { word: "Filled in" | "Curved" | "Entered"; pct: number | null } | null;
  /** Left out of the class grade by "drop the lowest". */
  dropped?: boolean;
  /** Counts in this semester, not the one shown. */
  otherSemester?: Place;
};

/** How a cell's score is written: percent, or points out of what the item is worth. */
export type ShownAs = { as: GradeView; worth: number };

/** The teacher gives these their points: "To grade", not "score pending". */
export const byHand = (cell: Pick<GradeCell, "kind" | "read">) => cell.kind === "handin" || cell.kind === "test" || cell.read === true;

const num2 = (n: number) => String(Math.round(n * 100) / 100);

/** A whole number with a percent sign: "67%". */
export const percent = (n: number) => `${Math.round(n)}%`;

/** "85%", or "8.5 / 10". A percent when the item is worth nothing. */
export const scoreText = (pct: number, show?: ShownAs) =>
  show?.as === "points" && show.worth > 0 ? `${num2((pct * show.worth) / 100)} / ${num2(show.worth)}` : percent(pct);

/**
 * A cell in words (decisions 1, 3, 4): "Proficient", "15% so far" (practice, part credit),
 * "Not started" before the deadline or for formative practice; the grade
 * ("67%") or "Missing" after it; "Late: 100%" when late work raised the share.
 * Only the student's own work: cellLook (lib/grade-entry.ts) adds what the teacher
 * entered. Null means the student had no row: "—". `show` writes scores as points or as
 * a percent; without it, a test is points and the rest percent.
 */
export function cellText(cell: GradeCell | null, show?: ShownAs): { main: string; late: string | null } {
  if (!cell) return { main: "—", late: null };
  // A score excused work had is kept, and never shown here (Nic, Dec 23).
  if (cell.status === "excused") return { main: "Excused", late: null };
  if (cell.policyOn) return policyCellText(cell, show);
  const late = cell.latePct === null ? null : `Late: ${scoreText(cell.latePct, show)}`;
  switch (cell.status) {
    case "missing":
      return { main: "Missing", late };
    case "late":
      // Handed in only after the deadline: "Late: 86%", or just "Late" (completion).
      return { main: late ?? "Late", late: null };
    case "complete":
      return { main: "Complete", late: null };
    case "submitted":
      if (cell.overridden) return { main: `${scoreText(cell.currentPct, show)} (set by you)`, late: null };
      return { main: cell.points && show?.as !== "percent" ? `${num2(cell.points.earned)} / ${num2(cell.points.possible)}` : scoreText(cell.currentPct, show), late: null };
    case "graded":
      return { main: scoreText(cell.gradePct ?? 0, show), late };
    case "proficient":
      return { main: "Proficient", late: null };
    case "handed_in":
      return { main: scoreText(cell.currentPct, show), late: null };
    case "score_pending":
      return { main: byHand(cell) ? "To grade" : "Handed in · score pending", late: null };
    case "late_score_pending":
      return { main: byHand(cell) ? "To grade · late" : "Handed in late · score pending", late: null };
    case "in_progress":
      if (cell.kind !== "practice") return { main: "In progress", late: null };
      // The score so far, as the student sees it and the export writes it.
      return { main: `${scoreText(cell.currentPct, show)} so far`, late: null };
    default:
      return { main: "Not started", late: null };
  }
}

/**
 * With a class policy (step 6): late work shows its grade after the
 * deduction ("77%", with "Late −10" under it), Missing shows the missing
 * grade when there is one ("Missing · 50%").
 */
function policyCellText(cell: GradeCell, show?: ShownAs): { main: string; late: string | null } {
  const off = cell.lateDeduction && cell.lateDeduction > 0 ? `Late −${num2(show?.as === "points" && show.worth > 0 ? (cell.lateDeduction * show.worth) / 100 : cell.lateDeduction)}` : null;
  const lateWord = off ?? (cell.latePct !== null || cell.status === "late" ? "Late" : null);
  switch (cell.status) {
    case "missing":
      return { main: cell.gradePct ? `Missing · ${scoreText(cell.gradePct, show)}` : "Missing", late: null };
    case "late":
      if (cell.gradePct === null) return { main: "Late", late: null };
      return { main: scoreText(cell.gradePct, show), late: lateWord };
    case "graded":
      return { main: scoreText(cell.gradePct ?? 0, show), late: lateWord };
    case "submitted": {
      const base = cellText({ ...cell, policyOn: false }, show);
      return { main: base.main, late: lateWord };
    }
    default:
      return cellText({ ...cell, policyOn: false }, show);
  }
}

/** Missing: what the teacher picked, else what the due date made it. A score typed there leaves it Missing until they say otherwise. */
export const isMissing = (cell: GradeCell | null): boolean => !!cell && (markOf(cell.status, cell.change) ? markOf(cell.status, cell.change)!.is === "missing" : cell.status === "missing");
/** Late, the same way. Practice that only got better after Due isn't. */
export const isLate = (cell: GradeCell | null): boolean => {
  if (!cell || cell.status === "excused") return false;
  const mark = markOf(cell.status, cell.change);
  return mark ? mark.is === "late" : cell.status === "late" || cell.status === "late_score_pending" || (cell.lateDeduction ?? 0) > 0;
};

/** Late, or some of it done late: what the Late filter and the export's count go by. */
export const anyLate = (cell: GradeCell | null): boolean =>
  isLate(cell) || (!!cell && cell.status !== "excused" && cell.latePct !== null && !markOf(cell.status, cell.change));

/** A cell's grade once it's settled: past due (class averages count sooner: itemGrade in lib/class-grade.ts), Missing as its grade (0 without a policy); null when it doesn't count. */
export function countedGrade(cell: Pick<GradeCell, "status" | "gradePct"> | null): number | null {
  if (!cell) return null;
  if (cell.status === "missing") return cell.gradePct ?? 0;
  if (cell.status === "graded" || cell.status === "late") return cell.gradePct ?? 0;
  if (cell.status === "complete" || cell.status === "submitted") return cell.gradePct;
  return null;
}

/** The mean, or null with nothing to average. */
export function mean(values: (number | null)[]): number | null {
  const xs = values.filter((v): v is number => v !== null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

/** Proficient in every skill of the practice (for "12 of 29 proficient"). */
export const allSkillsProficient = (cell: GradeCell | null) =>
  !!cell && cell.kind === "practice" && cell.skillsTotal > 0 && cell.skillsProficient >= cell.skillsTotal;

/** A lab handed in (for "12 of 29 handed in"). */
export const labHandedIn = (cell: GradeCell | null) =>
  !!cell &&
  cell.kind === "lab" &&
  (cell.status === "handed_in" ||
    cell.status === "score_pending" ||
    cell.status === "late_score_pending" ||
    cell.status === "graded" ||
    cell.status === "complete" ||
    cell.status === "late");

/** A hand-in handed in (for "12 of 29 handed in"). */
export const handInHandedIn = (cell: GradeCell | null) =>
  !!cell &&
  cell.kind === "handin" &&
  (cell.status === "score_pending" || cell.status === "late_score_pending" || cell.status === "graded" || cell.status === "late");

/** A video with every question answered (for "12 of 29 finished"). Status "late" is finished only after the due time. */
export const videoFinished = (cell: GradeCell | null) =>
  !!cell && cell.kind === "video" && !!cell.finished;

/** A test handed in (for "12 of 29 submitted"). */
export const testSubmitted = (cell: GradeCell | null) => 
  !!cell && cell.kind === "test" && (cell.status === "submitted" || cell.status === "score_pending" || cell.status === "late_score_pending");

/**
 * Which row to show for a student and a practice. A student moved between
 * periods can have one per period: the one in the period they're in now,
 * else the most recently opened.
 */
export function pickCell<T extends { periodId: string; opensAt: string }>(rows: T[], currentPeriodId: string): T | null {
  if (rows.length === 0) return null;
  return rows.find((r) => r.periodId === currentPeriodId) ?? [...rows].sort((a, b) => b.opensAt.localeCompare(a.opensAt))[0];
}

// ---------------------------------------------------------------------------
// CSV (decision 7)

export type CsvInput = {
  columns: { title: string }[];
  rows: { name: string; period: string; cells: (GradeCell | null)[]; extra?: number[]; classGrade?: number | null; letter?: string | null; average?: number | null }[];
  /** The unit average (each row's `average`); null leaves it out (All units: the class grade says it). */
  averageLabel: string | null;
  /** Adds a Class grade column after Period (docs/class-grade-design.md). */
  withClassGrade?: boolean;
  /** Adds a Letter grade column after it. */
  withLetter?: boolean;
  /** Extra credit for stars (GS3): their own columns, after the counts; never in the average. */
  extraColumns?: { title: string }[];
};

/**
 * What's on screen as CSV: Student, Period, one column per practice, lab or test
 * (the grade once past due, Missing as 0, else the practice score or the
 * best lab score so far; empty for "—", for work the student wasn't given, and for a lab
 * whose score is pending; EX when it's excused), the unit average
 * (graded and shared work), and counts of Missing and Late.
 */
export function gradesCsv({ columns, rows, averageLabel, withClassGrade = false, withLetter = false, extraColumns = [] }: CsvInput): string {
  const header = [
    "Student",
    "Period",
    ...(withClassGrade ? ["Class grade"] : []),
    ...(withLetter ? ["Letter grade"] : []),
    ...columns.map((c) => c.title),
    ...(averageLabel === null ? [] : [averageLabel]),
    "Missing",
    "Late",
    ...extraColumns.map((c) => `Extra credit: ${c.title}`),
  ];
  const lines = [header];
  for (const r of rows) {
    // A lab whose score is pending has no number yet.
    // A completion lab handed in by the deadline is 100, before the deadline too.
    // A test counts as its percent once submitted (Missing: 0); empty before.
    // Excused work is EX, as in Canvas.
    const values = r.cells.map((c) =>
      c?.status === "excused" ? "EX" : c?.changed ? (c.changed.pct === null ? "" : number(c.changed.pct)) : !c || c.status === "score_pending" || c.status === "late_score_pending" || (c.kind === "test" && c.status !== "submitted" && c.status !== "missing")
        ? ""
        : number(c.status === "complete" ? 100 : (countedGrade(c) ?? c.currentPct)),
    );
    lines.push([
      r.name,
      r.period,
      ...(withClassGrade ? [r.classGrade == null ? "" : number(r.classGrade)] : []),
      ...(withLetter ? [r.letter ?? ""] : []),
      ...values,
      ...(averageLabel === null ? [] : [r.average == null ? "" : number(r.average)]),
      String(r.cells.filter((c) => isMissing(c)).length),
      String(r.cells.filter((c) => anyLate(c)).length),
      ...extraColumns.map((_, i) => number(r.extra?.[i] ?? 0)),
    ]);
  }
  return lines.map((line) => line.map(csvField).join(",")).join("\r\n") + "\r\n";
}

const number = (n: number) => String(Math.round(n * 100) / 100);

/** Quotes when needed; a leading =, +, -, @ or tab is escaped so spreadsheets don't run it as a formula. */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** "Chemistry - Period 3 - Unit 2 Moles - grades 2026-12-08.csv", with characters files can't have removed. */
export function csvFileName(parts: string[], date: string): string {
  const clean = parts
    .map((p) => p.replace(/[\\/:*?"<>|\r\n]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return `${[...clean, `grades ${date}`].join(" - ")}.csv`;
}
