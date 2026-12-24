import { getClassAccess } from "@/lib/class-access";
import { io } from "next/cache";
import { getClassWork, type ClassPeriod, type ClassWork } from "@/lib/class-content";
import {
  allSkillsProficient,
  handInHandedIn,
  labHandedIn,
  mean,
  pickCell,
  testSubmitted,
  videoFinished,
  type CellStatus,
  type GradeCell,
} from "@/lib/grades";
import { closingOf, toSaved, type Closing, type SavedGrade } from "@/lib/semester-close";
import { getSemesterState } from "@/lib/semester-close-data";
import { countsIn, semesterOf, shownTerm, termsOf, toTerm, type Place, type Term } from "@/lib/semesters";
import type { GradeMark, ScoreChange } from "@/lib/score-changes";
import { cellChanged, cellGrade, classGrade, gradeText, realScore, termGrade, unitAverage, type ClassGrade, type GradeSetup } from "@/lib/class-grade";
import { applyFilters, hasStatus, oneList, readGradeFilters, sortRows, type GradeFilters } from "@/lib/grade-filters";
import { itemGradeView, toCourseGradeView, toItemGradeView, type GradeView } from "@/lib/grade-view";
import { getClassGradeSetup } from "@/lib/class-grade-data";
import { getLab } from "@/lib/labs/registry";
import { schoolYearFor } from "@/lib/school-year";
import { allRows, rowsByPeriod, rowsFor } from "@/lib/supabase/rows";
import { getStarExtraCredit, getStarExtraCreditGrades } from "@/lib/star-extra-credit-data";
import { createClient } from "@/lib/supabase/server";
import { testLast, testStudentIds } from "@/lib/test-students-data";

// The Grades tab and its CSV (docs/redesign-phase-5-plan.md §1–2; labs:
// docs/redesign-phase-7-plan.md §3; tests: docs/redesign-phase-8-plan.md).
// Reads the gradebook_cells, lab_gradebook_cells and test_gradebook_cells views (current school year, the teacher's own
// periods), so the page, the CSV and Needs attention share one set of rules. Call after
// requireTeacher(), inside <Suspense> (or in a Route Handler).

/** The filters, as they appear in the address. */
export type GradesQuery = {
  /** A period id, or null for All periods. */
  period: string | null;
  /** A unit id, "none" (No unit) or "all"; null for the default (the current unit). */
  unit: string | null;
  /** "Only what counts for a grade": on unless the address says all=1. */
  onlyGraded: boolean;
  /** ?semester=: 1 or 2; null = the current one. */
  semester?: Term | null;
  filters: GradeFilters;
};

const NO_GRADE: ClassGrade = { overall: null, letter: null, counted: 0, dropped: [], categories: [] };

export function readGradesQuery(query: Record<string, string | string[] | undefined>): GradesQuery {
  const one = (key: string) => (typeof query[key] === "string" ? (query[key] as string) : null);
  return { period: one("period"), unit: one("unit"), onlyGraded: one("all") !== "1", semester: toTerm(one("semester")), filters: readGradeFilters(query) };
}

export type GradesColumn = {
  activityId: string;
  kind: "practice" | "lab" | "test" | "video" | "handin";
  /** Hand-ins only. */
  handInId?: string | null;
  /** Videos only. */
  videoId?: string | null;
  /** Tests only. */
  testId?: string | null;
  testKind?: "quiz" | "test";
  /** Practice only. */
  reviewId: string | null;
  /** Labs only (the catalog id). */
  labId: string | null;
  title: string;
  /** Each period shown, with its own due date (assessments: when it closes). */
  dates: { period: string; dueAt: string | null }[];
  /** Every due date in the periods shown, for the due date filter. */
  dueDates: string[];
  /** Graded in at least one of the periods shown. */
  graded: boolean;
  categoryId: string | null;
  /** Scores as points or percent, and what the item is worth. */
  view: GradeView;
  worth: number;
  /** For its menu, before the filters: a period with work to grade, and scores that aren't shared. */
  toGradeIn: string | null;
  notShared: number;
  notSharedIn: string | null;
  anyScores: boolean;
  /** Periods whose students can see scores, and how many can: what "Hide scores" can hide. */
  sharedIn: { id: string; label: string; count: number }[];
  /** Scores filled in, curved, and (once some are) not curved. */
  filled: number;
  curved: number;
  notCurved: number;
  /** The first period shown that has it. */
  firstPeriod: string;
  /** Not everyone was given it: how many were (docs/some-students-design.md §6). */
  givenTo: number | null;
};

export type GradesRow = {
  studentId: string;
  /** Student view's Test student: after everyone, in no average or count. */
  isTest?: boolean;
  name: string;
  periodId: string;
  periodLabel: string;
  cells: (GradeCell | null)[];
  /** Per column: the assignment this student wasn't given, or null. */
  notGiven: (string | null)[];
  /** What the Groups filter can pick this student by. */
  groups: string[];
  /** The unit average, whatever the filters hide. */
  average: number | null;
  /** The class grade (docs/class-grade-design.md): every item in the class, whatever the filters show. */
  classGrade: number | null;
  /** With a quarter's grade: its semester's. */
  beside: { term: Term; overall: number | null; letter: string | null } | null;
  /** Its letter; null with no grade, or when the class shows none. */
  letter: string | null;
  /** Scores left out of it because they aren't shared with the student yet. */
  notShared: number;
  /** Extra credit for stars (GS3), one per extraCredit column: points earned (0 when none). */
  extra: number[];
};

export type GradesAverageRow = {
  /** A period's label, or "All periods". */
  label: string;
  /** Per column: the average of graded work, shared or not (null: none yet), and "12 of 29 proficient" (labs: handed in). */
  columns: { average: number | null; proficient: number; handedIn: number; submitted: number; finished: number; of: number }[];
  /** The mean of the students' averages. */
  average: number | null;
  /** The mean of the students' class grades. */
  classGrade: number | null;
};

export type ClassGrades = {
  content: ClassWork;
  /** Open periods (the chips). */
  periods: ClassPeriod[];
  selected: ClassPeriod | null;
  /** The unit shown: a unit id, "none" or "all". */
  unit: string;
  unitTitle: string;
  onlyGraded: boolean;
  /** The class is from another school year: no table (decision 9). */
  pastYear: boolean;
  /** Practice and labs in this unit, before "Only what counts" is applied. */
  practiceInUnit: number;
  columns: GradesColumn[];
  /**
   * Extra credit for stars (GS3), after the columns: its own items, never in
   * a column's grade or the unit average. It counts in the class grade.
   */
  extraCredit: { id: string; title: string; categoryId: string; categoryName: string; possible: number }[];
  /** Whether the class groups by period. */
  byPeriod: boolean;
  /** Grouped by period, by name within each; or one list, with no period (byPeriod off, all periods). */
  groups: { period: ClassPeriod | null; rows: GradesRow[] }[];
  averages: GradesAverageRow[];
  /** The semester shown; null when the class has none. */
  semester: Term | null;
  /** The grades to pick from: its semesters, and any quarters and year. */
  semesters: Term[];
  /** That semester (or the class's only one) once it has ended; null before, or without semesters. */
  closing: Closing | null;
  /** Each student's grade as it would be saved now. */
  toSave: SavedGrade[];
  /** How the class grade is worked out: the categories, and whether they're weighted. */
  setup: GradeSetup;
  /** How many students' class grades would read differently with these drops or weights (by category id), or weighting on or off. */
  changedBy: (change: GradeChange) => number;
  /** Graded items in no category, in a class that has them: they don't count in the class grade. */
  uncategorized: { activityId: string; title: string }[];
  /** The filters that are on, and what there is to pick from (before them). */
  filters: GradeFilters;
  options: {
    students: { id: string; label: string }[];
    items: { id: string; label: string }[];
    groups: { id: string; label: string }[];
  };
};

/** A change to how the class grade is worked out that waits to be used. */
export type GradeChange = { drops?: Record<string, number>; weights?: Record<string, number>; weighted?: boolean };

type LabViewRow = {
  late_deduction?: number | string | null;
  policy_on?: boolean | null;
  lab_assignment_id: string;
  class_id: string;
  activity_id: string;
  student_id: string;
  graded: boolean;
  opens_at: string;
  status: "not_started" | "in_progress" | "handed_in" | "score_pending" | "late_score_pending" | "complete" | "graded" | "late" | "missing" | "excused";
  completion: boolean;
  grade_pct: number | string | null;
  best_pct: number | string | null;
  late_pct: number | string | null;
  report_attempt_id: string | null;
};

type TestViewRow = {
  late_policy_status?: string | null;
  late_deduction?: number | string | null;
  policy_on?: boolean | null;
  assessment_assignment_id: string;
  class_id: string;
  activity_id: string;
  student_id: string;
  graded: boolean;
  opens_at: string;
  status: "submitted" | "missing" | "in_progress" | "not_started" | "excused";
  grade_pct: number | string | null;
  score_percent: number | string | null;
  points_earned: number | string | null;
  points_possible: number | string | null;
  attempt_id: string | null;
  counted_attempt_id: string | null;
  overridden: boolean | null;
};

type HandInViewRow = {
  hand_in_assignment_id: string;
  class_id: string;
  activity_id: string;
  student_id: string;
  opens_at: string;
  status: "not_started" | "score_pending" | "late_score_pending" | "graded" | "late" | "missing" | "excused";
  grade_pct: number | string | null;
  score_pct: number | string | null;
  late_pct: number | string | null;
  points_earned: number | string | null;
  points_possible: number | string | null;
  version_id: string | null;
  to_grade: boolean | null;
  late_deduction?: number | string | null;
  policy_on?: boolean | null;
};

type VideoViewRow = {
  late_deduction?: number | string | null;
  policy_on?: boolean | null;
  video_assignment_id: string;
  class_id: string;
  activity_id: string;
  student_id: string;
  graded: boolean;
  opens_at: string;
  status: "not_started" | "in_progress" | "handed_in" | "graded" | "late" | "missing" | "excused";
  grade_pct: number | string | null;
  score_pct: number | string | null;
  late_pct: number | string | null;
  points_earned: number | string | null;
  points_possible: number | string | null;
  finished_at: string | null;
};

type ViewRow = {
  late_deduction?: number | string | null;
  policy_on?: boolean | null;
  assignment_id: string;
  class_id: string;
  review_id: string;
  activity_id: string;
  student_id: string;
  mode: "formative" | "graded";
  opens_at: string;
  status: CellStatus;
  grade_pct: number | string | null;
  current_pct: number | string;
  late_pct: number | string | null;
  skills_proficient: number;
  skills_total: number;
  started: boolean;
  adjusted_pct: number | string | null;
};

const num = (v: number | string | null) => (v === null ? null : Number(v));

/** Something was done in it, or decided about it (not only: it's there to do). */
const hasWork = (c: GradeCell) => (c.status !== "not_started" && c.status !== "missing") || (c.keptPct ?? null) !== null;

/**
 * The Grades tab for one class, or null if it isn't the teacher's class.
 * `testStudents`: the page also lists each period's Test student once it has
 * done something; the export, saved semester grades and drops never do.
 */
export async function getClassGrades(courseId: string, query: GradesQuery, { testStudents = false } = {}): Promise<ClassGrades | null> {
  const access = await getClassAccess(courseId);
  const content = access && (await getClassWork(access.ownerId, courseId));
  if (!content) return null;
  await io();

  const periods = content.periods.filter((p) => !p.archived);
  const selected = periods.find((p) => p.id === query.period) ?? null;
  const shown = selected ? [selected] : periods;
  const shownIds = new Set(shown.map((p) => p.id));

  const current = content.units.find((u) => u.id === content.course.currentUnitId);
  const validUnit = (u: string | null) => u === "all" || u === "none" || content.units.some((x) => x.id === u);
  const unit = validUnit(query.unit) ? query.unit! : (current?.id ?? content.units[0]?.id ?? "all");
  const unitTitle =
    unit === "all" ? "All units" : unit === "none" ? "No unit" : (content.units.find((u) => u.id === unit)?.title ?? "Unit");

  // Columns: practice and labs in the unit (in the Units tab's order) assigned to a period shown.
  const unitOrder = new Map(content.units.map((u) => [u.id, u.position]));
  const liveIn = <T extends { archived: boolean; periodId: string }>(a: { assignments: T[] }) =>
    a.assignments.filter((x) => !x.archived && shownIds.has(x.periodId));
  type Item = {
    activityId: string;
    kind: "practice" | "lab" | "test" | "video" | "handin";
    videoId?: string;
    handInId?: string;
    testId?: string;
    testKind?: "quiz" | "test";
    reviewId: string | null;
    labId: string | null;
    title: string;
    unitId: string | null;
    position: number;
    assigned: { id: string; periodId: string; mode: "formative" | "graded" | null; dueAt: string | null }[];
  };
  const items: Item[] = [
    ...content.activities
      .filter((a) => !a.archived)
      .map((a) => ({
        activityId: a.activityId,
        kind: "practice" as const,
        reviewId: a.reviewId,
        labId: null,
        title: a.title,
        unitId: a.unitId,
        position: a.position,
        assigned: liveIn(a).map((x) => ({ id: x.id, periodId: x.periodId, mode: null, dueAt: x.dueAt })),
      })),
    ...content.labs
      .filter((l) => !l.archived)
      .map((l) => ({
        activityId: l.activityId,
        kind: "lab" as const,
        reviewId: null,
        labId: l.labId,
        title: getLab(l.labId)?.name ?? l.labId,
        unitId: l.unitId,
        position: l.position,
        assigned: liveIn(l).map((x) => ({ id: x.id, periodId: x.periodId, mode: x.graded ? ("graded" as const) : ("formative" as const), dueAt: x.dueAt })),
      })),
    // Tests: published ones; the due date is when the window closes.
    ...content.tests
      .filter((t) => !t.archived && t.status === "published")
      .map((t) => ({
        activityId: t.activityId,
        kind: "test" as const,
        testId: t.testId,
        testKind: t.kind,
        reviewId: null,
        labId: null,
        title: t.title,
        unitId: t.unitId,
        position: t.position,
        assigned: liveIn(t).map((x) => ({ id: x.id, periodId: x.periodId, mode: x.graded ? ("graded" as const) : ("formative" as const), dueAt: x.closesAt })),
      })),
    // Videos (docs/unit-videos-design.md): graded once a question is.
    ...content.videos
      .filter((v) => !v.archived)
      .map((v) => ({
        activityId: v.activityId,
        kind: "video" as const,
        videoId: v.videoId,
        reviewId: null,
        labId: null,
        title: v.title,
        unitId: v.unitId,
        position: v.position,
        assigned: liveIn(v).map((x) => ({
          id: x.id,
          periodId: x.periodId,
          mode: v.gradedQuestions > 0 && v.source !== "drive" ? ("graded" as const) : ("formative" as const),
          dueAt: x.dueAt,
        })),
      })),
    // Hand-ins (docs/hand-in-grader-calendar-design.md): always graded.
    ...content.handIns
      .filter((h) => !h.archived)
      .map((h) => ({
        activityId: h.activityId,
        kind: "handin" as const,
        handInId: h.handInId,
        reviewId: null,
        labId: null,
        title: h.title,
        unitId: h.unitId,
        position: h.position,
        assigned: liveIn(h).map((x) => ({ id: x.id, periodId: x.periodId, mode: "graded" as const, dueAt: x.dueAt })),
      })),
  ];
  // Everything assigned to an open period counts in the class grade, whatever the filters show.
  const openIds = new Set(periods.map((p) => p.id));
  const assignedAnywhere = new Set(
    [...content.activities, ...content.labs, ...content.tests, ...content.videos, ...content.handIns]
      .filter((a) => a.assignments.some((x) => !x.archived && openIds.has(x.periodId)))
      .map((a) => a.activityId),
  );
  const inClass = items.filter((a) => assignedAnywhere.has(a.activityId));
  const inUnit = items
    .filter((a) => a.assigned.length > 0)
    .filter((a) => unit === "all" || (unit === "none" ? a.unitId === null : a.unitId === unit))
    .sort(
      (a, b) =>
        (a.unitId === null ? Infinity : (unitOrder.get(a.unitId) ?? 0)) - (b.unitId === null ? Infinity : (unitOrder.get(b.unitId) ?? 0)) ||
        a.position - b.position,
    );

  const pastYear = content.course.schoolYear !== schoolYearFor(new Date());
  const base = {
    content,
    periods,
    selected,
    unit,
    unitTitle,
    onlyGraded: query.onlyGraded,
    pastYear,
    practiceInUnit: inUnit.length,
  };
  if (pastYear || shown.length === 0) return { ...base, byPeriod: true, semester: null, semesters: [], closing: null, toSave: [], columns: [], extraCredit: [], groups: [], averages: [], setup: { weighted: false, categories: [] }, changedBy: () => 0, uncategorized: [], filters: query.filters, options: { students: [], items: [], groups: [] } };

  // A big class's cells are asked for one period at a time (lib/supabase/rows.ts).
  const everyPeriod = content.periods.map((p) => p.id);
  const assigned = (kind: { assignments: unknown[] }[]) => kind.reduce((n, a) => n + a.assignments.length, 0);
  const supabase = await createClient({ showTestStudent: testStudents });
  const [testIds, cellsRes, labCellsRes, testCellsRes, videoCellsRes, handInCellsRes, enrollmentsRes, modesRes, setup, state, courseView, itemViews, changesRes, marksRes, notGivenRes, groupsRes] = await Promise.all([
    testStudents ? testStudentIds(supabase) : new Set<string>(),
    rowsByPeriod(everyPeriod, assigned(content.activities), "assignment_id", (ids) =>
      supabase
        .from("gradebook_cells")
        .select(
          "assignment_id, class_id, review_id, activity_id, student_id, mode, opens_at, status, grade_pct, current_pct, late_pct, skills_proficient, skills_total, started, adjusted_pct, late_deduction, policy_on",
        )
        .eq("course_id", courseId)
        .in("class_id", ids)
        .order("assignment_id")
        .order("student_id"),
    ),
    rowsByPeriod(everyPeriod, assigned(content.labs), "lab_assignment_id", (ids) =>
      supabase
        .from("lab_gradebook_cells")
        .select(
          "lab_assignment_id, class_id, activity_id, student_id, graded, completion, opens_at, status, grade_pct, best_pct, late_pct, report_attempt_id, late_deduction, policy_on",
        )
        .eq("course_id", courseId)
        .in("class_id", ids)
        .order("lab_assignment_id")
        .order("student_id"),
    ),
    rowsByPeriod(everyPeriod, assigned(content.tests), "assessment_assignment_id", (ids) =>
      supabase
        .from("test_gradebook_cells")
        .select(
          "assessment_assignment_id, class_id, activity_id, student_id, graded, opens_at, status, grade_pct, score_percent, points_earned, points_possible, attempt_id, counted_attempt_id, overridden, late_deduction, late_policy_status, policy_on",
        )
        .eq("course_id", courseId)
        .in("class_id", ids)
        .eq("live", true)
        .order("assessment_assignment_id")
        .order("student_id"),
    ),
    rowsByPeriod(everyPeriod, assigned(content.videos), "video_assignment_id", (ids) =>
      supabase
        .from("video_gradebook_cells")
        .select(
          "video_assignment_id, class_id, activity_id, student_id, graded, opens_at, status, grade_pct, score_pct, late_pct, points_earned, points_possible, finished_at, late_deduction, policy_on",
        )
        .eq("course_id", courseId)
        .in("class_id", ids)
        .eq("live", true)
        .order("video_assignment_id")
        .order("student_id"),
    ),
    rowsByPeriod(everyPeriod, assigned(content.handIns), "hand_in_assignment_id", (ids) =>
      supabase
        .from("hand_in_gradebook_cells")
        .select(
          "hand_in_assignment_id, class_id, activity_id, student_id, opens_at, status, grade_pct, score_pct, late_pct, points_earned, points_possible, version_id, to_grade, late_deduction, policy_on",
        )
        .eq("course_id", courseId)
        .in("class_id", ids)
        .eq("live", true)
        .order("hand_in_assignment_id")
        .order("student_id"),
    ),
    allRows(() =>
      supabase
        .from("class_enrollments")
        .select("class_id, student_id")
        .in("class_id", [...shownIds])
        .eq("status", "active")
        .order("class_id")
        .order("student_id"),
    ),
    allRows(() => supabase.from("assignments").select("id, mode").in("class_id", [...shownIds]).order("id")),
    getClassGradeSetup(courseId),
    getSemesterState(courseId),
    supabase.from("courses").select("grade_view, grades_by_period").eq("id", courseId).single(),
    allRows(() => supabase.from("activities").select("id, grade_view").eq("course_id", courseId).not("grade_view", "is", null).order("id")),
    allRows(() =>
      supabase
        .from("score_changes")
        .select("activity_id, student_id, kind, percent, allow_over, activities!inner(course_id)")
        .eq("activities.course_id", courseId)
        .order("activity_id")
        .order("student_id")
        .order("kind"),
    ),
    allRows(() =>
      supabase
        .from("grade_marks")
        .select("activity_id, student_id, mark, percent, over_score, activities!inner(course_id)")
        .eq("activities.course_id", courseId)
        .not("mark", "is", null)
        .order("activity_id")
        .order("student_id"),
    ),
    allRows(() => supabase.from("work_not_given").select("assignment_id, student_id").in("class_id", [...shownIds]).order("assignment_id").order("student_id")),
    groupsOf(supabase, courseId, [...shownIds]),
  ]);
  if (cellsRes.error || labCellsRes.error || testCellsRes.error || videoCellsRes.error || handInCellsRes.error || enrollmentsRes.error || modesRes.error || courseView.error || itemViews.error || changesRes.error || marksRes.error || notGivenRes.error) {
    throw new Error("Could not load this class's grades.");
  }

  const modeOf = new Map((modesRes.data ?? []).map((a) => [a.id as string, a.mode as "formative" | "graded"]));
  const classView = toCourseGradeView(courseView.data.grade_view);
  const ownView = new Map((itemViews.data ?? []).map((a) => [a.id as string, toItemGradeView(a.grade_view)]));
  const semester = shownTerm(setup.terms, query.semester);
  const inTerm = (v: Place | null, term: Place | null, part: Place | null) => (v !== null && v > 20 ? part === v : countsIn(setup.terms, v as Term | null, term, part));
  const inSemester = (assignmentId: string, t: Place | null = semester) => {
    const place = setup.termOf.get(assignmentId);
    return !place || inTerm(t, place.term, place.part);
  };
  const columns: GradesColumn[] = inUnit
    .filter((a) => a.assigned.some((x) => inSemester(x.id)))
    .map((a) => {
      const assigned = a.assigned.map((x) => ({ mode: x.mode ?? modeOf.get(x.id) ?? "formative", dueAt: x.dueAt }));
      return {
        activityId: a.activityId,
        kind: a.kind,
        testId: a.testId ?? null,
        testKind: a.testKind,
        videoId: a.videoId ?? null,
        handInId: a.handInId ?? null,
        reviewId: a.reviewId,
        labId: a.labId,
        title: a.title,
        dates: shown.flatMap((p) => a.assigned.filter((x) => x.periodId === p.id).map((x) => ({ period: p.label, dueAt: x.dueAt }))),
        dueDates: assigned.flatMap((x) => (x.dueAt ? [x.dueAt] : [])),
        graded: assigned.some((x) => x.mode === "graded"),
        categoryId: setup.categoryOf.get(a.activityId) ?? null,
        view: itemGradeView(a.kind, ownView.get(a.activityId) ?? null, classView),
        worth: setup.pointsOf.get(a.activityId) ?? 0,
        toGradeIn: null,
        notShared: 0,
        notSharedIn: null,
        anyScores: false,
        sharedIn: [],
        filled: 0,
        curved: 0,
        notCurved: 0,
        firstPeriod: shown.find((p) => a.assigned.some((x) => x.periodId === p.id))!.id,
        givenTo: null,
      };
    })
    .filter((c) => !query.onlyGraded || c.graded);
  // A closed semester's grades are the ones saved then.
  const closeTerm = semester ?? setup.terms?.only ?? null;
  const isClosed = (t: Term | null) => state?.terms.some((x) => x.term === t && x.closedAt) === true;
  const savedGrades = new Map(state?.grades.map((g) => [`${g.term}:${g.studentId}`, g]));
  // A closed one with nobody's grade in it for them: none, not a new one.
  const savedOf = (studentId: string) => (t: Term) => (isClosed(t) ? (savedGrades.get(`${t}:${studentId}`) ?? NO_GRADE) : null);

  // Cells by student and practice (every period the student was in).
  const byKey = new Map<string, GradeCell[]>();
  for (const r of (cellsRes.data ?? []) as ViewRow[]) {
    const key = `${r.student_id}:${r.activity_id}`;
    const list = byKey.get(key) ?? [];
    list.push({
      kind: "practice",
      assignmentId: r.assignment_id,
      periodId: r.class_id,
      reviewId: r.review_id,
      reportAttemptId: null,
      mode: r.mode,
      status: r.status,
      gradePct: num(r.grade_pct),
      currentPct: Number(r.current_pct),
      latePct: num(r.late_pct),
      skillsProficient: r.skills_proficient,
      skillsTotal: r.skills_total,
      opensAt: r.opens_at,
      lateDeduction: Number(r.late_deduction ?? 0),
      keptPct: num(r.adjusted_pct) ?? (r.started ? Number(r.current_pct) : null),
      policyOn: r.policy_on === true,
    });
    byKey.set(key, list);
  }
  for (const r of (labCellsRes.data ?? []) as LabViewRow[]) {
    const key = `${r.student_id}:${r.activity_id}`;
    const list = byKey.get(key) ?? [];
    list.push({
      kind: "lab",
      assignmentId: r.lab_assignment_id,
      periodId: r.class_id,
      reviewId: null,
      reportAttemptId: r.report_attempt_id,
      mode: r.graded ? "graded" : "formative",
      status: r.status,
      gradePct: num(r.grade_pct),
      currentPct: num(r.best_pct) ?? 0,
      latePct: num(r.late_pct),
      skillsProficient: 0,
      skillsTotal: 0,
      opensAt: r.opens_at,
      completion: r.completion,
      lateDeduction: Number(r.late_deduction ?? 0),
      keptPct: r.completion ? null : num(r.best_pct),
      policyOn: r.policy_on === true,
    });
    byKey.set(key, list);
  }

  for (const r of (testCellsRes.data ?? []) as TestViewRow[]) {
    const key = `${r.student_id}:${r.activity_id}`;
    const list = byKey.get(key) ?? [];
    const earned = num(r.points_earned);
    const possible = num(r.points_possible);
    list.push({
      kind: "test",
      assignmentId: r.assessment_assignment_id,
      periodId: r.class_id,
      reviewId: null,
      reportAttemptId: null,
      mode: r.graded ? "graded" : "formative",
      // Submitted with no score: it has answers to grade.
      status: r.status === "submitted" && num(r.score_percent) === null ? (r.policy_on === true && r.late_policy_status === "late" ? "late_score_pending" : "score_pending") : r.status,
      gradePct: num(r.grade_pct),
      currentPct: num(r.score_percent) ?? 0,
      // Marked Late even when the class's policy takes nothing off.
      latePct: r.policy_on === true && r.late_policy_status === "late" ? num(r.grade_pct) : null,
      skillsProficient: 0,
      skillsTotal: 0,
      opensAt: r.opens_at,
      points: earned !== null && possible !== null ? { earned, possible } : null,
      // The paper that counts (the highest or the latest attempt), else the latest.
      testAttemptId: r.counted_attempt_id ?? r.attempt_id,
      overridden: r.overridden === true,
      lateDeduction: Number(r.late_deduction ?? 0),
      keptPct: num(r.score_percent),
      policyOn: r.policy_on === true,
    });
    byKey.set(key, list);
  }

  for (const r of (videoCellsRes.data ?? []) as VideoViewRow[]) {
    const key = `${r.student_id}:${r.activity_id}`;
    const list = byKey.get(key) ?? [];
    const earned = num(r.points_earned);
    const possible = num(r.points_possible);
    list.push({
      kind: "video",
      assignmentId: r.video_assignment_id,
      periodId: r.class_id,
      reviewId: null,
      reportAttemptId: null,
      mode: r.graded ? "graded" : "formative",
      status: r.status,
      gradePct: num(r.grade_pct),
      currentPct: num(r.score_pct) ?? 0,
      latePct: num(r.late_pct),
      skillsProficient: 0,
      skillsTotal: 0,
      opensAt: r.opens_at,
      points: earned !== null && possible !== null && possible > 0 ? { earned, possible } : null,
      finished: r.finished_at !== null,
      lateDeduction: Number(r.late_deduction ?? 0),
      keptPct: r.finished_at === null ? null : num(r.score_pct),
      policyOn: r.policy_on === true,
    });
    byKey.set(key, list);
  }

  for (const r of (handInCellsRes.data ?? []) as HandInViewRow[]) {
    const key = `${r.student_id}:${r.activity_id}`;
    const list = byKey.get(key) ?? [];
    const earned = num(r.points_earned);
    const possible = num(r.points_possible);
    list.push({
      kind: "handin",
      assignmentId: r.hand_in_assignment_id,
      periodId: r.class_id,
      reviewId: null,
      reportAttemptId: null,
      mode: "graded",
      status: r.status,
      gradePct: num(r.grade_pct),
      currentPct: num(r.score_pct) ?? 0,
      latePct: num(r.late_pct),
      skillsProficient: 0,
      skillsTotal: 0,
      opensAt: r.opens_at,
      points: earned !== null && possible !== null && possible > 0 ? { earned, possible } : null,
      toGrade: r.to_grade === true,
      lateDeduction: Number(r.late_deduction ?? 0),
      keptPct: num(r.score_pct),
      policyOn: r.policy_on === true,
    });
    byKey.set(key, list);
  }
  const changeOf = new Map<string, ScoreChange>();
  const changeAt = (r: { activity_id: string; student_id: string }) => {
    const key = `${r.student_id}:${r.activity_id}`;
    const change = changeOf.get(key) ?? { filled: null, curve: null, set: null, mark: null };
    changeOf.set(key, change);
    return change;
  };
  for (const r of (changesRes.data ?? []) as unknown as { activity_id: string; student_id: string; kind: "fill" | "curve" | "set"; percent: number; allow_over: boolean }[]) {
    if (r.kind === "fill") changeAt(r).filled = Number(r.percent);
    else if (r.kind === "set") changeAt(r).set = Number(r.percent);
    else changeAt(r).curve = { add: Number(r.percent), over: r.allow_over };
  }
  for (const r of (marksRes.data ?? []) as unknown as { activity_id: string; student_id: string; mark: GradeMark["is"]; percent: number; over_score: boolean }[]) {
    changeAt(r).mark = { is: r.mark, percent: Number(r.percent), over: r.over_score };
  }
  for (const [key, cells] of byKey) {
    const [studentId, activityId] = key.split(":");
    for (const c of cells) {
      c.change = changeOf.get(key) ?? null;
      c.changed = cellChanged(c);
      c.unshared = setup.hidden.has(`${c.periodId}:${activityId}:${studentId}`);
      if (!inSemester(c.assignmentId)) {
        const place = setup.termOf.get(c.assignmentId)!;
        c.otherSemester = place.part ?? place.term;
      }
    }
  }

  // Extra credit for stars in what's shown: a unit's item with that unit, a
  // practice's item with the practice's unit.
  const [starItems, extraPoints, categories] = await Promise.all([
    getStarExtraCredit(courseId),
    getStarExtraCreditGrades(courseId),
    supabase.from("gradebook_categories").select("id, name").eq("course_id", courseId),
  ]);
  const unitOfReview = new Map(content.activities.map((a) => [a.reviewId, a.unitId]));
  const categoryName = new Map((categories.data ?? []).map((c) => [c.id as string, c.name as string]));
  const inShownUnit = (u: string | null) => unit === "all" || (unit === "none" ? u === null : u === unit);
  const extraCredit = starItems
    .filter((i) => i.enabled && (i.unitId ? inShownUnit(i.unitId) : inShownUnit(unitOfReview.get(i.reviewId ?? "") ?? null)))
    .map((i) => ({
      id: i.id,
      title: i.unitId
        ? `${content.units.find((u) => u.id === i.unitId)?.title ?? "Unit"} stars`
        : `${content.activities.find((a) => a.reviewId === i.reviewId)?.title ?? "Practice"} stars`,
      categoryId: i.categoryId,
      categoryName: categoryName.get(i.categoryId) ?? "Extra credit",
      possible: i.points,
    }));

  // Work handed in, graded and shared, whether or not it's due yet (Nic, Dec 22).
  const countedOf = (studentId: string, periodId: string, t: Place | null = semester, withUnshared = false) => {
    let notShared = 0;
    const hidden: string[] = [];
    const cells = new Map<string, GradeCell | null>();
    const counted = inClass.map((a) => {
      const cell = pickCell(byKey.get(`${studentId}:${a.activityId}`) ?? [], periodId);
      cells.set(a.activityId, cell);
      const grade = cell && inSemester(cell.assignmentId, t) ? cellGrade(cell) : null;
      if (cell?.unshared && grade !== null) {
        notShared += 1;
        hidden.push(cell.assignmentId);
      }
      return {
        id: a.activityId,
        categoryId: setup.categoryOf.get(a.activityId) ?? null,
        points: setup.pointsOf.get(a.activityId) ?? 0,
        grade: cell?.unshared && !withUnshared ? null : grade,
      };
    });
    const extra = (setup.extraOf.get(studentId) ?? []).filter((x) => inTerm(t, x.term ?? null, x.part ?? null));
    return { counted, extra, cells, notShared, hidden };
  };
  const gradeIn = (studentId: string, periodId: string, t: Term | null, withUnshared = false, using: GradeSetup = setup) =>
    termGrade(setup.letters, setup.terms, t, (v) => {
      const { counted, extra } = countedOf(studentId, periodId, v, withUnshared);
      return classGrade(using, counted, extra);
    }, savedOf(studentId));
  // For "My grades are ready": every score counts, shared or not.
  const toSave = (studentId: string, periodId: string) => {
    return toSaved(studentId, gradeIn(studentId, periodId, semester, true), countedOf(studentId, periodId, semester, true).hidden);
  };
  const classGradeOf = (studentId: string, periodId: string) => {
    const { cells, notShared } = countedOf(studentId, periodId);
    const { overall, letter, dropped } = (closeTerm && savedOf(studentId)(closeTerm)) || gradeIn(studentId, periodId, semester);
    // Beside a quarter's grade, its semester's.
    const whole = semester && semester > 10 && semester < 20 ? semesterOf(semester) : null;
    const beside = whole ? (savedOf(studentId)(whole) ?? gradeIn(studentId, periodId, whole)) : null;
    for (const id of dropped) {
      const cell = cells.get(id);
      if (cell) cell.dropped = true;
    }
    return { classGrade: overall, letter, notShared, beside: whole && beside ? { term: whole, overall: beside.overall, letter: beside.letter } : null };
  };
  const hasGrades = new Set(
    [...byKey].filter(([key, cells]) => !testIds.has(key.split(":")[0]) && cells.some((c) => c.mode === "graded")).map(([key]) => key.split(":")[1]),
  );
  const uncategorized =
    setup.categories.length === 0
      ? []
      : inClass
          .filter((a) => hasGrades.has(a.activityId) && !setup.categoryOf.has(a.activityId))
          .map((a) => ({ activityId: a.activityId, title: a.title }));

  const testStarted = new Set(
    [...byKey].filter(([key, cells]) => testIds.has(key.split(":")[0]) && cells.some(hasWork)).map(([key]) => key.split(":")[0]),
  );
  const enrolled = ((enrollmentsRes.data ?? []) as { class_id: string; student_id: string }[]).filter(
    (e) => !testIds.has(e.student_id) || testStarted.has(e.student_id),
  );
  // Not given: the student is in the period and it's assigned there, but not to them.
  const without = new Set((notGivenRes.data ?? []).map((r) => `${r.assignment_id}:${r.student_id}`));
  const givenIn = new Map(inUnit.flatMap((a) => a.assigned.map((x) => [`${a.activityId}:${x.periodId}`, x.id] as const)));
  const names = await displayNames(supabase, [...new Set(enrolled.map((e) => e.student_id))]);
  const groups = shown
    .map((period) => ({
      period,
      rows: enrolled
        .filter((e) => e.class_id === period.id)
        .map((e): GradesRow => {
          const cells = columns.map((c) => pickCell(byKey.get(`${e.student_id}:${c.activityId}`) ?? [], period.id));
          return {
            studentId: e.student_id,
            ...(testIds.has(e.student_id) && { isTest: true }),
            name: names.get(e.student_id) ?? "Unknown student",
            periodId: period.id,
            periodLabel: period.label,
            cells,
            notGiven: columns.map((c, i) => {
              const id = givenIn.get(`${c.activityId}:${period.id}`);
              return cells[i] === null && id && without.has(`${id}:${e.student_id}`) ? id : null;
            }),
            groups: groupsRes.of.get(e.student_id) ?? [],
            average: unitAverage(cells.map((c) => (c && inSemester(c.assignmentId) ? c : null))),
            ...classGradeOf(e.student_id, period.id),
            extra: extraCredit.map((x) => extraPoints.get(x.id)?.get(e.student_id)?.points ?? 0),
          };
        })
        .sort((a, b) => testLast(a, b) || a.name.localeCompare(b.name)),
    }))
    .filter((g) => g.rows.length > 0 || selected);

  const real = (rows: GradesRow[]) => rows.filter((r) => !r.isTest);
  columns.forEach((c, i) => {
    const cells = groups.flatMap((g) => real(g.rows).map((r) => r.cells[i])).filter((x): x is GradeCell => x !== null);
    const hidden = cells.filter((x) => x.unshared && cellGrade(x) !== null);
    c.toGradeIn = cells.find((x) => hasStatus(x, "to_grade"))?.periodId ?? null;
    c.notShared = hidden.length;
    c.notSharedIn = hidden[0]?.periodId ?? null;
    c.anyScores = cells.some((x) => realScore(x) !== null);
    if (c.kind === "test" || c.kind === "handin") {
      c.sharedIn = shown
        .map((p) => ({ id: p.id, label: p.label, count: cells.filter((x) => x.periodId === p.id && x.status !== "excused" && !x.unshared && realScore(x) !== null).length }))
        .filter((p) => p.count > 0);
    }
    c.filled = cells.filter((x) => x.changed?.word === "Filled in").length;
    c.curved = cells.filter((x) => x.changed?.word === "Curved").length;
    c.notCurved = c.curved > 0 ? cells.filter((x) => realScore(x) !== null && !x.change?.curve).length : 0;
    if (groups.some((g) => real(g.rows).some((r) => r.notGiven[i]))) {
      c.givenTo = cells.length;
      for (const r of groups.flatMap((g) => g.rows)) if (r.cells[i]) r.groups = [...r.groups, `given:${c.activityId}`];
    }
  });

  const averageOf = (label: string, rows: GradesRow[]): GradesAverageRow => ({
    label,
    columns: columns.map((_, i) => {
      // Excused work is out of the averages and the counts.
      const cells = rows.map((r) => r.cells[i]).filter((c): c is GradeCell => c !== null && c.status !== "excused");
      return {
        average: mean(cells.map(cellGrade)),
        proficient: cells.filter(allSkillsProficient).length,
        handedIn: cells.filter((c) => labHandedIn(c) || handInHandedIn(c)).length,
        submitted: cells.filter(testSubmitted).length,
        finished: cells.filter(videoFinished).length,
        of: cells.length,
      };
    }),
    average: mean(rows.map((r) => r.average)),
    classGrade: mean(rows.map((r) => r.classGrade)),
  });
  const averageRow = (label: string, rows: GradesRow[]) => averageOf(label, real(rows));
  const averages = groups.map((g) => averageRow(g.period.label, g.rows));
  if (!selected && groups.length > 1) averages.push(averageRow("All periods", groups.flatMap((g) => g.rows)));

  const students = new Map(groups.flatMap((g) => real(g.rows).map((r) => [r.studentId, r.name] as const)));
  const options = {
    students: [...students].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label)),
    items: columns.map((c) => ({ id: c.activityId, label: c.title })),
    groups: [...groupsRes.choices, ...columns.filter((c) => c.givenTo !== null).map((c) => ({ id: `given:${c.activityId}`, label: `Given ${c.title}` }))],
  };
  const everyone = groups.flatMap((g) => real(g.rows));
  // Once each, for a student in two periods.
  const nowGrades = state && closeTerm ? [...new Map(everyone.map((r) => [r.studentId, r])).values()].map((r) => ({ name: r.name, grade: toSave(r.studentId, r.periodId) })) : [];
  const closing = closingOf(state, closeTerm, nowGrades);
  const changedBy = ({ drops = {}, weights = {}, weighted = setup.weighted }: GradeChange) => {
    const other = { ...setup, weighted, categories: setup.categories.map((c) => ({ ...c, drop: drops[c.id] ?? c.drop, weight: weights[c.id] ?? c.weight })) };
    const reads = (n: number | null) => (n === null ? "" : gradeText(n));
    return new Set(
      everyone
        .filter((r) =>
          (semester ? termsOf(setup.terms) : [null]).some(
            (t) =>
              !isClosed(closeTerm && t === null ? closeTerm : t) &&
              reads(gradeIn(r.studentId, r.periodId, t, false, other).overall) !== reads(gradeIn(r.studentId, r.periodId, t).overall),
          ),
        )
        .map((r) => r.studentId),
    ).size;
  };
  // Last, so a filter never changes a grade or an average.
  const { grades, filters } = applyFilters({ columns, extraCredit, groups, averages }, query.filters);
  const byPeriod = courseView.data.grades_by_period !== false;
  const sorted = sortRows(byPeriod || selected ? grades : oneList(grades), filters.sort);
  // An item that isn't shown (another unit, a filter) sorts nothing: don't say it does.
  if (!grades.columns.some((c) => c.activityId === filters.sort?.item)) filters.sort = null;
  return { ...base, ...sorted, byPeriod, semester, semesters: termsOf(setup.terms), closing, toSave: nowGrades.map((g) => g.grade), setup, changedBy, uncategorized, filters, options };
}

/** The class's lists, tables and teams, for the Groups filter. A list is one choice for every period. */
async function groupsOf(supabase: Awaited<ReturnType<typeof createClient>>, courseId: string, classIds: string[]) {
  const [sets, groups, members] = await Promise.all([
    supabase.from("student_group_sets").select("id, name, kind").eq("course_id", courseId).order("created_at").order("id"),
    supabase.from("student_groups").select("id, set_id, class_id, name").in("class_id", classIds).order("position").order("id"),
    allRows(() => supabase.from("student_group_members").select("group_id, student_id").in("class_id", classIds).order("group_id").order("student_id")),
  ]);
  const of = new Map<string, string[]>();
  const choices: { id: string; label: string }[] = [];
  // Only a filter: the grades still show without it.
  if (sets.error || groups.error || members.error) return { of, choices };
  const byGroup = new Map<string, string[]>();
  for (const m of members.data ?? []) byGroup.set(m.group_id as string, [...(byGroup.get(m.group_id as string) ?? []), m.student_id as string]);
  for (const s of [...sets.data].sort((a, b) => Number(b.kind === "list") - Number(a.kind === "list"))) {
    const mine = groups.data.filter((g) => g.set_id === s.id && (byGroup.get(g.id as string)?.length ?? 0) > 0);
    if (s.kind === "list" && mine.length > 0) choices.push({ id: s.id as string, label: s.name as string });
    for (const g of mine) {
      const id = (s.kind === "list" ? s.id : g.id) as string;
      if (s.kind !== "list") choices.push({ id, label: `${s.name}: ${g.name}` });
      for (const student of byGroup.get(g.id as string)!) of.set(student, [...(of.get(student) ?? []), id]);
    }
  }
  return { of, choices };
}

async function displayNames(supabase: Awaited<ReturnType<typeof createClient>>, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const { data, error } = await rowsFor(ids, (some) => supabase.from("profiles").select("id, display_name").in("id", some).order("id"));
  if (error) throw new Error("Could not load student names.");
  return new Map((data ?? []).map((p) => [p.id, p.display_name as string]));
}
