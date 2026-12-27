import { GRADED_TYPES } from "@/lib/graded-answers";
import { cache } from "react";
import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { notGivenIn } from "@/lib/not-given";
import { MIN_ACTIVE_QUESTIONS } from "@/lib/pool-rules";
import { classLabel, practiceStudentPath } from "@/lib/paths";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Teacher progress reads. RLS limits everything to the teacher's own classes
// (design §9). Call after requireTeacher(), inside <Suspense>.
//
// "Mastery" is the database's overall %: objectives mastered ÷ objectives
// assigned (design §4.2). Students who haven't started count as 0%, as in the
// class_progress_summary view.

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Each period's class (`courses` row), for addresses under /classes/[id]. */
async function classOfPeriods(supabase: Supabase, periodIds: string[]): Promise<Map<string, string>> {
  if (periodIds.length === 0) return new Map();
  const { data, error } = await supabase.from("classes").select("id, course_id").in("id", periodIds);
  if (error) throw new Error("Could not load your classes.");
  return new Map((data ?? []).map((c) => [c.id, c.course_id]));
}

/** Home's "Getting started": what a new teacher has done so far. */
export type TeacherSetup = { hasClass: boolean; hasReadyObjective: boolean; hasPublishedReview: boolean; hasAssignment: boolean };

export const getTeacherSetup = cache(async (teacherId: string): Promise<TeacherSetup> => {
  await io();
  const supabase = await createClient();
  const [classes, published, assigned] = await Promise.all([
    supabase.from("classes").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId).is("archived_at", null),
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId).eq("status", "published"),
    supabase.from("assignments").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId),
  ]);
  if (classes.error || published.error || assigned.error) throw new Error("Could not load your Home.");
  const setup = { hasClass: (classes.count ?? 0) > 0, hasPublishedReview: (published.count ?? 0) > 0, hasAssignment: (assigned.count ?? 0) > 0 };
  // Practice that was assigned was made from a ready skill: no need to count every question.
  if (setup.hasPublishedReview && setup.hasAssignment) return { ...setup, hasReadyObjective: true };
  const { data, error } = await allRows(() =>
    supabase.from("questions").select("objective_id").eq("teacher_id", teacherId).eq("status", "active").not("answer_type", "in", GRADED_TYPES).order("id"),
  );
  if (error) throw new Error("Could not load your Home.");
  const perSkill = new Map<string, number>();
  for (const q of data ?? []) perSkill.set(q.objective_id, (perSkill.get(q.objective_id) ?? 0) + 1);
  return { ...setup, hasReadyObjective: [...perSkill.values()].some((n) => n >= MIN_ACTIVE_QUESTIONS) };
});

export type StudentProgressRow = {
  studentId: string;
  name: string;
  removed: boolean;
  started: boolean;
  currentPct: number;
  bestPctBeforeDue: number | null;
  objectivesMastered: number;
  objectivesFluent: number;
  sessions: number;
  lastActivityAt: string | null;
};

/** Every student given the assignment (removed students only if they have progress). */
export async function getAssignmentStudents(
  assignmentId: string,
  classId: string,
): Promise<StudentProgressRow[]> {
  if (!isUuid(assignmentId) || !isUuid(classId)) return [];
  await io();
  const supabase = await createClient();
  const [notGiven, enrollments, progress, mastered, attempts, fluent] = await Promise.all([
    notGivenIn(supabase, [assignmentId]),
    supabase.from("class_enrollments").select("student_id, status").eq("class_id", classId),
    supabase
      .from("assignment_progress")
      .select("student_id, current_pct, best_pct_before_due, last_activity_at")
      .eq("assignment_id", assignmentId),
    allRows(() =>
      supabase
        .from("objective_mastery")
        .select("student_id")
        .eq("assignment_id", assignmentId)
        .eq("is_mastered", true)
        .order("student_id")
        .order("objective_id"),
    ),
    allRows(() => supabase.from("practice_attempts").select("student_id").eq("assignment_id", assignmentId).order("id")),
    allRows(() =>
      supabase
        .from("student_objective_fluency")
        .select("student_id")
        .eq("assignment_id", assignmentId)
        .eq("is_fluent", true)
        .order("student_id")
        .order("objective_id"),
    ),
  ]);
  if (notGiven.error || enrollments.error || progress.error || mastered.error || attempts.error || fluent.error) {
    throw new Error("Could not load student progress.");
  }
  const progressFor = new Map((progress.data ?? []).map((p) => [p.student_id, p]));
  const count = (rows: { student_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) m.set(r.student_id, (m.get(r.student_id) ?? 0) + 1);
    return m;
  };
  const masteredFor = count(mastered.data);
  const sessionsFor = count(attempts.data);
  const fluentFor = count(fluent.data);

  const students = (enrollments.data ?? []).filter(
    (e) => !notGiven.data.has(`${assignmentId}:${e.student_id}`) && (e.status === "active" || progressFor.has(e.student_id)),
  );
  const ids = students.map((s) => s.student_id);
  const { data: profiles, error } = ids.length
    ? await supabase.from("profiles").select("id, display_name").in("id", ids)
    : { data: [], error: null };
  if (error) throw new Error("Could not load student progress.");
  const nameFor = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));

  return students
    .map((s) => {
      const p = progressFor.get(s.student_id);
      return {
        studentId: s.student_id,
        name: nameFor.get(s.student_id) ?? "Unknown student",
        removed: s.status === "removed",
        started: Boolean(p),
        currentPct: p ? Number(p.current_pct) : 0,
        bestPctBeforeDue: p?.best_pct_before_due == null ? null : Number(p.best_pct_before_due),
        objectivesMastered: masteredFor.get(s.student_id) ?? 0,
        objectivesFluent: fluentFor.get(s.student_id) ?? 0,
        sessions: sessionsFor.get(s.student_id) ?? 0,
        lastActivityAt: p?.last_activity_at ?? null,
      };
    })
    .sort((a, b) => Number(a.removed) - Number(b.removed) || a.name.localeCompare(b.name));
}

export type WatchItem = {
  key: string;
  studentId: string;
  studentName: string;
  /** Null for the cross-review "consistently fast" flag. */
  assignmentId: string | null;
  /** The period of the flagged assignment (null for the cross-review flag). */
  classId: string | null;
  /** Where Details goes (the flagged assignment, or the latest one practiced). */
  detailsAssignmentId: string | null;
  /** The student's activity log for that practice in that period, when known (else the old address, which redirects). */
  detailsHref: string | null;
  context: string;
  /** The practice the flag is about (null for the cross-practice speed flag). */
  practiceTitle: string | null;
  reasons: string[];
  /** Signs to look into (left mid-question, copying, very fast), not only struggling. */
  signs: boolean;
  latestAt: string | null;
};

/**
 * Students on watch, of one teacher or (null) in every class they teach or help with (design §4.4): integrity events since
 * dismissal, plus consistently fast students. `only`: these periods, with or without the flag across classes.
 */
export async function getWatchList(teacherId: string | null, only?: { periodIds: string[]; speed: boolean }): Promise<WatchItem[]> {
  if (only && only.periodIds.length === 0 && !only.speed) return [];
  await io();
  const supabase = await createClient();
  const eventRows = supabase
    .from("student_watch_list")
    .select("assignment_id, student_id, voided_cards, copy_attempts, page_modifications, latest_event_at")
    .order("latest_event_at", { ascending: false });
  // Last 20 answers on an assignment under 50% correct (migration 18).
  const strugglingRows = supabase.from("student_struggling").select("assignment_id, student_id, recent_answers, recent_correct, latest_answer_at");
  const [events, speed, struggling] = await Promise.all([
    only ? eventRows.in("class_id", only.periodIds) : teacherId ? eventRows.eq("teacher_id", teacherId) : eventRows,
    only?.speed === false ? { data: [], error: null } : supabase.from("student_speed_flags").select("student_id, answers, assignments, median_ratio"),
    only ? strugglingRows.in("class_id", only.periodIds) : teacherId ? strugglingRows.eq("teacher_id", teacherId) : strugglingRows,
  ]);
  if (events.error || speed.error || struggling.error) throw new Error("Could not load the watch list.");

  const studentIds = [
    ...new Set([...(events.data ?? []), ...(speed.data ?? []), ...(struggling.data ?? [])].map((r) => r.student_id)),
  ];
  const assignmentIds = [...new Set([...(events.data ?? []), ...(struggling.data ?? [])].map((r) => r.assignment_id))];
  const [profiles, assignments, latest] = await Promise.all([
    rowsFor(studentIds, (ids) => supabase.from("profiles").select("id, display_name").in("id", ids).order("id")),
    rowsFor(assignmentIds, (ids) =>
      supabase
        .from("assignment_summary")
        .select("assignment_id, review_id, class_id, review_title, class_name, class_section")
        .in("assignment_id", ids)
        .order("assignment_id"),
    ),
    (speed.data ?? []).length
      ? supabase
          .from("practice_attempts")
          .select("student_id, assignment_id, started_at")
          .in("student_id", (speed.data ?? []).map((r) => r.student_id))
          .order("started_at", { ascending: false })
      : Promise.resolve({ data: [], error: null }),
  ]);
  const nameFor = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name]));
  const assignmentFor = new Map((assignments.data ?? []).map((a) => [a.assignment_id, a]));
  const courseOf = await classOfPeriods(supabase, [...new Set((assignments.data ?? []).map((a) => a.class_id))]);
  const logHref = (a: { review_id: string; class_id: string } | undefined, studentId: string) => {
    const courseId = a && courseOf.get(a.class_id);
    return a && courseId ? practiceStudentPath(courseId, a.review_id, a.class_id, studentId) : null;
  };
  const latestFor = new Map<string, string>();
  for (const row of latest.data ?? []) if (!latestFor.has(row.student_id)) latestFor.set(row.student_id, row.assignment_id);

  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const items: WatchItem[] = (events.data ?? []).map((r) => {
    const a = assignmentFor.get(r.assignment_id);
    const reasons = [
      r.voided_cards > 0 && `Left ${plural(r.voided_cards, "question", "questions")} mid-question`,
      r.copy_attempts > 0 && plural(r.copy_attempts, "copy attempt", "copy attempts"),
      r.page_modifications > 0 && "Possible browser extension",
    ].filter(Boolean) as string[];
    return {
      key: `${r.assignment_id}:${r.student_id}`,
      studentId: r.student_id,
      studentName: nameFor.get(r.student_id) ?? "Unknown student",
      assignmentId: r.assignment_id,
      classId: a?.class_id ?? null,
      detailsAssignmentId: r.assignment_id,
      detailsHref: logHref(a, r.student_id),
      context: a ? `${a.review_title} · ${classLabel(a.class_name, a.class_section)}` : "Practice",
      practiceTitle: a?.review_title ?? null,
      reasons,
      signs: true,
      latestAt: r.latest_event_at,
    };
  });
  // Struggling joins the same student-and-assignment row when there is one.
  const byKey = new Map(items.map((i) => [i.key, i]));
  for (const r of struggling.data ?? []) {
    const key = `${r.assignment_id}:${r.student_id}`;
    const reason = `Struggling: ${r.recent_correct} of the last ${r.recent_answers} right`;
    const existing = byKey.get(key);
    if (existing) {
      existing.reasons.push(reason);
      if (!existing.latestAt || r.latest_answer_at > existing.latestAt) existing.latestAt = r.latest_answer_at;
      continue;
    }
    const a = assignmentFor.get(r.assignment_id);
    const item: WatchItem = {
      key,
      studentId: r.student_id,
      studentName: nameFor.get(r.student_id) ?? "Unknown student",
      assignmentId: r.assignment_id,
      classId: a?.class_id ?? null,
      detailsAssignmentId: r.assignment_id,
      detailsHref: logHref(a, r.student_id),
      context: a ? `${a.review_title} · ${classLabel(a.class_name, a.class_section)}` : "Practice",
      practiceTitle: a?.review_title ?? null,
      reasons: [reason],
      signs: false,
      latestAt: r.latest_answer_at,
    };
    items.push(item);
    byKey.set(key, item);
  }
  items.sort((x, y) => (y.latestAt ?? "").localeCompare(x.latestAt ?? ""));

  for (const r of speed.data ?? []) {
    const times = Number(r.median_ratio) > 0 ? Math.round(1 / Number(r.median_ratio)) : null;
    items.push({
      key: `speed:${r.student_id}`,
      studentId: r.student_id,
      studentName: nameFor.get(r.student_id) ?? "Unknown student",
      assignmentId: null,
      classId: null,
      detailsAssignmentId: latestFor.get(r.student_id) ?? null,
      detailsHref: null,
      context: `Across ${plural(r.assignments, "practice", "practices")}`,
      practiceTitle: null,
      reasons: [`Consistently very fast${times ? ` (about ${times}× faster than classmates)` : ""} over ${r.answers} answers`],
      signs: true,
      latestAt: null,
    });
  }
  return items;
}
