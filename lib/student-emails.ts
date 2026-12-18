import type { createClient } from "@/lib/supabase/server";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The sign-in emails of the teacher's own active students (public.student_emails).
 * Read only; if it can't be read, no emails (the page shows names, and
 * "Message" says what's missing) rather than failing the page.
 */
export async function getStudentEmails(supabase: Client, studentIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(studentIds)];
  for (let i = 0; i < ids.length; i += 2000) {
    const { data, error } = await supabase.rpc("student_emails", { p_student_ids: ids.slice(i, i + 2000) });
    if (error) return new Map();
    for (const r of (data ?? []) as { student_id: string; email: string }[]) out.set(r.student_id, r.email);
  }
  return out;
}
