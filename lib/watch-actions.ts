"use server";

import { revalidatePath } from "next/cache";
import type { AttentionTarget } from "@/lib/attention";
import { dismissTarget, validTarget } from "@/lib/attention-dismiss";
import { isUuid } from "@/lib/classes";
import { RELOAD } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

/** Clears a student's current watch flags (one assignment, or the cross-review speed flag). */
export async function dismissWatch(studentId: string, assignmentId: string | null): Promise<{ error?: string } | undefined> {
  if (!isUuid(studentId) || (assignmentId !== null && !isUuid(assignmentId))) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("dismiss_watch", { p_student_id: studentId, p_assignment_id: assignmentId });
  if (error) return { error: "That couldn't be dismissed. Please try again." };
  revalidatePath("/");
  return undefined;
}

/** Dismisses one flag of any kind: a watch flag, a missing practice, or inactive in a period. */
export async function dismissFlag(studentId: string, target: AttentionTarget): Promise<{ error?: string } | undefined> {
  if (!isUuid(studentId) || !validTarget(target)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await dismissTarget(supabase, studentId, target);
  if (error) return { error: "That couldn't be dismissed. Please try again." };
  revalidatePath("/classes", "layout");
  revalidatePath("/");
  return undefined;
}
