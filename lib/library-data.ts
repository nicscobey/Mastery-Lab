import "server-only";
import { io } from "next/cache";
import { getSharedClasses } from "@/lib/class-staff-data";
import { getLibraryItem } from "@/lib/library/items";
import type { LibraryClass } from "@/lib/library/place";
import { getOwnCourses } from "@/lib/own-courses";
import { formatSchoolYear, schoolYearFor } from "@/lib/school-year";
import { createClient } from "@/lib/supabase/server";

/**
 * The classes the signed-in teacher can add library things to, with their
 * units and what's already there: their own and the ones they co-teach, open,
 * this school year's or next's. A class they only help in isn't one: helpers
 * don't add work. Read as the teacher, so row security has the last word.
 */
export async function getLibraryClasses(userId: string): Promise<LibraryClass[]> {
  await io();
  const supabase = await createClient();
  const [own, shared, handed] = await Promise.all([
    getOwnCourses(userId),
    getSharedClasses(),
    supabase.from("class_staff").select("course_id").eq("role", "main").is("ended_at", null),
  ]);
  if (own.data === null || handed.error) throw new Error("Could not load your classes.");
  const now = schoolYearFor(new Date());
  const passedOn = new Set(handed.data.map((h) => h.course_id as string));
  const classes = [
    // A class handed over to another teacher comes back with the shared ones, if at all.
    ...own.data.filter((c) => !c.archived_at && !c.closed_at && !passedOn.has(c.id)).map((c) => ({ id: c.id, name: c.name, subject: c.subject, year: c.school_year })),
    ...shared.filter((c) => !c.archived && !c.closedAt && c.role !== "helper").map((c) => ({ id: c.id, name: c.name, subject: c.subject, year: c.schoolYear })),
  ].filter((c) => c.year >= now);
  if (classes.length === 0) return [];

  const ids = classes.map((c) => c.id);
  const [courses, units, labs] = await Promise.all([
    supabase.from("courses").select("id, current_unit_id").in("id", ids),
    supabase.from("units").select("id, course_id, title").in("course_id", ids).order("position"),
    supabase.from("activities").select("id, course_id, unit_id, lab_id").in("course_id", ids).eq("kind", "lab").is("archived_at", null).order("position"),
  ]);
  if (courses.error || units.error || labs.error) throw new Error("Could not load your classes.");
  const current = new Map(courses.data.map((c) => [c.id as string, c.current_unit_id as string | null]));
  return classes
    .sort((a, b) => a.year.localeCompare(b.year) || a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      // The same class comes back every year, so another year's says which.
      name: c.year === now ? c.name : `${c.name}, ${formatSchoolYear(c.year)}`,
      subject: c.subject,
      units: units.data.filter((u) => u.course_id === c.id).map((u) => ({ id: u.id as string, title: u.title as string })),
      currentUnitId: current.get(c.id) ?? null,
      has: labs.data.filter((l) => l.course_id === c.id && getLibraryItem(l.lab_id as string)).map((l) => ({ itemId: l.lab_id as string, activityId: l.id as string, unitId: l.unit_id as string | null })),
    }));
}
