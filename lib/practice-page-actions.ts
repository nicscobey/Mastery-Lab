"use server";

import { revalidatePath } from "next/cache";
import { redirect, RedirectType } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { isCalculator, type AfterLock, type DueRule } from "@/lib/assessment-page";
import { isUuid } from "@/lib/classes";
import { LOCK_AFTER_DUE, LOCK_AFTER_OPEN } from "@/lib/db-errors";
import { classLabel, practicePath } from "@/lib/paths";
import type { PracticeFill } from "@/lib/practice-page";
import { isSheetId } from "@/lib/reference-sheets/registry";
import { RICH_TEXT_MAX_LENGTH, richTextToPlain, sanitizeRichText } from "@/lib/rich-text";
import { todayIn } from "@/lib/school-calendar";
import { isDate, meetingOn, nextDate, shortDate, zonesOf, type Meeting } from "@/lib/school-meetings";
import { createClient } from "@/lib/supabase/server";

// The practice page (docs/one-page-builder-design.md §12): its settings and
// skills (saved as the teacher edits, so these don't refresh the page), quick
// fill from the school calendar, assigning, and a period's grade lock. Every
// write is an RPC that checks the practice is the teacher's (migration
// 20261227120000 and earlier).

/** `retry: false`: the value didn't pass a check, so saving it again won't help. */
export type PracticeResult = { error?: string; retry?: boolean; ok?: boolean; message?: string };

const invalid: PracticeResult = { error: "Invalid request.", retry: false };

/** "mastery_lab: the calculator is off, basic or scientific" → a sentence; anything unexpected gets a generic one. */
function plain(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that.", retry: false };
  if (error.message.includes("assignments_lock_after_due")) return { error: LOCK_AFTER_DUE, retry: false };
  if (error.message.includes("assignments_lock_after_open")) return { error: LOCK_AFTER_OPEN, retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "P0001", "55000"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection.", retry: true };
}

/** Everything under the class, Home, and the students' pages. */
function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/**
 * "New practice here": a draft named "Untitled practice" with the class's
 * defaults (calculator and reference sheets, migration 20261227120000), then
 * its page with the name ready to type. Replaces the New page (§2, §3).
 */
export async function addPractice(courseId: string, unitId: string | null): Promise<PracticeResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_review", { p_course_id: courseId, p_unit_id: unitId, p_title: "Untitled practice", p_description: null });
  if (error || typeof data !== "string") return error ? plain(error) : { error: "Something went wrong." };
  refresh(courseId);
  // Replace: Back from the new draft shouldn't come here and make another.
  redirect(`${practicePath(courseId, data)}?new=1`, RedirectType.replace);
}

// Settings (§12.2) -------------------------------------------------------------------------

/** Any of the practice's settings (database keys), checked here first, then by the database. */
export async function savePracticeSettings(courseId: string, reviewId: string, settings: Record<string, unknown>): Promise<PracticeResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(reviewId) || !settings || typeof settings !== "object" || Object.keys(settings).length === 0) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "instructions_html") {
      if (typeof value !== "string") return invalid;
      const html = sanitizeRichText(value);
      if (html.length > RICH_TEXT_MAX_LENGTH) return { error: "Keep the instructions shorter.", retry: false };
      clean.instructions_html = richTextToPlain(html) || /<img /.test(html) ? html : "";
    } else if (key === "calculator") {
      if (!isCalculator(value)) return invalid;
      clean[key] = value;
    } else if (key === "reference_sheet_ids") {
      if (!Array.isArray(value) || !value.every((v) => typeof v === "string" && isSheetId(v))) return invalid;
      clean[key] = value;
    } else {
      return invalid;
    }
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_practice_settings", { p_review_id: reviewId, p_set: clean });
  if (error) return plain(error);
  // The name shows on the unit board and in the breadcrumb; sheets in the students' practice.
  if ("title" in clean || "reference_sheet_ids" in clean || "calculator" in clean) refresh(courseId);
  return { ok: true };
}

/** The gradebook category (null = Not graded). Periods already assigned keep how they're graded. */
export async function savePracticeCategory(courseId: string, reviewId: string, categoryId: string | null): Promise<PracticeResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(reviewId) || (categoryId !== null && !isUuid(categoryId))) return invalid;
  const supabase = await createClient();
  const { data: act } = await supabase.from("activities").select("id").eq("review_id", reviewId).maybeSingle();
  if (!act) return invalid;
  const { error } = await supabase.rpc("set_item_category", { p_activity_id: act.id, p_category_id: categoryId });
  if (error) return plain(error);
  return { ok: true };
}

// Skills (§12.1, §3.4) -----------------------------------------------------------------------

/**
 * The practice's skills, in order. Every period gets the same skills
 * (§17.2): a skill added here is added to each period that has it (students
 * start it at Not started), and a skill removed here is removed from each
 * period where nobody has practiced yet. A period where students have
 * practiced keeps it; the message says so.
 */
export async function savePracticeSkills(courseId: string, reviewId: string, objectiveIds: string[]): Promise<PracticeResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(reviewId) || !Array.isArray(objectiveIds) || objectiveIds.length > 100 || !objectiveIds.every(isUuid)) return invalid;
  if (new Set(objectiveIds).size !== objectiveIds.length) return { error: "Each skill can be added once.", retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_review_objectives", { p_review_id: reviewId, p_objective_ids: objectiveIds });
  if (error) return plain(error);

  const { data: periods, error: readError } = await supabase
    .from("assignments")
    .select("id, archived_at, classes(name, section), assignment_objectives(objective_id)")
    .eq("review_id", reviewId);
  if (readError) return { error: "Saved. Couldn't update the periods: reload to try again.", retry: false };
  const kept: string[] = [];
  const failed: string[] = [];
  for (const p of periods ?? []) {
    if (p.archived_at) continue;
    const cls = p.classes as unknown as { name: string; section: string | null } | null;
    const label = cls ? classLabel(cls.name, cls.section) : "A period";
    const has = new Set(((p.assignment_objectives ?? []) as { objective_id: string }[]).map((x) => x.objective_id));
    const add = objectiveIds.filter((id) => !has.has(id));
    const remove = [...has].filter((id) => !objectiveIds.includes(id));
    if (add.length > 0) {
      const r = await supabase.rpc("add_assignment_objectives", { p_assignment_id: p.id, p_objective_ids: add });
      if (r.error) failed.push(`${label}: ${plain(r.error).error}`);
    }
    for (const objectiveId of remove) {
      const r = await supabase.rpc("remove_assignment_objective", { p_assignment_id: p.id, p_objective_id: objectiveId });
      if (r.error) {
        kept.push(label);
        break;
      }
    }
  }
  refresh(courseId);
  const notes = [
    kept.length > 0 && `${kept.join(", ")} ${kept.length === 1 ? "keeps" : "keep"} the removed skill: students there have practiced it.`,
    failed.length > 0 && `Not added in ${failed.join(" ")}`,
  ].filter(Boolean);
  return notes.length ? { ok: true, message: `Saved. ${notes.join(" ")}` } : { ok: true };
}

// Quick fill (§5.1, §12.3) ---------------------------------------------------------------------

/** One period's worked-out times. No meeting: `note` says why (typed by hand instead). */
export type PracticeFillRow = {
  periodId: string;
  dueAt: string | null;
  dueDay: string | null;
  rule: DueRule | null;
  meeting: Meeting | null;
  note: string | null;
};

/**
 * Practice quick fill for the ticked periods, each from its own calendar and
 * bell times: due at the start of the next class after today, of the class
 * after that, or of the class on a day (or that period's next class after
 * it). Opens stays blank (as soon as you assign).
 */
export async function practiceQuickFill(
  courseId: string,
  periodIds: string[],
  fill: PracticeFill,
  day: string | null = null,
): Promise<{ rows?: PracticeFillRow[]; error?: string }> {
  await requireTeacher();
  if (!isUuid(courseId) || !Array.isArray(periodIds) || periodIds.length === 0 || periodIds.length > 50 || !periodIds.every(isUuid)) {
    return { error: "Invalid request." };
  }
  if (fill !== "next_class" && fill !== "in_2_classes" && fill !== "on_day") return { error: "Invalid request." };
  if (fill === "on_day" && !isDate(day)) return { error: "Pick a day." };
  const supabase = await createClient();
  try {
    const zones = await zonesOf(supabase, periodIds);
    const now = Date.now();
    const rows: PracticeFillRow[] = [];
    for (const periodId of periodIds) {
      const zone = zones.get(periodId) ?? null;
      const empty = { periodId, dueAt: null, dueDay: null, rule: null, meeting: null };
      if (!zone) {
        rows.push({ ...empty, note: "Not linked to a school period: type its times." });
        continue;
      }
      const today = todayIn(zone, new Date(now));
      let m: Meeting | null;
      let note: string | null = null;
      if (fill === "on_day") {
        m = await meetingOn(supabase, periodId, day!);
        if (m && m.meetsOn !== day) note = `Doesn't meet ${shortDate(day!)}: its next class is ${shortDate(m.meetsOn)}.`;
      } else {
        m = await meetingOn(supabase, periodId, nextDate(today));
        if (m && fill === "in_2_classes") m = await meetingOn(supabase, periodId, nextDate(m.meetsOn));
      }
      if (!m) {
        rows.push({ ...empty, note: "Doesn't meet again this school year: type its times." });
        continue;
      }
      rows.push({ periodId, dueAt: m.startsAt, dueDay: m.meetsOn, rule: "start_of_class", meeting: m, note });
    }
    return { rows };
  } catch {
    return { error: "Couldn't read the school calendar. Try again." };
  }
}

// Assigning (§5, §12.3) ----------------------------------------------------------------------

export type PracticeRowInput = {
  periodId: string;
  opensAt: string | null;
  dueAt: string | null;
  locksAt: string | null;
  afterLock: AfterLock;
  dueDay: string | null;
  rule: DueRule | null;
};

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v)) && /T.*(Z|[+-]\d\d:\d\d)$/.test(v);

function checkRow(r: PracticeRowInput): boolean {
  return (
    !!r &&
    isUuid(r.periodId) &&
    (r.opensAt === null || isIso(r.opensAt)) &&
    (r.dueAt === null || isIso(r.dueAt)) &&
    (r.locksAt === null || isIso(r.locksAt)) &&
    (r.afterLock === "closed" || r.afterLock === "practice") &&
    (r.dueDay === null || isDate(r.dueDay)) &&
    (r.rule === null || r.rule === "start_of_class" || r.rule === "exact")
  );
}

/**
 * "Assign to N periods". A draft is published first (there's no separate
 * Publish step any more; the database checks every skill is ready). Then one
 * create_assignment per period, with the practice's reference sheets, the
 * quick-fill rule (so calendar changes can move it), and the grade lock. If
 * one period fails the others are still assigned; says which didn't and why.
 */
export async function assignPractice(
  courseId: string,
  reviewId: string,
  graded: boolean,
  rows: PracticeRowInput[],
): Promise<PracticeResult & { assigned?: number }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(reviewId) || typeof graded !== "boolean" || !Array.isArray(rows) || rows.length === 0 || rows.length > 50 || !rows.every(checkRow)) {
    return invalid;
  }
  if (graded && rows.some((r) => !r.dueAt)) return { error: "Graded practice needs a due time.", retry: false };
  const supabase = await createClient();
  const { data: review, error: reviewError } = await supabase.from("reviews").select("status, reference_sheet_ids").eq("id", reviewId).maybeSingle();
  if (reviewError || !review) return invalid;
  if (review.status === "draft") {
    const { error } = await supabase.rpc("publish_review", { p_review_id: reviewId });
    if (error) return plain(error);
  }
  const sheets = (review.reference_sheet_ids as string[] | null) ?? [];
  const { data: periods } = await supabase.from("classes").select("id, name, section").in("id", rows.map((r) => r.periodId));
  const labelFor = new Map((periods ?? []).map((p) => [p.id as string, classLabel(p.name as string, p.section as string | null)]));
  const failed: string[] = [];
  const notes: string[] = [];
  for (const r of rows) {
    const label = labelFor.get(r.periodId) ?? "A period";
    const { data: id, error } = await supabase.rpc("create_assignment", {
      p_review_id: reviewId,
      p_class_id: r.periodId,
      p_mode: graded ? "graded" : "formative",
      p_opens_at: r.opensAt ?? new Date().toISOString(),
      p_due_at: r.dueAt,
      p_questions_per_attempt: 10,
    });
    if (error || typeof id !== "string") {
      failed.push(`${label}: ${error ? plain(error).error : "Something went wrong."}`);
      continue;
    }
    // Follow-up calls (create_assignment is unchanged). If one fails the
    // period is still assigned; its row on this page shows what's set.
    if (sheets.length > 0) {
      const x = await supabase.rpc("set_assignment_reference_sheets", { p_assignment_id: id, p_sheet_ids: sheets });
      if (x.error) notes.push(`${label}: its reference sheets weren't saved.`);
    }
    if (r.rule === "start_of_class" && r.dueDay && r.dueAt) {
      const x = await supabase.rpc("set_item_due_day", { p_kind: "practice", p_item_id: id, p_due_day: r.dueDay, p_rule: "start_of_class" });
      if (x.error) notes.push(`${label}: its due time won't follow calendar changes.`);
    }
    if (r.locksAt || r.afterLock !== "practice") {
      const x = await supabase.rpc("save_practice_lock", { p_assignment_id: id, p_locks_at: r.locksAt, p_after_lock: r.afterLock });
      if (x.error) notes.push(`${label}: the grade lock wasn't saved (${plain(x.error).error})`);
    }
  }
  refresh(courseId);
  const done = rows.length - failed.length;
  if (failed.length || notes.length) {
    const lead = failed.length ? `${done > 0 ? `Assigned to ${done} of ${rows.length} periods. ` : ""}${failed.join(" ")}` : `Assigned to ${done} ${done === 1 ? "period" : "periods"}.`;
    return { error: [lead, ...notes].join(" "), retry: false, assigned: done };
  }
  return { ok: true, assigned: done, message: done === 1 ? "Assigned to 1 period" : `Assigned to ${done} periods` };
}

/** An assigned period's Grade locks (null: never) and what happens after it. */
export async function savePracticeLock(courseId: string, assignmentId: string, locksAt: string | null, afterLock: AfterLock): Promise<PracticeResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || (locksAt !== null && !isIso(locksAt)) || (afterLock !== "closed" && afterLock !== "practice")) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_practice_lock", { p_assignment_id: assignmentId, p_locks_at: locksAt, p_after_lock: afterLock });
  if (error) return plain(error);
  refresh(courseId);
  return { ok: true };
}
