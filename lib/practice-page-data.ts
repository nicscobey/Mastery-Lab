import { io } from "next/cache";
import { isCalculator, type AfterLock, type Calculator, type DueRule } from "@/lib/assessment-page";
import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import { linksOf, schoolDaysAhead, type PagePeriod, type SchoolDays } from "@/lib/assessment-data";
import type { ClassContent } from "@/lib/class-content";
import { notGivenIn } from "@/lib/not-given";
import { classLabel } from "@/lib/paths";
import type { ProgressCounts } from "@/lib/practice-page";
import { allowedSheets } from "@/lib/reference-sheets/registry";
import { getReview, type ReviewDetail } from "@/lib/reviews";
import { plainToRichText } from "@/lib/rich-text";
import { allRows } from "@/lib/supabase/rows";
import { createClient } from "@/lib/supabase/server";

// Reads for the practice page (docs/one-page-builder-design.md §12): the
// practice and its skills (lib/reviews.ts), its settings, the class's
// categories and course defaults, each assigned period's dates, lock and
// progress, each period's school period and zone, and the school days ahead
// for "Due on…". Runs as the signed-in teacher (RLS: their own rows). Call
// after requireTeacher() and getClassContent(), inside <Suspense>.

export type PracticeSettings = {
  title: string;
  instructionsHtml: string;
  /** Links to the stored files and pictures in the instructions (R2). */
  instructionsFiles: FileMap;
  calculator: Calculator;
  sheets: string[];
  /** Students need full screen to do it (docs/practice-integrity-design.md, rule 8). */
  fullScreen: boolean;
  categoryId: string | null;
  /** Its place in the class, and what it's worth in the class grade. */
  activityId: string;
  points: number;
};

export type PracticeDefaults = { calculator: Calculator; sheets: string[]; fullScreen: boolean; categoryId: string | null; afterLock: AfterLock };

/** An assigned period, with its dates and where its students are. */
export type PracticeRow = {
  id: string;
  periodId: string;
  label: string;
  graded: boolean;
  archived: boolean;
  opensAt: string;
  dueAt: string | null;
  locksAt: string | null;
  afterLock: AfterLock;
  dueDay: string | null;
  rule: DueRule | null;
  counts: ProgressCounts;
};

export type PracticePage = {
  review: ReviewDetail;
  settings: PracticeSettings;
  defaults: PracticeDefaults;
  categories: { id: string; name: string; weight: number }[];
  periods: PagePeriod[];
  rows: PracticeRow[];
  schoolDays: SchoolDays | null;
};

export async function getPracticePage(teacherId: string, content: ClassContent, reviewId: string): Promise<PracticePage | null> {
  const review = await getReview(teacherId, reviewId);
  if (!review || review.courseId !== content.course.id) return null;
  await io();
  const supabase = await createClient();
  const periodIds = content.periods.map((p) => p.id);
  const assignmentIds = review.assignments.map((a) => a.id);
  const [r, activity, categories, defaults, rows, progress, enrollments, classes, notGiven] = await Promise.all([
    supabase.from("reviews").select("instructions_html, description, calculator, reference_sheet_ids, full_screen").eq("id", reviewId).single(),
    supabase.from("activities").select("id, category_id, points").eq("review_id", reviewId).single(),
    supabase.from("gradebook_categories").select("id, name, weight").eq("course_id", content.course.id).order("position"),
    supabase.rpc("course_defaults_of", { p_course_id: content.course.id }),
    assignmentIds.length
      ? supabase.from("assignments").select("id, class_id, mode, opens_at, due_at, grade_locks_at, after_lock, due_day, due_rule, archived_at").in("id", assignmentIds)
      : Promise.resolve({ data: [] as never[], error: null }),
    assignmentIds.length
      ? allRows(() =>
          supabase
            .from("assignment_progress")
            .select("assignment_id, student_id, current_pct")
            .in("assignment_id", assignmentIds)
            .order("assignment_id")
            .order("student_id"),
        )
      : Promise.resolve({ data: [] as never[], error: null }),
    periodIds.length
      ? allRows(() =>
          supabase
            .from("class_enrollments")
            .select("class_id, student_id")
            .eq("status", "active")
            .in("class_id", periodIds)
            .order("class_id")
            .order("student_id"),
        )
      : Promise.resolve({ data: [] as never[], error: null }),
    periodIds.length
      ? supabase.from("classes").select("id, school_period_id, school_periods(school_calendar_id, school_calendars(time_zone))").in("id", periodIds)
      : Promise.resolve({ data: [] as never[], error: null }),
    notGivenIn(supabase, assignmentIds),
  ]);
  if (r.error || activity.error || categories.error || defaults.error || rows.error || progress.error || enrollments.error || classes.error || notGiven.error) {
    throw new Error("Could not load this practice.");
  }

  const link = linksOf(classes.data ?? []);
  const d = ((defaults.data ?? {}) as { practice?: Record<string, unknown> }).practice ?? {};
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const enrolled = new Map<string, string[]>();
  for (const e of enrollments.data ?? []) enrolled.set(e.class_id as string, [...(enrolled.get(e.class_id as string) ?? []), e.student_id as string]);
  const pctOf = new Map((progress.data ?? []).map((p) => [`${p.assignment_id}:${p.student_id}`, Number(p.current_pct)]));

  const assigned: PracticeRow[] = (rows.data ?? []).map((a) => {
    const students = (enrolled.get(a.class_id as string) ?? []).filter((s) => !notGiven.data.has(`${a.id}:${s}`));
    const counts: ProgressCounts = { proficient: 0, developing: 0, notStarted: 0 };
    for (const s of students) {
      const pct = pctOf.get(`${a.id}:${s}`);
      if (pct === undefined) counts.notStarted += 1;
      else if (pct >= 100) counts.proficient += 1;
      else counts.developing += 1;
    }
    const summary = review.assignments.find((x) => x.id === a.id);
    return {
      id: a.id as string,
      periodId: a.class_id as string,
      label: labelFor.get(a.class_id as string) ?? (summary ? classLabel(summary.className, summary.classSection) : "A period"),
      graded: a.mode === "graded",
      archived: a.archived_at !== null,
      opensAt: a.opens_at as string,
      dueAt: (a.due_at as string | null) ?? null,
      locksAt: (a.grade_locks_at as string | null) ?? null,
      afterLock: a.after_lock === "closed" ? "closed" : "practice",
      dueDay: (a.due_day as string | null) ?? null,
      rule: (a.due_rule as DueRule | null) ?? null,
      counts,
    };
  });

  return {
    review,
    settings: {
      title: review.title,
      instructionsHtml: (r.data.instructions_html as string | null) ?? plainToRichText(r.data.description as string | null),
      instructionsFiles: await filesFor(supabase, r.data.instructions_html as string | null),
      calculator: isCalculator(r.data.calculator) ? r.data.calculator : "off",
      sheets: allowedSheets(r.data.reference_sheet_ids),
      fullScreen: r.data.full_screen === true,
      categoryId: (activity.data.category_id as string | null) ?? null,
      activityId: activity.data.id as string,
      points: Number(activity.data.points),
    },
    defaults: {
      calculator: isCalculator(d.calculator) ? d.calculator : "off",
      sheets: allowedSheets(d.reference_sheet_ids),
      fullScreen: d.full_screen === true,
      categoryId: (d.category_id as string | null) ?? null,
      afterLock: d.after_lock === "closed" ? "closed" : "practice",
    },
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, weight: Number(c.weight) })),
    periods: content.periods.map((p) => ({
      id: p.id,
      label: p.label,
      archived: p.archived,
      linked: Boolean(link.get(p.id)),
      timeZone: link.get(p.id)?.timeZone ?? null,
    })),
    rows: assigned,
    schoolDays: await schoolDaysAhead(supabase, [...new Set([...link.values()].filter(Boolean).map((l) => l!.calendarId))], [...link.values()].find(Boolean)?.timeZone ?? null),
  };
}
