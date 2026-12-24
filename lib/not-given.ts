import { rowsFor } from "@/lib/supabase/rows";
import type { createClient } from "@/lib/supabase/server";

/** Who wasn't given which of these assignments, as "assignment:student". They aren't counted, listed, or "Not started". */
export async function notGivenIn(supabase: Awaited<ReturnType<typeof createClient>>, assignmentIds: string[]) {
  const rows = await rowsFor(assignmentIds, (some) =>
    supabase.from("work_not_given").select("assignment_id, student_id").in("assignment_id", some).order("assignment_id").order("student_id"),
  );
  return { data: new Set((rows.data ?? []).map((r) => `${r.assignment_id}:${r.student_id}`)), error: rows.error };
}
