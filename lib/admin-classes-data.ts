import { io } from "next/cache";
import { cache } from "react";
import type { AdminClass, AdminTeacher, MovedClass } from "@/lib/admin-classes";
import { toRuns } from "@/lib/course-form";
import { toQuarters } from "@/lib/school-years";
import { createClient } from "@/lib/supabase/server";

// Admin › Classes: reading (migration 20271101120000). The database checks the
// admin role, and gives back who teaches what, never students' work or grades.

type Row = {
  id: string; name: string; teacher_id: string; teacher: string; teacher_off: boolean; periods: string[]; students: number; last_used: string | null; test: AdminClass["test"]; runs: unknown; quarters: unknown; closed: boolean;
};
const toClass = ({ teacher_id, teacher_off, last_used, ...c }: Row): AdminClass => ({
  id: c.id, name: c.name, teacher: c.teacher, periods: c.periods, students: c.students, test: c.test, teacherId: teacher_id, teacherOff: teacher_off, lastUsed: last_used,
  closed: c.closed, meets: { runs: toRuns(c.runs), quarters: toQuarters(c.quarters) },
});

export async function getAdminClasses(options: { year: string; search: string; teacherId: string | null; limit: number }) {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_classes", { p_school_year: options.year, p_search: options.search || null, p_teacher_id: options.teacherId, p_limit: options.limit });
  if (error) throw new Error(error.message);
  const d = data as { total: number; teachers: { id: string; name: string }[]; need_teacher: Row[]; classes: Row[] };
  return { total: d.total, teachers: d.teachers, needTeacher: d.need_teacher.map(toClass), classes: d.classes.map(toClass) };
}

/** Every teacher a class can go to. */
export async function getAdminTeachers(): Promise<AdminTeacher[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_teachers");
  if (error) throw new Error(error.message);
  return data as AdminTeacher[];
}

/** Classes the office moved to this teacher, until they dismiss them. */
export const getMovedClasses = cache(async (): Promise<MovedClass[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_moved_classes");
  if (error) throw new Error("Could not load your Home.");
  return (data as (Omit<MovedClass, "courseId" | "nextTest"> & { course_id: string; next_test: MovedClass["nextTest"] })[]).map(({ course_id, next_test, ...m }) => ({
    ...m, courseId: course_id, nextTest: next_test,
  }));
});
