import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// The Admin page (docs/roles-design.md §2): the school's teachers and the
// teacher invitations. Admins read these through RLS (user_roles,
// profiles and teacher_invitations each let an admin see every row; the
// code's hash is never granted).

export type AdminTeacher = { id: string; name: string; email: string | null; since: string };
export type AdminInvite = { id: string; email: string; createdAt: string; expiresAt: string };
export type AdminFamilyLink = { parentId: string; parentName: string; studentId: string; studentName: string; since: string };

export async function getAdminPage(): Promise<{ teachers: AdminTeacher[]; waiting: AdminInvite[]; links: AdminFamilyLink[] }> {
  await io();
  const supabase = await createClient();
  const [roles, invites, links] = await Promise.all([
    supabase.from("user_roles").select("user_id, granted_at, invitation_id").eq("role", "teacher"),
    supabase
      .from("teacher_invitations")
      .select("id, email, created_at, expires_at, accepted_at, accepted_by, revoked_at")
      .order("created_at", { ascending: false }),
    supabase.from("parent_links").select("parent_id, student_id, created_at"),
  ]);
  if (roles.error) throw new Error(roles.error.message);
  if (invites.error) throw new Error(invites.error.message);
  if (links.error) throw new Error(links.error.message);
  const ids = [
    ...new Set([...roles.data.map((r) => r.user_id as string), ...links.data.flatMap((l) => [l.parent_id as string, l.student_id as string])]),
  ];
  const profiles = ids.length
    ? await supabase.from("profiles").select("id, display_name").in("id", ids)
    : { data: [] as { id: string; display_name: string }[], error: null };
  if (profiles.error) throw new Error(profiles.error.message);
  const nameOf = new Map(profiles.data.map((p) => [p.id as string, p.display_name as string]));
  const emailOf = new Map(invites.data.filter((i) => i.accepted_by).map((i) => [i.accepted_by as string, i.email as string]));
  const now = Date.now();
  return {
    teachers: roles.data
      .map((r) => ({
        id: r.user_id as string,
        name: nameOf.get(r.user_id as string) ?? "Teacher",
        email: emailOf.get(r.user_id as string) ?? null,
        since: r.granted_at as string,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    links: links.data
      .map((l) => ({
        parentId: l.parent_id as string,
        parentName: nameOf.get(l.parent_id as string) ?? "Observer",
        studentId: l.student_id as string,
        studentName: nameOf.get(l.student_id as string) ?? "Student",
        since: l.created_at as string,
      }))
      .sort((a, b) => a.studentName.localeCompare(b.studentName) || a.parentName.localeCompare(b.parentName)),
    waiting: invites.data
      .filter((i) => !i.accepted_at && !i.revoked_at && new Date(i.expires_at as string).getTime() > now)
      .map((i) => ({ id: i.id as string, email: i.email as string, createdAt: i.created_at as string, expiresAt: i.expires_at as string })),
  };
}
