import { cache } from "react";
import { io } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { requireTeacher, type CurrentUser } from "@/lib/auth";
import type { StaffRole } from "@/lib/class-staff";
import { isUuid } from "@/lib/classes";
import { classPath, otherSchoolPath } from "@/lib/paths";
import { getClassElsewhere } from "@/lib/schools-data";
import { createClient } from "@/lib/supabase/server";

// What the signed-in teacher may do in a class: its main teacher, a co-teacher
// or a helper (docs/co-teachers-design.md). The database checks every read and
// change again; this decides which pages and buttons to show.

export type ClassAccess = {
  /** The teacher whose id is on the class's rows. Pass it wherever a query asks for the class's teacher. */
  ownerId: string;
  role: StaffRole;
  allPeriods: boolean;
  /** The main teacher's name, or null when that's the person signed in. */
  main: string | null;
  /** Someone besides the main teacher is on the class. */
  shared: boolean;
  /** Makes and assigns work, sets dates, shows scores, posts news. */
  canEdit: boolean;
  /** Changes the class's settings. */
  canChangeSettings: boolean;
  /** Adds and removes teachers, and archives the class. */
  isMain: boolean;
};

/** What the signed-in teacher may do in a class, or null if it isn't one of theirs. */
export const getClassAccess = cache(async (courseId: string): Promise<ClassAccess | null> => {
  if (!isUuid(courseId)) return null;
  await io();
  const { data, error } = await (await createClient()).rpc("class_access", { p_course_id: courseId });
  if (error) throw new Error("Could not load this class.");
  if (!data) return null;
  const a = data as { owner_id: string; role: StaffRole; all_periods: boolean; main: string | null; shared: boolean };
  return {
    ownerId: a.owner_id,
    role: a.role,
    allPeriods: a.all_periods,
    main: a.main ?? null,
    shared: a.shared,
    canEdit: a.role !== "helper",
    canChangeSettings: a.role !== "helper" && a.all_periods,
    isMain: a.role === "main",
  };
});

/** Not a class of theirs here: at their other school, or not at all. */
export async function classMissing(user: CurrentUser, id: string): Promise<never> {
  if (user.schools.length > 1 && isUuid(id) && (await getClassElsewhere(id))) redirect(otherSchoolPath(id));
  notFound();
}

/**
 * A teacher of this class. `teacherId` is the id on the class's rows, which
 * isn't always theirs: use it for the class's data, and `user.id` for what's
 * their own, like the pictures they upload. "edit" pages send a helper to the
 * class's Dashboard.
 */
export async function requireClassTeacher(
  courseId: string,
  need: "see" | "edit" | "settings" | "main",
): Promise<{ user: CurrentUser; teacherId: string; access: ClassAccess }> {
  const user = await requireTeacher();
  const access = await getClassAccess(courseId);
  if (!access) return classMissing(user, courseId);
  if ((need === "edit" && !access.canEdit) || (need === "settings" && !access.canChangeSettings) || (need === "main" && !access.isMain)) {
    redirect(classPath(courseId));
  }
  return { user, teacherId: access.ownerId, access };
}
