import { io } from "next/cache";
import { cache } from "react";
import { inUse } from "@/lib/student-pages-data";
import { getLab } from "@/lib/labs/registry";
import { createClient } from "@/lib/supabase/server";
import type { FamilyClass, FamilyDueItem, FamilySkill, FamilyStudentView, LinkedStudent, MyFamily } from "@/lib/family-view";

export type { FamilyClass, FamilyDueItem, FamilySkill, FamilyStudentView, LinkedStudent, MyFamily };
export { familyKindWord, splitDue } from "@/lib/family-view";

// Parents (docs/roles-design.md §3–4). Everything a parent sees comes from
// security definer functions that check the link first and return nothing
// without one; this file only shapes what they return.

type RawEvent = {
  kind: FamilyDueItem["kind"];
  id: string;
  title: string | null;
  lab_id?: string | null;
  course_id: string;
  class: string;
  period: string | null;
  starts_at: string;
  ends_at: string | null;
  excused?: boolean;
};

/** The signed-in person's linked students (none for anyone who isn't a parent). */
export async function getLinkedStudents(): Promise<LinkedStudent[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_linked_students");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; name: string }[]).map((s) => ({ id: s.id, name: s.name }));
}

/** Which year each of a linked student's classes is from, and when it was closed; empty without a link. */
export const getObservedYears = cache(async (studentId: string): Promise<Record<string, { school_year: string; closed_at: string | null }>> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observed_class_years", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  return data ?? {};
});

/** One linked student, read-only; null if the caller isn't linked to them. */
export async function getFamilyStudent(studentId: string): Promise<FamilyStudentView | null> {
  await io();
  const supabase = await createClient();
  const [{ data, error }, years] = await Promise.all([supabase.rpc("parent_student_view", { p_student_id: studentId }), getObservedYears(studentId)]);
  if (error) throw new Error(error.message);
  if (!data) return null;
  const v = data as {
    name: string;
    classes: { course_id: string; course: string; period: string | null; teacher: string; missing?: number }[];
    due: RawEvent[];
    skills: { course_id: string; skill: string; status: "proficient" | "developing" }[];
  };
  const all = v.classes.map((c) => ({ courseId: c.course_id, course: c.course, period: c.period ?? "", teacher: c.teacher, missing: c.missing ?? 0 }));
  const now = (courseId: string) => inUse(years[courseId]?.school_year ?? null, years[courseId]?.closed_at ?? null);
  return {
    name: v.name,
    classes: all.filter((c) => now(c.courseId)),
    past: all.filter((c) => !now(c.courseId)).map((c) => ({ ...c, schoolYear: years[c.courseId].school_year, closedAt: years[c.courseId].closed_at })),
    due: v.due.map((e) => ({
      kind: e.kind,
      id: e.id,
      title: e.kind === "lab" ? (getLab(e.lab_id ?? "")?.name ?? "Lab") : (e.title ?? ""),
      courseId: e.course_id,
      className: e.class,
      period: e.period ?? "",
      at: e.starts_at,
      endsAt: e.ends_at,
      excused: e.excused === true,
    })),
    skills: v.skills.filter((x) => now(x.course_id)).map((x) => ({ courseId: x.course_id, skill: x.skill, status: x.status })),
  };
}

/** The student's own Family access: who is linked, and whether a code is waiting. */
export async function getMyFamily(): Promise<MyFamily> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_family");
  if (error) throw new Error(error.message);
  const f = data as { parents: { name: string; linked_at: string }[]; code_expires_at: string | null };
  return { parents: f.parents.map((p) => ({ name: p.name, linkedAt: p.linked_at })), codeExpiresAt: f.code_expires_at };
}

/** For a teacher: who is linked to a student in one of their classes (null for any other student). */
export async function getStudentParents(studentId: string): Promise<{ name: string; linkedAt: string }[] | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_parents", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  return (data as { name: string; linked_at: string }[]).map((p) => ({ name: p.name, linkedAt: p.linked_at }));
}
