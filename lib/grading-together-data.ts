import { getClassAccess } from "@/lib/class-access";
import { requireTeacher } from "@/lib/auth";
import type { Together } from "@/lib/grading-together";
import { createClient } from "@/lib/supabase/server";

/** Who grades in this class; null when one person teaches it, so nothing about "who" shows. */
export async function getTogether(courseId: string): Promise<Together | null> {
  const [user, access] = await Promise.all([requireTeacher(), getClassAccess(courseId)]);
  if (!access?.shared) return null;
  const { data, error } = await (await createClient()).rpc("class_teacher_names", { p_course_id: courseId });
  if (error) throw new Error("Could not load this class's teachers.");
  return { me: user.id, names: Object.fromEntries(((data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name])) };
}
