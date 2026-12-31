"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { cellGrade, realScore } from "@/lib/class-grade";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { NO_FILTERS } from "@/lib/grade-filters";
import { getClassGrades } from "@/lib/grades-data";
import { classPath } from "@/lib/paths";
import { curveAdd, toCurve, toFill, type Curve, type FillWho, type NewScore, type ScoreRow } from "@/lib/score-changes";
import { toTerm, type Term } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

// Fill in empty scores and curve scores (docs/grade-changes-design.md). The
// database keeps each change beside the score; the score is never written.

/** Which column, and which students: one period or all of them, as Grades shows it. */
export type ScorePlace = { courseId: string; activityId: string; periodId: string | null; semester: Term | null };
type Row = { student_id: string; percent: number | null; allow_over: boolean };
/** `before`: what Undo puts back. `count`: how many changed; a score typed in Grades meanwhile stays (set_score_changes). */
export type ChangeResult = { error: string } | { before: Row[]; count: number };

const validPlace = (p: ScorePlace) => isUuid(p.courseId) && isUuid(p.activityId) && (p.periodId === null || isUuid(p.periodId));

/** Every student given the item, with their score, for the preview. Only for the class's teacher. */
export async function scoreRows(place: ScorePlace): Promise<{ rows: ScoreRow[] } | { error: string }> {
  await requireTeacher();
  const gone = { error: "Couldn't load the scores. Reload the page and try again." };
  if (!validPlace(place)) return gone;
  const grades = await getClassGrades(place.courseId, {
    period: place.periodId,
    unit: "all",
    onlyGraded: true,
    semester: toTerm(place.semester === null ? null : String(place.semester)),
    filters: NO_FILTERS,
  });
  const i = grades?.columns.findIndex((c) => c.activityId === place.activityId) ?? -1;
  // A period that isn't this class's shows every period: never change those instead.
  if (!grades || i < 0 || (place.periodId !== null && grades.selected?.id !== place.periodId)) return gone;
  const rows = new Map<string, ScoreRow>();
  for (const r of grades.groups.flatMap((g) => g.rows)) {
    const cell = r.cells[i];
    if (!cell || cell.mode !== "graded" || cell.status === "excused") continue;
    rows.set(r.studentId, { id: r.studentId, name: r.name, status: cell.status, now: cellGrade(cell), score: realScore(cell), change: cell.change ?? null });
  }
  return { rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

async function save(place: ScorePlace, kind: "fill" | "curve", rows: Row[]): Promise<ChangeResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_score_changes", { p_activity_id: place.activityId, p_kind: kind, p_rows: rows });
  if (error) return { error: saveError(error).error };
  revalidatePath(classPath(place.courseId), "layout");
  return { before: data as Row[], count: (data as Row[]).length };
}

const CHANGED = "Some scores changed while this was open. Close it, open it again and check the new preview.";

/** Saves only what the preview showed: if a score changed since, it says so and saves nothing. */
async function apply(place: ScorePlace, kind: "fill" | "curve", work: (rows: ScoreRow[]) => { next: NewScore[]; percent: number | null; over: boolean }, seen: NewScore[]): Promise<ChangeResult> {
  const now = await scoreRows(place);
  if ("error" in now) return now;
  const { next, percent, over } = work(now.rows);
  const key = (list: NewScore[]) => JSON.stringify(list.map((s) => [s.id, s.from, s.to]).sort());
  if (next.length === 0 || percent === null || !Array.isArray(seen) || key(next) !== key(seen)) {
    return { error: CHANGED };
  }
  const saved = await save(place, kind, next.map((s) => ({ student_id: s.id, percent, allow_over: over })));
  return "count" in saved && saved.count === 0 ? { error: CHANGED } : saved;
}

const inRange = (n: unknown, max: number): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;

export async function fillScores(place: ScorePlace, who: FillWho, percent: number, seen: NewScore[]): Promise<ChangeResult> {
  if (!inRange(percent, 200) || (who !== "missing" && who !== "all")) return { error: RELOAD };
  return apply(place, "fill", (rows) => ({ next: toFill(rows, who, percent), percent, over: false }), seen);
}

export async function curveScores(place: ScorePlace, curve: Curve, over: boolean, seen: NewScore[]): Promise<ChangeResult> {
  if (typeof over !== "boolean" || (curve?.by !== "top" && !(curve?.by === "add" && inRange(curve.add, 100)))) return { error: RELOAD };
  return apply(place, "curve", (rows) => ({ next: toCurve(rows, curve, over), percent: curveAdd(rows, curve), over }), seen);
}

/** "Undo curve" and "Undo filled-in scores": every one in the periods shown. */
export async function removeChanges(place: ScorePlace, kind: "fill" | "curve"): Promise<ChangeResult> {
  const now = await scoreRows(place);
  if ("error" in now) return now;
  if (kind !== "fill" && kind !== "curve") return { error: RELOAD };
  const rows = now.rows.filter((r) => (kind === "fill" ? r.change?.filled != null && !r.change.byHand : r.change?.curve != null));
  const nothing = { error: "There's nothing to undo here anymore." };
  if (rows.length === 0) return nothing;
  const undone = await save(place, kind, rows.map((r) => ({ student_id: r.id, percent: null, allow_over: false })));
  return "count" in undone && undone.count === 0 ? nothing : undone;
}

/** The message's Undo: puts back what the last change replaced. */
export async function restoreChanges(place: ScorePlace, kind: "fill" | "curve", before: Row[]): Promise<{ error?: string }> {
  await requireTeacher();
  if (!validPlace(place) || (kind !== "fill" && kind !== "curve") || !Array.isArray(before)) return { error: RELOAD };
  const r = await save(place, kind, before);
  return "error" in r ? r : {};
}

/** Hides one period's scores on an assessment or hand-in, or (Undo) puts them back as they were. */
export async function setScoresHidden(courseId: string, activityId: string, periodId: string, hidden: boolean): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || !isUuid(periodId) || typeof hidden !== "boolean") return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_scores_hidden", { p_activity_id: activityId, p_class_id: periodId, p_hidden: hidden });
  if (error) return { error: saveError(error).error };
  revalidatePath(classPath(courseId), "layout");
  return {};
}
