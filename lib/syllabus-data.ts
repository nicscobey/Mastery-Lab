import { filesFor } from "@/lib/content-files-data";
import { isUuid } from "@/lib/classes";
import type { FileMap } from "@/lib/rich-render";
import { createClient } from "@/lib/supabase/server";
import { toSyllabus, type Syllabus } from "@/lib/syllabus";

// The Syllabus tab's data (R4): syllabus_of checks who's asking (its teacher,
// or a student of the class once it's shown), and the files in it get links
// for that person.

/** The class's syllabus and its files' links; null for a student while it's a draft. */
export async function getSyllabus(courseId: string): Promise<{ syllabus: Syllabus; files: FileMap } | null> {
  if (!isUuid(courseId)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("syllabus_of", { p_course_id: courseId });
  if (error) {
    if (error.code === "42501") return null;
    throw new Error("Could not load the syllabus.");
  }
  const syllabus = toSyllabus(data);
  if (!syllabus) return null;
  return { syllabus, files: await filesFor(supabase, syllabus.html) };
}
