import { io } from "next/cache";
import { unitView, type UnitView } from "@/lib/unit-weeks";
import { cache } from "react";
import { displayNames, isUuid } from "@/lib/classes";
import { schoolYearFor } from "@/lib/school-year";
import { scorePending, type MyLabStatus } from "@/lib/lab-grades";
import { getMyLabAttempts } from "@/lib/labs/attempts";
import { getLab } from "@/lib/labs/registry";
import {
  assignmentState,
  bySoonestDue,
  closest,
  improving,
  unitOrder,
  type Marks,
  type SkillState,
} from "@/lib/student-pages";
import { linkedResources, type LinkedResource } from "@/lib/resources-data";
import { allRows, rowsFor } from "@/lib/supabase/rows";
import { getHomeDismissals, stillDismissed } from "@/lib/home-dismissals";
import { createClient } from "@/lib/supabase/server";
import { isNoteKind } from "@/lib/unit-notes";
import { distinctClassColors } from "@/lib/student-home";
import { lessonMark } from "@/lib/lessons/kind";

// Reads for the student pages (docs/redesign-phase-6-plan.md). RLS limits
// everything to the signed-in student: their periods, their classes'
// structure (migration 6), open assignments in their active periods, and
// their own answers and progress.

/** An assigned lab's own details (phase 7). */
export type StudentLab = {
  labId: string;
  status: MyLabStatus;
  bestPct: number | null;
  /** "Trial 2 of 3" for the attempt in progress, if any. */
  inProgressLabel: string | null;
  inProgressAttemptId: string | null;
  lastActivityAt: string | null;
  /** Graded on completion: handing it in by the due date is the grade (no %). */
  completion: boolean;
};

/** A test in the student's period (phase 8), from my_tests. */
export type StudentTest = {
  kind: "quiz" | "test";
  status: "upcoming" | "open" | "in_progress" | "submitted" | "closed";
  /** The time limit with their extra time. */
  minutes: number;
  opensAt: string;
  released: boolean;
  scorePercent: number | null;
  pointsEarned: number | null;
  pointsPossible: number | null;
  /** The teacher allowed another attempt and the student's window is open: "Start attempt 2". */
  anotherAttempt: boolean;
  /** Attempts so far. */
  attemptsUsed: number;
  /** Points the class's late policy took off (once released). */
  lateDeduction: number;
};

/** A unit video in the student's period (docs/unit-videos-design.md). */
export type StudentVideoInfo = {
  status: "not_started" | "in_progress" | "watched";
  /** How long they'll watch (the trim, or the whole video), when known. */
  lengthSeconds: number | null;
  /** Where they stopped (for "Keep watching from 4:05"). */
  positionSeconds: number | null;
  startSeconds: number;
  /** Questions on its timeline (V2), how many they've answered, and whether all are. */
  questionsTotal: number;
  questionsDone: number;
  finished: boolean;
  /** Points so far out of the graded questions' points (0 of 0 when nothing is graded). */
  pointsEarned: number;
  pointsPossible: number;
  /** V3: the teacher excused it (it's no longer due). */
  excused: boolean;
};

/** A hand-in in the student's period (docs/hand-in-grader-calendar-design.md). */
export type StudentHandInInfo = {
  status: "not_started" | "draft" | "handed_in";
  /** Pages in the draft not handed in yet. */
  draftPages: number;
  /** The latest version's pages, and whether it was late. */
  pageCount: number | null;
  late: boolean;
  /** The last time to hand in (null: any time). */
  closeAt: string | null;
};

export type StudentAssignment = {
  /** Practice: the assignment id. Lab: the lab assignment id. Test: the test in the period. Video: the video in the period. */
  id: string;
  kind: "practice" | "lab" | "test" | "video" | "handin";
  /** Hand-ins only. */
  handIn?: StudentHandInInfo | null;
  /** Videos only. */
  video?: StudentVideoInfo | null;
  /** Labs only. */
  lab: StudentLab | null;
  /** Tests only. */
  test?: StudentTest | null;
  reviewId: string;
  periodId: string;
  courseId: string;
  title: string;
  className: string;
  mode: "formative" | "graded";
  dueAt: string | null;
  skillsTotal: number;
  skillsProficient: number;
  currentPct: number;
  finalized: boolean;
  gradePct: number | null;
  inProgressAttemptId: string | null;
  /** Practice only: their teacher requires full screen. */
  fullScreen?: boolean;
  /** Any answer yet (Start or Practice). */
  answered: boolean;
  state: "open" | "done" | "past_due";
  /** Their teacher excused them: it's done, and doesn't count (a video says so in video.excused). */
  excused?: boolean;
  unitId: string | null;
  /** The activity's position in its unit (unit order on the class page). */
  position: number;
  /** The class item (activities row), when known. */
  activityId?: string | null;
  /** Visible resources the teacher shows beside it (R3): "Stuck? Review: …". */
  resources?: LinkedResource[];
};

/** A visible resource in a class's unit (R3: docs/resources-design.md §4). */
export type StudentResourceItem = {
  id: string;
  title: string;
  unitId: string | null;
  position: number;
  /** The student has opened it (U4): "✓ Opened". Never graded. */
  opened?: boolean;
};

/** Practice or a lab the student's period gets on a date (U4): "Opens Mon Jan 12". Only what the row shows. */
export type StudentUpcomingItem = {
  /** The class item (activities row). */
  id: string;
  kind: "practice" | "lab";
  lesson?: true;
  title: string;
  opensAt: string;
  unitId: string | null;
  position: number;
};

/** A shown heading, text (U2), link or file (U3) in a class's unit, placed among the work by position. */
export type StudentNoteItem = {
  id: string;
  kind: "heading" | "text" | "link" | "file";
  /** A heading's, link's or file's title ("" for text). */
  title: string;
  /** A link's web address (opens in a new tab); null otherwise. */
  url?: string | null;
  /** A File item's file, for its row ("PDF · 2 MB"); null otherwise or if it can't be read. */
  file?: { mime: string; bytes: number } | null;
  /** Text's words, Short level rich text ("" for a heading). */
  html: string;
  startsOn: string | null;
  endsOn: string | null;
  unitId: string | null;
  position: number;
};

export type StudentSkill = {
  id: string;
  title: string;
  unitId: string | null;
  state: SkillState;
  /** Developing: the evidence from the assignment where it's closest. */
  marks: Marks;
  distinct: number;
  needed: number;
  improvingRight: number | null;
  /** Where Practice (or Start) goes: the closest assignment, or the soonest due one with the skill. */
  assignmentId: string | null;
};

export type StudentUnit = {
  id: string;
  title: string;
  position: number;
  /** The unit's overview (U2), Full level rich text; "" or missing if none. */
  overviewHtml?: string;
};

export type StudentCourse = {
  id: string;
  name: string;
  /** The class color (courses.color): a palette name, shown as a dot beside the name. */
  color: string;
  periodLabel: string | null;
  currentUnitId: string | null;
  units: StudentUnit[];
  assignments: StudentAssignment[];
  skills: StudentSkill[];
  /** Visible resources, in unit order with the other items (none: an empty list). */
  resources?: StudentResourceItem[];
  /** Visible resources pinned to the top of the class page (R4), first pinned first. */
  pinned?: { id: string; title: string }[];
  /** Shown headings and text (U2), in unit order with the other items. */
  notes?: StudentNoteItem[];
  /** The teacher has shown a syllabus (R4). */
  hasSyllabus?: boolean;
  /** Practice and labs that open later (U4), in unit order with the other items. */
  upcoming?: StudentUpcomingItem[];
  /** How the class page shows units (U5): the teacher's "Students see units as". */
  unitView?: UnitView;
  /** The teacher lets students switch between List and Week by week. */
  canSwitchUnitView?: boolean;
  /** A class an admin closed: everything opens, nothing can be handed in or started. */
  ended?: EndedClass | null;
};

export type EndedClass = { closedAt: string; schoolYear: string; teacher: string | null };

type Supabase = Awaited<ReturnType<typeof createClient>>;

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/** The student's periods (any status), each with its class's id. */
async function enrollments(supabase: Supabase, studentId: string) {
  const { data, error } = await supabase
    .from("class_enrollments")
    .select("status, classes(id, name, section, archived_at, course_id, courses(school_year, closed_at))")
    .eq("student_id", studentId);
  if (error) throw new Error("Could not load your classes.");
  type Row = {
    status: "active" | "removed";
    classes: { id: string; name: string; section: string | null; archived_at: string | null; course_id: string; courses: { school_year: string; closed_at: string | null } | null } | null;
  };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.classes)
    .map((r) => ({
      periodId: r.classes!.id,
      courseId: r.classes!.course_id,
      name: r.classes!.name,
      section: r.classes!.section,
      archived: r.classes!.archived_at !== null,
      active: r.status === "active",
      now: inUse(r.classes!.courses?.school_year ?? null, r.classes!.courses?.closed_at ?? null),
    }));
}

/** This school year's class (or a later one's), and still open: what Home, the menu and "Up next" are about. The others are looked back at. */
export const inUse = (schoolYear: string | null, closedAt: string | null) => closedAt === null && (schoolYear === null || schoolYear >= schoolYearFor(new Date()));

/** Where a class page address points: a class, an old period link, or nothing of theirs. */
export async function resolveStudentClass(
  studentId: string,
  id: string,
): Promise<
  { kind: "course"; status: "active" | "removed" | "archived"; name: string } | { kind: "period"; courseId: string } | null
> {
  if (!isUuid(id)) return null;
  await io();
  const supabase = await createClient();
  const rows = await enrollments(supabase, studentId);
  const period = rows.find((r) => r.periodId === id);
  if (period) return { kind: "period", courseId: period.courseId };
  const mine = rows.filter((r) => r.courseId === id);
  if (mine.length === 0) return null;
  const active = mine.find((r) => r.active && !r.archived);
  if (active) return { kind: "course", status: "active", name: active.name };
  const archived = mine.find((r) => r.active);
  return { kind: "course", status: archived ? "archived" : "removed", name: mine[0].name };
}

/**
 * Every class the student is active in this school year, with its units,
 * their open assignments and the skills those assignments cover. Cached per
 * request: Home, the class page and the sidebar share one read.
 */
export const getStudentCourses = cache((studentId: string): Promise<StudentCourse[]> => loadCourses(studentId, null));

/** One of the student's classes from any year (docs/school-years-design.md §7); null if they're not in it. */
export const getStudentCourse = cache(async (studentId: string, courseId: string): Promise<StudentCourse | null> => {
  const now = (await getStudentCourses(studentId)).find((c) => c.id === courseId);
  return now ?? (await loadCourses(studentId, courseId))[0] ?? null;
});

/** The class one of the student's items is in, whatever the year: this year's first. */
export const getItemCourse = cache(async (studentId: string, kind: ItemKind, id: string): Promise<StudentCourse | null> => {
  const has = (c: StudentCourse) =>
    kind === "resource" ? (c.resources ?? []).some((r) => r.id === id) : kind === "file" ? (c.notes ?? []).some((n) => n.kind === "file" && n.id === id) : c.assignments.some((a) => a.kind === kind && a.id === id);
  const now = (await getStudentCourses(studentId)).find(has);
  if (now || !isUuid(id)) return now ?? null;
  const supabase = await createClient();
  const [table, column] = ITEM_TABLES[kind];
  const { data } = await supabase.from(table).select(kind === "practice" ? "class_id" : "course_id").eq(column, id).limit(1);
  const row = ((data ?? []) as unknown as { course_id?: string; class_id?: string }[])[0];
  const courseId = row?.class_id ? (await enrollments(supabase, studentId)).find((p) => p.periodId === row.class_id)?.courseId : row?.course_id;
  const course = courseId ? await getStudentCourse(studentId, courseId) : null;
  return course && has(course) ? course : null;
});

export type ItemKind = "practice" | "lab" | "test" | "video" | "handin" | "resource" | "file";
const ITEM_TABLES: Record<ItemKind, [string, string]> = {
  practice: ["my_assignments", "assignment_id"],
  lab: ["my_lab_assignments", "lab_assignment_id"],
  test: ["my_tests", "assessment_assignment_id"],
  video: ["my_video_assignments", "video_assignment_id"],
  handin: ["my_hand_ins", "hand_in_assignment_id"],
  resource: ["activities", "resource_id"],
  file: ["activities", "note_id"],
};

/** This year's classes, or the one class asked for. */
async function loadCourses(studentId: string, only: string | null): Promise<StudentCourse[]> {
  await io();
  const supabase = await createClient();
  const periods = (await enrollments(supabase, studentId)).filter((p) => p.active && !p.archived && (only ? p.courseId === only : p.now));
  const courseIds = [...new Set(periods.map((p) => p.courseId))];
  if (courseIds.length === 0) return [];
  const periodIds = periods.map((p) => p.periodId);

  const [courses, units, activities, mine, links, inProgress, statuses, progress, recent, shared, myLabs, labAttempts, myTests, myVideos, myHandIns] = await Promise.all([
    supabase.from("courses").select("id, name, color, current_unit_id, student_unit_view, student_unit_view_switch, school_year, closed_at, teacher_id").in("id", courseIds),
    supabase.from("units").select("id, course_id, title, position, overview_html").in("course_id", courseIds).order("position"),
    supabase.from("activities").select("id, kind, course_id, review_id, resource_id, note_id, unit_id, position").in("course_id", courseIds),
    supabase.from("my_assignments").select("*").in("class_id", periodIds),
    supabase.from("assignments").select("id, review_id").in("class_id", periodIds),
    supabase.from("my_attempt_history").select("attempt_id, assignment_id").eq("status", "in_progress"),
    supabase.from("student_skill_status").select("course_id, objective_id, status").eq("student_id", studentId).in("course_id", courseIds),
    supabase
      .from("student_objective_progress")
      .select("assignment_id, objective_id, distinct_answered, is_mastered")
      .eq("student_id", studentId),
    allRows(() =>
      supabase
        .from("my_recent_answers")
        .select("assignment_id, objective_id, recency, is_correct")
        .order("assignment_id")
        .order("objective_id")
        .order("recency"),
    ),
    supabase.from("course_shared_skills").select("course_id, objective_id, unit_id").in("course_id", courseIds),
    supabase.from("my_lab_assignments").select("*").in("class_id", periodIds),
    getMyLabAttempts(studentId),
    supabase
      .from("my_tests")
      .select(
        "assessment_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, kind, my_time_limit_minutes, graded, opens_at, my_close_at, status, released, score_percent, points_earned, points_possible, attempts_used, another_attempt, late_deduction, excused",
      )
      .in("class_id", periodIds),
    supabase
      .from("my_video_assignments")
      .select("video_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, duration_seconds, start_seconds, end_seconds, effective_due_at, position_seconds, status, questions_total, questions_done, points_earned, points_possible, finished_at, graded, excused")
      .in("class_id", periodIds),
    supabase
      .from("my_hand_ins")
      .select("hand_in_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, effective_due_at, close_at, status, draft_pages, page_count, late, excused")
      .in("class_id", periodIds),
  ]);
  for (const r of [courses, units, activities, mine, links, inProgress, statuses, progress, recent, shared, myLabs, myTests, myVideos, myHandIns]) {
    if (r.error) throw new Error("Could not load your classes.");
  }

  const assignmentIds = (mine.data ?? []).map((a) => a.assignment_id as string);
  const skillLinks = await rowsFor(assignmentIds, (ids) =>
    supabase
      .from("assignment_objectives")
      .select("assignment_id, objective_id")
      .in("assignment_id", ids)
      .order("assignment_id")
      .order("objective_id"),
  );
  if (skillLinks.error) throw new Error("Could not load your classes.");
  const skillIds = [...new Set((skillLinks.data ?? []).map((l) => l.objective_id as string))];
  const skillRows = await rowsFor(skillIds, (ids) =>
    supabase.from("learning_objectives").select("id, title, course_id, unit_id, archived_at").in("id", ids).order("id"),
  );
  if (skillRows.error) throw new Error("Could not load your classes.");

  const now = new Date();
  const reviewOf = new Map((links.data ?? []).map((l) => [l.id as string, l.review_id as string]));
  const attemptOf = new Map((inProgress.data ?? []).map((r) => [r.assignment_id as string, r.attempt_id as string]));
  const courseOfPeriod = new Map(periods.map((p) => [p.periodId, p.courseId]));
  const placeOf = new Map(
    (activities.data ?? [])
      .filter((a) => a.kind === "practice")
      .map((a) => [`${a.course_id}:${a.review_id}`, { id: a.id as string, unitId: a.unit_id as string | null, position: a.position as number }]),
  );
  const skillsOf = new Map<string, string[]>();
  for (const l of skillLinks.data ?? []) {
    const list = skillsOf.get(l.assignment_id as string) ?? [];
    list.push(l.objective_id as string);
    skillsOf.set(l.assignment_id as string, list);
  }
  const distinctOf = new Map(
    (progress.data ?? []).map((p) => [`${p.assignment_id}:${p.objective_id}`, num(p.distinct_answered)]),
  );
  const proficientIn = new Set((progress.data ?? []).filter((p) => p.is_mastered).map((p) => `${p.assignment_id}:${p.objective_id}`));
  const marksOf = new Map<string, { recency: number; right: boolean }[]>();
  for (const r of recent.data ?? []) {
    const key = `${r.assignment_id}:${r.objective_id}`;
    const list = marksOf.get(key) ?? [];
    list.push({ recency: r.recency as number, right: Boolean(r.is_correct) });
    marksOf.set(key, list);
  }
  const statusOf = new Map(
    (statuses.data ?? []).map((s) => [`${s.course_id}:${s.objective_id}`, s.status as "proficient" | "developing"]),
  );
  const skillInfo = new Map((skillRows.data ?? []).map((s) => [s.id as string, s]));
  const sharedUnit = new Map((shared.data ?? []).map((s) => [`${s.course_id}:${s.objective_id}`, s.unit_id as string | null]));

  const assignments: StudentAssignment[] = (mine.data ?? []).map((row) => {
    const id = row.assignment_id as string;
    const courseId = courseOfPeriod.get(row.class_id as string)!;
    const reviewId = reviewOf.get(id) ?? "";
    const place = placeOf.get(`${courseId}:${reviewId}`);
    const skillsTotal = num(row.objective_count);
    const currentPct = num(row.current_pct);
    const base = {
      mode: row.mode as "formative" | "graded",
      dueAt: (row.due_at as string | null) ?? null,
      finalized: Boolean(row.finalized),
      skillsTotal,
      skillsProficient: (skillsOf.get(id) ?? []).filter((o) => proficientIn.has(`${id}:${o}`)).length,
      title: row.review_title as string,
    };
    return {
      ...base,
      id,
      kind: "practice" as const,
      lab: null,
      reviewId,
      periodId: row.class_id as string,
      courseId,
      className: row.class_name as string,
      currentPct,
      // With a class late policy, the grade it gives once past Due (step 6).
      gradePct: row.policy_grade_pct != null ? num(row.policy_grade_pct) : row.effective_pct === null ? null : num(row.effective_pct),
      inProgressAttemptId: attemptOf.get(id) ?? null,
      fullScreen: row.full_screen === true,
      answered: (skillsOf.get(id) ?? []).some((o) => (distinctOf.get(`${id}:${o}`) ?? 0) > 0),
      state: row.excused === true ? "done" : assignmentState(base, now),
      excused: row.excused === true,
      unitId: place?.unitId ?? null,
      position: place?.position ?? Number.MAX_SAFE_INTEGER,
      activityId: place?.id ?? null,
    };
  });

  // Assigned labs (phase 7): they sit with practice in the units, by position.
  const labLabel = new Map(labAttempts.filter((a) => a.status === "in_progress" && a.assignmentId).map((a) => [a.id, a.progress.label]));
  const periodName = new Map((mine.data ?? []).map((r) => [r.class_id as string, r.class_name as string]));
  const coursePeriod = new Map(periods.map((p) => [p.periodId, p]));
  for (const row of myLabs.data ?? []) {
    const labId = row.lab_id as string;
    const status = row.status as MyLabStatus;
    const attemptId = (row.in_progress_attempt_id as string | null) ?? null;
    const graded = Boolean(row.graded);
    const period = coursePeriod.get(row.class_id as string);
    assignments.push({
      id: row.lab_assignment_id as string,
      kind: "lab",
      lab: {
        labId,
        status,
        bestPct: row.best_pct === null ? null : num(row.best_pct),
        inProgressLabel: attemptId ? (labLabel.get(attemptId) ?? null) : null,
        inProgressAttemptId: attemptId,
        lastActivityAt: (row.last_activity_at as string | null) ?? null,
        completion: Boolean(row.completion),
      },
      reviewId: "",
      periodId: row.class_id as string,
      courseId: row.course_id as string,
      title: getLab(labId)?.name ?? "Lab",
      className: periodName.get(row.class_id as string) ?? period?.name ?? "",
      mode: graded ? "graded" : "formative",
      dueAt: (row.effective_due_at as string | null) ?? null,
      skillsTotal: 0,
      skillsProficient: 0,
      currentPct: 0,
      finalized: status === "done" || scorePending(status) || status === "late",
      gradePct:
        row.policy_grade_pct != null
          ? num(row.policy_grade_pct)
          : graded && !row.completion && !scorePending(status) && row.best_pct !== null
            ? num(row.best_pct)
            : null,
      inProgressAttemptId: null,
      answered: status !== "not_started",
      excused: row.excused === true,
      state: row.excused === true || status === "done" || scorePending(status) || status === "late" ? "done" : status === "missing" ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Unit videos: done once every question is answered; with no questions,
  // once watched to the end. Graded once a question is (docs/unit-videos-design.md).
  for (const row of myVideos.data ?? []) {
    const status = row.status as StudentVideoInfo["status"];
    const questionsTotal = Number(row.questions_total ?? 0);
    const finished = questionsTotal > 0 ? row.finished_at !== null : status === "watched";
    const start = row.start_seconds === null ? 0 : num(row.start_seconds);
    const end = row.end_seconds !== null ? num(row.end_seconds) : row.duration_seconds !== null ? num(row.duration_seconds) : null;
    const dueAt = (row.effective_due_at as string | null) ?? null;
    const period = coursePeriod.get(row.class_id as string);
    assignments.push({
      id: row.video_assignment_id as string,
      kind: "video",
      video: {
        status,
        lengthSeconds: end === null ? null : Math.max(0, end - start),
        positionSeconds: row.position_seconds === null ? null : num(row.position_seconds),
        startSeconds: start,
        questionsTotal,
        questionsDone: Number(row.questions_done ?? 0),
        finished,
        pointsEarned: Number(row.points_earned ?? 0),
        pointsPossible: Number(row.points_possible ?? 0),
        excused: row.excused === true,
      },
      lab: null,
      reviewId: "",
      periodId: row.class_id as string,
      courseId: row.course_id as string,
      title: row.title as string,
      className: periodName.get(row.class_id as string) ?? period?.name ?? "",
      mode: row.graded ? "graded" : "formative",
      dueAt,
      skillsTotal: 0,
      skillsProficient: 0,
      currentPct: 0,
      finalized: finished,
      gradePct: null,
      inProgressAttemptId: null,
      answered: status !== "not_started" || Number(row.questions_done ?? 0) > 0,
      state: finished || row.excused === true ? "done" : dueAt !== null && Date.parse(dueAt) < now.getTime() ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Hand-ins: done once handed in (a new draft after that doesn't undo it).
  for (const row of myHandIns.data ?? []) {
    const status = row.status as StudentHandInInfo["status"];
    const dueAt = (row.effective_due_at as string | null) ?? null;
    const period = coursePeriod.get(row.class_id as string);
    const handedIn = status === "handed_in";
    assignments.push({
      id: row.hand_in_assignment_id as string,
      kind: "handin",
      handIn: {
        status,
        draftPages: Number(row.draft_pages ?? 0),
        pageCount: row.page_count === null ? null : Number(row.page_count),
        late: row.late === true,
        closeAt: (row.close_at as string | null) ?? null,
      },
      lab: null,
      reviewId: "",
      periodId: row.class_id as string,
      courseId: row.course_id as string,
      title: row.title as string,
      className: periodName.get(row.class_id as string) ?? period?.name ?? "",
      mode: "graded",
      dueAt,
      skillsTotal: 0,
      skillsProficient: 0,
      currentPct: 0,
      finalized: handedIn,
      gradePct: null,
      inProgressAttemptId: null,
      answered: status !== "not_started",
      excused: row.excused === true,
      state: handedIn || row.excused === true ? "done" : dueAt !== null && Date.parse(dueAt) < now.getTime() ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Tests (phase 8): listed from a week before they open; Start, Resume,
  // Submitted, or Closed with the score once released.
  const weekAhead = now.getTime() + 7 * 24 * 3600 * 1000;
  for (const row of myTests.data ?? []) {
    const status = row.status as StudentTest["status"];
    if (status === "upcoming" && Date.parse(row.opens_at as string) > weekAhead) continue;
    const released = Boolean(row.released);
    const score = row.score_percent === null ? null : num(row.score_percent);
    const period = coursePeriod.get(row.class_id as string);
    assignments.push({
      id: row.assessment_assignment_id as string,
      kind: "test",
      lab: null,
      test: {
        kind: row.kind as "quiz" | "test",
        status,
        minutes: row.my_time_limit_minutes as number,
        opensAt: row.opens_at as string,
        released,
        scorePercent: score,
        pointsEarned: row.points_earned === null ? null : num(row.points_earned),
        pointsPossible: row.points_possible === null ? null : num(row.points_possible),
        anotherAttempt: Boolean(row.another_attempt),
        attemptsUsed: Number(row.attempts_used ?? 0),
        lateDeduction: Number(row.late_deduction ?? 0),
      },
      reviewId: "",
      periodId: row.class_id as string,
      courseId: row.course_id as string,
      title: row.title as string,
      className: periodName.get(row.class_id as string) ?? period?.name ?? "",
      mode: row.graded ? "graded" : "formative",
      dueAt: (row.my_close_at as string | null) ?? null,
      skillsTotal: 0,
      skillsProficient: 0,
      currentPct: 0,
      finalized: status === "submitted",
      gradePct: released ? score : null,
      inProgressAttemptId: null,
      answered: status === "in_progress" || status === "submitted",
      excused: row.excused === true,
      state: status === "submitted" || row.excused === true ? "done" : status === "closed" ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Resources (R3): the visible ones in the class (RLS shows students no
  // drafts), and those shown beside each item. Never stops the page: without
  // them, the work still shows.
  const resourceActs = (activities.data ?? []).filter((a) => a.kind === "resource" && a.resource_id);
  // Headings and text (U2): RLS gives students only shown ones in shown units.
  const noteActs = (activities.data ?? []).filter((a) => isNoteKind(a.kind as string) && a.note_id);
  const [resourceRows, linked, syllabi, noteRows, upcomingRows, openedRows] = await Promise.all([
    resourceActs.length
      ? supabase.from("resources").select("id, title, pinned_at").in("id", resourceActs.map((a) => a.resource_id as string)).eq("visible", true)
      : Promise.resolve({ data: [] as { id: string; title: string; pinned_at: string | null }[] }),
    linkedResources(supabase, assignments.map((a) => a.activityId ?? "").filter(Boolean)),
    supabase.from("course_syllabi").select("course_id").in("course_id", courseIds).eq("visible", true),
    noteActs.length
      ? supabase
          .from("unit_notes")
          .select("id, kind, title, body_html, starts_on, ends_on, url, file_id")
          .in("id", noteActs.map((a) => a.note_id as string))
          .eq("visible", true)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    // U4: what opens later, and the resources this student has opened.
    supabase.rpc("my_upcoming_work"),
    resourceActs.length
      ? supabase.from("resource_opens").select("resource_id").in("resource_id", resourceActs.map((a) => a.resource_id as string))
      : Promise.resolve({ data: [] as { resource_id: string }[] }),
  ]);
  const opened = new Set(((openedRows.data ?? []) as { resource_id: string }[]).map((r) => r.resource_id));
  const upcomingAll = ((upcomingRows.data ?? []) as Record<string, unknown>[]).map((r) => ({
    courseId: r.course_id as string,
    item: {
      id: r.activity_id as string,
      kind: r.kind as "practice" | "lab",
      ...lessonMark(r.lab_id as string | null),
      title: r.kind === "lab" ? (getLab(r.lab_id as string)?.name ?? "Lab") : String(r.title ?? ""),
      opensAt: r.opens_at as string,
      unitId: (r.unit_id as string | null) ?? null,
      position: Number(r.item_position ?? 0),
    } satisfies StudentUpcomingItem,
  }));
  const noteFor = new Map((noteRows.data ?? []).map((n) => [n.id as string, n]));
  // File items' files (U3): RLS gives a student only those of items they can read.
  const noteFileIds = (noteRows.data ?? []).map((n) => n.file_id as string | null).filter((x): x is string => Boolean(x));
  const noteFiles = noteFileIds.length
    ? await supabase.from("content_files").select("id, mime, bytes").in("id", noteFileIds)
    : { data: [] as Record<string, unknown>[] };
  const noteFileFor = new Map((noteFiles.data ?? []).map((f) => [f.id as string, { mime: String(f.mime), bytes: Number(f.bytes) }]));
  const resourceTitle = new Map((resourceRows.data ?? []).map((r) => [r.id as string, r.title as string]));
  const pinnedAt = new Map((resourceRows.data ?? []).filter((r) => r.pinned_at).map((r) => [r.id as string, r.pinned_at as string]));
  const withSyllabus = new Set((syllabi.data ?? []).map((r) => r.course_id as string));
  for (const a of assignments) a.resources = a.activityId ? (linked.get(a.activityId) ?? []) : [];

  const shut = (courses.data ?? []).filter((c) => c.closed_at !== null);
  const teachers = await displayNames(supabase, shut.map((c) => c.teacher_id as string));
  const sorted = (courses.data ?? [])
    .map((c) => {
      const courseId = c.id as string;
      const mineHere = assignments.filter((a) => a.courseId === courseId);
      const period = periods.find((p) => p.courseId === courseId)!;
      const ids = [...new Set(mineHere.flatMap((a) => skillsOf.get(a.id) ?? []))];
      const skills: StudentSkill[] = ids
        .map((id) => skillInfo.get(id))
        .filter((s): s is NonNullable<typeof s> => Boolean(s) && s!.archived_at === null)
        .map((s) => {
          const id = s.id as string;
          const withSkill = mineHere.filter((a) => (skillsOf.get(a.id) ?? []).includes(id));
          const evidence = withSkill.map((a) => {
            const key = `${a.id}:${id}`;
            const marks = (marksOf.get(key) ?? []).sort((x, y) => x.recency - y.recency).map((x) => x.right);
            return { assignmentId: a.id, distinct: distinctOf.get(key) ?? 0, marks };
          });
          const best = closest(evidence);
          const state: SkillState = statusOf.get(`${courseId}:${id}`) ?? "not_started";
          const soonest = [...withSkill].sort(bySoonestDue)[0];
          return {
            id,
            title: s.title as string,
            unitId: s.course_id === courseId ? (s.unit_id as string | null) : (sharedUnit.get(`${courseId}:${id}`) ?? null),
            state,
            marks: best?.marks ?? [],
            distinct: best?.distinct ?? 0,
            needed: best?.needed ?? 10,
            improvingRight: best ? improving(best.marks) : null,
            assignmentId: state === "developing" && best && best.marks.length > 0 ? best.assignmentId : (soonest?.id ?? null),
          };
        })
        .sort((a, b) => a.title.localeCompare(b.title));

      return {
        id: courseId,
        name: c.name as string,
        color: (c.color as string | null) ?? "blue",
        periodLabel: period.section,
        currentUnitId: (c.current_unit_id as string | null) ?? null,
        unitView: unitView(c.student_unit_view),
        canSwitchUnitView: c.student_unit_view_switch === true,
        units: unitOrder(
          (units.data ?? [])
            .filter((u) => u.course_id === courseId)
            .map((u) => ({ id: u.id as string, title: u.title as string, position: u.position as number, overviewHtml: String(u.overview_html ?? "") })),
          (c.current_unit_id as string | null) ?? null,
        ),
        assignments: mineHere,
        skills,
        resources: resourceActs
          .filter((a) => a.course_id === courseId && resourceTitle.has(a.resource_id as string))
          .map((a) => ({
            id: a.resource_id as string,
            title: resourceTitle.get(a.resource_id as string)!,
            unitId: (a.unit_id as string | null) ?? null,
            position: a.position as number,
            opened: opened.has(a.resource_id as string),
          })),
        upcoming: upcomingAll.filter((u) => u.courseId === courseId).map((u) => u.item),
        pinned: resourceActs
          .filter((a) => a.course_id === courseId && pinnedAt.has(a.resource_id as string))
          .sort((x, y) => pinnedAt.get(x.resource_id as string)!.localeCompare(pinnedAt.get(y.resource_id as string)!))
          .map((a) => ({ id: a.resource_id as string, title: resourceTitle.get(a.resource_id as string)! })),
        hasSyllabus: withSyllabus.has(courseId),
        ended: c.closed_at ? { closedAt: c.closed_at as string, schoolYear: c.school_year as string, teacher: teachers.get(c.teacher_id as string) ?? null } : null,
        notes: noteActs
          .filter((a) => a.course_id === courseId && noteFor.has(a.note_id as string))
          .map((a) => {
            const n = noteFor.get(a.note_id as string)!;
            return {
              id: n.id as string,
              kind: n.kind as StudentNoteItem["kind"],
              title: String(n.title ?? ""),
              url: (n.url as string | null) ?? null,
              file: n.file_id ? (noteFileFor.get(n.file_id as string) ?? null) : null,
              html: String(n.body_html ?? ""),
              startsOn: (n.starts_on as string | null) ?? null,
              endsOn: (n.ends_on as string | null) ?? null,
              unitId: (a.unit_id as string | null) ?? null,
              position: a.position as number,
            };
          }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  // Home's order, so a later class with a taken color is the one that changes.
  return distinctClassColors(sorted);
}

/**
 * Unfinished work to pick up on Home, the latest first: practice sessions and
 * assigned labs in progress, without what they dismissed and haven't worked on since.
 */
export async function getKeepPracticing(studentId: string): Promise<StudentAssignment[]> {
  await io();
  const supabase = await createClient();
  const [{ data, error }, courses, dismissals] = await Promise.all([
    supabase.from("my_attempt_history").select("attempt_id, assignment_id, started_at").eq("status", "in_progress").order("started_at", { ascending: false }).limit(50),
    getStudentCourses(studentId),
    getHomeDismissals(),
  ]);
  if (error) throw new Error("Could not load your practice.");
  const all = courses.flatMap((c) => c.assignments);
  const started = new Map<string, { at: string; attemptId: string }>();
  for (const r of data ?? []) if (!started.has(r.assignment_id as string)) started.set(r.assignment_id as string, { at: r.started_at as string, attemptId: r.attempt_id as string });
  const rows = [
    ...all.filter((a) => a.kind === "practice" && started.has(a.id)).map((a) => ({ a, at: started.get(a.id)!.at })),
    ...all.filter((a) => a.kind === "lab" && a.lab?.inProgressAttemptId && a.state === "open").map((a) => ({ a, at: a.lab!.lastActivityAt ?? "" })),
  ].sort((x, y) => (Date.parse(y.at) || 0) - (Date.parse(x.at) || 0));
  // Dismissed practice: the newest answer says whether they've worked on it since.
  const dismissed = rows.filter(({ a }) => a.kind === "practice" && dismissals.some((d) => d.kind === "practice" && d.key === keepKey(a)));
  await Promise.all(
    dismissed.map(async (r) => {
      const { data: last } = await supabase.from("question_responses").select("answered_at").eq("attempt_id", started.get(r.a.id)!.attemptId).order("answered_at", { ascending: false }).limit(1).maybeSingle();
      if (last && Date.parse(last.answered_at as string) > Date.parse(r.at)) r.at = last.answered_at as string;
    }),
  );
  return rows.filter((r) => !stillDismissed(dismissals, "practice", keepKey(r.a), r.at || null)).map((r) => r.a);
}

/** How a dismissal of Keep practicing names its row. */
export const keepKey = (a: Pick<StudentAssignment, "kind" | "id">) => `${a.kind}:${a.id}`;
