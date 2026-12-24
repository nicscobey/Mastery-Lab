"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Admin › Teachers (docs/roles-design.md §2). The database checks the admin
// role; a new invitation for an email cancels any it still has waiting.

export type InviteResult = { email?: string; code?: string; error?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function inviteTeacher(_prev: InviteResult, form: FormData): Promise<InviteResult> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 320) return { error: "Enter the teacher's school email address, like name@school.org." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_teacher_invite", { p_email: email });
  if (error) return { error: explain(error) };
  revalidatePath("/admin", "layout");
  return { email, code: data as string };
}

export async function cancelInvite(id: string): Promise<{ error?: string }> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_teacher_invite", { p_invitation_id: id });
  if (error) return { error: explain(error) };
  revalidatePath("/admin", "layout");
  return {};
}

/** Only admins unlink a parent (as in Canvas). */
export async function removeFamilyLink(parentId: string, studentId: string): Promise<{ error?: string }> {
  if (!isUuid(parentId) || !isUuid(studentId)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_parent_link", { p_parent_id: parentId, p_student_id: studentId });
  if (error) return { error: explain(error) };
  revalidatePath("/admin", "layout");
  return {};
}
