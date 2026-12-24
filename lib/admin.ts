import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Admin › People: the teacher invitations still waiting (docs/roles-design.md
// §2). Admins read these through RLS; the code's hash is never granted.

export type AdminInvite = { id: string; email: string; createdAt: string; expiresAt: string };

/** Oldest first, so the one that stops working soonest is on top. */
export async function getWaitingInvites(): Promise<AdminInvite[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("teacher_invitations")
    .select("id, email, created_at, expires_at")
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("expires_at");
  if (error) throw new Error(error.message);
  return data.map((i) => ({ id: i.id as string, email: i.email as string, createdAt: i.created_at as string, expiresAt: i.expires_at as string }));
}
