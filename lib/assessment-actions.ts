"use server";

import { DATES_CHANGED, keepNewer } from "@/lib/keep-newer";
import { daysLater } from "@/lib/day-later";
import { zoneOr } from "@/lib/news";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { cleanAssessmentSettings } from "@/lib/clean-settings";
import { isCalculator, type AfterLock, type DueRule, type QuickFill } from "@/lib/assessment-page";
import { RELOAD, TRY_AGAIN, saveError } from "@/lib/db-errors";
import { toAttemptCounts, toAttemptsAllowed, toAttemptWait, type AttemptCounts, type AttemptWait } from "@/lib/gradebook";
import { testPath } from "@/lib/paths";
import { isSheetId } from "@/lib/reference-sheets/registry";
import { isDate, meetingOn, nextDate, shortDate, zonesOf, type Meeting } from "@/lib/school-meetings";
import { todayIn } from "@/lib/school-calendar";
import { createClient } from "@/lib/supabase/server";
import { assignTo, checkPeriodWho, type PeriodWho } from "@/lib/who-assign";

// The assessment page (docs/one-page-builder-design.md §2–§5): making a
// draft, its settings (saved as the teacher edits, so these don't refresh
// the page), the access code, quick fill from the school calendar, and
// assigning or editing periods (these do refresh it). Every write is an RPC
// that checks the test is the teacher's (migration 20261222120000).

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type AssessmentResult = { error?: string; retry?: boolean; ok?: boolean; message?: string };

const invalid: AssessmentResult = { error: RELOAD, retry: false };

/** Everything under the class, Home, and the students' pages. */
function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/** "+ Add to unit": a new draft with the course defaults, then its page with the name ready to type. */
export async function addAssessment(courseId: string, unitId: string | null): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_assessment", { p_course_id: courseId, p_unit_id: unitId });
  if (error || typeof data !== "string") return error ? saveError(error) : { error: TRY_AGAIN };
  refresh(courseId);
  redirect(`${testPath(courseId, data)}?new=1`);
}

/** Any of the item's settings (database keys), checked here first, then by the database. */
export async function saveAssessmentSettings(courseId: string, testId: string, settings: Record<string, unknown>): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || !settings || typeof settings !== "object" || Object.keys(settings).length === 0) return invalid;
  const cleaned = cleanAssessmentSettings(settings);
  if (!cleaned.clean) return cleaned;
  const clean = cleaned.clean;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_assessment_settings", { p_assessment_id: testId, p_settings: clean });
  if (error) return saveError(error);
  // The name shows on the unit board and in the breadcrumb.
  if ("title" in clean) {
    revalidatePath(`/classes/${courseId}/units`);
    revalidatePath(`/classes/${courseId}/materials`);
  }
  return { ok: true };
}

/** The gradebook category (null = Not graded). Periods nobody has started follow it. */
export async function saveAssessmentCategory(courseId: string, testId: string, categoryId: string | null): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || (categoryId !== null && !isUuid(categoryId))) return invalid;
  const supabase = await createClient();
  const { data: act } = await supabase.from("activities").select("id").eq("assessment_id", testId).maybeSingle();
  if (!act) return invalid;
  const { error } = await supabase.rpc("set_item_category", { p_activity_id: act.id, p_category_id: categoryId });
  if (error) return saveError(error);
  return { ok: true };
}

/** With more than one attempt, which counts: the highest, the latest or the average (every period follows). */
export async function saveAttemptCounts(courseId: string, testId: string, value: AttemptCounts): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || toAttemptCounts(value) !== value) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_test_attempt_counts", { p_assessment_id: testId, p_attempt_counts: value });
  if (error) return saveError(error);
  return { ok: true };
}

/** Attempts allowed (1 to 10, null = unlimited) and the wait between them (every period follows, §7). */
export async function saveAttempts(courseId: string, testId: string, allowed: number | null, wait: AttemptWait): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || toAttemptsAllowed(allowed) !== allowed || toAttemptWait(wait) !== wait) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_test_attempts", { p_assessment_id: testId, p_attempts_allowed: allowed, p_attempt_wait: wait });
  if (error) return saveError(error);
  return { ok: true };
}

/** "Require an access code": a code, or null to turn it off. */
export async function saveAccessCode(courseId: string, testId: string, code: string | null): Promise<AssessmentResult & { code?: string | null }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || (code !== null && (typeof code !== "string" || code.length > 40))) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_assessment_access_code", { p_assessment_id: testId, p_code: code });
  if (error) return saveError(error);
  return { ok: true, code: (data as string | null) ?? null };
}

/** "Turn it on" on a period's results: "Practice what you missed", for every period of this quiz or test. */
export async function setPracticeMissed(courseId: string, testId: string, on: boolean): Promise<{ error?: string }> {
  const r = await saveAssessmentSettings(courseId, testId, { practice_missed: on });
  if (r.error) return { error: r.error };
  refresh(courseId);
  return {};
}

/** "Reset to defaults": the class's course defaults again (how the paper is built stays once a student has started). */
export async function resetToDefaults(courseId: string, testId: string, started: boolean): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || typeof started !== "boolean") return invalid;
  const supabase = await createClient();
  const { data: defaults, error } = await supabase.rpc("course_defaults_of", { p_course_id: courseId });
  if (error || !defaults) return error ? saveError(error) : invalid;
  const a = (defaults as { assessment: Record<string, unknown> }).assessment;
  const keys = ["calculator", "reference_sheet_ids", "results_release", "show_answers", "code_lock_after", "lock_on_leave", "practice_missed", "points_back", "points_back_days"];
  if (!started) keys.push("time_limit_minutes", "shuffle_questions", "shuffle_choices", "one_at_a_time", "allow_back");
  const saved = await supabase.rpc("save_assessment_settings", {
    p_assessment_id: testId,
    p_settings: Object.fromEntries(keys.map((k) => [k, a[k]])),
  });
  if (saved.error) return saveError(saved.error);
  const counts = await supabase.rpc("set_test_attempt_counts", { p_assessment_id: testId, p_attempt_counts: a.attempt_counts });
  if (counts.error) return saveError(counts.error);
  const attempts = await supabase.rpc("set_test_attempts", {
    p_assessment_id: testId,
    p_attempts_allowed: a.attempts_allowed === undefined ? 1 : a.attempts_allowed,
    p_attempt_wait: a.attempt_wait ?? "none",
  });
  if (attempts.error) return saveError(attempts.error);
  const category = await saveAssessmentCategory(courseId, testId, (a.category_id as string | null) ?? null);
  if (category.error) return category;
  refresh(courseId);
  return { ok: true, message: "Back to your course defaults." };
}

/** "Also change Periods 3 and 5?": the item's settings copied to periods that haven't opened. */
export async function copySettingsToPeriods(courseId: string, testId: string, assignmentIds: string[]): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || !Array.isArray(assignmentIds) || assignmentIds.length > 100 || !assignmentIds.every(isUuid)) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("copy_settings_to_periods", { p_assessment_id: testId, p_assignment_ids: assignmentIds });
  if (error) return saveError(error);
  refresh(courseId);
  const n = Number(data ?? 0);
  return { ok: true, message: n === 1 ? "1 period updated." : `${n} periods updated.` };
}

// Quick fill (§5.1) ------------------------------------------------------------------

export type { Meeting };
/** One period's worked-out times. No meeting: `note` says why (typed by hand instead). */
export type FillRow = {
  periodId: string;
  opensAt: string | null;
  dueAt: string | null;
  dueDay: string | null;
  rule: DueRule | null;
  meeting: Meeting | null;
  note: string | null;
};

/**
 * Quick fill for the ticked periods, each from its own calendar and bell
 * times: "In class next meeting" (today's class if it hasn't started, else
 * the next), "In class on…" a day (or that period's next class after it),
 * and "Take-home, due next class" (opens when assigned, due at the start of
 * the next class after today).
 */
export async function quickFill(
  courseId: string,
  periodIds: string[],
  fill: QuickFill,
  day: string | null = null,
): Promise<{ rows?: FillRow[]; error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(periodIds) || periodIds.length === 0 || periodIds.length > 50 || !periodIds.every(isUuid)) {
    return { error: RELOAD };
  }
  if (fill !== "next_class" && fill !== "on_day" && fill !== "take_home") return { error: RELOAD };
  if (fill === "on_day" && !isDate(day)) return { error: "Pick a day." };
  const supabase = await createClient();
  try {
    const zones = await zonesOf(supabase, periodIds);
    const now = Date.now();
    const rows: FillRow[] = [];
    for (const periodId of periodIds) {
      const zone = zones.get(periodId) ?? null;
      const empty = { periodId, opensAt: null, dueAt: null, dueDay: null, rule: null, meeting: null };
      if (!zone) {
        rows.push({ ...empty, note: "Not linked to a school period: type its times." });
        continue;
      }
      const today = todayIn(zone, new Date(now));
      let m: Meeting | null;
      let note: string | null = null;
      if (fill === "next_class") {
        m = await meetingOn(supabase, periodId, today);
        if (m && Date.parse(m.startsAt) <= now) m = await meetingOn(supabase, periodId, nextDate(m.meetsOn));
      } else if (fill === "take_home") {
        m = await meetingOn(supabase, periodId, nextDate(today));
      } else {
        m = await meetingOn(supabase, periodId, day!);
        if (m && m.meetsOn !== day) note = `Doesn't meet ${shortDate(day!)}: its next class is ${shortDate(m.meetsOn)}.`;
      }
      if (!m) {
        rows.push({ ...empty, note: "Doesn't meet again this school year: type its times." });
        continue;
      }
      rows.push(
        fill === "take_home"
          ? { periodId, opensAt: null, dueAt: m.startsAt, dueDay: m.meetsOn, rule: "start_of_class", meeting: m, note }
          : { periodId, opensAt: m.startsAt, dueAt: m.endsAt, dueDay: m.meetsOn, rule: "end_of_class", meeting: m, note },
      );
    }
    return { rows };
  } catch {
    return { error: "Couldn't read the school calendar. Try again." };
  }
}

/** "+1 day": the period's next class after `day` (null when it doesn't meet again, or isn't linked). */
export async function nextMeetingAfter(courseId: string, periodId: string, day: string): Promise<{ meeting?: Meeting | null; error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(periodId) || !isDate(day)) return { error: RELOAD };
  const supabase = await createClient();
  try {
    return { meeting: await meetingOn(supabase, periodId, nextDate(day)) };
  } catch {
    return { error: "Couldn't read the school calendar. Try again." };
  }
}

/** A period's class on a day typed by hand (for its school time under the row). */
export async function meetingFor(courseId: string, periodId: string, day: string): Promise<{ meeting?: Meeting | null; error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(periodId) || !isDate(day)) return { error: RELOAD };
  const supabase = await createClient();
  try {
    return { meeting: await meetingOn(supabase, periodId, day) };
  } catch {
    return { error: "Couldn't read the school calendar. Try again." };
  }
}

// Assigning and editing periods (§5) ---------------------------------------------------

export type PeriodOverrides = { reference_sheet_ids?: string[]; calculator?: string; results_release?: string; show_answers?: boolean };
export type PeriodRowInput = {
  periodId: string;
  opensAt: string | null;
  dueAt: string | null;
  locksAt: string | null;
  afterLock: AfterLock;
  dueDay: string | null;
  rule: DueRule | null;
  /** This period's differences from the item (null: the item's settings). */
  settings: PeriodOverrides | null;
} & PeriodWho;

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

function checkOverrides(o: unknown): o is PeriodOverrides | null {
  if (o === null) return true;
  if (typeof o !== "object") return false;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (k === "reference_sheet_ids") {
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string" && isSheetId(x))) return false;
    } else if (k === "calculator") {
      if (!isCalculator(v)) return false;
    } else if (k === "results_release") {
      if (v !== "on_submit" && v !== "after_close" && v !== "manual") return false;
    } else if (k === "show_answers") {
      if (typeof v !== "boolean") return false;
    } else return false;
  }
  return true;
}

function checkRow(r: PeriodRowInput): boolean {
  return (
    !!r &&
    isUuid(r.periodId) &&
    (r.opensAt === null || isIso(r.opensAt)) &&
    (r.dueAt === null || isIso(r.dueAt)) &&
    (r.locksAt === null || isIso(r.locksAt)) &&
    (r.afterLock === "closed" || r.afterLock === "practice") &&
    (r.dueDay === null || isDate(r.dueDay)) &&
    (r.rule === null || r.rule === "end_of_class" || r.rule === "start_of_class" || r.rule === "exact") &&
    checkOverrides(r.settings)
  );
}

/**
 * "Assign to N periods": one assign_assessment per period. If one fails the
 * others are still assigned; says which didn't and why.
 */
export async function assignAssessment(courseId: string, testId: string, rows: PeriodRowInput[]): Promise<AssessmentResult & { assigned?: number; assignedIds?: string[] }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || !Array.isArray(rows) || rows.length === 0 || rows.length > 50 || !rows.every((r) => checkRow(r) && checkPeriodWho(r))) return invalid;
  const supabase = await createClient();
  const { data: periods } = await supabase.from("classes").select("id, name, section").in("id", rows.map((r) => r.periodId));
  const labelFor = new Map((periods ?? []).map((p) => [p.id as string, (p.section as string | null) ?? (p.name as string)]));
  const failed: string[] = [];
  const notes: string[] = [];
  const assignedIds: string[] = [];
  for (const r of rows) {
    const { id, error, datesError } = await assignTo(supabase, "test", testId, r.periodId, checkPeriodWho(r)!, () =>
      supabase.rpc("assign_assessment", {
        p_assessment_id: testId,
        p_class_id: r.periodId,
        p_opens_at: r.opensAt,
        p_due_at: r.dueAt,
        p_grade_locks_at: r.locksAt,
        p_after_lock: r.afterLock,
        p_due_day: r.rule === "end_of_class" || r.rule === "start_of_class" ? r.dueDay : null,
        p_due_rule: r.rule,
        p_settings: r.settings,
      }),
    );
    if (error) failed.push(`${labelFor.get(r.periodId) ?? "A period"}: ${saveError(error).error}`);
    if (id) assignedIds.push(id);
    if (datesError) notes.push(`${labelFor.get(r.periodId) ?? "A period"}: ${datesError}`);
  }
  refresh(courseId);
  const done = rows.length - failed.length;
  if (failed.length) {
    return { error: `${done > 0 ? `Assigned to ${done} of ${rows.length} periods. ` : ""}${failed.join(" ")}`, retry: false, assigned: done, assignedIds };
  }
  if (notes.length) return { error: notes.join(" "), retry: false, assigned: done, assignedIds };
  return { ok: true, assigned: done, assignedIds, message: done === 1 ? "Assigned to 1 period" : `Assigned to ${done} periods` };
}

/** One assigned period's row, edited in place. */
export async function saveAssessmentPeriod(courseId: string, assignmentId: string, typed: Omit<PeriodRowInput, "periodId">, was: Omit<PeriodRowInput, "periodId">): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !typed || !checkRow({ ...typed, periodId: assignmentId }) || typed.opensAt === null || !was || !checkRow({ ...was, periodId: assignmentId })) return invalid;
  const supabase = await createClient();
  const { data: now, error: unread } = await supabase
    .from("assessment_assignments")
    .select("opens_at, due_at, grade_locks_at, after_lock, due_day, due_rule, reference_sheet_ids, calculator, results_release, show_answers")
    .eq("id", assignmentId)
    .maybeSingle();
  if (unread || !now) return unread ? saveError(unread) : invalid;
  const row = keepNewer(
    was,
    typed,
    {
      opensAt: now.opens_at as string,
      dueAt: now.due_at as string | null,
      locksAt: now.grade_locks_at as string | null,
      afterLock: now.after_lock as AfterLock,
      dueDay: now.due_day as string | null,
      rule: now.due_rule as DueRule | null,
      settings: typed.settings,
    },
    [["dueAt", "dueDay", "rule"]],
  );
  const settings = keepNewer(was.settings ?? {}, typed.settings ?? {}, {
    reference_sheet_ids: now.reference_sheet_ids as string[],
    calculator: now.calculator as string,
    results_release: now.results_release as string,
    show_answers: now.show_answers as boolean,
  });
  if (!row || !settings) {
    refresh(courseId);
    return { error: DATES_CHANGED, retry: false };
  }
  const { error } = await supabase.rpc("save_assessment_period", {
    p_assignment_id: assignmentId,
    p_opens_at: row.opensAt,
    p_due_at: row.dueAt,
    p_grade_locks_at: row.locksAt,
    p_after_lock: row.afterLock,
    p_due_day: row.rule === "end_of_class" || row.rule === "start_of_class" ? row.dueDay : null,
    p_due_rule: row.rule,
    p_settings: settings,
  });
  if (error) return saveError(error);
  refresh(courseId);
  return { ok: true };
}

// After assigning (§6) -------------------------------------------------------------------

/** More › Duplicate and "Duplicate to edit": a new draft with the same settings and questions, then its page. */
export async function duplicateAssessment(courseId: string, testId: string): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId)) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicate_assessment", { p_assessment_id: testId });
  if (error || typeof data !== "string") return error ? saveError(error) : { error: TRY_AGAIN };
  refresh(courseId);
  redirect(`${testPath(courseId, data)}?new=1`);
}

/**
 * "Shift all dates…": every period that hasn't closed moves `count` class
 * meetings later when its dates follow the school calendar, else `count`
 * days later. Opens moves only if it hasn't passed; Due and the grade lock
 * move when set. Each period is saved on its own (the same checks as
 * editing it); the message says which couldn't move.
 */
export async function shiftAssessmentDates(courseId: string, testId: string, count: number, timeZone: string): Promise<AssessmentResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(testId) || !Number.isInteger(count) || count < 1 || count > 10) return invalid;
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("assessment_assignments")
    .select("id, class_id, opens_at, closes_at, due_at, grade_locks_at, after_lock, due_day, due_rule, reference_sheet_ids, calculator, results_release, show_answers, archived_at, classes(section, school_period_id)")
    .eq("assessment_id", testId)
    .is("archived_at", null);
  if (error) return saveError(error);
  const now = Date.now();
  const zone = zoneOr(timeZone);
  const failed: string[] = [];
  let moved = 0;
  for (const r of rows ?? []) {
    if (r.closes_at && Date.parse(r.closes_at as string) <= now) continue;
    const cls = r.classes as unknown as { section: string | null; school_period_id: string | null } | null;
    const label = cls?.section ?? "A period";
    const opened = Date.parse(r.opens_at as string) <= now;
    const rule = r.due_rule as DueRule | null;
    let opensAt = r.opens_at as string;
    let dueAt = r.due_at as string | null;
    let locksAt = r.grade_locks_at as string | null;
    let dueDay = r.due_day as string | null;
    try {
      if (rule && rule !== "exact" && dueDay && dueAt && cls?.school_period_id) {
        let meeting: Meeting | null = null;
        for (let i = 0; i < count; i += 1) {
          meeting = await meetingOn(supabase, r.class_id as string, nextDate(meeting?.meetsOn ?? dueDay));
          if (!meeting) break;
        }
        if (!meeting) {
          failed.push(`${label} (no more classes this year)`);
          continue;
        }
        const to = rule === "end_of_class" ? meeting.endsAt : meeting.startsAt;
        const gap = Date.parse(to) - Date.parse(dueAt);
        if (locksAt) locksAt = new Date(Date.parse(locksAt) + gap).toISOString();
        if (!opened && rule === "end_of_class") opensAt = meeting.startsAt;
        dueAt = to;
        dueDay = meeting.meetsOn;
      } else {
        const later = (iso: string | null) => (iso ? daysLater(iso, count, zone) : null);
        if (!opened) opensAt = later(opensAt) as string;
        dueAt = later(dueAt);
        locksAt = later(locksAt);
      }
    } catch {
      failed.push(label);
      continue;
    }
    const { error: saveError } = await supabase.rpc("save_assessment_period", {
      p_assignment_id: r.id,
      p_opens_at: opensAt,
      p_due_at: dueAt,
      p_grade_locks_at: locksAt,
      p_after_lock: r.after_lock,
      p_due_day: rule === "end_of_class" || rule === "start_of_class" ? dueDay : null,
      p_due_rule: rule,
      p_settings: {
        reference_sheet_ids: r.reference_sheet_ids,
        calculator: r.calculator,
        results_release: r.results_release,
        show_answers: r.show_answers,
      },
    });
    if (saveError) failed.push(label);
    else moved += 1;
  }
  refresh(courseId);
  if (failed.length > 0) return { error: `Moved ${moved}. Couldn't move ${failed.join(", ")}.`, retry: false };
  return { ok: true, message: moved === 0 ? "Nothing to move: every period has closed." : `Moved ${moved} ${moved === 1 ? "period" : "periods"}.` };
}
