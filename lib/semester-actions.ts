"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { datesProblem, fromRules, quartersProblem, toOwnRules, toPlace, type OwnRules, type Place, type TermDates } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

// Semesters: an admin's dates for the school or one class, and a teacher's
// "Counts in" for an item. The database checks who's asking.

type Result = { error?: string; retry?: boolean };

/** "Use these dates". courseId null: every class without its own. */
export async function saveTermDates(courseId: string | null, dates: TermDates, schoolYear: string | null = null): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const problem = datesProblem(dates);
  if (problem) return { error: problem, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_term_dates", {
    p_course_id: courseId, p_starts_on: dates.startsOn, p_s1_ends_on: dates.s1EndsOn, p_s2_starts_on: dates.s2StartsOn, p_ends_on: dates.endsOn, p_school_year: schoolYear,
  });
  if (error) return saveError(error);
  revalidatePath("/admin", "layout");
  revalidatePath("/classes", "layout");
  return {};
}

/** Back to one grade for the year, or for one class, to the school's dates. */
export async function clearTermDates(courseId: string | null, schoolYear: string | null = null): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("clear_term_dates", { p_course_id: courseId, p_school_year: schoolYear });
  if (error) return saveError(error);
  revalidatePath("/admin", "layout");
  revalidatePath("/classes", "layout");
  return {};
}

/** Where each semester splits, on dates already in use. */
export async function saveQuarterDates(courseId: string | null, dates: TermDates, q1EndsOn: string, q3EndsOn: string, schoolYear: string | null = null): Promise<Result> {
  const problem = quartersProblem(dates, q1EndsOn, q3EndsOn);
  if (problem) return { error: problem, retry: false };
  return admin("save_quarter_dates", { p_q1_ends_on: q1EndsOn, p_q3_ends_on: q3EndsOn, p_school_year: schoolYear }, courseId);
}

/** An admin's choices for how semesters work: saved, not applied yet. */
export async function saveSemesterRules(courseId: string | null, rules: OwnRules): Promise<Result> {
  return admin("save_semester_rules", { p_settings: fromRules(toOwnRules(fromRules(rules))) }, courseId, false);
}
export async function applySemesterRules(courseId: string | null): Promise<Result> {
  return admin("apply_semester_rules", {}, courseId);
}
export async function undoSemesterRules(courseId: string | null): Promise<Result> {
  return admin("undo_semester_rules", {}, courseId, false);
}

async function admin(name: string, args: Record<string, unknown>, courseId: string | null, classes = true): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, { p_course_id: courseId, ...args });
  if (error) return saveError(error);
  revalidatePath("/admin", "layout");
  if (classes) revalidatePath("/classes", "layout");
  return {};
}

/** Null: by its date. */
export async function saveItemTerm(courseId: string, activityId: string, term: Place | null): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (term !== null && (term === 20 || toPlace(term) !== term))) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_term", { p_activity_id: activityId, p_term: term });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}
