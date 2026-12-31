import { io } from "next/cache";
import { cache } from "react";
import { inUse } from "@/lib/student-pages-data";
import { getLab } from "@/lib/labs/registry";
import { submitByOf } from "@/lib/submit-by";
import { getSubmitWays } from "@/lib/submit-ways-data";
import { createClient } from "@/lib/supabase/server";
import type { FamilyClass, FamilyDueItem, FamilySkill, FamilyStudentView, LinkedStudent, MyFamily, StudentObservers } from "@/lib/family-view";
import type { ObservedWork } from "@/lib/observer-home";
import { lessonMark } from "@/lib/lessons/kind";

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
export const getLinkedStudents = cache(async (): Promise<LinkedStudent[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_linked_students");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; name: string }[]).map((s) => ({ id: s.id, name: s.name }));
});

/** Which year each of a linked student's classes is from, and when it was closed; empty without a link. */
export const getObservedYears = cache(async (studentId: string): Promise<Record<string, { school_year: string; closed_at: string | null }>> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observed_class_years", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  return data ?? {};
});

/** One linked student, read-only; null if the caller isn't linked to them. */
export const getFamilyStudent = cache(async (studentId: string): Promise<FamilyStudentView | null> => {
  await io();
  const supabase = await createClient();
  const [{ data, error }, years, ways] = await Promise.all([supabase.rpc("parent_student_view", { p_student_id: studentId }), getObservedYears(studentId), getSubmitWays()]);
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
      ...lessonMark(e.lab_id),
      id: e.id,
      title: e.kind === "lab" ? (getLab(e.lab_id ?? "")?.name ?? "Lab") : (e.title ?? ""),
      courseId: e.course_id,
      className: e.class,
      period: e.period ?? "",
      at: e.starts_at,
      endsAt: e.ends_at,
      excused: e.excused === true,
      submitBy: submitByOf(e.kind, ways.get(e.id)),
    })),
    skills: v.skills.filter((x) => now(x.course_id)).map((x) => ({ courseId: x.course_id, skill: x.skill, status: x.status })),
  };
});

type RawWork = { course_id: string; kind: FamilyDueItem["kind"]; id: string; title: string | null; lab_id: string | null; due_at: string | null; state: ObservedWork["state"]; started: boolean; excused: boolean };

/** Their work in every open class, as their own pages say it; empty for anyone not linked. */
export const getObservedWork = cache(async (studentId: string): Promise<ObservedWork[]> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observer_work", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  return ((data ?? []) as RawWork[]).map((w) => ({
    courseId: w.course_id,
    kind: w.kind,
    ...lessonMark(w.lab_id),
    id: w.id,
    title: w.kind === "lab" ? (getLab(w.lab_id ?? "")?.name ?? "Lab") : (w.title ?? ""),
    dueAt: w.due_at,
    state: w.state,
    started: w.started,
    excused: w.excused,
  }));
});

/** Scores of the last two weeks that came with a note: the teacher's name, by item. */
export async function getScoreNotes(studentId: string): Promise<Map<string, string>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observer_new_scores", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as { assignment_id: string; teacher: string; has_note: boolean }[]).filter((n) => n.has_note).map((n) => [n.assignment_id, n.teacher]));
}

/** Who can see the student's work: their own Profile. */
export async function getMyFamily(): Promise<MyFamily> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_family");
  if (error) throw new Error(error.message);
  const f = data as { parents: { name: string; linked_at: string }[]; invited: RawInvited[] };
  return { parents: f.parents.map((p) => ({ name: p.name, linkedAt: p.linked_at })), invited: f.invited.map(toInvited) };
}

type RawInvited = { name: string; invited_at: string };
const toInvited = (i: RawInvited) => ({ name: i.name, invitedAt: i.invited_at });

/** For a teacher: who follows a student in one of their classes, and who was asked to (null for any other student). */
export async function getStudentObservers(studentId: string): Promise<StudentObservers | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_observers", { p_student_id: studentId });
  if (error) throw new Error(error.message);
  if (!data) return null;
  const o = data as { joined: { name: string; email: string; linked_at: string }[]; invited: RawInvited[] };
  return { joined: o.joined.map((p) => ({ name: p.name, email: p.email, linkedAt: p.linked_at })), invited: o.invited.map(toInvited) };
}

/** Their classes, once each, in the order the student's own list has them. */
export const observedCourses = (view: FamilyStudentView | null): { id: string; name: string }[] =>
  [...new Map((view?.classes ?? []).map((c) => [c.courseId, { id: c.courseId, name: c.course }])).values()].sort((a, b) => a.name.localeCompare(b.name));
