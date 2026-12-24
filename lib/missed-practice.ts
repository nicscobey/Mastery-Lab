import { io } from "next/cache";
import { parseMissed, parseMissedLeft, type MissedLeft, type MissedWork } from "@/lib/after-score";
import { isCalculator, type Calculator } from "@/lib/assessment-page";
import { getCurrentUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// The signed-in student's own skills that cost points on a quiz or test
// (docs/after-score-design.md). Call after requireUser(), inside a
// <Suspense> boundary.

/** Null while the score isn't out (or there's nothing to say about it). */
export async function getMissedWork(periodTestId: string): Promise<MissedWork | null> {
  if (!isUuid(periodTestId)) return null;
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_missed_skills", { p_assignment_id: periodTestId });
  // The score still shows if this can't be read.
  return error ? null : parseMissed(data);
}

/** Scores in a class with skills still to practice: the student's own, or (for an observer) those of the student they're linked to. */
export async function getMissedLeft(courseId: string, studentId: string | null): Promise<MissedLeft[]> {
  if (!isUuid(courseId) || (studentId !== null && !isUuid(studentId))) return [];
  await io();
  const supabase = await createClient();
  const { data, error } =
    studentId === null
      ? await supabase.rpc("my_missed_work", { p_course_id: courseId })
      : await supabase.rpc("observer_missed_work", { p_student_id: studentId, p_course_id: courseId });
  // The grades still show if this can't be read.
  return error ? [] : parseMissedLeft(data);
}

/** How the practice looks and what it lends: the class's Quest look with Salty (unless they chose the plain look), and the test's calculator. */
export async function getMissedLook(periodTestId: string): Promise<{ salty: boolean; calculator: Calculator }> {
  await io();
  const supabase = await createClient();
  const user = await getCurrentUser();
  const [test, profile] = await Promise.all([
    supabase.from("assessment_assignments").select("calculator, classes(courses(game_quest))").eq("id", periodTestId).maybeSingle(),
    supabase.from("profiles").select("practice_plain_look").eq("id", user?.id ?? "").maybeSingle(),
  ]);
  const klass = test.data?.classes as unknown as { courses?: { game_quest?: boolean } | null } | null | undefined;
  return {
    salty: klass?.courses?.game_quest === true && profile.data?.practice_plain_look !== true,
    calculator: isCalculator(test.data?.calculator) ? test.data.calculator : "off",
  };
}
