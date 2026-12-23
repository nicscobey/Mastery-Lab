"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { toRuns, type Runs } from "@/lib/course-form";
import { DEFAULT_LATE_POLICY, LATE_CHOICES, parsePercent, withLateChoice, type LateChoice } from "@/lib/late-policy";
import { isSubject, normalizeSchoolYear } from "@/lib/school-year";
import { createClient } from "@/lib/supabase/server";

// Every write goes through a database RPC, which checks the caller's role,
// class ownership and the class state. These actions only validate input
// shape and translate results into messages.

export type JoinClassState = { error?: string; joined?: string } | undefined;

// ---------------------------------------------------------------------------
// Classes and their periods (docs/navigation-redesign-tech.md, phase 1). On
// screen a `courses` row is a "class" and a `classes` row is a "period".

export type CourseFormState =
  | { error?: string; saved?: boolean; values?: { name: string; subject: string; schoolYear: string; runs: Runs; periods: string[]; late?: LateChoice; latePercent?: string } }
  | undefined;
export type SimpleState = { error?: string; saved?: boolean } | undefined;
/** Edit class: the values the form should show next (saved, or typed after an error). */
export type UpdateCourseState =
  | { error?: string; saved?: boolean; values?: { name: string; subject: string; schoolYear: string; runs: Runs; color?: string } }
  | undefined;

function readCourseFields(formData: FormData) {
  return {
    name: String(formData.get("name") ?? "").trim(),
    subject: String(formData.get("subject") ?? "").trim(),
    schoolYear: String(formData.get("schoolYear") ?? "").trim(),
    runs: toRuns(formData.get("runs")),
    periods: formData.getAll("period").map((p) => String(p).trim()),
  };
}

function checkCourseFields(v: ReturnType<typeof readCourseFields>): string | null {
  if (!v.name) return "Enter a class name.";
  if (v.name.length > 120) return "Keep the class name to 120 characters or fewer.";
  if (!isSubject(v.subject)) return "Choose a subject.";
  if (v.schoolYear && !normalizeSchoolYear(v.schoolYear)) return "Enter the school year like 2026-27.";
  return null;
}

function refreshClasses(...periodIds: string[]) {
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  for (const id of periodIds) revalidatePath(`/classes/${id}`);
}

export async function createCourse(_previous: CourseFormState, formData: FormData): Promise<CourseFormState> {
  const late = LATE_CHOICES.find(([v]) => v === formData.get("late"))?.[0] ?? "full";
  const latePercent = String(formData.get("latePercent") ?? "10").trim();
  const percent = parsePercent(latePercent, { aboveMin: true });
  const values = { ...readCourseFields(formData), late, latePercent };
  const periods = values.periods.filter(Boolean);
  const problem =
    checkCourseFields(values) ??
    (periods.length === 0
      ? "Add at least one period."
      : periods.length > 20
        ? "A class can have up to 20 periods."
        : periods.some((p) => p.length > 60)
          ? "Keep each period name to 60 characters or fewer."
          : new Set(periods.map((p) => p.toLowerCase())).size !== periods.length
            ? "Each period needs a different name."
            : late === "off" && percent === null
              ? "Late work loses more than 0 and up to 100% for each day."
              : null);
  if (problem) return { error: problem, values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_course", {
    p_name: values.name,
    p_subject: values.subject,
    p_school_year: values.schoolYear,
    p_period_labels: periods,
    p_late_policy: late === "none" ? null : withLateChoice({ ...DEFAULT_LATE_POLICY, late_percent: percent ?? 10 }, late),
  });
  if (error || typeof data !== "string") {
    return { error: error ? explain(error) : "The class couldn't be created. Please try again.", values };
  }
  // The class is made either way; Edit class can set this again.
  if (values.runs !== "year") await supabase.rpc("set_course_runs", { p_course_id: data, p_runs: values.runs });
  refreshClasses();
  redirect("/classes");
}

export async function updateCourse(
  courseId: string,
  _previous: UpdateCourseState,
  formData: FormData,
): Promise<UpdateCourseState> {
  if (!isUuid(courseId)) return { error: RELOAD };
  const values = readCourseFields(formData);
  const typed = { name: values.name, subject: values.subject, schoolYear: values.schoolYear, runs: values.runs };
  const problem = checkCourseFields(values);
  if (problem) return { error: problem, values: typed };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_course", {
    p_course_id: courseId,
    p_name: values.name,
    p_subject: values.subject,
    p_school_year: values.schoolYear,
  });
  if (error) return { error: explain(error), values: typed };
  // Only when the form has the field.
  if (formData.has("runs")) {
    const { error: runsError } = await supabase.rpc("set_course_runs", { p_course_id: courseId, p_runs: values.runs });
    if (runsError) return { error: explain(runsError), values: typed };
  }
  const color = formData.get("color");
  if (typeof color === "string" && color) {
    const { error: colorError } = await supabase.rpc("set_course_color", { p_course_id: courseId, p_color: color });
    if (colorError) return { error: explain(colorError), values: typed };
  }
  const [{ data: periods }, { data: saved }] = await Promise.all([
    supabase.from("classes").select("id").eq("course_id", courseId),
    supabase.from("courses").select("name, subject, school_year, color, runs").eq("id", courseId).maybeSingle(),
  ]);
  refreshClasses(...(periods ?? []).map((p) => p.id));
  return {
    saved: true,
    values: saved ? { name: saved.name, subject: saved.subject, schoolYear: saved.school_year, runs: toRuns(saved.runs), color: saved.color } : typed,
  };
}

/** Adds one period to a class (create_class joins the class with the same name and school year). */
export async function addPeriod(courseId: string, _previous: SimpleState, formData: FormData): Promise<SimpleState> {
  if (!isUuid(courseId)) return { error: RELOAD };
  const label = String(formData.get("period") ?? "").trim();
  if (!label) return { error: "Enter a period name." };
  if (label.length > 60) return { error: "Keep the period name to 60 characters or fewer." };
  const supabase = await createClient();
  const [{ data: course }, { data: existing }] = await Promise.all([
    supabase.from("courses").select("name, school_year").eq("id", courseId).maybeSingle(),
    supabase.from("classes").select("name, section").eq("course_id", courseId),
  ]);
  if (!course) return { error: RELOAD };
  const taken = (existing ?? []).some((p) => (p.section?.trim() || p.name).toLowerCase() === label.toLowerCase());
  if (taken) return { error: `${course.name} already has a period called "${label}".` };
  const { error } = await supabase.rpc("create_class", {
    p_name: course.name,
    p_section: label,
    p_school_year: course.school_year,
  });
  if (error) return { error: explain(error) };
  refreshClasses();
  return { saved: true };
}

export async function renamePeriod(periodId: string, _previous: SimpleState, formData: FormData): Promise<SimpleState> {
  if (!isUuid(periodId)) return { error: RELOAD };
  const label = String(formData.get("period") ?? "").trim();
  if (!label) return { error: "Enter a period name." };
  if (label.length > 60) return { error: "Keep the period name to 60 characters or fewer." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_period", { p_class_id: periodId, p_label: label });
  if (error) return { error: explain(error) };
  refreshClasses(periodId);
  return { saved: true };
}

/** Archives one period: students can't join or practice there (archive_class decides what's allowed). */
export async function archivePeriod(periodId: string): Promise<SimpleState> {
  if (!isUuid(periodId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("archive_class", { p_class_id: periodId });
  if (error) return { error: explain(error) };
  refreshClasses(periodId);
  return undefined;
}

/** Reopens an archived period. If a review's question pool is now too small, names the reviews. */
export async function reopenPeriod(periodId: string): Promise<SimpleState> {
  if (!isUuid(periodId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("unarchive_class", { p_class_id: periodId });
  if (error) {
    const message = explain(error);
    const ids = error.message.includes("cannot unarchive class")
      ? (error.message.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [])
      : [];
    if (ids.length === 0) return { error: message };
    const { data } = await supabase.from("assignment_summary").select("review_title").in("assignment_id", ids);
    const titles = [...new Set((data ?? []).map((r) => r.review_title))];
    return { error: titles.length ? `${message} Practice to fix: ${titles.join(", ")}.` : message };
  }
  refreshClasses(periodId);
  return undefined;
}

/** Moves every period of one class into another (same school year), which archives the emptied one. */
export async function mergeCourses(fromId: string, _previous: SimpleState, formData: FormData): Promise<SimpleState> {
  const intoId = String(formData.get("into") ?? "");
  if (!isUuid(fromId) || !isUuid(intoId)) return { error: "Choose a class to merge into." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_courses", { p_from_course_id: fromId, p_into_course_id: intoId });
  if (error) return { error: explain(error) };
  const { data: periods } = await supabase.from("classes").select("id").eq("course_id", intoId);
  refreshClasses(...(periods ?? []).map((p) => p.id));
  return { saved: true };
}

export async function joinClass(
  _previous: JoinClassState,
  formData: FormData,
): Promise<JoinClassState> {
  // Codes are shown as 8 characters; accept spaces, dashes and lowercase.
  const code = String(formData.get("code") ?? "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  if (!code) return { error: "Enter your class code." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_class", { p_code: code });
  if (error) {
    return { error: TRY_AGAIN };
  }

  const result = data as { status?: string; class_id?: string } | null;
  switch (result?.status) {
    case "joined": {
      const { data: joined } = await supabase
        .from("classes")
        .select("name")
        .eq("id", result.class_id!)
        .maybeSingle();
      // The class list appears on the home page and on /classes.
      revalidatePath("/", "layout");
      return { joined: joined?.name ?? "your class" };
    }
    case "already_in_class": {
      // One period per class (phase 4, decision 7).
      const period = (data as { period?: string }).period || "another period";
      return { error: `You're already in ${period} of this class. Ask your teacher if you need to switch periods.` };
    }
    case "rate_limited":
      return { error: "Too many incorrect codes. Wait a while, then try again." };
    default:
      return {
        error:
          "That code didn't work. Check it with your teacher. If your teacher removed you from the class, ask them to add you back.",
      };
  }
}

function checkIds(...ids: string[]) {
  if (!ids.every(isUuid)) throw new Error(RELOAD);
}

async function runClassRpc(classId: string, fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) {
    // Surfaces through the class page's error boundary.
    throw new Error("The change couldn't be saved.");
  }
  revalidatePath(`/classes/${classId}`);
  revalidatePath("/classes", "layout");
}

export async function rotateJoinCode(classId: string) {
  checkIds(classId);
  await runClassRpc(classId, "rotate_join_code", { p_class_id: classId });
}

export async function setJoinCodeEnabled(classId: string, enabled: boolean) {
  checkIds(classId);
  // Keep any existing expiry; this page only turns the code on and off.
  const supabase = await createClient();
  const { data } = await supabase
    .from("class_join_codes")
    .select("expires_at")
    .eq("class_id", classId)
    .maybeSingle();
  await runClassRpc(classId, "set_join_code_status", {
    p_class_id: classId,
    p_enabled: enabled,
    p_expires_at: data?.expires_at ?? null,
  });
}

export async function removeStudent(classId: string, studentId: string) {
  checkIds(classId, studentId);
  await runClassRpc(classId, "remove_student", {
    p_class_id: classId,
    p_student_id: studentId,
  });
}

export async function restoreStudent(classId: string, studentId: string) {
  checkIds(classId, studentId);
  await runClassRpc(classId, "restore_student", {
    p_class_id: classId,
    p_student_id: studentId,
  });
}
