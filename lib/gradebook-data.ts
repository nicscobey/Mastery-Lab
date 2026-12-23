import { io } from "next/cache";
import type { CourseDefaults, DefaultsKind, GradebookCategory } from "@/lib/gradebook";
import { toLatePolicyState, type LatePolicyState } from "@/lib/late-policy";
import { createClient } from "@/lib/supabase/server";

// Reads for Class settings › Gradebook & defaults (docs/one-page-builder-design.md
// §9). RLS keeps every row to the signed-in teacher's own classes; the two
// functions refuse anyone else's. Call after requireTeacher(), inside <Suspense>.

export type GradebookSettings = {
  weighted: boolean;
  /** The switch, as changed and waiting to be used; null = nothing waits. */
  weightedDraft: boolean | null;
  categories: GradebookCategory[];
  defaults: CourseDefaults;
  drafts: Record<DefaultsKind, number>;
};

export async function getGradebookSettings(courseId: string): Promise<GradebookSettings> {
  await io();
  const supabase = await createClient();
  const [course, categories, items, defaults, drafts, weightedDraft] = await Promise.all([
    supabase.from("courses").select("weighted_categories").eq("id", courseId).single(),
    supabase.from("gradebook_categories").select("id, name, weight, weight_draft, position, drop_lowest, drop_draft").eq("course_id", courseId).order("position"),
    supabase.from("activities").select("category_id").eq("course_id", courseId).not("category_id", "is", null).limit(5000),
    supabase.rpc("course_defaults_of", { p_course_id: courseId }),
    supabase.rpc("course_draft_counts", { p_course_id: courseId }),
    supabase.from("course_weight_drafts").select("weighted").eq("course_id", courseId).maybeSingle(),
  ]);
  if (course.error || categories.error || items.error || defaults.error || drafts.error || weightedDraft.error) {
    throw new Error("Could not load the gradebook settings.");
  }
  const counts = new Map<string, number>();
  for (const row of items.data ?? []) counts.set(row.category_id as string, (counts.get(row.category_id as string) ?? 0) + 1);
  return {
    weighted: Boolean(course.data.weighted_categories),
    weightedDraft: weightedDraft.data ? Boolean(weightedDraft.data.weighted) : null,
    categories: (categories.data ?? []).map((c) => ({
      id: c.id as string,
      name: c.name as string,
      weight: Number(c.weight),
      weightDraft: c.weight_draft === null ? null : Number(c.weight_draft),
      items: counts.get(c.id as string) ?? 0,
      drop: Number(c.drop_lowest),
      dropDraft: c.drop_draft === null ? null : Number(c.drop_draft),
    })),
    defaults: defaults.data as CourseDefaults,
    drafts: drafts.data as Record<DefaultsKind, number>,
  };
}

/** The class's course defaults for the assign forms; null if they can't be read (the forms keep their own). */
export async function getCourseDefaults(courseId: string): Promise<CourseDefaults | null> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("course_defaults_of", { p_course_id: courseId });
  return error ? null : (data as CourseDefaults);
}

/** The class late and missing policy for Class settings (late_policy_of). */
export async function getLatePolicy(courseId: string): Promise<LatePolicyState> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("late_policy_of", { p_course_id: courseId });
  if (error) throw new Error("Could not load the late work policy.");
  return toLatePolicyState(data);
}
