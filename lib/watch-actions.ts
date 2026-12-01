"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

/** Clears a student's current watch flags (one assignment, or the cross-review speed flag). */
export async function dismissWatch(studentId: string, assignmentId: string | null): Promise<{ error?: string } | undefined> {
  if (!isUuid(studentId) || (assignmentId !== null && !isUuid(assignmentId))) return { error: "Invalid request." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_watch", { p_student_id: studentId, p_assignment_id: assignmentId });
  if (error) return { error: "That couldn't be dismissed. Please try again." };
  revalidatePath("/");
  return undefined;
}
