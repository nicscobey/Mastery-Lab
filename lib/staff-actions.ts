"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain, type DbError } from "@/lib/db-errors";
import { STAFF } from "@/lib/paths";
import { domainsFrom } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// What STEMwise staff change (docs/many-schools-design.md §7). The database
// checks that they're staff, every time, and writes it in the record.

type Done = { error?: string };

const done = (error: DbError | null): Done => {
  if (error) return { error: explain(error) };
  revalidatePath(STAFF, "layout");
  return {};
};

/** An empty school. Nobody is invited or emailed. */
export async function addSchool(s: { name: string; domains: string; timeZone: string; choicesFrom: string; practice: boolean }): Promise<Done & { id?: string }> {
  if (!String(s.name).trim()) return { error: "Enter the school's name." };
  const { data, error } = await (await createClient()).rpc("staff_add_school", {
    p_name: String(s.name).trim(),
    p_email_domains: domainsFrom(String(s.domains)),
    p_time_zone: s.timeZone,
    p_choices_from: isUuid(s.choicesFrom) ? s.choicesFrom : null,
    p_practice: s.practice === true,
  });
  return { ...done(error), id: (data as string | null) ?? undefined };
}

export async function saveSchool(id: string, s: { name: string; slug: string; domains: string; timeZone: string }): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  if (!String(s.name).trim()) return { error: "Enter the school's name." };
  const { error } = await (await createClient()).rpc("staff_save_school", {
    p_school_id: id,
    p_name: String(s.name).trim(),
    p_slug: String(s.slug).trim().toLowerCase(),
    p_email_domains: domainsFrom(String(s.domains)),
    p_time_zone: s.timeZone,
  });
  return done(error);
}

/** After the browser sent the signed copy itself: it can be too big to come through here. */
export async function agreementSaved(): Promise<void> {
  revalidatePath(STAFF, "layout");
}

/** The code shows once: only its hash is kept. Nobody is emailed. */
export async function inviteAdmin(id: string, email: string): Promise<Done & { code?: string }> {
  if (!isUuid(id)) return { error: RELOAD };
  const { data, error } = await (await createClient()).rpc("staff_invite_admin", { p_school_id: id, p_email: String(email) });
  return { ...done(error), code: (data as string | null) ?? undefined };
}

export async function cancelAdminInvite(id: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  return done((await (await createClient()).rpc("staff_cancel_invite", { p_invitation_id: id })).error);
}

export async function turnSchoolOff(id: string, name: string, reason: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  return done((await (await createClient()).rpc("staff_turn_off", { p_school_id: id, p_name: String(name), p_reason: String(reason) })).error);
}

export async function turnSchoolOn(id: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  return done((await (await createClient()).rpc("staff_turn_on", { p_school_id: id })).error);
}

export async function addStaff(email: string): Promise<Done> {
  return done((await (await createClient()).rpc("staff_add", { p_email: String(email) })).error);
}

export async function removeStaff(id: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  return done((await (await createClient()).rpc("staff_remove", { p_user_id: id })).error);
}

export async function markHelpDone(id: string, isDone: boolean): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  return done((await (await createClient()).rpc("staff_help_done", { p_id: id, p_done: isDone === true })).error);
}
