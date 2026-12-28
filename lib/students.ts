import { io } from "next/cache";
import { flagText, getAttentionFlags, targetOf, type AttentionFlag, type AttentionTarget } from "@/lib/attention";
import { carryCounts, type CarryCount } from "@/lib/carry-progress";
import { getClassOutline, getClassFrame, getUnitSkills, type ClassOutline, type ClassFrame } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { getWatchList, type WatchItem } from "@/lib/dashboard";
import type { LabCellStatus } from "@/lib/lab-grades";
import { getLab } from "@/lib/labs/registry";
import { attentionReason, rosterOrder, type SkillStatus } from "@/lib/student-labels";
import { getStudentEmails } from "@/lib/student-emails";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Read-only queries for the Students tab and one student's page
// (docs/redesign-phase-4-plan.md). Every query runs as the signed-in teacher,
// so RLS returns only their own rows. Call after requireTeacher(), inside a
// <Suspense> boundary.

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type PeriodCard = {
  id: string;
  label: string;
  archived: boolean;
  activeStudents: number;
  code: { code: string; enabled: boolean; expiresAt: string | null } | null;
};

/** One needs-attention reason: words, a due date shown after them (missing work), and what Dismiss clears. */
export type AttentionNote = { text: string; dueAt: string | null; target: AttentionTarget };

/** One row of the roster: a student in one period (active), or their last period (removed). */
export type RosterRow = {
  studentId: string;
  name: string;
  /** Sign-in email (active students only; null if it can't be read). */
  email: string | null;
  periodId: string;
  periodLabel: string;
  status: "active" | "removed";
  lastActiveAt: string | null;
  /** Skills in the current unit: proficient of total; null without a current unit. */
  unitSkills: { proficient: number; total: number } | null;
  extraTime: number | null;
  /** Game mode: practice days and stars in the last 7 days; null if they couldn't be read. */
  week: { days: number; stars: number } | null;
  /** Needs attention (empty when nothing). */
  attention: AttentionNote[];
};

export type ClassStudents = {
  content: ClassFrame;
  periods: PeriodCard[];
  currentUnit: { id: string; title: string } | null;
  /** Active students in roster order (needs attention first, then by name). */
  active: RosterRow[];
  /** Students removed from the class: no active period left. */
  removed: RosterRow[];
};

type Enrollment = { class_id: string; student_id: string; status: "active" | "removed"; joined_at: string; removed_at: string | null };
type StatusRow = {
  student_id: string;
  objective_id: string;
  status: "proficient" | "developing";
  answers: number;
  last10_answers: number;
  last10_correct: number;
  last_answered_at: string | null;
};

/** The Students tab: period cards with class codes, and the roster. Null if it isn't the teacher's class. */
export async function getClassStudents(teacherId: string, courseId: string): Promise<ClassStudents | null> {
  const content = await getClassFrame(teacherId, courseId);
  if (!content) return null;
  const current = content.units.find((u) => u.id === content.course.currentUnitId) ?? null;
  await io();
  const supabase = await createClient();
  const periodIds = content.periods.map((p) => p.id);
  const [codes, enrollments, extra, statuses, attempts, watch, flags, starWeek, unitSkills] = await Promise.all([
    periodIds.length ? supabase.from("class_join_codes").select("class_id, code, enabled, expires_at").in("class_id", periodIds) : empty(),
    periodIds.length
      ? supabase.from("class_enrollments").select("class_id, student_id, status, joined_at, removed_at").in("class_id", periodIds)
      : empty(),
    supabase.from("student_accommodations").select("student_id, time_multiplier").eq("course_id", courseId),
    allRows(() =>
      supabase
        .from("student_skill_status")
        .select("student_id, objective_id, status, answers, last10_answers, last10_correct, last_answered_at")
        .eq("course_id", courseId)
        .order("student_id")
        .order("objective_id"),
    ),
    periodIds.length
      ? supabase.from("practice_attempts").select("student_id, started_at").in("class_id", periodIds).order("started_at", { ascending: false })
      : empty(),
    getWatchList(teacherId, { periodIds, speed: true }),
    getAttentionFlags(teacherId, courseId),
    // Optional: if it can't be read, the two columns show a dash.
    supabase.rpc("class_star_activity", { p_course_id: courseId }),
    current ? getUnitSkills(teacherId, courseId, current.id) : [],
  ]);
  const weekFor = starWeek.error
    ? null
    : new Map(
        ((starWeek.data ?? []) as { student_id: string; practice_days: number; stars: number }[]).map((r) => [
          r.student_id,
          { days: Number(r.practice_days), stars: Number(r.stars) },
        ]),
      );
  const labSaves = await labActivity(supabase, periodIds);
  if (codes.error || enrollments.error || extra.error || statuses.error || attempts.error) {
    throw new Error("Could not load this class's students.");
  }

  const codeFor = new Map((codes.data ?? []).map((c) => [c.class_id, c]));
  const periods: PeriodCard[] = content.periods.map((p) => {
    const c = codeFor.get(p.id);
    return { ...p, code: c ? { code: c.code, enabled: c.enabled, expiresAt: c.expires_at } : null };
  });

  const rows = (enrollments.data ?? []) as Enrollment[];
  const [names, emails] = await Promise.all([
    displayNames(supabase, [...new Set(rows.map((r) => r.student_id))]),
    getStudentEmails(supabase, rows.filter((r) => r.status === "active").map((r) => r.student_id)),
  ]);
  const extraFor = new Map((extra.data ?? []).map((r) => [r.student_id, Number(r.time_multiplier)]));
  const lastActive = latestActivity((statuses.data ?? []) as StatusRow[], [...(attempts.data ?? []), ...labSaves]);
  const unitSkillIds = unitSkills.map((s) => s.id);
  const proficientIn = new Map<string, Set<string>>();
  for (const r of (statuses.data ?? []) as StatusRow[]) {
    if (r.status !== "proficient") continue;
    if (!proficientIn.has(r.student_id)) proficientIn.set(r.student_id, new Set());
    proficientIn.get(r.student_id)!.add(r.objective_id);
  }
  const attentionFor = attentionByStudent(watch, flags, new Set(periodIds), new Set(rows.map((r) => r.student_id)));
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));

  const toRow = (e: Enrollment): RosterRow => ({
    studentId: e.student_id,
    name: names.get(e.student_id) ?? "Unknown student",
    email: e.status === "active" ? (emails.get(e.student_id) ?? null) : null,
    periodId: e.class_id,
    periodLabel: labelFor.get(e.class_id) ?? "Period",
    status: e.status,
    lastActiveAt: lastActive.get(e.student_id) ?? null,
    unitSkills: current
      ? { proficient: unitSkillIds.filter((id) => proficientIn.get(e.student_id)?.has(id)).length, total: unitSkillIds.length }
      : null,
    extraTime: extraFor.get(e.student_id) ?? null,
    week: weekFor ? (weekFor.get(e.student_id) ?? { days: 0, stars: 0 }) : null,
    attention: e.status === "active" ? (attentionFor.get(e.student_id) ?? []).filter((a) => a.periodId === null || a.periodId === e.class_id) : [],
  });

  const activeStudents = new Set(rows.filter((r) => r.status === "active").map((r) => r.student_id));
  // A removed student shows once, in the period they left last.
  const lastRemoved = new Map<string, Enrollment>();
  for (const r of rows) {
    if (r.status !== "removed" || activeStudents.has(r.student_id)) continue;
    const seen = lastRemoved.get(r.student_id);
    if (!seen || (r.removed_at ?? "") > (seen.removed_at ?? "")) lastRemoved.set(r.student_id, r);
  }
  return {
    content,
    periods,
    currentUnit: current ? { id: current.id, title: current.title } : null,
    active: rosterOrder(rows.filter((r) => r.status === "active").map(toRow)),
    removed: [...lastRemoved.values()].map(toRow).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// ---------------------------------------------------------------------------
// One student

export type StudentWorkItem = {
  kind: "practice" | "lab";
  /** The practice's or the lab's assignment in that period. */
  assignmentId: string;
  /** Practice only. */
  reviewId: string | null;
  title: string;
  /** Its place in the unit (practice and labs share one order). */
  position: number;
  unitId: string | null;
  periodId: string;
  /** Set when it's from a period they've left ("in Period 2"). */
  formerPeriodLabel: string | null;
  dueAt: string | null;
  skillsProficient: number;
  skillsTotal: number;
  /** Practice: the score now, with part credit. */
  currentPct: number;
  started: boolean;
  /** Graded, past their deadline, nothing answered (or handed in) before it (the Grades tab's Missing). */
  missing: boolean;
  /** Graded, past their deadline, work only after it (the Grades tab's Late). */
  late: boolean;
  /** Their teacher excused it: it doesn't count. */
  excused: boolean;
  /** Labs only. */
  lab: { labId: string; activityId: string; status: LabCellStatus; bestPct: number | null; reportAttemptId: string | null } | null;
};

export type StudentSkillRow = {
  id: string;
  title: string;
  unitId: string | null;
  status: SkillStatus;
  last10Correct: number;
  last10Answers: number;
};

export type ClassStudent = {
  content: ClassOutline;
  studentId: string;
  name: string;
  /** Their active period(s) in this class; empty when removed from the class. */
  activePeriods: { id: string; label: string }[];
  /** Every period they've been in, with status. */
  enrollments: { periodId: string; label: string; status: "active" | "removed" }[];
  lastActiveAt: string | null;
  extraTime: number | null;
  /** The class's active students in roster order, one for each period they're in (Previous / Next). */
  roster: { studentId: string; periodId: string; name: string }[];
  /** Reasons in words, and the flags Dismiss clears. */
  attention: AttentionNote[];
  work: StudentWorkItem[];
  skills: StudentSkillRow[];
  /** What their practice would do in each other period, if they moved there. */
  carry: Record<string, CarryCount>;
  /** Game mode: their last 4 weeks (oldest first), or null if they couldn't be read. */
  weeks: { weekStart: string; practiceDays: number; stars: number }[] | null;
};

/** One student's page in a class, or null if they've never been in one of its periods. */
export async function getClassStudent(teacherId: string, courseId: string, studentId: string): Promise<ClassStudent | null> {
  if (!isUuid(studentId)) return null;
  const content = await getClassOutline(teacherId, courseId);
  if (!content) return null;
  await io();
  const supabase = await createClient();
  const periodIds = content.periods.map((p) => p.id);
  if (periodIds.length === 0) return null;

  const [classmates, extra, statuses, attempts, assignments, watch, profile, flags, starWeeks] = await Promise.all([
    supabase.from("class_enrollments").select("class_id, student_id, status, joined_at, removed_at").in("class_id", periodIds),
    supabase.from("student_accommodations").select("time_multiplier").eq("course_id", courseId).eq("student_id", studentId).maybeSingle(),
    supabase
      .from("student_skill_status")
      .select("student_id, objective_id, status, answers, last10_answers, last10_correct, last_answered_at")
      .eq("course_id", courseId)
      .eq("student_id", studentId),
    supabase.from("practice_attempts").select("student_id, started_at").in("class_id", periodIds).eq("student_id", studentId),
    supabase.from("assignments").select("id, review_id, class_id, due_at, archived_at").in("class_id", periodIds),
    getWatchList(teacherId, { periodIds, speed: true }),
    supabase.from("profiles").select("display_name").eq("id", studentId).maybeSingle(),
    getAttentionFlags(teacherId, courseId),
    // Optional: if it can't be read, the page says so in that one section.
    supabase.rpc("student_star_weeks", { p_course_id: courseId, p_student_id: studentId }),
  ]);
  if (classmates.error || extra.error || statuses.error || attempts.error || assignments.error) {
    throw new Error("Could not load this student.");
  }
  const [names, labSaves, labCells, notGiven] = await Promise.all([
    displayNames(supabase, [...new Set((classmates.data ?? []).filter((e) => e.status === "active").map((e) => e.student_id as string))]),
    labActivity(supabase, periodIds, studentId),
    supabase
      .from("lab_gradebook_cells")
      .select("lab_assignment_id, class_id, activity_id, lab_id, unit_id, activity_position, effective_due_at, class_due_at, status, best_pct, report_attempt_id, live")
      .eq("course_id", courseId)
      .eq("student_id", studentId),
    supabase.from("work_not_given").select("assignment_id").eq("student_id", studentId).in("class_id", periodIds),
  ]);
  if (labCells.error || notGiven.error) throw new Error("Could not load this student.");
  const everyone = (classmates.data ?? []) as Enrollment[];
  const mine = everyone.filter((e) => e.student_id === studentId);
  if (mine.length === 0) return null;

  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const activeIds = new Set(mine.filter((e) => e.status === "active").map((e) => e.class_id));
  const theirPeriods = new Set(mine.map((e) => e.class_id));

  // Their practice: every assignment in a period they've been in, except what they weren't given.
  const withoutIt = new Set((notGiven.data ?? []).map((n) => n.assignment_id as string));
  const theirAssignments = (assignments.data ?? []).filter((a) => theirPeriods.has(a.class_id) && !a.archived_at && !withoutIt.has(a.id));
  const ids = theirAssignments.map((a) => a.id);
  const [skillLinks, progress, started, missingCells] = await Promise.all([
    rowsFor(ids, (some) =>
      supabase
        .from("assignment_objectives")
        .select("assignment_id, objective_id")
        .in("assignment_id", some)
        .order("assignment_id")
        .order("objective_id"),
    ),
    // Archived ones too: answers there still count if the student moves.
    rowsFor((assignments.data ?? []).filter((a) => theirPeriods.has(a.class_id)).map((a) => a.id as string), (some) =>
      supabase
        .from("objective_mastery")
        .select("assignment_id, objective_id, is_mastered, distinct_answered")
        .in("assignment_id", some)
        .eq("student_id", studentId)
        .order("assignment_id")
        .order("objective_id"),
    ),
    rowsFor(ids, (some) =>
      supabase.from("assignment_progress").select("assignment_id, current_pct").in("assignment_id", some).eq("student_id", studentId).order("assignment_id"),
    ),
    supabase
      .from("gradebook_cells")
      .select("assignment_id, status")
      .eq("course_id", courseId)
      .eq("student_id", studentId)
      .in("status", ["missing", "late", "excused"]),
  ]);
  if (skillLinks.error || progress.error || started.error || missingCells.error) throw new Error("Could not load this student.");
  const totalFor = countBy((skillLinks.data ?? []).map((l) => l.assignment_id));
  const proficientFor = countBy((progress.data ?? []).filter((p) => p.is_mastered).map((p) => p.assignment_id));
  const answeredSet = new Set((progress.data ?? []).filter((p) => p.distinct_answered > 0).map((p) => p.assignment_id as string));
  const startedSet = new Set((started.data ?? []).map((p) => p.assignment_id));
  const pctFor = new Map((started.data ?? []).map((p) => [p.assignment_id as string, Number(p.current_pct)]));
  const pastDue = (missingCells.data ?? []) as { assignment_id: string; status: "missing" | "late" | "excused" }[];
  const missingSet = new Set(pastDue.filter((c) => c.status === "missing").map((c) => c.assignment_id));
  const lateSet = new Set(pastDue.filter((c) => c.status === "late").map((c) => c.assignment_id));
  const excusedSet = new Set(pastDue.filter((c) => c.status === "excused").map((c) => c.assignment_id));
  const activityFor = new Map(content.activities.map((a) => [a.reviewId, a]));

  const work: StudentWorkItem[] = theirAssignments
    .filter((a) => activityFor.has(a.review_id))
    .map((a) => {
      const activity = activityFor.get(a.review_id)!;
      return {
        kind: "practice" as const,
        assignmentId: a.id,
        reviewId: a.review_id,
        title: activity.title,
        position: activity.position,
        unitId: activity.unitId,
        periodId: a.class_id,
        formerPeriodLabel: activeIds.has(a.class_id) ? null : (labelFor.get(a.class_id) ?? "another period"),
        dueAt: a.due_at,
        skillsProficient: proficientFor.get(a.id) ?? 0,
        skillsTotal: totalFor.get(a.id) ?? 0,
        currentPct: pctFor.get(a.id) ?? 0,
        started: startedSet.has(a.id),
        missing: missingSet.has(a.id),
        late: lateSet.has(a.id),
        excused: excusedSet.has(a.id),
        lab: null,
      };
    });
  // Their labs: every live lab assignment in a period they've been in (labs phase 7).
  type LabCell = {
    lab_assignment_id: string;
    class_id: string;
    activity_id: string;
    lab_id: string;
    unit_id: string | null;
    activity_position: number;
    effective_due_at: string | null;
    class_due_at: string | null;
    status: LabCellStatus;
    best_pct: number | string | null;
    report_attempt_id: string | null;
    live: boolean;
  };
  for (const c of (labCells.data ?? []) as LabCell[]) {
    if (!c.live) continue;
    work.push({
      kind: "lab",
      assignmentId: c.lab_assignment_id,
      reviewId: null,
      title: getLab(c.lab_id)?.name ?? c.lab_id,
      position: c.activity_position,
      unitId: c.unit_id,
      periodId: c.class_id,
      formerPeriodLabel: activeIds.has(c.class_id) ? null : (labelFor.get(c.class_id) ?? "another period"),
      dueAt: c.effective_due_at ?? c.class_due_at,
      skillsProficient: 0,
      skillsTotal: 0,
      currentPct: 0,
      started: c.status !== "not_started" && c.status !== "missing",
      missing: c.status === "missing",
      late: c.status === "late",
      excused: c.status === "excused",
      lab: {
        labId: c.lab_id,
        activityId: c.activity_id,
        status: c.status,
        bestPct: c.best_pct === null ? null : Number(c.best_pct),
        reportAttemptId: c.report_attempt_id,
      },
    });
  }
  work.sort((x, y) => x.position - y.position || x.title.localeCompare(y.title));

  const statusFor = new Map(((statuses.data ?? []) as StatusRow[]).map((r) => [r.objective_id, r]));
  const skills: StudentSkillRow[] = content.skills
    .filter((s) => !s.archived)
    .map((s) => {
      const r = statusFor.get(s.id);
      return {
        id: s.id,
        title: s.title,
        unitId: s.unitId,
        status: (r?.status ?? "not_started") as SkillStatus,
        last10Correct: r?.last10_correct ?? 0,
        last10Answers: r?.last10_answers ?? 0,
      };
    });

  const attentionFor = attentionByStudent(watch, flags, new Set(periodIds), new Set(everyone.map((e) => e.student_id)));
  // The Students tab's order: a period's flag counts in that period, one across classes in each.
  const roster = rosterOrder(
    everyone
      .filter((e) => e.status === "active")
      .map((e) => ({
        studentId: e.student_id,
        periodId: e.class_id,
        name: names.get(e.student_id) ?? "Unknown student",
        attention: (attentionFor.get(e.student_id) ?? []).filter((a) => a.periodId === null || a.periodId === e.class_id),
      })),
  ).map(({ studentId, periodId, name }) => ({ studentId, periodId, name }));
  const attention: AttentionNote[] = active(mine)
    ? (attentionFor.get(studentId) ?? []).map(
        ({ text, dueAt, target }) => ({ text, dueAt, target }),
      )
    : [];

  return {
    content,
    roster,
    studentId,
    name: profile.data?.display_name ?? "Unknown student",
    activePeriods: [...activeIds].map((id) => ({ id, label: labelFor.get(id) ?? "Period" })),
    enrollments: mine.map((e) => ({ periodId: e.class_id, label: labelFor.get(e.class_id) ?? "Period", status: e.status })),
    lastActiveAt: latestActivity((statuses.data ?? []) as StatusRow[], [...(attempts.data ?? []), ...labSaves]).get(studentId) ?? null,
    extraTime: extra.data ? Number(extra.data.time_multiplier) : null,
    attention,
    work,
    skills,
    weeks: starWeeks.error
      ? null
      : ((starWeeks.data ?? []) as { week_start: string; practice_days: number; stars: number }[]).map((w) => ({
          weekStart: w.week_start,
          practiceDays: Number(w.practice_days),
          stars: Number(w.stars),
        })),
    carry: carryCounts(
      mine.find((e) => e.status === "active")?.class_id ?? "",
      periodIds,
      (assignments.data ?? []).map((a) => ({ id: a.id, reviewId: a.review_id, periodId: a.class_id, archived: a.archived_at !== null })),
      answeredSet,
    ),
  };
}

// ---------------------------------------------------------------------------

const active = (rows: Enrollment[]) => rows.some((r) => r.status === "active");

/**
 * Each student's needs-attention reasons in this class: watch flags in its
 * periods, the cross-practice speed flag, then missing and inactive.
 * `periodId` is the flag's period (null for the speed flag).
 */
function attentionByStudent(watch: WatchItem[], flags: AttentionFlag[], periods: Set<string>, students: Set<string>) {
  const out = new Map<string, (AttentionNote & { periodId: string | null })[]>();
  const add = (studentId: string, note: AttentionNote & { periodId: string | null }) =>
    out.set(studentId, [...(out.get(studentId) ?? []), note]);
  for (const item of watch) {
    if (!students.has(item.studentId)) continue;
    if (item.classId !== null && !periods.has(item.classId)) continue;
    for (const reason of item.reasons) {
      add(item.studentId, {
        text: attentionReason(reason, item.practiceTitle),
        dueAt: null,
        target: { kind: "watch", assignmentId: item.assignmentId },
        periodId: item.classId,
      });
    }
  }
  for (const flag of flags) {
    if (!students.has(flag.studentId) || !periods.has(flag.periodId)) continue;
    add(flag.studentId, {
      text: flagText(flag),
      dueAt: flag.kind === "missing" ? flag.dueAt : null,
      target: targetOf(flag),
      periodId: flag.periodId,
    });
  }
  return out;
}

/** Lab saves on assignments in these periods, as activity (phase 7: lab work counts). */
async function labActivity(supabase: Supabase, periodIds: string[], studentId?: string) {
  if (periodIds.length === 0) return [];
  const { data, error } = await allRows(() => {
    const rows = supabase.from("lab_attempts").select("student_id, last_saved_at").in("class_id", periodIds);
    return (studentId ? rows.eq("student_id", studentId) : rows).order("last_saved_at", { ascending: false }).order("id");
  });
  if (error) throw new Error("Could not load lab work.");
  return (data ?? []).map((r) => ({ student_id: r.student_id as string, started_at: r.last_saved_at as string }));
}

/** Latest answer, session start or lab save per student. */
function latestActivity(statuses: StatusRow[], attempts: { student_id: string; started_at: string }[]) {
  const latest = new Map<string, string>();
  const bump = (id: string, at: string | null) => {
    if (at && (!latest.has(id) || at > latest.get(id)!)) latest.set(id, at);
  };
  for (const r of statuses) bump(r.student_id, r.last_answered_at);
  for (const r of attempts) bump(r.student_id, r.started_at);
  return latest;
}

async function displayNames(supabase: Supabase, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const { data, error } = await rowsFor(ids, (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id"));
  if (error) throw new Error("Could not load student names.");
  return new Map((data ?? []).map((p) => [p.id, p.display_name as string]));
}

function countBy(values: string[]) {
  const m = new Map<string, number>();
  for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
  return m;
}

function empty() {
  return Promise.resolve({ data: [] as never[], error: null });
}
