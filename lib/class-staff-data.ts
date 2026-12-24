import { cache } from "react";
import { io } from "next/cache";
import type { ClassTeacher, SharedClass } from "@/lib/class-staff";
import { toRuns } from "@/lib/course-form";
import { toQuarters } from "@/lib/school-years";
import { createClient } from "@/lib/supabase/server";

// Who teaches a class with whom (docs/co-teachers-design.md).

/** The classes other teachers have added the signed-in teacher to, by name. */
export const getSharedClasses = cache(async (): Promise<SharedClass[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_shared_classes");
  if (error) throw new Error("Could not load your classes.");
  const ids = ((data ?? []) as { course_id: string }[]).map((r) => r.course_id);
  if (ids.length === 0) return [];
  const more = await supabase.from("courses").select("id, runs, quarters, closed_at").in("id", ids);
  if (more.error) throw new Error("Could not load your classes.");
  const year = new Map(more.data.map((c) => [c.id as string, c]));
  type Row = {
    course_id: string;
    name: string;
    subject: string;
    school_year: string;
    color: string | null;
    archived_at: string | null;
    owner_id: string;
    main: string;
    role: SharedClass["role"];
    all_periods: boolean;
    last_day: string | null;
    work_on_home: boolean;
    told: boolean;
    added_by: string | null;
    periods: { id: string; label: string; archived_at: string | null; students: number }[];
  };
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.course_id,
    name: r.name,
    subject: r.subject,
    schoolYear: r.school_year,
    color: r.color ?? "blue",
    archived: r.archived_at !== null,
    runs: toRuns(year.get(r.course_id)?.runs),
    quarters: toQuarters(year.get(r.course_id)?.quarters),
    closedAt: (year.get(r.course_id)?.closed_at as string | null | undefined) ?? null,
    ownerId: r.owner_id,
    main: r.main,
    role: r.role,
    allPeriods: r.all_periods,
    lastDay: r.last_day,
    workOnHome: r.work_on_home,
    told: r.told,
    addedBy: r.added_by ?? r.main,
    periods: r.periods
      .map((p) => ({ id: p.id, label: p.label, archived: p.archived_at !== null, students: Number(p.students) }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
  }));
});

/** Everyone who teaches a class or helps in it, its main teacher first. */
export async function getClassTeachers(courseId: string): Promise<ClassTeacher[]> {
  await io();
  const { data, error } = await (await createClient()).rpc("class_teachers", { p_course_id: courseId });
  if (error) throw new Error("Could not load this class's teachers.");
  type Row = {
    staff_id: string | null;
    teacher_id: string;
    name: string;
    role: ClassTeacher["role"];
    all_periods: boolean;
    class_ids: string[];
    last_day: string | null;
    ended: boolean;
    show_name: boolean;
    you: boolean;
    made_class: boolean;
  };
  return ((data ?? []) as Row[]).map((r) => ({
    staffId: r.staff_id,
    teacherId: r.teacher_id,
    name: r.name,
    role: r.role,
    allPeriods: r.all_periods,
    periodIds: r.class_ids,
    lastDay: r.last_day,
    ended: r.ended,
    showName: r.show_name,
    you: r.you,
    madeClass: r.made_class,
  }));
}

/** The open classes the signed-in teacher teaches or helps with, for the menu. */
export async function getMenuClasses(userId: string): Promise<{ id: string; name: string; schoolYear: string }[]> {
  const supabase = await createClient();
  const [own, shared] = await Promise.all([
    supabase.from("courses").select("id, name, school_year").eq("teacher_id", userId).is("archived_at", null).is("closed_at", null),
    getSharedClasses(),
  ]);
  if (own.error) throw new Error("Could not load your classes.");
  return [
    ...(own.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string, schoolYear: c.school_year as string })),
    ...shared.filter((c) => !c.archived && !c.closedAt).map((c) => ({ id: c.id, name: c.name, schoolYear: c.schoolYear })),
  ];
}
