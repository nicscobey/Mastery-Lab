import { practicePath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

/**
 * The practice page's address, for server actions that only know the practice
 * (its class comes from its `activities` row; RLS: the teacher's own). Falls
 * back to My Classes if it can't be found.
 */
export async function practiceHome(reviewId: string): Promise<string> {
  const supabase = await createClient();
  const { data } = await supabase.from("activities").select("course_id").eq("review_id", reviewId).maybeSingle();
  return data ? practicePath(data.course_id, reviewId) : "/classes";
}
