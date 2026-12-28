import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

/** Whether this lab assignment is open to the signed-in student. False if it can't be checked. */
export async function isAssigned(labId: string, assignmentId: string): Promise<boolean> {
  if (!isUuid(assignmentId)) return false;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("my_lab_assignments")
    .select("lab_assignment_id")
    .eq("lab_assignment_id", assignmentId)
    .eq("lab_id", labId)
    .maybeSingle();
  return !error && data !== null;
}

/** Whether this is an attempt of the student's own at this lab: work they were assigned. False if it can't be checked. */
export async function isOwnAttempt(labId: string, attemptId: string, studentId: string): Promise<boolean> {
  if (!isUuid(attemptId)) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.from("lab_attempts").select("id").eq("id", attemptId).eq("student_id", studentId).eq("lab_id", labId).maybeSingle();
  return !error && data !== null;
}
