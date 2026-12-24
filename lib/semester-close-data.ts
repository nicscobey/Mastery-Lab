import { cache } from "react";
import { io } from "next/cache";
import { toClosing, toState, type AdminClosing, type SemesterState } from "@/lib/semester-close";
import { toTerm, type Term } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

/** A class's semesters, saved grades and requests; null without semesters. Its teacher only. */
export const getSemesterState = cache(async (courseId: string): Promise<SemesterState | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("semester_state", { p_course_id: courseId });
  if (error) throw new Error("Could not load this class's semesters.");
  return toState(data);
});

/** Units whose work all counts in a closed semester: unit id to semester. The class's students and teacher. */
export async function getClosedUnits(courseId: string): Promise<Record<string, Term>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("closed_units", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load this class's units.");
  return Object.fromEntries(Object.entries(data as Record<string, unknown>).map(([id, t]) => [id, toTerm(t) ?? 1]));
}

/** The student can't hand this in any more: its semester is closed, and their school takes no late work after that. */
export async function isLateClosed(itemId: string): Promise<boolean> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("late_work_closed", { p_item_id: itemId });
  if (error) throw new Error("Could not load this work.");
  return data === true;
}

/** The Admin page: which classes are ready, as counts, and grades teachers ask to update. The database refuses anyone else. */
export async function getAdminClosing(schoolYear: string | null = null): Promise<AdminClosing> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_closing", { p_school_year: schoolYear });
  if (error || !data) throw new Error("Could not load which classes are ready to close.");
  return toClosing(data);
}
