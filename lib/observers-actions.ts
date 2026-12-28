"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, TRY_AGAIN, explain } from "@/lib/db-errors";
import { isEmail, isRelation, type AddedToAccount, type MadeInvitation, type NewInvitation, type OfficeStudent, type Relation } from "@/lib/observers";
import { createClient } from "@/lib/supabase/server";

// The school office's page (docs/observers-design.md). The database checks
// that the caller is office staff or an admin, every time.

type Done = { error?: string };
type RawMade = { status: "invited" | "added"; id: string; name: string; email: string | null; code: string; expires_at: string; students: string[]; waiting: string[] };

const toMade = (r: RawMade): MadeInvitation => ({ id: r.id, name: r.name, email: r.email, code: r.code, expiresAt: r.expires_at, students: r.students, waiting: r.waiting });

async function call(fn: string, args: Record<string, unknown>): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: explain(error) };
  revalidatePath("/observers");
  // The same people are in Admin, on a person's page and under School office.
  revalidatePath("/admin", "layout");
  return {};
}

export async function findStudents(query: string): Promise<{ students: OfficeStudent[]; error?: undefined } | { students?: undefined; error: string }> {
  const q = String(query ?? "").trim().slice(0, 100);
  if (!q) return { students: [] };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("office_students", { p_query: q });
  return error ? { error: explain(error) } : { students: data as OfficeStudent[] };
}

export type MakeResult = { made: MadeInvitation[]; added: AddedToAccount[]; error?: undefined } | { made?: undefined; added?: undefined; error: string };

/** Up to 500, all or none. */
export async function makeInvitations(rows: NewInvitation[]): Promise<MakeResult> {
  const ok =
    Array.isArray(rows) && rows.length > 0 && rows.length <= 500 &&
    rows.every((r) => typeof r?.name === "string" && typeof r.email === "string" && Array.isArray(r.students) && r.students.every(isUuid) && Array.isArray(r.waiting) && r.waiting.every((w) => typeof w === "string"));
  if (!ok) return { error: RELOAD };
  const one = rows.length === 1;
  if (!rows.every((r) => isRelation(r.relation))) return { error: one ? "Choose who they are to the student." : "Choose who the observers are to the students." };
  if (one && !rows[0].name.trim()) return { error: "Enter the observer's name." };
  if (one && rows[0].email.trim() && !isEmail(rows[0].email.trim())) return { error: "That email address doesn't look right. Check it, or leave it empty." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invite_observers", { p_rows: rows.map(({ name, email, students, waiting, relation }) => ({ name, email, students, waiting, relation })) });
  if (error) {
    if (error.message.includes("is the student's own")) return { error: "That's the student's own email. Enter the observer's." };
    return { error: explain(error) };
  }
  const out = data as RawMade[];
  revalidatePath("/observers");
  return {
    made: out.filter((r) => r.status === "invited").map(toMade),
    added: out.filter((r) => r.status === "added").map(({ name, students, waiting }) => ({ name, students, waiting })),
  };
}

/** A new code for the same people; the old one stops working. */
export async function remakeInvitation(id: string): Promise<{ made: MadeInvitation; error?: undefined } | { made?: undefined; error: string }> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remake_observer_invitation", { p_id: id });
  if (error || !data) return { error: error ? explain(error) : RELOAD };
  revalidatePath("/observers");
  return { made: toMade(data as RawMade) };
}

export async function cancelInvitation(id: string): Promise<Done> {
  return isUuid(id) ? call("cancel_observer_invitation", { p_id: id }) : { error: RELOAD };
}

/** Adds a student to someone's account, or takes one off. */
export async function setObserverStudent(observerId: string, studentId: string, on: boolean): Promise<Done> {
  return isUuid(observerId) && isUuid(studentId) ? call("set_observer_student", { p_observer_id: observerId, p_student_id: studentId, p_on: on === true }) : { error: RELOAD };
}

/** Takes a student off an invitation (or one who hasn't signed in yet), or puts them back. */
export async function setInvitedStudent(lineId: string, on: boolean): Promise<Done> {
  return isUuid(lineId) ? call("set_invited_student", { p_line_id: lineId, p_on: on === true }) : { error: RELOAD };
}

/** Who someone who has joined is to a student: it decides what they see. */
export async function setObserverRelation(observerId: string, studentId: string, relation: Relation): Promise<Done> {
  return isUuid(observerId) && isUuid(studentId) && isRelation(relation) ? call("set_observer_relation", { p_observer_id: observerId, p_student_id: studentId, p_relation: relation }) : { error: RELOAD };
}

/** The same on an invitation, or for a student who hasn't signed in yet. */
export async function setInvitedRelation(lineId: string, relation: Relation): Promise<Done> {
  return isUuid(lineId) && isRelation(relation) ? call("set_invited_relation", { p_line_id: lineId, p_relation: relation }) : { error: RELOAD };
}

export async function addInvitedStudent(invitationId: string, studentId: string): Promise<Done> {
  return isUuid(invitationId) && isUuid(studentId) ? call("add_invited_student", { p_invitation_id: invitationId, p_student_id: studentId }) : { error: RELOAD };
}

/** "This is the right person": they joined with another address than the one invited. */
export async function confirmObserverEmail(observerId: string): Promise<Done> {
  return isUuid(observerId) ? call("confirm_observer_email", { p_observer_id: observerId }) : { error: RELOAD };
}

export async function makeSignInLink(observerId: string): Promise<{ token: string; expiresAt: string; error?: undefined } | { token?: undefined; error: string }> {
  if (!isUuid(observerId)) return { error: RELOAD };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("make_observer_sign_in_link", { p_observer_id: observerId });
  if (error) return { error: explain(error) };
  const r = data as { token: string; expires_at: string } | null;
  return r ? { token: r.token, expiresAt: r.expires_at } : { error: TRY_AGAIN };
}

// Admin › School office -------------------------------------------------------

export async function addOfficeStaff(_prev: Done & { added?: string }, form: FormData): Promise<Done & { added?: string }> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!isEmail(email)) return { error: "Enter their school email address, like name@school.org." };
  const r = await call("add_office_staff", { p_email: email });
  return r.error ? r : { added: email };
}

export async function removeOfficeStaff(id: string): Promise<Done> {
  return isUuid(id) ? call("remove_office_staff", { p_id: id }) : { error: RELOAD };
}

export async function saveSchoolOffice(_prev: Done & { saved?: boolean }, form: FormData): Promise<Done & { saved?: boolean }> {
  const get = (k: string, most: number) => String(form.get(k) ?? "").trim().slice(0, most);
  const email = get("email", 320);
  if (email && !isEmail(email)) return { error: "That email address doesn't look right." };
  const r = await call("save_school_office", { p_school_name: get("schoolName", 120), p_phone: get("phone", 60), p_email: email });
  return r.error ? r : { saved: true };
}
