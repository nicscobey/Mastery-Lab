import { cache } from "react";
import { io } from "next/cache";
import type { CountedExtra, GradeSetup } from "@/lib/class-grade";
import { gradeLines, paperScoreOf, toItem, toSetup, toStudentClassGrade, type ClosedGrade, type GradeLine, type PaperScore, type RawClassGrade as Raw, type StudentClassGrade } from "@/lib/student-class-grade";
import { toPlace, toTerm, toTerms, type Place, type Term, type Terms } from "@/lib/semesters";
import { fromSaved } from "@/lib/semester-close";
import { getSemesterState } from "@/lib/semester-close-data";
import { createClient } from "@/lib/supabase/server";

export type { StudentClassGrade } from "@/lib/student-class-grade";
export { toChange } from "@/lib/student-class-grade";

// Reads for the class grade (docs/class-grade-design.md). The database gives
// a student only their own rows, with scores not shared yet blanked; a
// linked observer, exactly the same; a teacher, only their own classes.

type RawSaved = { term: number; waiting: boolean; grade: { percent: unknown; letter: unknown; detail: unknown } | null };
/** my_grades_page: my_class_grade with what the Grades page needs beside it. */
type RawPage = Raw & { closed: RawSaved[] };
const closedOf = (raw: RawPage) => raw.closed.map((c): ClosedGrade => ({ term: toTerm(c.term) ?? 1, waiting: c.waiting === true, grade: c.grade ? fromSaved(c.grade) : null }));
const toPage = (raw: RawPage, term: Term | null) => toStudentClassGrade(raw, term, closedOf(raw));

/** A class's grade in a list of classes: how it stands now, and each semester's. */
export type ListedGrade = { now: { overall: number | null; letter: string | null }; lines: GradeLine[] };
const toListed = (raw: RawPage): ListedGrade => {
  const g = toPage(raw, null);
  return { now: { overall: g.grade.overall, letter: g.grade.letter }, lines: gradeLines(g, closedOf(raw)) };
};

/** The grade in each of the signed-in student's classes, from any year, by class. Call after requireUser(). */
export async function getMyClassGrades(): Promise<Map<string, ListedGrade>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_class_grades");
  if (error) throw new Error("Could not load your grades.");
  return new Map(Object.entries((data ?? {}) as Record<string, RawPage>).map(([id, raw]) => [id, toListed(raw)]));
}

/** What a student got in a class to look back at: its grades, and each item's grade and whether the teacher left a note, by item. */
export type LookBack = { lines: GradeLine[]; items: Map<string, { percent: number | null; points: number; note: boolean }> };
export async function getMyLookBack(courseId: string): Promise<LookBack> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_grades_page", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load your grades.");
  const raw = data as RawPage;
  const g = toPage(raw, null);
  const noted = new Set(raw.items.filter((i) => i.note).map((i) => i.activity_id));
  return {
    lines: gradeLines(g, closedOf(raw)),
    items: new Map(g.inputs.work.map((w) => [w.id, { percent: w.grade, points: w.points, note: noted.has(w.id) }])),
  };
}

/** The signed-in student's own; null when there's none they can see, or their score is on their file. */
export async function getMyPaperScore(courseId: string, assignmentId: string): Promise<PaperScore | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_class_grade", { p_course_id: courseId });
  if (error) throw new Error("Could not load your score.");
  const raw = (data as Raw | null)?.items.find((i) => i.item_id === assignmentId);
  return raw?.released ? paperScoreOf(toItem(raw)) : null;
}

/** The signed-in student's own class grade. Call after requireUser(), inside <Suspense>. */
export async function getMyClassGrade(courseId: string, term: Term | null = null): Promise<StudentClassGrade> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_grades_page", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load your grades.");
  return toPage(data as RawPage, term);
}

/** The signed-in student's grade in each of their classes, with what earlier grades are worked out from, by class. Call after requireUser(), inside <Suspense>. */
export async function getMyGradesOverTime(): Promise<Map<string, StudentClassGrade>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_class_grades");
  if (error) throw new Error("Could not load your grades.");
  return new Map(Object.entries((data ?? {}) as Record<string, RawPage>).map(([id, raw]) => [id, toPage(raw, null)]));
}

/** The same, for an observer linked to the student: what the student sees, never more. Null without a link. Call after requireUser(). */
export async function getObservedClassGrade(studentId: string, courseId: string, term: Term | null = null): Promise<StudentClassGrade | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observer_grades_page", { p_student_id: studentId, p_course_id: courseId });
  if (error) throw new Error("Could not load this student's grades.");
  return data ? toPage(data as RawPage, term) : null;
}

/** The grade in each of an observed student's classes from any year, by class; empty without a link. `past`: each semester's, for the years before. */
export const getObservedGrades = cache(async (studentId: string): Promise<{ grades: Map<string, StudentClassGrade>; past: Map<string, ListedGrade> }> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("observer_class_grades", { p_student_id: studentId });
  if (error) throw new Error("Could not load this student's grades.");
  const all = Object.entries((data ?? {}) as Record<string, RawPage>);
  return { grades: new Map(all.map(([id, raw]) => [id, toPage(raw, null)])), past: new Map(all.map(([id, raw]) => [id, toListed(raw)])) };
});

/** One student's class grade, for the class's teacher. Call after requireTeacher(). */
export async function getStudentClassGrade(courseId: string, studentId: string, term: Term | null = null): Promise<StudentClassGrade> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_class_grade", { p_course_id: courseId, p_student_id: studentId });
  if (error || !data) throw new Error("Could not load this student's class grade.");
  const state = (data as Raw).terms ? await getSemesterState(courseId) : null;
  const closed = (state?.terms ?? []).filter((t) => t.closedAt).map((t) => ({
    term: t.term, waiting: false, grade: state!.grades.find((g) => g.term === t.term && g.studentId === studentId) ?? null,
  }));
  return toStudentClassGrade(data as Raw, term, closed);
}

export type ClassGradeTableSetup = GradeSetup & {
  /** The class's semesters; null when it has one grade for the year. */
  terms: Terms | null;
  /** Which semester, and quarter or exam, each period's item (its assignment) counts in. */
  termOf: Map<string, { term: Place; part: Place | null }>;
  /** Each class item's category. */
  categoryOf: Map<string, string>;
  /** What each class item is worth. */
  pointsOf: Map<string, number>;
  /** Extra credit that counts now, by student. */
  extraOf: Map<string, CountedExtra[]>;
  /** Scores students can't see yet: "period:item:student". */
  hidden: Set<string>;
};

/** What the teacher's Grades table needs besides its cells. */
export async function getClassGradeSetup(courseId: string): Promise<ClassGradeTableSetup> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_grade_setup", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load this class's gradebook categories.");
  const raw = data as Pick<Raw, "weighted" | "letters" | "categories"> & {
    item_categories: Record<string, string>;
    item_points: Record<string, number>;
    terms: unknown;
    item_terms: Record<string, number>;
    item_parts: Record<string, number>;
    extra: { student_id: string; category_id: string; points: number; term: number | null; part: number | null }[];
    hidden: string[];
  };
  const extraOf = new Map<string, CountedExtra[]>();
  for (const x of raw.extra) {
    extraOf.set(x.student_id, [...(extraOf.get(x.student_id) ?? []), { categoryId: x.category_id, points: Number(x.points), term: toPlace(x.term), part: toPlace(x.part) }]);
  }
  return {
    ...toSetup(raw),
    terms: toTerms(raw.terms),
    termOf: new Map(Object.entries(raw.item_terms).map(([id, t]) => [id, { term: toPlace(t) ?? 1, part: toPlace(raw.item_parts[id]) }])),
    categoryOf: new Map(Object.entries(raw.item_categories)),
    pointsOf: new Map(Object.entries(raw.item_points).map(([id, points]) => [id, Number(points)])),
    extraOf,
    hidden: new Set(raw.hidden),
  };
}

export type ItemGrading = {
  /** The class's gradebook categories, in order; empty before the teacher sets them up. */
  categories: { id: string; name: string }[];
  categoryId: string | null;
  points: number;
};

/** An item's category and points, for its own page. Call after requireTeacher(). */
export async function getItemGrading(courseId: string, activityId: string): Promise<ItemGrading> {
  await io();
  const supabase = await createClient();
  const [categories, activity] = await Promise.all([
    supabase.from("gradebook_categories").select("id, name").eq("course_id", courseId).order("position"),
    supabase.from("activities").select("category_id, points").eq("id", activityId).single(),
  ]);
  if (categories.error || activity.error) throw new Error("Could not load this item's grade category.");
  return {
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    categoryId: (activity.data.category_id as string | null) ?? null,
    points: Number(activity.data.points),
  };
}

/** The class's categories and the one a new lab starts in, for the lab picker's Assign now. */
export async function getLabPickerCategories(courseId: string): Promise<{ categories: { id: string; name: string }[]; labDefault: string | null }> {
  await io();
  const supabase = await createClient();
  const [categories, defaults] = await Promise.all([
    supabase.from("gradebook_categories").select("id, name").eq("course_id", courseId).order("position"),
    supabase.rpc("course_defaults_of", { p_course_id: courseId }),
  ]);
  if (categories.error || defaults.error) throw new Error("Could not load the gradebook categories.");
  return {
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    labDefault: (defaults.data as { lab?: { category_id?: string | null } } | null)?.lab?.category_id ?? null,
  };
}
