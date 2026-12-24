import { cache } from "react";
import { io } from "next/cache";
import { toRuns, type Runs } from "@/lib/course-form";
import { periodsText, toGradeTerms, toQuarters, toSchoolYears, toYearDates, type DueIn, type Meets, type Quarter, type SchoolYear, type Teacher, type YearDates } from "@/lib/school-years";
import { createClient } from "@/lib/supabase/server";

// Reads for Admin's School years, New classes and "Meets"
// (docs/school-years-design.md). The database refuses anyone who isn't an admin.

type Raw = Record<string, unknown>;

async function read(name: string, args: Raw = {}): Promise<unknown> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error || !data) throw new Error(`Could not load the school's years (${name}).`);
  return data;
}

export const getSchoolYears = cache(async (): Promise<{ current: string; years: SchoolYear[] }> => toSchoolYears(await read("admin_years")));

export type YearClass = Meets & { id: string; name: string; teacherId: string; teacher: string; periods: string[]; students: number; closed: boolean };
export async function getYearClasses(schoolYear: string | null = null): Promise<YearClass[]> {
  return ((await read("admin_year_classes", { p_school_year: schoolYear })) as Raw[]).map((c) => ({
    id: String(c.id), name: String(c.name), teacherId: String(c.teacher_id), teacher: String(c.teacher ?? "Teacher"), periods: (c.periods as string[]) ?? [],
    students: Number(c.students), closed: c.closed === true, runs: toRuns(c.runs), quarters: toQuarters(c.quarters),
  }));
}

export type PlannedClass = Meets & { id: string; name: string; subject: string; periods: string; teacherId: string | null };
/** Classes with no teacher yet; with `checking`, next year's list that isn't made yet. */
export async function getPlannedClasses(schoolYear: string, checking = false): Promise<PlannedClass[]> {
  return ((await read("admin_planned_classes", { p_school_year: schoolYear, p_checking: checking })) as Raw[]).map((c) => ({
    id: String(c.id), name: String(c.name), subject: String(c.subject), periods: periodsText((c.periods as string[]) ?? []), teacherId: (c.teacher_id as string | null) ?? null,
    runs: toRuns(c.runs) as Runs, quarters: toQuarters(c.quarters) as Quarter[] | null,
  }));
}

export type ClassMeets = { dates: YearDates | null; quarters: boolean; due: DueIn[] };
export async function getClassMeets(courseId: string): Promise<ClassMeets> {
  const r = (await read("admin_class_meets", { p_course_id: courseId })) as Raw;
  return {
    dates: toYearDates(r.dates),
    quarters: toGradeTerms(r.uses_quarters ? "quarters" : "semesters") === "quarters",
    due: ((r.due as Raw[]) ?? []).map((d) => ({ item: String(d.item), term: Number(d.term), part: d.part === null ? null : Number(d.part) })),
  };
}

/** The school's teachers, by name, with the email they were invited at. */
export async function getTeachers(): Promise<Teacher[]> {
  await io();
  const supabase = await createClient();
  const [roles, invites] = await Promise.all([
    supabase.from("user_roles").select("user_id").eq("role", "teacher"),
    supabase.from("teacher_invitations").select("email, accepted_by").not("accepted_by", "is", null),
  ]);
  if (roles.error || invites.error) throw new Error("Could not load the school's teachers.");
  const ids = roles.data.map((r) => r.user_id as string);
  const { data, error } = ids.length ? await supabase.from("profiles").select("id, display_name").in("id", ids) : { data: [], error: null };
  if (error) throw new Error("Could not load the school's teachers.");
  const email = new Map(invites.data.map((i) => [i.accepted_by as string, i.email as string]));
  return (data ?? []).map((p) => ({ id: p.id as string, name: p.display_name as string, email: email.get(p.id as string) ?? null })).sort((a, b) => a.name.localeCompare(b.name));
}
