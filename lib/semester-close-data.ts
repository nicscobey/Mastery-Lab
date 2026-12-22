import { cache } from "react";
import { io } from "next/cache";
import { toClosing, toState, type AdminClosing, type SemesterState } from "@/lib/semester-close";
import { createClient } from "@/lib/supabase/server";

/** A class's semesters, saved grades and requests; null without semesters. Its teacher only. */
export const getSemesterState = cache(async (courseId: string): Promise<SemesterState | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("semester_state", { p_course_id: courseId });
  if (error) throw new Error("Could not load this class's semesters.");
  return toState(data);
});

/** The Admin page: which classes are ready, as counts, and grades teachers ask to update. The database refuses anyone else. */
export async function getAdminClosing(): Promise<AdminClosing> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_closing");
  if (error || !data) throw new Error("Could not load which classes are ready to close.");
  return toClosing(data);
}
