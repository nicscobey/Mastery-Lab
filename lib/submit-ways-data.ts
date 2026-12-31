import { cache } from "react";
import { io } from "next/cache";
import { isSubmitBy, type SubmitBy } from "@/lib/submit-by";
import { createClient } from "@/lib/supabase/server";

/**
 * What isn't simply online, for the person signed in: by the work in the
 * period (students and observers) and by the class item (teachers). Everything
 * else that's submitted is online (submitByOf).
 */
export const getSubmitWays = cache(async (): Promise<ReadonlyMap<string, SubmitBy>> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_ways");
  // Never a guess: a paper hand-in called online would send students the wrong way.
  if (error) throw new Error("Could not load how work is submitted.");
  return new Map(((data ?? []) as { activity_id: string; assignment_id: string | null; submit_by: string }[]).flatMap((r) => (isSubmitBy(r.submit_by) ? [[r.assignment_id ?? r.activity_id, r.submit_by] as const] : [])));
});

/** A class's papers still to check in, by class item (from the day before each is due). */
export async function getPapersToCheckIn(courseId: string): Promise<Record<string, number>> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("papers_to_check_in", { p_course_id: courseId });
  if (error) throw new Error("Could not load the papers to check in.");
  return Object.fromEntries(((data ?? []) as { activity_id: string; waiting: number }[]).map((r) => [r.activity_id, Number(r.waiting)]));
}
