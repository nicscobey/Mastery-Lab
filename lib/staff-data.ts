import { cache } from "react";
import { io } from "next/cache";
import { toLook } from "@/lib/schools";
import type { StaffHelp, StaffNote, StaffPerson, StaffSchool } from "@/lib/staff";
import { createClient } from "@/lib/supabase/server";

// Reads for the STEMwise staff pages (docs/many-schools-design.md §7). Each
// function in the database is for staff only.

type Row = Record<string, unknown>;

function toStaffSchool(r: Row): StaffSchool | null {
  const look = toLook(r);
  if (!look) return null;
  return {
    ...look,
    slug: (r.slug as string | null) ?? null,
    timeZone: r.time_zone as string,
    emailDomains: (r.email_domains as string[] | null) ?? [],
    agreement: r.agreement_on ? { on: r.agreement_on as string, file: (r.agreement_file as string | null) ?? null } : null,
    openedAt: (r.opened_at as string | null) ?? null,
    off: r.off_at ? { at: r.off_at as string, reason: (r.off_reason as string | null) ?? "" } : null,
    mine: r.mine === true,
    admins: ((r.admins ?? []) as Row[]).map((a) => ({ name: a.name as string, email: a.email as string, me: a.me === true, lastHere: (a.last_here as string | null) ?? null })),
    invited: ((r.invited ?? []) as Row[]).map((i) => ({ id: i.id as string, email: i.email as string, until: i.until as string })),
    teachers: Number(r.teachers),
    students: Number(r.students),
    people: Number(r.people),
    classes: Number(r.classes),
    lastUsed: (r.last_used as string | null) ?? null,
    bytes: Number(r.bytes ?? 0),
  };
}

/** Every school, and the space all files take. */
export const getStaffSchools = cache(async (): Promise<{ schools: StaffSchool[]; bytes: number }> => {
  await io();
  const { data, error } = await (await createClient()).rpc("staff_schools");
  if (error) throw new Error("Could not load the schools.");
  const { schools, bytes } = data as { schools: Row[]; bytes: number };
  return { schools: schools.flatMap((s) => toStaffSchool(s) ?? []), bytes: Number(bytes) };
});

export async function getStaffPeople(): Promise<StaffPerson[]> {
  await io();
  const { data, error } = await (await createClient()).rpc("staff_list");
  if (error) throw new Error("Could not load the staff.");
  return data as StaffPerson[];
}

export async function getStaffRecord(schoolId: string | null = null): Promise<StaffNote[]> {
  await io();
  const { data, error } = await (await createClient()).rpc("staff_record_list", { p_school_id: schoolId });
  if (error) throw new Error("Could not load the record.");
  return ((data ?? []) as Row[]).map((r) => ({
    id: Number(r.id),
    who: (r.who as string | null) ?? null,
    school: r.school_id ? ((r.school as string | null) ?? "") : null,
    what: r.what as string,
    detail: (r.detail as Record<string, unknown> | null) ?? {},
    at: r.at as string,
  }));
}

/** What the schools' admins passed on. */
export async function getStaffHelp(): Promise<StaffHelp[]> {
  await io();
  const { data, error } = await (await createClient()).rpc("staff_help");
  if (error) throw new Error("Could not load the problems and ideas.");
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id as string,
    school: r.school as string,
    role: r.role as StaffHelp["role"],
    kind: r.kind as StaffHelp["kind"],
    body: r.body as string,
    page: r.page as string,
    using: [r.browser, r.screen].filter(Boolean).join(", "),
    passedAt: r.passed_at as string,
    passedBy: (r.passed_by as string | null) ?? null,
    doneAt: (r.done_at as string | null) ?? null,
  }));
}
