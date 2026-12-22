import { io } from "next/cache";
import { DEFAULT_LETTERS, toLetters, toOwnLetters, type Letters, type OwnLetters } from "@/lib/letters";
import { rulesText, toRules } from "@/lib/semesters";
import { createClient } from "@/lib/supabase/server";

export type GradingClass = {
  id: string;
  name: string;
  teacher: string;
  /** How many students, never who. */
  students: number;
  /** Its teacher shows letters. */
  letters: boolean;
  /** An admin gave it different settings. */
  own: boolean;
  settings: OwnLetters;
  draft: OwnLetters | null;
};
export type AdminGrading = { settings: Letters; draft: Letters | null; classes: GradingClass[] };

/** The Admin page's Grading section. The database refuses anyone who isn't an admin. */
export async function getAdminGrading(): Promise<AdminGrading> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_grading");
  if (error || !data) throw new Error("Could not load the school's grading settings.");
  const raw = data as { settings: unknown; draft: unknown; classes: Record<string, unknown>[] };
  return {
    settings: toLetters(raw.settings) ?? DEFAULT_LETTERS,
    draft: toLetters(raw.draft),
    classes: raw.classes.map((c) => ({
      id: String(c.id),
      name: String(c.name),
      teacher: String(c.teacher ?? "Teacher"),
      students: Number(c.students),
      letters: c.letters === true,
      own: c.own === true,
      settings: toOwnLetters(c.settings),
      draft: c.draft ? toOwnLetters(c.draft) : null,
    })),
  };
}

export type CourseGrading = Letters & { show: boolean; own: boolean; /** How its semesters work, in words; empty without semesters. */ semesters: string[] };

/** What a class uses, for its teacher's Class settings. */
export async function getCourseGrading(courseId: string): Promise<CourseGrading> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("course_grading_view", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load this class's letter grades.");
  const raw = data as { show_letters: boolean; own: boolean; semesters: unknown; terms: unknown };
  return { ...(toLetters(data) ?? DEFAULT_LETTERS), show: raw.show_letters !== false, own: raw.own === true, semesters: raw.terms ? rulesText(toRules(raw.semesters)) : [] };
}
