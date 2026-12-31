import { cache } from "react";
import { io } from "next/cache";
import type { PeriodChoice } from "@/app/ui/class-news/post-form";
import { getAttentionFlags, targetOf } from "@/lib/attention";
import { getWatchList } from "@/lib/dashboard";
import { getSharedClasses } from "@/lib/class-staff-data";
import { getHomeDismissals, stillDismissed } from "@/lib/home-dismissals";
import { submitByOf } from "@/lib/submit-by";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { attentionRows, type AttentionRow, type DatedWork, type DayPeriod } from "@/lib/home-items";
import { getLab } from "@/lib/labs/registry";
import { toGradeItems, type ToGradeItem } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { studentPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";
import { lessonMark } from "@/lib/lessons/kind";

// Reads for the teacher's Home, its "See all" pages and the News list
// (docs/home-news-design.md). Each is read once per page.

type Row = Record<string, unknown>;

/** Every open period they teach or help in, today. */
export const getEveryPeriod = cache(async (): Promise<DayPeriod[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("teacher_day");
  if (error) throw new Error("Could not load your day.");
  return ((data ?? []) as Row[]).map((r) => ({
    courseId: r.course_id as string,
    course: r.course_name as string,
    periodId: r.class_id as string,
    period: r.period as string,
    students: Number(r.students),
    hasTimes: r.has_times === true,
    meets: r.meets === true,
    startsAt: (r.starts_at as string | null) ?? null,
    endsAt: (r.ends_at as string | null) ?? null,
  }));
});

/** The classes another teacher shares that they've taken off their Home. */
const notOnHome = async () => new Set((await getSharedClasses()).filter((c) => !c.workOnHome).map((c) => c.id));

/** The periods on their Home. */
export const getTeacherDay = cache(async (): Promise<DayPeriod[]> => {
  const [periods, off] = await Promise.all([getEveryPeriod(), notOnHome()]);
  return periods.filter((p) => !off.has(p.courseId));
});

export const getDatedWork = cache(async (): Promise<DatedWork[]> => {
  await io();
  const supabase = await createClient();
  const [{ data, error }, ways] = await Promise.all([supabase.rpc("teacher_dated_work"), getSubmitWays()]);
  if (error) throw new Error("Could not load your coming work.");
  return ((data ?? []) as Row[]).map((r) => ({
    kind: r.kind as DatedWork["kind"],
    ...lessonMark(r.lab_id as string | null),
    activityId: r.activity_id as string,
    itemId: r.item_id as string,
    assignmentId: r.assignment_id as string,
    courseId: r.course_id as string,
    course: r.course_name as string,
    periodId: r.class_id as string,
    period: r.period as string,
    title: r.kind === "lab" ? (getLab(r.lab_id as string)?.name ?? "Lab") : (r.title as string),
    testKind: (r.test_kind as DatedWork["testKind"]) ?? null,
    submitBy: submitByOf(r.kind as string, ways.get(r.activity_id as string)),
    opensAt: r.opens_at as string,
    dueAt: (r.due_at as string | null) ?? null,
    testDueAt: (r.test_due_at as string | null) ?? null,
    own: ((r.own_dates as { opens_at: string; due_at: string; closes_at: string }[] | null) ?? []).map((o) => ({ opensAt: o.opens_at, dueAt: o.due_at, closesAt: o.closes_at })),
    questions: r.questions === null ? null : Number(r.questions),
    total: Number(r.total),
    done: Number(r.done),
    working: Number(r.working),
    left: r.left_name ? { name: r.left_name as string, at: r.left_at as string } : null,
  }));
});

export type DismissedStudent = { id: string; group: "help" | "check"; /** Null: across classes. */ periodId: string | null; name: string; where: string; why: string };

/** Needs attention, and what was dismissed from it in the last 30 days and hasn't come back. */
export const getNeedsAttention = cache(async (): Promise<{ rows: AttentionRow[]; dismissed: DismissedStudent[] }> => {
  const [flags, watch, day, dismissals] = await Promise.all([getAttentionFlags(null), getWatchList(null), getTeacherDay(), getHomeDismissals()]);
  const places = new Map(day.map((p) => [p.periodId, { courseId: p.courseId, course: p.course, period: p.period }]));
  // Archived periods and past years aren't on Home.
  const rows = attentionRows(
    flags.filter((f) => places.has(f.periodId)),
    watch.filter((w) => w.classId === null || places.has(w.classId)),
    places,
    (courseId, studentId, periodId) => studentPath(courseId, studentId, { period: periodId }),
    targetOf,
  );
  const back = new Set(rows.map((r) => r.key));
  const since = Date.now() - 30 * 86_400_000;
  return {
    rows,
    dismissed: dismissals.flatMap((d) =>
      (d.kind === "help" || d.kind === "check") && !back.has(d.key) && Date.parse(d.at) > since
        ? [{ id: d.id, group: d.kind, periodId: periodOf(d.key), name: String(d.shown.name ?? ""), where: String(d.shown.where ?? ""), why: String(d.shown.why ?? "") }]
        : [],
    ),
  };
});

/** A row's key is "help:<student>:<period>" (lib/home-items.ts). */
const periodOf = (key: string) => (key.endsWith(":all") ? null : (key.split(":")[2] ?? null));

export type GradingRow = ToGradeItem & { dismissedId: string | null };

/** Work to grade on Home: null when it couldn't be read. A dismissed item comes back when newer work is handed in. */
export const getHomeGrading = cache(async (): Promise<GradingRow[] | null> => {
  const [rows, dismissals, off] = await Promise.all([getWorkToGrade(), getHomeDismissals(), notOnHome()]);
  if (!rows) return null;
  return toGradeItems(rows.filter((r) => !off.has(r.courseId))).map((i) => ({
    ...i,
    dismissedId: stillDismissed(dismissals, "grading", i.key, i.handedInAt[0] ?? null) ? (dismissals.find((d) => d.kind === "grading" && d.key === i.key)?.id ?? null) : null,
  }));
});

/** Every open period a post can go to, by class. */
export async function getPeriodChoices(): Promise<PeriodChoice[]> {
  const [periods, shared] = await Promise.all([getEveryPeriod(), getSharedClasses()]);
  const helping = new Set(shared.filter((c) => c.role === "helper").map((c) => c.id));
  return periods
    .filter((p) => !helping.has(p.courseId))
    .map((p) => ({ classId: p.periodId, courseId: p.courseId, course: p.course, period: p.period, students: p.students }))
    .sort((a, b) => a.course.localeCompare(b.course) || a.period.localeCompare(b.period, undefined, { numeric: true }));
}
