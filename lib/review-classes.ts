import { io } from "next/cache";
import type { PlanClass } from "@/lib/apply-to-classes";
import type { SyncClass } from "@/lib/objective-sync";
import { notGivenIn } from "@/lib/not-given";
import { classLabel } from "@/lib/paths";
import { allowedSheets, type SheetId } from "@/lib/reference-sheets/registry";
import type { AssignmentSummary, ReviewObjective } from "@/lib/reviews";
import { allRows } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// One row per class a review is in, for the review page
// (docs/review-classes-design.md §1): settings, what's locked, a progress
// line and warnings. Read as the teacher (RLS: own rows only), with a fixed
// number of queries however many classes there are (plus one count per
// class). Call inside <Suspense>.

export type ClassRow = AssignmentSummary & {
  label: string;
  referenceSheets: SheetId[];
  /** Stored but unused (practice is a continuous loop); kept as is when the opening time is saved. */
  questionsPerAttempt: number;
  objectiveIds: string[];
  /** This class's objectives, in order, for its settings. */
  objectives: { id: string; code: string | null; title: string; addedAt: string | null }[];
  /** Ready objectives it could add (the review's first). */
  addable: { id: string; code: string | null; title: string; inReview: boolean }[];
  /** Review objectives this class doesn't have. */
  missing: { id: string; title: string }[];
  /** Students have started: the opening time is locked. */
  hasAttempts: boolean;
  /** Any practice, progress, result or deadline change (design §5.5 of the assignments design). */
  hasHistory: boolean;
  gradesFinalized: boolean;
  studentsWithProgress: number;
  progress: { activeStudents: number; averagePct: number; fullyMastered: number; notStarted: number };
  /** Graded only: finalized results out of eligible students. */
  grades: { finalized: number; eligible: number } | null;
  /** Students on the watch list for this class's review. */
  onWatch: number;
};

export async function getReviewClasses(
  assignments: AssignmentSummary[],
  review: { objectives: ReviewObjective[]; available: ReviewObjective[] },
): Promise<ClassRow[]> {
  if (assignments.length === 0) return [];
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const ids = assignments.map((a) => a.id);
  const classIds = [...new Set(assignments.map((a) => a.classId))];
  const [settings, objectives, progress, enrollments, summary, deadlines, changes, results, watch, struggling, titles, notGiven, ...attempts] =
    await Promise.all([
      supabase.from("assignments").select("id, reference_sheet_ids, first_finalized_at, questions_per_attempt").in("id", ids),
      allRows(() =>
        supabase
          .from("assignment_objectives")
          .select("assignment_id, objective_id, position, added_at")
          .in("assignment_id", ids)
          .order("position")
          .order("assignment_id")
          .order("objective_id"),
      ),
      supabase.from("assignment_progress").select("assignment_id, student_id, current_pct").in("assignment_id", ids),
      supabase.from("class_enrollments").select("class_id, student_id").eq("status", "active").in("class_id", classIds),
      supabase.from("assignment_summary").select("assignment_id, eligible_count, finalized_count").in("assignment_id", ids),
      supabase.from("assignment_student_deadlines").select("assignment_id").in("assignment_id", ids),
      supabase.from("assignment_deadline_changes").select("assignment_id").in("assignment_id", ids),
      supabase.from("assignment_results").select("assignment_id").in("assignment_id", ids),
      supabase.from("student_watch_list").select("assignment_id, student_id").in("assignment_id", ids),
      supabase.from("student_struggling").select("assignment_id, student_id").in("assignment_id", ids),
      // Titles for class objectives that have since left the review (or been archived).
      allRows(() => supabase.from("learning_objectives").select("id, code, title").order("id")),
      notGivenIn(supabase, ids),
      ...ids.map((id) =>
        everyone.from("practice_attempts").select("id", { count: "exact", head: true }).eq("assignment_id", id),
      ),
    ]);
  for (const r of [settings, objectives, progress, enrollments, summary, deadlines, changes, results, watch, struggling, titles, notGiven, ...attempts]) {
    if (r.error) throw new Error("Could not load this review's classes.");
  }

  const has = (rows: { assignment_id: string }[] | null, id: string) => (rows ?? []).some((r) => r.assignment_id === id);
  const settingsFor = new Map((settings.data ?? []).map((s) => [s.id, s]));
  const summaryFor = new Map((summary.data ?? []).map((s) => [s.assignment_id, s]));
  const titleFor = new Map((titles.data ?? []).map((o) => [o.id, o]));
  const reviewIds = review.objectives.map((o) => o.id);
  const ready = [...review.objectives, ...review.available].filter((o) => o.ready && !o.archived);
  const studentsIn = new Map<string, string[]>();
  for (const e of enrollments.data ?? []) studentsIn.set(e.class_id, [...(studentsIn.get(e.class_id) ?? []), e.student_id]);

  return assignments.map((a, i) => {
    const s = settingsFor.get(a.id);
    const links = (objectives.data ?? []).filter((o) => o.assignment_id === a.id);
    const objectiveIds = links.map((o) => o.objective_id);
    const rows = (progress.data ?? []).filter((p) => p.assignment_id === a.id && !notGiven.data.has(`${a.id}:${p.student_id}`));
    const pctFor = new Map(rows.map((p) => [p.student_id, Number(p.current_pct)]));
    const students = (studentsIn.get(a.classId) ?? []).filter((s) => !notGiven.data.has(`${a.id}:${s}`));
    const started = students.map((st) => pctFor.get(st)).filter((p) => p !== undefined) as number[];
    const hasAttempts = (attempts[i].count ?? 0) > 0;
    const gradesFinalized = Boolean(s?.first_finalized_at);
    const sum = summaryFor.get(a.id);
    const watched = new Set(
      [...(watch.data ?? []), ...(struggling.data ?? [])].filter((w) => w.assignment_id === a.id).map((w) => w.student_id),
    );
    return {
      ...a,
      label: classLabel(a.className, a.classSection),
      referenceSheets: allowedSheets(s?.reference_sheet_ids),
      questionsPerAttempt: Number(s?.questions_per_attempt ?? 10),
      objectiveIds,
      objectives: links.flatMap((l) => {
        const o = titleFor.get(l.objective_id);
        return o ? [{ id: o.id, code: o.code, title: o.title, addedAt: (l.added_at as string | null) ?? null }] : [];
      }),
      addable: ready
        .filter((o) => !objectiveIds.includes(o.id))
        .map((o) => ({ id: o.id, code: o.code, title: o.title, inReview: reviewIds.includes(o.id) }))
        .sort((x, y) => Number(y.inReview) - Number(x.inReview) || x.title.localeCompare(y.title)),
      missing: review.objectives.filter((o) => !objectiveIds.includes(o.id)).map((o) => ({ id: o.id, title: o.title })),
      hasAttempts,
      hasHistory:
        hasAttempts || rows.length > 0 || gradesFinalized || has(deadlines.data, a.id) || has(changes.data, a.id) ||
        has(results.data, a.id),
      gradesFinalized,
      studentsWithProgress: rows.length,
      progress: {
        activeStudents: students.length,
        averagePct: students.length ? started.reduce((x, y) => x + y, 0) / students.length : 0,
        fullyMastered: started.filter((p) => p === 100).length,
        notStarted: students.length - started.length,
      },
      grades: a.mode === "graded" ? { finalized: Number(sum?.finalized_count ?? 0), eligible: Number(sum?.eligible_count ?? 0) } : null,
      onWatch: watched.size,
    };
  });
}

/** Soonest due first (no due date last), then by class; closed classes at the end. */
export function sortClassRows(rows: ClassRow[]): ClassRow[] {
  return [...rows].sort(
    (x, y) =>
      Number(!x.live) - Number(!y.live) ||
      (x.dueAt ? Date.parse(x.dueAt) : Infinity) - (y.dueAt ? Date.parse(y.dueAt) : Infinity) ||
      x.label.localeCompare(y.label),
  );
}

export const toPlanClass = (r: ClassRow): PlanClass => ({
  assignmentId: r.id,
  label: r.label,
  mode: r.mode,
  live: r.live,
  opensAt: r.opensAt,
  dueAt: r.dueAt,
  hasAttempts: r.hasAttempts,
  gradesFinalized: r.gradesFinalized,
  referenceSheets: r.referenceSheets,
});

export const toSyncClass = (r: ClassRow): SyncClass => ({
  assignmentId: r.id,
  label: r.label,
  mode: r.mode,
  live: r.live,
  hasHistory: r.hasHistory,
  studentsWithProgress: r.studentsWithProgress,
  objectiveIds: r.objectiveIds,
});
