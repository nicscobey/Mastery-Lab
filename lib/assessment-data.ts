import { toDays, toShare } from "@/lib/after-score";
import { io } from "next/cache";
import { isCalculator, settingsFromDefaults, type AfterLock, type Calculator, type DueRule, type ItemSettings } from "@/lib/assessment-page";
import { filesFor } from "@/lib/content-files-data";
import type { FileMap } from "@/lib/rich-render";
import type { ClassContent } from "@/lib/class-content";
import { toAttemptsAllowed, toAttemptWait, type CourseDefaults, type ResultsRelease } from "@/lib/gradebook";
import { allowedSheets } from "@/lib/reference-sheets/registry";
import { paperAsk } from "@/lib/graded-answers";
import { plainToRichText } from "@/lib/rich-text";
import { shortLabel, todayIn } from "@/lib/school-calendar";
import { createClient } from "@/lib/supabase/server";
import { getTestBuilder, type TestBuilder, type TestPeriod } from "@/lib/tests";

// Reads for the assessment page (docs/one-page-builder-design.md §3–§5): the
// builder (questions, periods and counts, lib/tests.ts) plus the new item
// settings, the access code, the class's categories and course defaults, each
// period's school period and zone, and the school days ahead for "In class
// on…". Runs as the signed-in teacher (RLS: their own rows). Call after
// requireTeacher() and getClassContent(), inside <Suspense>.

export type AssessmentSettings = ItemSettings & { title: string; instructionsHtml: string; instructionsFiles: FileMap; accessCode: string | null };

/** An assigned period's row, with its dates, rule and settings (§5.2–§5.4). */
export type AssignedRow = TestPeriod & {
  dueAt: string | null;
  locksAt: string | null;
  afterLock: AfterLock;
  dueDay: string | null;
  rule: DueRule | null;
  calculator: Calculator;
  started: boolean;
};

/** A period of the class, as the Periods & dates tab lists it. */
export type PagePeriod = { id: string; label: string; archived: boolean; linked: boolean; timeZone: string | null };

/** School days ahead, for the "In class on…" month calendar: date → its kind of day (short label), null = no school. */
export type SchoolDays = { from: string; to: string; timeZone: string; days: Record<string, { title: string; short: string } | null> };

export type AssessmentPage = {
  /** Students still see its questions once the class closes; null: the same as the class. */
  showAfterClose: boolean | null;
  builder: TestBuilder;
  /** Questions answered on paper: their numbers (up to the first random draw, after which numbers differ). Null: none. */
  onPaper: { numbers: number[] } | null;
  settings: AssessmentSettings;
  defaults: ItemSettings;
  activityId: string;
  /** Students whose grade has points earned back by practicing. */
  backEarners: number;
  categories: { id: string; name: string; weight: number }[];
  periods: PagePeriod[];
  rows: AssignedRow[];
  schoolDays: SchoolDays | null;
  /** Changes when the item's settings are saved from outside the Settings tab (Reset to defaults). */
  version: string;
};

export async function getAssessmentPage(content: ClassContent, testId: string): Promise<AssessmentPage | null> {
  const builder = await getTestBuilder(content, testId);
  if (!builder) return null;
  await io();
  const supabase = await createClient();
  // The Test student's work locks an item too, until it's reset.
  const everyone = await createClient({ showTestStudent: true });
  const periodIds = content.periods.map((p) => p.id);
  const [test, code, activity, categories, defaults, rows, attempts, classes, earners] = await Promise.all([
    supabase
      .from("assessments")
      .select("title, instructions, instructions_html, one_at_a_time, allow_back, calculator, reference_sheet_ids, results_release, show_answers, practice_missed, points_back, points_back_days, code_lock_after, attempts_allowed, attempt_wait, show_questions_after_close, updated_at")
      .eq("id", testId)
      .single(),
    supabase.from("assessment_access_codes").select("code").eq("assessment_id", testId).maybeSingle(),
    supabase.from("activities").select("id, category_id").eq("assessment_id", testId).single(),
    supabase.from("gradebook_categories").select("id, name, weight").eq("course_id", content.course.id).order("position"),
    supabase.rpc("course_defaults_of", { p_course_id: content.course.id }),
    supabase
      .from("assessment_assignments")
      .select("id, due_at, grade_locks_at, after_lock, due_day, due_rule, calculator")
      .eq("assessment_id", testId),
    builder.periods.length
      ? everyone.from("assessment_attempts").select("assignment_id").in("assignment_id", builder.periods.map((p) => p.id)).limit(5000)
      : Promise.resolve({ data: [] as { assignment_id: string }[], error: null }),
    periodIds.length
      ? supabase.from("classes").select("id, school_period_id, school_periods(school_calendar_id, school_calendars(time_zone))").in("id", periodIds)
      : Promise.resolve({ data: [] as never[], error: null }),
    supabase.rpc("points_back_earners", { p_assessment_id: testId }),
  ]);
  if (test.error || code.error || activity.error || categories.error || defaults.error || rows.error || attempts.error || classes.error || earners.error) {
    throw new Error("Could not load this assessment.");
  }

  const t = test.data;
  const startedIds = new Set((attempts.data ?? []).map((a) => a.assignment_id as string));
  const extra = new Map((rows.data ?? []).map((r) => [r.id as string, r]));
  const link = linksOf(classes.data ?? []);

  const course = defaults.data as CourseDefaults;
  const settings: AssessmentSettings = {
    title: t.title as string,
    instructionsHtml: (t.instructions_html as string | null) ?? plainToRichText(t.instructions as string | null),
    instructionsFiles: await filesFor(supabase, t.instructions_html as string | null),
    accessCode: (code.data?.code as string | undefined) ?? null,
    timeLimitMinutes: builder.test.timeLimitMinutes,
    shuffleQuestions: builder.test.shuffleQuestions,
    shuffleChoices: builder.test.shuffleChoices,
    oneAtATime: Boolean(t.one_at_a_time),
    allowBack: Boolean(t.allow_back),
    calculator: isCalculator(t.calculator) ? t.calculator : "off",
    sheets: allowedSheets(t.reference_sheet_ids),
    release: t.results_release as ResultsRelease,
    showAnswers: Boolean(t.show_answers),
    practiceMissed: Boolean(t.practice_missed),
    pointsBack: toShare(t.points_back),
    pointsBackDays: toDays(t.points_back_days),
    codeLockAfter: (t.code_lock_after as number | null) ?? null,
    attemptCounts: builder.test.attemptCounts,
    attemptsAllowed: toAttemptsAllowed(t.attempts_allowed),
    attemptWait: toAttemptWait(t.attempt_wait),
    categoryId: (activity.data.category_id as string | null) ?? null,
  };

  const paperIds = builder.questions.filter((q) => q.answerType === "paper").map((q) => q.id);
  const specs = paperIds.length ? await supabase.from("question_specs").select("question_id, spec").in("question_id", paperIds) : { data: [], error: null };
  if (specs.error) throw new Error("Could not load this assessment.");
  const byHand = new Set((specs.data ?? []).filter((s) => paperAsk(s.spec).how === "paper").map((s) => s.question_id as string));
  const firstRandom = builder.items.findIndex((i) => i.kind === "random");
  const onPaper = builder.items.some((i) => i.kind === "question" && byHand.has(i.questionId))
    ? { numbers: builder.items.flatMap((i, n) => (i.kind === "question" && byHand.has(i.questionId) && (firstRandom < 0 || n < firstRandom) ? [n + 1] : [])) }
    : null;

  return {
    builder,
    showAfterClose: (t.show_questions_after_close as boolean | null) ?? null,
    onPaper,
    settings,
    defaults: settingsFromDefaults(course.assessment),
    activityId: activity.data.id as string,
    backEarners: Number(earners.data ?? 0),
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, weight: Number(c.weight) })),
    periods: content.periods.map((p) => ({
      id: p.id,
      label: p.label,
      archived: p.archived,
      linked: Boolean(link.get(p.id)),
      timeZone: link.get(p.id)?.timeZone ?? null,
    })),
    rows: builder.periods.map((p) => {
      const x = extra.get(p.id);
      return {
        ...p,
        dueAt: (x?.due_at as string | null) ?? null,
        locksAt: (x?.grade_locks_at as string | null) ?? null,
        afterLock: x?.after_lock === "practice" ? "practice" : "closed",
        dueDay: (x?.due_day as string | null) ?? null,
        rule: (x?.due_rule as DueRule | null) ?? null,
        calculator: isCalculator(x?.calculator) ? x.calculator : "off",
        started: startedIds.has(p.id),
      };
    }),
    schoolDays: await schoolDaysAhead(supabase, [...new Set([...link.values()].filter(Boolean).map((l) => l!.calendarId))], [...link.values()].find(Boolean)?.timeZone ?? null),
    version: String(t.updated_at),
  };
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

type ClassLinkRow = { id: unknown; school_period_id: unknown; school_periods: unknown };
/** Each period's school calendar and zone (null: not linked to a school period). */
export function linksOf(rows: ClassLinkRow[]): Map<string, { calendarId: string; timeZone: string } | null> {
  const link = new Map<string, { calendarId: string; timeZone: string } | null>();
  for (const c of rows) {
    const sp = c.school_periods as { school_calendar_id: string; school_calendars: { time_zone: string } | null } | null;
    link.set(c.id as string, c.school_period_id && sp?.school_calendars ? { calendarId: sp.school_calendar_id, timeZone: sp.school_calendars.time_zone } : null);
  }
  return link;
}

/** The next ~6 months of school days on the class's calendars (a hand mark wins over the synced day). */
export async function schoolDaysAhead(supabase: Supabase, calendarIds: string[], timeZone: string | null): Promise<SchoolDays | null> {
  if (calendarIds.length === 0 || !timeZone) return null;
  const from = todayIn(timeZone, new Date());
  const to = new Date(Date.parse(`${from}T12:00:00Z`) + 183 * 86_400_000).toISOString().slice(0, 10);
  const [days, types] = await Promise.all([
    supabase
      .from("school_days")
      .select("date, source, day_type_id")
      .in("school_calendar_id", calendarIds)
      .gte("date", from)
      .lte("date", to)
      .limit(5000),
    supabase.from("day_types").select("id, title").in("school_calendar_id", calendarIds),
  ]);
  if (days.error || types.error) throw new Error("Could not load the school calendar.");
  const title = new Map((types.data ?? []).map((d) => [d.id as string, d.title as string]));
  const out: SchoolDays["days"] = {};
  // Calendar days first, then teacher marks over them.
  for (const source of ["calendar", "teacher"]) {
    for (const d of (days.data ?? []).filter((x) => x.source === source)) {
      const t = d.day_type_id ? title.get(d.day_type_id as string) : null;
      out[d.date as string] = t ? { title: t, short: shortLabel(t) } : null;
    }
  }
  return { from, to, timeZone, days: out };
}

/** The access code students type to start, for the live view (teachers only can read it). */
export async function getAccessCode(testId: string): Promise<string | null> {
  await io();
  const supabase = await createClient();
  const { data } = await supabase.from("assessment_access_codes").select("code").eq("assessment_id", testId).maybeSingle();
  return (data?.code as string | undefined) ?? null;
}
