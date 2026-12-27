import { cache } from "react";
import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type OwnCourse = {
  id: string;
  name: string;
  subject: string;
  school_year: string;
  archived_at: string | null;
  closed_at: string | null;
  current_unit_id: string | null;
  grade_view: unknown;
  grades_by_period: boolean | null;
};

/**
 * A teacher's classes (`courses` rows), as far as the signed-in person may see
 * them. Read once per page: the menu, the class's frame, whether it's closed
 * and Grades each need a few of these columns.
 */
export const getOwnCourses = cache(async (teacherId: string): Promise<{ data: OwnCourse[]; error: null } | { data: null; error: unknown }> => {
  await io();
  const { data, error } = await (await createClient())
    .from("courses")
    .select("id, name, subject, school_year, archived_at, closed_at, current_unit_id, grade_view, grades_by_period")
    .eq("teacher_id", teacherId);
  return error ? { data: null, error } : { data: data as OwnCourse[], error: null };
});
