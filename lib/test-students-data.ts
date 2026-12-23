import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The signed-in teacher's Test students (docs/student-view-design.md). A page
 * that asks to see them (createClient({ showTestStudent: true })) tells them
 * apart with this, lists them last and keeps them out of its counts.
 */
export async function testStudentIds(supabase: SupabaseClient): Promise<Set<string>> {
  const { data, error } = await supabase.from("test_students").select("student_id").limit(1000);
  if (error) throw new Error("Could not load the Test students.");
  return new Set((data ?? []).map((r) => r.student_id as string));
}

/** Test students last, whatever the rest of the order. */
export const testLast = (a: { isTest?: boolean }, b: { isTest?: boolean }) => Number(Boolean(a.isTest)) - Number(Boolean(b.isTest));
