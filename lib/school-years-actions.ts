"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { normalizeSchoolYear } from "@/lib/school-year";
import { getClassMeets, type ClassMeets } from "@/lib/school-years-data";
import { fromMeetsValue, isBlank, readPeriods, rowProblems, yearAfter, type ClassRow, type GradeTerms } from "@/lib/school-years";
import { CLOSABLE, datesProblem, quartersProblem, type Term, type TermDates } from "@/lib/semesters";
import { guessSubject } from "@/lib/subject-guess";
import { createClient } from "@/lib/supabase/server";

// What an admin does with school years and classes
// (docs/school-years-design.md). The database checks who's asking.

export type Result = { error?: string; retry?: boolean };

async function call<T>(name: string, args: Record<string, unknown>): Promise<Result & { data?: T }> {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, args);
  if (error) return saveError(error);
  revalidatePath("/", "layout");
  return { data: data as T };
}
const isYear = (y: unknown): y is string => typeof y === "string" && normalizeSchoolYear(y) === y;
const old: Result = { error: RELOAD, retry: false };

/** Closes the year: its classes stay open to look at, and stop changing. */
export async function closeSchoolYear(year: string): Promise<Result> {
  if (!isYear(year)) return old;
  const { error, retry } = await call("close_school_year", { p_school_year: year });
  return { error, retry };
}
export async function reopenSchoolYear(year: string): Promise<Result> {
  if (!isYear(year)) return old;
  const { error, retry } = await call("reopen_school_year", { p_school_year: year });
  return { error, retry };
}
export async function reopenClosedClass(courseId: string): Promise<Result> {
  if (!isUuid(courseId)) return old;
  const { error, retry } = await call("reopen_closed_class", { p_course_id: courseId });
  return { error, retry };
}

/** "Remind these teachers": a line in their News. How many classes. */
export async function remindTeachers(term: Term, year: string): Promise<Result & { data?: number }> {
  if (!CLOSABLE.includes(term) || !isYear(year)) return old;
  return call<number>("admin_remind_teachers", { p_term: term, p_school_year: year });
}

export type YearSetup = { terms: GradeTerms; dates: TermDates; q1EndsOn: string; q3EndsOn: string; start: "copy" | "empty" };
/** Next year's dates, and the list its classes start from. Goes on to that list. */
export async function setUpYear(year: string, setup: YearSetup): Promise<Result> {
  if (!isYear(year) || !["year", "semesters", "quarters"].includes(setup.terms)) return old;
  const problem = datesProblem(setup.dates) ?? (setup.terms === "quarters" ? quartersProblem(setup.dates, setup.q1EndsOn, setup.q3EndsOn) : null);
  if (problem) return { error: problem, retry: false };
  const { dates: d } = setup;
  const saved = await call("save_school_year", {
    p_school_year: year, p_terms: setup.terms,
    p_dates: { starts_on: d.startsOn, s1_ends_on: d.s1EndsOn, s2_starts_on: d.s2StartsOn, ends_on: d.endsOn, q1_ends_on: setup.q1EndsOn || null, q3_ends_on: setup.q3EndsOn || null },
  });
  if (saved.error) return saved;
  if (setup.start === "copy") {
    const list = await call("admin_start_list", { p_school_year: year, p_from_year: yearAfter(year, -1) });
    if (list.error) return list;
  }
  redirect(`/admin/classes/new?year=${year}`);
}

/** Makes every line of the table, or none. */
export async function makeClasses(year: string, rows: ClassRow[]): Promise<Result & { data?: { made: number; waiting: number } }> {
  if (!isYear(year) || !Array.isArray(rows)) return old;
  const problem = [...rowProblems(rows)][0];
  if (problem) return { error: `Line ${problem[0] + 1}: ${problem[1]}`, retry: false };
  const list = rows.filter((r) => !isBlank(r));
  if (list.length === 0) return { error: "Add a class first.", retry: false };
  if (list.some((r) => r.teacherId && !isUuid(r.teacherId))) return old;
  return call("admin_make_classes", {
    p_school_year: year,
    p_classes: list.map((r) => ({ name: r.name.trim(), teacher_id: r.teacherId || null, periods: readPeriods(r.periods), subject: r.subject ?? guessSubject(r.name) ?? "other", ...fromMeetsValue(r.meets) })),
  });
}

/** What the "Meets" pop-up says; null when it couldn't be read. */
export async function readClassMeets(courseId: string): Promise<ClassMeets | null> {
  await requireUser();
  if (!isUuid(courseId)) return null;
  return getClassMeets(courseId).catch(() => null);
}
export async function saveMeets(courseId: string, value: string): Promise<Result> {
  if (!isUuid(courseId)) return old;
  const m = fromMeetsValue(value);
  const { error, retry } = await call("admin_set_meets", { p_course_id: courseId, p_runs: m.runs, p_quarters: m.quarters });
  return { error, retry };
}

/** A class with no teacher yet: gives it one, or takes it off the list. */
export async function givePlannedClass(id: string, teacherId: string): Promise<Result> {
  if (!isUuid(id) || !isUuid(teacherId)) return old;
  const { error, retry } = await call("admin_give_planned_class", { p_planned_class_id: id, p_teacher_id: teacherId });
  return { error, retry };
}
export async function dropPlannedClass(id: string): Promise<Result> {
  if (!isUuid(id)) return old;
  const { error, retry } = await call("admin_drop_planned_class", { p_planned_class_id: id });
  return { error, retry };
}
