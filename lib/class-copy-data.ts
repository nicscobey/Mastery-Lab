import { cache } from "react";
import type { IntoClass } from "@/app/ui/copy-into";
import { io } from "next/cache";
import { toCopyChoices } from "@/lib/class-copy";
import { getTeacherCourses } from "@/lib/classes";
import { getSharedClasses } from "@/lib/class-staff-data";
import { asTeacherCourse, toClassYears } from "@/lib/my-classes";
import { createClient } from "@/lib/supabase/server";

/** The teacher's other classes with something in them, and this class's last copy. */
export const getCopyChoices = cache(async (courseId: string) => {
  await io();
  const { data, error } = await (await createClient()).rpc("class_copy_choices", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load your past classes.");
  return toCopyChoices(data);
});

/** The days of each school year, what's empty and what was copied in. */
export const getClassYears = cache(async () => {
  await io();
  const { data, error } = await (await createClient()).rpc("my_class_years");
  if (error || !data) throw new Error("Could not load your classes.");
  return toClassYears(data);
});

/** Where a past class, or something in it, can be copied: this year's and next year's classes, also those shared with the teacher with every period. */
export const getIntoClasses = cache(async (teacherId: string): Promise<{ into: IntoClass[]; admins: string[] }> => {
  const [courses, years, shared] = await Promise.all([getTeacherCourses(teacherId), getClassYears(), getSharedClasses()]);
  const whole = [...courses, ...shared.map(asTeacherCourse)].filter((c) => c.shared?.whole !== false);
  return {
    into: whole.filter((c) => !c.archived && !c.closedAt && c.schoolYear >= years.current).map((c) => ({ id: c.id, name: c.name, schoolYear: c.schoolYear, empty: years.empty.includes(c.id) })),
    admins: years.admins,
  };
});
