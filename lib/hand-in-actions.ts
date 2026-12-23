"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { plainError, type HandInResult } from "@/lib/hand-in/errors";
import { cleanRubric, type RubricRow } from "@/lib/hand-in/settings";
import { classUnitsPath, handInPath } from "@/lib/paths";
import { INSTRUCTIONS_MAX_LENGTH, instructionsHasContent } from "@/lib/instructions";
import { sanitizeRich } from "@/lib/rich-text-levels";
import { createClient } from "@/lib/supabase/server";

// Hand-ins, the teacher's side (docs/hand-in-grader-calendar-design.md,
// Part 1): making one, its settings (saved as the teacher edits), its
// periods and dates, and the class's sharpness check. Every write is an RPC
// that checks the hand-in is the teacher's (migration 20270114120000).

const invalid: HandInResult = { error: "Something on this page is out of date. Reload the page and try again.", retry: false };

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/classes", "layout");
  revalidatePath("/");
}

/** "+ Add → Hand-in": a new one at the end of the unit, then its page with the name ready to type. */
export async function addHandIn(courseId: string, unitId: string | null): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (unitId !== null && !isUuid(unitId))) return invalid;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("new_hand_in", {
    p_course_id: courseId,
    p_unit_id: unitId,
    p_position: null,
    p_title: "New hand-in",
  });
  if (error || typeof data !== "string") return error ? plainError(error) : { error: "Couldn't make it. Try again." };
  refresh(courseId);
  redirect(`${handInPath(courseId, data)}?new=1`);
}

export type HandInSettings = {
  title?: string;
  instructions?: string;
  /** The one editor (Full level); saving it clears the old plain text. */
  instructions_html?: string;
  points?: number;
  rubric?: RubricRow[];
  photo_sharpness?: "class" | "normal" | "relaxed" | "off";
};

/** Any of the hand-in's settings, checked here first, then by the database. Returns the points as saved (a rubric sets them). */
export async function saveHandIn(courseId: string, handInId: string, settings: HandInSettings): Promise<HandInResult & { points?: number }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(handInId) || !settings || typeof settings !== "object" || Object.keys(settings).length === 0) return invalid;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(settings)) {
    if (key === "title") {
      const title = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
      if (!title) return { error: "Give it a name.", retry: false };
      if (title.length > 200) return { error: "Keep the name to 200 characters or fewer.", retry: false };
      clean.title = title;
    } else if (key === "instructions") {
      if (typeof value !== "string") return invalid;
      if (value.length > 10000) return { error: "Keep the instructions to 10,000 characters or fewer.", retry: false };
      clean.instructions = value;
    } else if (key === "instructions_html") {
      if (typeof value !== "string") return invalid;
      const html = sanitizeRich(value, "full");
      if (html.length > INSTRUCTIONS_MAX_LENGTH) return { error: "These instructions are too long to save. Shorten them, or put the long part in a resource.", retry: false };
      clean.instructions_html = instructionsHasContent(html) ? html : "";
    } else if (key === "points") {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1000 || Math.round(value * 100) !== value * 100) {
        return { error: "Use a number of points from 0.01 to 1000.", retry: false };
      }
      clean.points = value;
    } else if (key === "rubric") {
      const rows = cleanRubric(value);
      if (typeof rows === "string") return { error: rows, retry: false };
      clean.rubric = rows;
    } else if (key === "photo_sharpness") {
      if (value !== "class" && value !== "normal" && value !== "relaxed" && value !== "off") return invalid;
      clean.photo_sharpness = value;
    } else {
      return invalid;
    }
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_hand_in", { p_hand_in_id: handInId, p_settings: clean });
  if (error) return plainError(error);
  if ("title" in clean || "points" in clean || "rubric" in clean) revalidatePath(`/classes/${courseId}/units`);
  const points = data && typeof data === "object" && "points" in data ? Number((data as { points: unknown }).points) : undefined;
  return { ok: true, points };
}

/** Class settings: the sharpness check for photos of work (each hand-in can override it). */
export async function savePhotoSharpness(courseId: string, value: string): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (value !== "normal" && value !== "relaxed" && value !== "off")) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_photo_sharpness", { p_course_id: courseId, p_value: value });
  if (error) return plainError(error);
  refresh(courseId);
  return { ok: true };
}

type FormState = { error?: string } | undefined;

export async function setHandInArchived(courseId: string, handInId: string, archived: boolean): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(handInId) || typeof archived !== "boolean") return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_hand_in_archived", { p_hand_in_id: handInId, p_archived: archived });
  if (error) return { error: plainError(error).error };
  refresh(courseId);
  return undefined;
}

/** Removes a hand-in nobody has added pages to, then goes back to the Units tab. */
export async function removeHandIn(courseId: string, handInId: string): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(handInId)) return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_hand_in", { p_hand_in_id: handInId });
  if (error) return { error: plainError(error).error };
  refresh(courseId);
  redirect(classUnitsPath(courseId));
}

// ---------------------------------------------------------------------------
// Periods & dates

const isIso = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));

export type HandInDates = { opensAt: string; dueAt: string | null; closesAt: string | null };

/** The same order checks as the database, in plain words (null: fine). */
function datesProblem(d: HandInDates): string | null {
  if (d.dueAt !== null && Date.parse(d.dueAt) <= Date.parse(d.opensAt)) return "The due time has to be after it opens.";
  if (d.closesAt !== null && Date.parse(d.closesAt) <= Date.parse(d.opensAt)) return "The last time to hand in has to be after it opens.";
  if (d.closesAt !== null && d.dueAt !== null && Date.parse(d.closesAt) < Date.parse(d.dueAt)) {
    return "The last time to hand in can't be before it's due.";
  }
  return null;
}

const datesOk = (d: HandInDates | null | undefined): d is HandInDates =>
  !!d && isIso(d.opensAt) && (d.dueAt === null || isIso(d.dueAt)) && (d.closesAt === null || isIso(d.closesAt));

/** "Assign to N periods": one row per period; the ones that fail are named. */
export async function assignHandIn(
  courseId: string,
  handInId: string,
  rows: (HandInDates & { periodId: string })[],
): Promise<HandInResult & { assigned?: number; assignedIds?: string[] }> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(handInId) || !Array.isArray(rows) || rows.length === 0 || rows.length > 50) return invalid;
  for (const r of rows) {
    if (!isUuid(r?.periodId) || !datesOk(r)) return invalid;
    const problem = datesProblem(r);
    if (problem) return { error: problem, retry: false };
  }
  const supabase = await createClient();
  const failed: string[] = [];
  const assignedIds: string[] = [];
  for (const r of rows) {
    const { data: id, error } = await supabase.rpc("assign_hand_in", {
      p_hand_in_id: handInId,
      p_class_id: r.periodId,
      p_opens_at: r.opensAt,
      p_due_at: r.dueAt,
      p_closes_at: r.closesAt,
    });
    if (error) failed.push(plainError(error).error);
    else if (typeof id === "string") assignedIds.push(id);
  }
  const assigned = assignedIds.length;
  refresh(courseId);
  if (failed.length > 0) {
    return { error: assigned > 0 ? `Assigned to ${assigned}; the rest didn't work: ${failed[0]}` : failed[0], retry: false, assigned, assignedIds };
  }
  return { ok: true, assigned, assignedIds, message: `Assigned to ${assigned} ${assigned === 1 ? "period" : "periods"}` };
}

/** One period's dates, saved as the teacher edits. */
export async function saveHandInPeriod(courseId: string, assignmentId: string, row: HandInDates): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !datesOk(row)) return invalid;
  const problem = datesProblem(row);
  if (problem) return { error: problem, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_hand_in_assignment", {
    p_assignment_id: assignmentId,
    p_opens_at: row.opensAt,
    p_due_at: row.dueAt,
    p_closes_at: row.closesAt,
  });
  if (error) return plainError(error);
  revalidatePath("/");
  return { ok: true };
}

export async function setHandInPeriodArchived(courseId: string, assignmentId: string, archived: boolean): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || typeof archived !== "boolean") return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_hand_in_assignment_archived", { p_assignment_id: assignmentId, p_archived: archived });
  if (error) return { error: plainError(error).error };
  refresh(courseId);
  return undefined;
}

/** One student's later due time (null puts the period's back). */
export async function setHandInStudentDue(courseId: string, assignmentId: string, studentId: string, dueAt: string | null): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId) || !isUuid(studentId) || (dueAt !== null && !isIso(dueAt))) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_hand_in_student_due", { p_assignment_id: assignmentId, p_student_id: studentId, p_due_at: dueAt });
  if (error) return plainError(error);
  refresh(courseId);
  return { ok: true, message: dueAt ? "Due time saved" : "Back to the period's due time" };
}

/** Needs attention: "Mark as helped" for a missing or late hand-in. */
export async function dismissHandInAttention(studentId: string, assignmentId: string): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(studentId) || !isUuid(assignmentId)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_hand_in_attention", { p_student_id: studentId, p_hand_in_assignment_id: assignmentId });
  if (error) return plainError(error);
  revalidatePath("/");
  return { ok: true };
}

/** "When do students see scores?" for a hand-in ("class": the class's setting for tests). */
export async function saveHandInResultsRelease(courseId: string, handInId: string, value: string): Promise<HandInResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(handInId) || !["class", "on_grade", "after_close", "manual"].includes(value)) return invalid;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_hand_in_results_release", {
    p_hand_in_id: handInId,
    p_release: value === "class" ? null : value,
  });
  if (error) return plainError(error);
  refresh(courseId);
  return { ok: true };
}

/** "Show scores now" for one period: graded work's scores, notes and comments. */
export async function releaseHandInResults(courseId: string, assignmentId: string): Promise<FormState> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(assignmentId)) return { error: invalid.error };
  const supabase = await createClient();
  const { error } = await supabase.rpc("release_hand_in_results", { p_assignment_id: assignmentId });
  if (error) return { error: plainError(error).error };
  refresh(courseId);
  return undefined;
}
