import { takeAgain } from "@/lib/student-home";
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
  hasFullCredit,
} from "@/lib/student-pages";
import { linkedResources, type LinkedResource } from "@/lib/resources-data";
import { allRows } from "@/lib/supabase/rows";
import { getHomeDismissals, stillDismissed } from "@/lib/home-dismissals";
import { isAwaiting, submitByOf, type PaperState, type SubmitBy } from "@/lib/submit-by";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { createClient } from "@/lib/supabase/server";
import { forStudents, type PartName } from "@/lib/notes";
import { isNoteKind, type NoteKind } from "@/lib/unit-notes";
import { distinctClassColors } from "@/lib/student-home";
import { lessonMark } from "@/lib/lessons/kind";

// Reads for the student pages (docs/redesign-phase-6-plan.md). RLS limits
// everything to the signed-in student: their periods, their classes'
// structure (migration 6), open assignments in their active periods, and
// their own answers and progress.

/** An assigned lab's own details (phase 7). */
export type StudentLab = {
  /** Whose list this is. */
  studentId: string;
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
  /** An attempt their teacher gave them alone, still to take, as on Home (`takeAgain`): the work isn't done yet. `opensAt`: when it does, if it's later. */
  toTake: { attempt: number; opensAt: string | null } | null;
  /** Past the time it closes for them. */
  past: boolean;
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
  /** Its paper: checked in, marked missing, or not checked yet. */
  paper: PaperState;
};

export type StudentAssignment = {
  /** How it's submitted (docs/how-submitted-design.md). */
  submitBy: SubmitBy;
  /** On paper, past due and not checked in yet: not Missing until the teacher says so. */
  awaiting?: boolean;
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
  /** Graded practice: 100% by the due time. */
  fullCredit?: boolean;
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

/** A shown heading, text (U2), link, file (U3) or notes in a class's unit, placed among the work by position. */
export type StudentNoteItem = {
  id: string;
  kind: NoteKind;
  /** Notes: what this student can open now (the answer key once their period has it). */
  answerKey?: boolean;
  handout?: boolean;
  videos?: number;
  /** A heading's, link's, file's or notes' title ("" for text). */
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
const enrollments = cache(async (studentId: string) => {
  const supabase = await createClient();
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
});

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
  const rows = await enrollments(studentId);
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
    kind === "resource" ? (c.resources ?? []).some((r) => r.id === id) : kind === "file" || kind === "notes" ? (c.notes ?? []).some((n) => n.kind === kind && n.id === id) : c.assignments.some((a) => a.kind === kind && a.id === id);
  const now = (await getStudentCourses(studentId)).find(has);
  if (now || !isUuid(id)) return now ?? null;
  const supabase = await createClient();
  const [table, column] = ITEM_TABLES[kind];
  const { data } = await supabase.from(table).select(kind === "practice" ? "class_id" : "course_id").eq(column, id).limit(1);
  const row = ((data ?? []) as unknown as { course_id?: string; class_id?: string }[])[0];
  const courseId = row?.class_id ? (await enrollments(studentId)).find((p) => p.periodId === row.class_id)?.courseId : row?.course_id;
  const course = courseId ? await getStudentCourse(studentId, courseId) : null;
  return course && has(course) ? course : null;
});

export type ItemKind = "practice" | "lab" | "test" | "video" | "handin" | "resource" | "file" | "notes";
const ITEM_TABLES: Record<ItemKind, [string, string]> = {
  practice: ["my_assignments", "assignment_id"],
  lab: ["my_lab_assignments", "lab_assignment_id"],
  test: ["my_tests", "assessment_assignment_id"],
  video: ["my_video_assignments", "video_assignment_id"],
  handin: ["my_hand_ins", "hand_in_assignment_id"],
  resource: ["activities", "resource_id"],
  file: ["activities", "note_id"],
  notes: ["activities", "note_id"],
};

/** Everything about a class that doesn't depend on the student, in one request. RLS leaves out what isn't shown to them. */
const COURSE = `id, name, color, current_unit_id, student_unit_view, student_unit_view_switch, school_year, closed_at, teacher_id,
  units!units_course_fk(id, title, position, overview_html),
  activities(id, kind, course_id, review_id, resource_id, note_id, unit_id, position,
    resources!activities_resource_id_fkey(title, pinned_at, visible, resource_opens(resource_id)),
    unit_notes(id, kind, title, body_html, starts_on, ends_on, url, visible, content_files(mime, bytes), note_parts(part), note_videos(id))),
  course_shared_skills(objective_id, unit_id),
  course_syllabi(visible)`;

type CourseRow = {
  id: string;
  name: string;
  color: string | null;
  current_unit_id: string | null;
  student_unit_view: string | null;
  student_unit_view_switch: boolean | null;
  school_year: string;
  closed_at: string | null;
  teacher_id: string;
  units: { id: string; title: string; position: number; overview_html: string | null }[];
  activities: {
    id: string;
    kind: string;
    course_id: string;
    review_id: string | null;
    resource_id: string | null;
    note_id: string | null;
    unit_id: string | null;
    position: number;
    resources: { title: string; pinned_at: string | null; visible: boolean; resource_opens: { resource_id: string }[] } | null;
    unit_notes: {
      id: string;
      kind: StudentNoteItem["kind"];
      title: string | null;
      body_html: string | null;
      starts_on: string | null;
      ends_on: string | null;
      url: string | null;
      visible: boolean;
      content_files: { mime: string; bytes: number } | null;
      note_parts: { part: PartName }[];
      note_videos: { id: string }[];
    } | null;
  }[];
  course_shared_skills: { objective_id: string; unit_id: string | null }[];
  course_syllabi: { visible: boolean } | null;
};

type AssignmentRow = {
  id: string;
  review_id: string;
  assignment_objectives: {
    objective_id: string;
    learning_objectives: { id: string; title: string; course_id: string; unit_id: string | null; archived_at: string | null } | null;
  }[];
};

/** Practice sessions they haven't finished, the latest first. */
const getPracticeInProgress = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("my_attempt_history").select("attempt_id, assignment_id, started_at").eq("status", "in_progress").order("started_at", { ascending: false });
  if (error) throw new Error("Could not load your practice.");
  return (data ?? []).map((r) => ({ attemptId: r.attempt_id as string, assignmentId: r.assignment_id as string, at: r.started_at as string }));
});

const testsOf = cache(async (courses: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("my_tests")
    .select(
      "assessment_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, kind, my_time_limit_minutes, graded, opens_at, my_close_at, status, released, score_percent, points_earned, points_possible, attempts_used, another_attempt, next_attempt_at, late_deduction, excused",
    )
    .in("course_id", courses.split(","));
  if (error) throw new Error("Could not load your classes.");
  return data ?? [];
});

/** Their assessments in these classes: worked out one by one in the database, so read once for the class pages and Home's calendar. */
export const getMyTests = (courseIds: string[]) => testsOf([...courseIds].sort().join(","));

/** What a teacher set for this student alone in a quiz or test: attempts allowed, and when it opens. By its id. */
export const getMyTestSettings = cache(async (studentId: string) => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("assessment_student_settings").select("assignment_id, attempts_allowed, opens_at").eq("student_id", studentId);
  if (error) throw new Error("Could not load your classes.");
  return new Map(data.map((s) => [s.assignment_id as string, { attemptsAllowed: Number(s.attempts_allowed), opensAt: (s.opens_at as string | null) ?? null }]));
});

type MyTestRow = Awaited<ReturnType<typeof getMyTests>>[number];
/** Another attempt their teacher gave them, for a quiz or test they've handed in. The same on Home and in the class. */
export const attemptToTake = (r: MyTestRow, own: { attemptsAllowed: number; opensAt: string | null } | null, now: number) =>
  r.status === "submitted"
    ? takeAgain({ excused: r.excused === true, attemptsUsed: Number(r.attempts_used ?? 0), own, opensAt: r.opens_at as string, closesAt: (r.my_close_at as string | null) ?? null, nextAttemptAt: (r.next_attempt_at as string | null) ?? null }, now)
    : null;

/** This year's classes, or the one class asked for. */
async function loadCourses(studentId: string, only: string | null): Promise<StudentCourse[]> {
  await io();
  const supabase = await createClient();
  const periods = (await enrollments(studentId)).filter((p) => p.active && !p.archived && (only ? p.courseId === only : p.now));
  const courseIds = [...new Set(periods.map((p) => p.courseId))];
  if (courseIds.length === 0) return [];
  const periodIds = periods.map((p) => p.periodId);

  const [courses, mine, links, inProgress, statuses, progress, recent, myLabs, labAttempts, myTests, myOwn, myVideos, myHandIns, upcomingRows, ways] = await Promise.all([
    supabase.from("courses").select(COURSE).in("id", courseIds).order("position", { referencedTable: "units" }),
    supabase.from("my_assignments").select("*").in("class_id", periodIds),
    allRows(() =>
      supabase
        .from("assignments")
        .select("id, review_id, assignment_objectives(objective_id, learning_objectives(id, title, course_id, unit_id, archived_at))")
        .in("class_id", periodIds)
        .order("id")
        .order("objective_id", { referencedTable: "assignment_objectives" }),
    ),
    getPracticeInProgress(),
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
    supabase.from("my_lab_assignments").select("*").in("class_id", periodIds),
    getMyLabAttempts(studentId),
    getMyTests(courseIds),
    getMyTestSettings(studentId),
    supabase
      .from("my_video_assignments")
      .select("video_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, duration_seconds, start_seconds, end_seconds, effective_due_at, position_seconds, status, questions_total, questions_done, points_earned, points_possible, finished_at, graded, excused")
      .in("class_id", periodIds),
    supabase
      .from("my_hand_ins")
      .select("hand_in_assignment_id, activity_id, class_id, course_id, unit_id, activity_position, title, effective_due_at, close_at, status, draft_pages, page_count, late, excused, submit_by, paper")
      .in("class_id", periodIds),
    // U4: what opens later. Never stops the page.
    supabase.rpc("my_upcoming_work"),
    getSubmitWays(),
  ]);
  for (const r of [courses, mine, links, statuses, progress, recent, myLabs, myVideos, myHandIns]) {
    if (r.error) throw new Error("Could not load your classes.");
  }
  const courseRows = (courses.data ?? []) as unknown as CourseRow[];
  const activities = courseRows.flatMap((c) => c.activities);
  const linkRows = (links.data ?? []) as unknown as AssignmentRow[];

  const now = new Date();
  const reviewOf = new Map(linkRows.map((l) => [l.id, l.review_id]));
  const attemptOf = new Map(inProgress.map((r) => [r.assignmentId, r.attemptId]));
  const courseOfPeriod = new Map(periods.map((p) => [p.periodId, p.courseId]));
  const placeOf = new Map(
    activities.filter((a) => a.kind === "practice").map((a) => [`${a.course_id}:${a.review_id}`, { id: a.id, unitId: a.unit_id, position: a.position }]),
  );
  const given = new Set((mine.data ?? []).map((a) => a.assignment_id as string));
  const skillLinks = linkRows.filter((l) => given.has(l.id));
  const skillsOf = new Map(skillLinks.map((l) => [l.id, l.assignment_objectives.map((o) => o.objective_id)]));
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
  const skillInfo = new Map(skillLinks.flatMap((l) => l.assignment_objectives.flatMap((o) => (o.learning_objectives ? [[o.objective_id, o.learning_objectives] as const] : []))));
  const sharedUnit = new Map(courseRows.flatMap((c) => c.course_shared_skills.map((s) => [`${c.id}:${s.objective_id}`, s.unit_id] as const)));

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
      fullCredit: hasFullCredit(row.mode as string, row.best_pct_before_due as number | string | null),
      skillsTotal,
      skillsProficient: (skillsOf.get(id) ?? []).filter((o) => proficientIn.has(`${id}:${o}`)).length,
      title: row.review_title as string,
    };
    return {
      ...base,
      id,
      kind: "practice" as const,
      submitBy: "online" as const,
      lab: null,
      reviewId,
      periodId: row.class_id as string,
      courseId,
      className: row.class_name as string,
      currentPct,
      // With a class late policy, the grade it gives once past Due (step 6).
      gradePct: row.policy_grade_pct != null ? num(row.policy_grade_pct) : row.effective_pct !== null ? num(row.effective_pct) : base.fullCredit ? 100 : null,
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
      submitBy: "online",
      lab: {
        studentId,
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
      // Missing: nothing was handed in, so "Late" would be wrong.
      answered: status !== "not_started" && status !== "missing",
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
      submitBy: "online",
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
    const submitBy = submitByOf("handin", row.submit_by as string)!;
    const paper = row.paper as PaperState;
    const pastDue = dueAt !== null && Date.parse(dueAt) < now.getTime();
    // Done in class: over once its time is.
    const over = submitBy === "class" && pastDue;
    assignments.push({
      id: row.hand_in_assignment_id as string,
      kind: "handin",
      submitBy,
      awaiting: row.excused !== true && isAwaiting({ submitBy, paper, handedIn, dueAt }, now.getTime()),
      handIn: {
        status,
        draftPages: Number(row.draft_pages ?? 0),
        pageCount: row.page_count === null ? null : Number(row.page_count),
        late: row.late === true,
        closeAt: (row.close_at as string | null) ?? null,
        paper,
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
      state: handedIn || over || row.excused === true ? "done" : pastDue ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Tests (phase 8): listed from a week before they open; Start, Resume,
  // Submitted, or Closed with the score once released.
  const weekAhead = now.getTime() + 7 * 24 * 3600 * 1000;
  const inPeriods = new Set(periodIds);
  for (const row of myTests) {
    if (!inPeriods.has(row.class_id as string)) continue;
    const status = row.status as StudentTest["status"];
    if (status === "upcoming" && Date.parse(row.opens_at as string) > weekAhead) continue;
    const again = attemptToTake(row, myOwn.get(row.assessment_assignment_id as string) ?? null, now.getTime());
    const released = Boolean(row.released);
    const score = row.score_percent === null ? null : num(row.score_percent);
    const period = coursePeriod.get(row.class_id as string);
    assignments.push({
      id: row.assessment_assignment_id as string,
      kind: "test",
      submitBy: submitByOf("test", ways.get(row.assessment_assignment_id as string))!,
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
        toTake: again && { attempt: again.attempt, opensAt: again.status === "upcoming" ? again.opensAt : null },
        past: row.my_close_at !== null && Date.parse(row.my_close_at as string) <= now.getTime(),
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
      state: again ? "open" : status === "submitted" || row.excused === true ? "done" : status === "closed" ? "past_due" : "open",
      unitId: (row.unit_id as string | null) ?? null,
      position: (row.activity_position as number | null) ?? Number.MAX_SAFE_INTEGER,
      activityId: (row.activity_id as string | null) ?? null,
    });
  }

  // Resources (R3): the visible ones in the class (RLS shows students no
  // drafts), and those shown beside each item. Never stops the page: without
  // them, the work still shows.
  const resourceActs = activities.filter((a) => a.kind === "resource" && a.resources?.visible);
  // Headings and text (U2): RLS gives students only shown ones in shown units, and only the parts of notes
  // they may open: with none (only slides, or an answer key still to come), there's nothing to list.
  const noteActs = activities.filter((a) => isNoteKind(a.kind) && a.unit_notes?.visible && (a.kind !== "notes" || forStudents(a.unit_notes.note_parts, a.unit_notes.note_videos)));
  const linked = await linkedResources(supabase, assignments.map((a) => a.activityId ?? "").filter(Boolean));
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
  for (const a of assignments) a.resources = a.activityId ? (linked.get(a.activityId) ?? []) : [];

  const shut = courseRows.filter((c) => c.closed_at !== null);
  const teachers = await displayNames(supabase, shut.map((c) => c.teacher_id));
  const sorted = courseRows
    .map((c) => {
      const courseId = c.id;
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
          c.units.map((u) => ({ id: u.id, title: u.title, position: u.position, overviewHtml: String(u.overview_html ?? "") })),
          (c.current_unit_id as string | null) ?? null,
        ),
        assignments: mineHere,
        skills,
        resources: resourceActs
          .filter((a) => a.course_id === courseId)
          .map((a) => ({
            id: a.resource_id!,
            title: a.resources!.title,
            unitId: a.unit_id,
            position: a.position,
            opened: a.resources!.resource_opens.length > 0,
          })),
        upcoming: upcomingAll.filter((u) => u.courseId === courseId).map((u) => u.item),
        pinned: resourceActs
          .filter((a) => a.course_id === courseId && a.resources!.pinned_at)
          .sort((x, y) => x.resources!.pinned_at!.localeCompare(y.resources!.pinned_at!))
          .map((a) => ({ id: a.resource_id!, title: a.resources!.title })),
        hasSyllabus: c.course_syllabi?.visible === true,
        ended: c.closed_at ? { closedAt: c.closed_at as string, schoolYear: c.school_year as string, teacher: teachers.get(c.teacher_id as string) ?? null } : null,
        notes: noteActs
          .filter((a) => a.course_id === courseId)
          .map((a) => {
            const n = a.unit_notes!;
            return {
              id: n.id,
              kind: n.kind,
              title: String(n.title ?? ""),
              url: n.url,
              // RLS gives a student only the files of items they can read (U3).
              file: n.content_files ? { mime: String(n.content_files.mime), bytes: Number(n.content_files.bytes) } : null,
              html: String(n.body_html ?? ""),
              answerKey: n.note_parts.some((p) => p.part === "finished"),
              handout: n.note_parts.some((p) => p.part === "student"),
              videos: n.note_videos.length,
              startsOn: n.starts_on,
              endsOn: n.ends_on,
              unitId: a.unit_id,
              position: a.position,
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
  const [inProgress, courses, dismissals] = await Promise.all([
    getPracticeInProgress(),
    getStudentCourses(studentId),
    getHomeDismissals(),
  ]);
  const all = courses.flatMap((c) => c.assignments);
  const started = new Map<string, { at: string; attemptId: string }>();
  for (const r of inProgress.slice(0, 50)) if (!started.has(r.assignmentId)) started.set(r.assignmentId, r);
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
