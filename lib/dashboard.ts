import { GRADED_TYPES } from "@/lib/graded-answers";
import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import { labPeriodCounts, type LabCellStatus, type LabPeriodCounts } from "@/lib/lab-grades";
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

export type DashboardAssignment = {
  id: string;
  /** The class (`courses` row) its period belongs to. */
  courseId: string;
  reviewId: string;
  reviewTitle: string;
  classId: string;
  className: string;
  mode: "formative" | "graded";
  dueAt: string | null;
  activeStudents: number;
  averagePct: number;
  fullyMastered: number;
  notStarted: number;
};

export type DashboardClass = {
  id: string;
  /** The class (`courses` row) this period belongs to. */
  courseId: string;
  name: string;
  section: string | null;
  activeStudents: number;
  liveAssignments: number;
  averagePct: number | null;
  fullyMastered: number;
};

export type TeacherDashboardData = {
  setup: { hasClass: boolean; hasReadyObjective: boolean; hasPublishedReview: boolean; hasAssignment: boolean };
  classes: DashboardClass[];
  assignments: DashboardAssignment[];
  totals: { students: number; liveAssignments: number; practice: number; graded: number; averagePct: number | null };
};

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Each period's class (`courses` row), for addresses under /classes/[id]. */
async function classOfPeriods(supabase: Supabase, periodIds: string[]): Promise<Map<string, string>> {
  if (periodIds.length === 0) return new Map();
  const { data, error } = await supabase.from("classes").select("id, course_id").in("id", periodIds);
  if (error) throw new Error("Could not load your classes.");
  return new Map((data ?? []).map((c) => [c.id, c.course_id]));
}

export async function getTeacherDashboard(teacherId: string): Promise<TeacherDashboardData> {
  await io();
  const supabase = await createClient();
  const [classRows, assignmentRows, activeQuestions, published, anyAssignment] = await Promise.all([
    supabase
      .from("class_progress_summary")
      .select("class_id, course_id, name, section, archived, active_students, live_assignments, students_fully_mastered, average_current_pct")
      .eq("teacher_id", teacherId)
      .eq("archived", false)
      .order("name"),
    allRows(() =>
      supabase
        .from("assignment_summary")
        .select("assignment_id, review_id, review_title, class_id, class_name, class_section, mode, class_due_at, opens_at")
        .eq("teacher_id", teacherId)
        .eq("live", true)
        .order("assignment_id"),
    ),
    allRows(() => supabase.from("questions").select("objective_id").eq("teacher_id", teacherId).eq("status", "active").not("answer_type", "in", GRADED_TYPES).order("id")),
    supabase.from("reviews").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId).eq("status", "published"),
    supabase.from("assignments").select("id", { count: "exact", head: true }).eq("teacher_id", teacherId),
  ]);
  if (classRows.error || assignmentRows.error || activeQuestions.error || published.error || anyAssignment.error) {
    throw new Error("Could not load your dashboard.");
  }

  const assignmentIds = (assignmentRows.data ?? []).map((a) => a.assignment_id);
  const classIds = [...new Set((assignmentRows.data ?? []).map((a) => a.class_id))];
  const [progress, enrollments, courseOf] = await Promise.all([
    rowsFor(assignmentIds, (ids) =>
      supabase
        .from("assignment_progress")
        .select("assignment_id, student_id, current_pct")
        .in("assignment_id", ids)
        .order("assignment_id")
        .order("student_id"),
    ),
    rowsFor(classIds, (ids) =>
      supabase.from("class_enrollments").select("class_id, student_id").eq("status", "active").in("class_id", ids).order("class_id").order("student_id"),
    ),
    classOfPeriods(supabase, classIds),
  ]);
  if (progress.error || enrollments.error) throw new Error("Could not load your dashboard.");

  const activeByClass = new Map<string, Set<string>>();
  for (const e of enrollments.data ?? []) {
    if (!activeByClass.has(e.class_id)) activeByClass.set(e.class_id, new Set());
    activeByClass.get(e.class_id)!.add(e.student_id);
  }
  const pctFor = new Map<string, number>();
  for (const p of progress.data ?? []) pctFor.set(`${p.assignment_id}:${p.student_id}`, Number(p.current_pct));

  const assignments: DashboardAssignment[] = (assignmentRows.data ?? []).map((a) => {
    const students = [...(activeByClass.get(a.class_id) ?? [])];
    const pcts = students.map((s) => pctFor.get(`${a.assignment_id}:${s}`));
    const started = pcts.filter((p) => p !== undefined) as number[];
    return {
      id: a.assignment_id,
      courseId: courseOf.get(a.class_id) ?? "",
      reviewId: a.review_id,
      reviewTitle: a.review_title,
      classId: a.class_id,
      className: a.class_section ? `${a.class_name} · ${a.class_section}` : a.class_name,
      mode: a.mode,
      dueAt: a.class_due_at,
      activeStudents: students.length,
      averagePct: students.length ? started.reduce((x, y) => x + y, 0) / students.length : 0,
      fullyMastered: started.filter((p) => p === 100).length,
      notStarted: students.length - started.length,
    };
  });
  // Soonest due first; no due date last; then by title.
  assignments.sort(
    (a, b) =>
      (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity) ||
      a.reviewTitle.localeCompare(b.reviewTitle),
  );

  const classes: DashboardClass[] = (classRows.data ?? []).map((c) => ({
    id: c.class_id,
    courseId: c.course_id,
    name: c.name,
    section: c.section,
    activeStudents: Number(c.active_students),
    liveAssignments: Number(c.live_assignments),
    averagePct: c.average_current_pct === null ? null : Number(c.average_current_pct),
    fullyMastered: Number(c.students_fully_mastered),
  }));

  // Average over every (active student, live assignment) pair.
  const pairs = assignments.reduce((n, a) => n + a.activeStudents, 0);
  const sum = assignments.reduce((n, a) => n + a.averagePct * a.activeStudents, 0);
  const perObjective = new Map<string, number>();
  for (const q of activeQuestions.data ?? []) perObjective.set(q.objective_id, (perObjective.get(q.objective_id) ?? 0) + 1);

  return {
    setup: {
      hasClass: classes.length > 0,
      hasReadyObjective: [...perObjective.values()].some((n) => n >= MIN_ACTIVE_QUESTIONS),
      hasPublishedReview: (published.count ?? 0) > 0,
      hasAssignment: (anyAssignment.count ?? 0) > 0,
    },
    classes,
    assignments,
    totals: {
      students: classes.reduce((n, c) => n + c.activeStudents, 0),
      liveAssignments: assignments.length,
      practice: assignments.filter((a) => a.mode === "formative").length,
      graded: assignments.filter((a) => a.mode === "graded").length,
      averagePct: pairs ? sum / pairs : null,
    },
  };
}

// ---------------------------------------------------------------------------
// Labs in progress (phase 7): each live lab assignment, soonest due first.

export type DashboardLab = {
  id: string;
  courseId: string;
  activityId: string;
  labId: string;
  periodId: string;
  className: string;
  graded: boolean;
  dueAt: string | null;
  counts: LabPeriodCounts;
};

export async function getTeacherLabs(teacherId: string): Promise<DashboardLab[]> {
  await io();
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("lab_assignments")
    .select("id, activity_id, class_id, lab_id, due_at, graded")
    .eq("teacher_id", teacherId)
    .is("archived_at", null)
    .lte("opens_at", new Date().toISOString());
  if (error) throw new Error("Could not load your labs.");
  if (!rows?.length) return [];
  const periodIds = [...new Set(rows.map((r) => r.class_id as string))];
  const activityIds = [...new Set(rows.map((r) => r.activity_id as string))];
  const [periods, activities, cells] = await Promise.all([
    supabase.from("classes").select("id, name, section, course_id, archived_at").in("id", periodIds),
    supabase.from("activities").select("id, archived_at").in("id", activityIds),
    supabase
      .from("lab_gradebook_cells")
      .select("lab_assignment_id, status, in_progress, best_pct, enrollment_status")
      .in("lab_assignment_id", rows.map((r) => r.id as string))
      .eq("enrollment_status", "active"),
  ]);
  if (periods.error || activities.error || cells.error) throw new Error("Could not load your labs.");
  const periodFor = new Map((periods.data ?? []).map((p) => [p.id as string, p]));
  const archivedActivity = new Set((activities.data ?? []).filter((a) => a.archived_at).map((a) => a.id as string));
  return rows
    .filter((r) => !archivedActivity.has(r.activity_id) && periodFor.get(r.class_id) && !periodFor.get(r.class_id)!.archived_at)
    .map((r) => {
      const p = periodFor.get(r.class_id)!;
      const mine = (cells.data ?? []).filter((c) => c.lab_assignment_id === r.id);
      return {
        id: r.id as string,
        courseId: p.course_id as string,
        activityId: r.activity_id as string,
        labId: r.lab_id as string,
        periodId: r.class_id as string,
        className: classLabel(p.name as string, p.section as string | null),
        graded: Boolean(r.graded),
        dueAt: r.due_at as string | null,
        counts: labPeriodCounts(
          mine.map((c) => ({
            status: c.status as LabCellStatus,
            inProgress: Boolean(c.in_progress),
            bestPct: c.best_pct === null ? null : Number(c.best_pct),
          })),
        ),
      };
    })
    .sort((a, b) => (a.dueAt ? Date.parse(a.dueAt) : Infinity) - (b.dueAt ? Date.parse(b.dueAt) : Infinity) || a.className.localeCompare(b.className));
}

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

/** Every student in the assignment's class (removed students only if they have progress). */
export async function getAssignmentStudents(
  assignmentId: string,
  classId: string,
): Promise<StudentProgressRow[]> {
  if (!isUuid(assignmentId) || !isUuid(classId)) return [];
  await io();
  const supabase = await createClient();
  const [enrollments, progress, mastered, attempts, fluent] = await Promise.all([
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
  if (enrollments.error || progress.error || mastered.error || attempts.error || fluent.error) {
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

  const students = (enrollments.data ?? []).filter((e) => e.status === "active" || progressFor.has(e.student_id));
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
  latestAt: string | null;
};

/** Students on watch (design §4.4): integrity events since dismissal, plus consistently fast students. */
export async function getWatchList(teacherId: string): Promise<WatchItem[]> {
  await io();
  const supabase = await createClient();
  const [events, speed, struggling] = await Promise.all([
    supabase
      .from("student_watch_list")
      .select("assignment_id, student_id, voided_cards, copy_attempts, page_modifications, latest_event_at")
      .eq("teacher_id", teacherId)
      .order("latest_event_at", { ascending: false }),
    supabase.from("student_speed_flags").select("student_id, answers, assignments, median_ratio"),
    // Last 20 answers on an assignment under 50% correct (migration 18).
    supabase
      .from("student_struggling")
      .select("assignment_id, student_id, recent_answers, recent_correct, latest_answer_at")
      .eq("teacher_id", teacherId),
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
      latestAt: null,
    });
  }
  return items;
}

export type LiveTest = {
  /** The period test. */
  id: string;
  testId: string;
  title: string;
  kind: "quiz" | "test";
  courseId: string;
  periodId: string;
  className: string;
  /** null: no close time (open until "Close now"). */
  closesAt: string | null;
  inProgress: number;
};

/** Home's "Live now": tests open in a period now, or with a student still working. */
export async function getLiveTests(teacherId: string): Promise<LiveTest[]> {
  await io();
  const supabase = await createClient();
  const now = new Date();
  // A sitting can run past the close by the time limit and extra time; a day covers it.
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const { data: rows, error } = await supabase
    .from("assessment_assignments")
    .select("id, assessment_id, class_id, opens_at, closes_at")
    .eq("teacher_id", teacherId)
    .is("archived_at", null)
    .lte("opens_at", now.toISOString())
    .or(`closes_at.is.null,closes_at.gt.${since}`);
  if (error) throw new Error("Could not load your tests.");
  if (!rows?.length) return [];
  const ids = rows.map((r) => r.id);
  const [tests, classes, attempts] = await Promise.all([
    supabase.from("assessments").select("id, title, kind, archived_at").in("id", [...new Set(rows.map((r) => r.assessment_id))]),
    supabase.from("classes").select("id, course_id, name, section, archived_at").in("id", [...new Set(rows.map((r) => r.class_id))]),
    supabase.from("assessment_attempts").select("assignment_id").in("assignment_id", ids).eq("status", "in_progress"),
  ]);
  if (tests.error || classes.error || attempts.error) throw new Error("Could not load your tests.");
  const testOf = new Map((tests.data ?? []).map((t) => [t.id, t]));
  const classOf = new Map((classes.data ?? []).map((c) => [c.id, c]));
  const working = new Map<string, number>();
  for (const a of attempts.data ?? []) working.set(a.assignment_id, (working.get(a.assignment_id) ?? 0) + 1);
  return rows
    .flatMap((r): LiveTest[] => {
      const t = testOf.get(r.assessment_id);
      const c = classOf.get(r.class_id);
      const inProgress = working.get(r.id) ?? 0;
      if (!t || t.archived_at || !c || c.archived_at) return [];
      if (r.closes_at !== null && Date.parse(r.closes_at) <= now.getTime() && inProgress === 0) return [];
      return [
        {
          id: r.id,
          testId: t.id,
          title: t.title,
          kind: t.kind === "test" ? "test" : "quiz",
          courseId: c.course_id,
          periodId: c.id,
          className: classLabel(c.name, c.section),
          closesAt: r.closes_at,
          inProgress,
        },
      ];
    })
    // Soonest close first; no close time last.
    .sort((x, y) => (x.closesAt ?? "\uffff").localeCompare(y.closesAt ?? "\uffff"));
}
