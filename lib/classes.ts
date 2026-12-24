import { toRuns, type Runs } from "@/lib/course-form";
import { io } from "next/cache";
import { toQuarters, type Quarter } from "@/lib/school-years";
import { createClient } from "@/lib/supabase/server";

// Read-only class queries. Every query runs as the signed-in user, so RLS
// decides what comes back (design §9). Call these only after requireUser()
// or requireTeacher(), inside a <Suspense> boundary.

export type TeacherClassSummary = {
  id: string;
  name: string;
  section: string | null;
  schoolYear: string | null;
  archived: boolean;
  activeStudents: number;
};

export type StudentClass = {
  id: string;
  /** The class (`courses` row) the period belongs to: the class page's address. */
  courseId: string;
  name: string;
  section: string | null;
  schoolYear: string | null;
  archived: boolean;
  /** When an admin closed it. */
  closedAt: string | null;
  teacherName: string | null;
  status: "active" | "removed";
  joinedAt: string;
};

export type RosterEntry = {
  studentId: string;
  displayName: string;
  status: "active" | "removed";
  joinedAt: string;
  removedAt: string | null;
};

export type TeacherClassDetail = {
  id: string;
  name: string;
  section: string | null;
  schoolYear: string | null;
  archived: boolean;
  joinCode: { code: string; enabled: boolean; expiresAt: string | null } | null;
  roster: RosterEntry[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string) {
  return UUID.test(value);
}

/** Classes the teacher owns, with active-student counts. */
export async function getTeacherClasses(teacherId: string): Promise<TeacherClassSummary[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("class_progress_summary")
    .select("class_id, name, section, school_year, archived, active_students")
    .eq("teacher_id", teacherId)
    .order("archived")
    .order("name");
  if (error) throw new Error("Could not load your classes.");

  return (data ?? []).map((row) => ({
    id: row.class_id,
    name: row.name,
    section: row.section,
    schoolYear: row.school_year,
    archived: row.archived,
    activeStudents: Number(row.active_students),
  }));
}

/** One period of a class (a `classes` row), for My Classes. */
export type TeacherPeriod = {
  id: string;
  /** "Period 3": the section, or the old name when there's none. */
  label: string;
  archived: boolean;
  activeStudents: number;
};

/** A class (a `courses` row) with its periods (docs/navigation-redesign-tech.md §1.1). */
export type TeacherCourse = {
  id: string;
  name: string;
  subject: string;
  schoolYear: string;
  /** The class color students see beside its name (a palette name, lib/student-home.ts). */
  color: string;
  runs: Runs;
  /** Only these quarters; null for a semester or the year. */
  quarters: Quarter[] | null;
  /** When its school year was closed: it opens, and nothing in it changes. */
  closedAt: string | null;
  archived: boolean;
  periods: TeacherPeriod[];
  activeStudents: number;
  /** Handed to another teacher, who is its main teacher now. */
  handedOver: boolean;
  /** Somebody else's, shared with the teacher. `whole`: every period, as main or co-teacher. `main`: the main teacher, unless it's them. */
  shared?: { whole: boolean; main: string | null };
};

/** The teacher's classes, each with its periods: open first, newest school year first, then by name. */
export async function getTeacherCourses(teacherId: string): Promise<TeacherCourse[]> {
  await io();
  const supabase = await createClient();
  const [courses, periods, handed] = await Promise.all([
    supabase.from("courses").select("id, name, subject, school_year, color, runs, quarters, closed_at, archived_at").eq("teacher_id", teacherId),
    supabase
      .from("class_progress_summary")
      .select("class_id, course_id, name, section, archived, active_students")
      .eq("teacher_id", teacherId),
    supabase.from("class_staff").select("course_id").eq("role", "main").is("ended_at", null),
  ]);
  if (courses.error || periods.error || handed.error) throw new Error("Could not load your classes.");

  return (courses.data ?? [])
    .map((c) => {
      const mine = (periods.data ?? [])
        .filter((p) => p.course_id === c.id)
        .map((p) => ({
          id: p.class_id,
          label: p.section?.trim() || p.name,
          archived: p.archived,
          activeStudents: Number(p.active_students),
        }))
        .sort(
          (x, y) =>
            Number(x.archived) - Number(y.archived) ||
            x.label.localeCompare(y.label, undefined, { numeric: true }),
        );
      return {
        id: c.id,
        name: c.name,
        subject: c.subject,
        schoolYear: c.school_year,
        color: c.color ?? "blue",
        runs: toRuns(c.runs),
        quarters: toQuarters(c.quarters),
        closedAt: (c.closed_at as string | null) ?? null,
        archived: c.archived_at !== null,
        periods: mine,
        handedOver: (handed.data ?? []).some((h) => h.course_id === c.id),
        activeStudents: mine.filter((p) => !p.archived).reduce((n, p) => n + p.activeStudents, 0),
      };
    })
    .sort(
      (x, y) =>
        Number(x.archived) - Number(y.archived) ||
        y.schoolYear.localeCompare(x.schoolYear) ||
        x.name.localeCompare(y.name),
    );
}

/**
 * Classes the student has any enrollment in, including ones they were
 * removed from (students keep access to their history there).
 */
export async function getStudentClasses(studentId: string): Promise<StudentClass[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("class_enrollments")
    .select("status, joined_at, classes(id, course_id, name, section, school_year, archived_at, teacher_id, courses(closed_at))")
    .eq("student_id", studentId)
    .order("joined_at", { ascending: false });
  if (error) throw new Error("Could not load your classes.");

  type Row = {
    status: "active" | "removed";
    joined_at: string;
    classes: {
      id: string;
      course_id: string;
      name: string;
      section: string | null;
      school_year: string | null;
      archived_at: string | null;
      teacher_id: string;
      courses: { closed_at: string | null } | null;
    } | null;
  };
  const rows = ((data ?? []) as unknown as Row[]).filter((row) => row.classes);

  // The main teacher's name, who isn't always whoever made the class.
  const teachers = await supabase.rpc("my_class_teachers");
  if (teachers.error) throw new Error("Could not load your classes.");
  const names = new Map(((teachers.data ?? []) as { course_id: string; name: string }[]).map((t) => [t.course_id, t.name]));

  return rows.map((row) => {
    const c = row.classes!;
    return {
      id: c.id,
      courseId: c.course_id,
      name: c.name,
      section: c.section,
      schoolYear: c.school_year,
      archived: c.archived_at !== null,
      closedAt: c.courses?.closed_at ?? null,
      teacherName: names.get(c.course_id) ?? null,
      status: row.status,
      joinedAt: row.joined_at,
    };
  });
}

/** One of the teacher's own classes with its join code and roster, or null. */
export async function getTeacherClass(
  teacherId: string,
  classId: string,
): Promise<TeacherClassDetail | null> {
  if (!isUuid(classId)) return null;
  await io();
  const supabase = await createClient();

  const [classResult, codeResult, enrollmentResult] = await Promise.all([
    supabase
      .from("classes")
      .select("id, name, section, school_year, archived_at, teacher_id")
      .eq("id", classId)
      .maybeSingle(),
    supabase
      .from("class_join_codes")
      .select("code, enabled, expires_at")
      .eq("class_id", classId)
      .maybeSingle(),
    supabase
      .from("class_enrollments")
      .select("student_id, status, joined_at, removed_at")
      .eq("class_id", classId)
      .order("joined_at"),
  ]);
  if (classResult.error || codeResult.error || enrollmentResult.error) {
    throw new Error("Could not load this class.");
  }

  const c = classResult.data;
  // A teacher can also see classes they're enrolled in as a student; only
  // the owner gets this page.
  if (!c || c.teacher_id !== teacherId) return null;

  const enrollments = enrollmentResult.data ?? [];
  const names = await displayNames(
    supabase,
    enrollments.map((e) => e.student_id),
  );

  const roster: RosterEntry[] = enrollments
    .map((e) => ({
      studentId: e.student_id,
      displayName: names.get(e.student_id) ?? "Unknown student",
      status: e.status,
      joinedAt: e.joined_at,
      removedAt: e.removed_at,
    }))
    .sort(
      (a, b) =>
        Number(a.status === "removed") - Number(b.status === "removed") ||
        a.displayName.localeCompare(b.displayName),
    );

  return {
    id: c.id,
    name: c.name,
    section: c.section,
    schoolYear: c.school_year,
    archived: c.archived_at !== null,
    joinCode: codeResult.data
      ? {
          code: codeResult.data.code,
          enabled: codeResult.data.enabled,
          expiresAt: codeResult.data.expires_at,
        }
      : null,
    roster,
  };
}

export async function displayNames(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, display_name")
    .in("id", ids);
  if (error) throw new Error("Could not load names.");
  return new Map((data ?? []).map((p) => [p.id, p.display_name]));
}
