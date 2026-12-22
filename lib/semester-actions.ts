"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher, requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { datesProblem, type TermDates } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

// Semesters: an admin's dates for the school or one class, and a teacher's
// "Counts in" for an item. The database checks who's asking.

type Result = { error?: string; retry?: boolean };

/** "Use these dates". courseId null: every class without its own. */
export async function saveTermDates(courseId: string | null, dates: TermDates): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const problem = datesProblem(dates);
  if (problem) return { error: problem, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_term_dates", {
    p_course_id: courseId, p_starts_on: dates.startsOn, p_s1_ends_on: dates.s1EndsOn, p_s2_starts_on: dates.s2StartsOn, p_ends_on: dates.endsOn,
  });
  if (error) return saveError(error);
  revalidatePath("/admin");
  revalidatePath("/classes", "layout");
  return {};
}

/** Back to one grade for the year, or for one class, to the school's dates. */
export async function clearTermDates(courseId: string | null): Promise<Result> {
  await requireUser();
  if (courseId !== null && !isUuid(courseId)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("clear_term_dates", { p_course_id: courseId });
  if (error) return saveError(error);
  revalidatePath("/admin");
  revalidatePath("/classes", "layout");
  return {};
}

/** Null: by its date. */
export async function saveItemTerm(courseId: string, activityId: string, term: 1 | 2 | null): Promise<Result> {
  await requireTeacher();
  if (!isUuid(courseId) || !isUuid(activityId) || (term !== null && term !== 1 && term !== 2)) return { error: RELOAD, retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_item_term", { p_activity_id: activityId, p_term: term });
  if (error) return saveError(error);
  revalidatePath(`/classes/${courseId}`, "layout");
  return {};
}
