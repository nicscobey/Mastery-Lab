import { cache } from "react";
import { io } from "next/cache";
import { phoneClient } from "@/lib/hand-in/phone-db";
import { createClient } from "@/lib/supabase/server";
import type { OfficeObserver, OfficeStudent, Relation } from "@/lib/observers";

// What the school office's pages and the sign-in pages read
// (docs/observers-design.md). Every function checks who is asking.

export type SchoolOffice = { schoolName: string; phone: string; email: string };

/** The school's name, and how people reach its office. Anyone may read it. */
export const getSchoolOffice = cache(async (): Promise<SchoolOffice> => {
  await io();
  const { data, error } = await phoneClient().rpc("school_office_contact");
  // Never in the way of signing in: without it the page only says "the school office".
  if (error) console.error("school_office_contact failed", error.code, error.message);
  const o = (data ?? {}) as { school_name?: string; phone?: string; email?: string };
  return { schoolName: o.school_name ?? "", phone: o.phone ?? "", email: o.email ?? "" };
});

type RawObserver = {
  kind: "joined" | "invited";
  id: string;
  name: string;
  email: string | null;
  at: string;
  expires_at?: string;
  different_email?: boolean;
  can_link?: boolean;
  students: { id?: string; line_id?: string; name: string }[];
};

export async function getOfficeObservers(): Promise<OfficeObserver[]> {
  await io();
  const supabase = await createClient();
  const [{ data, error }, said] = await Promise.all([supabase.rpc("office_observers"), supabase.rpc("office_observer_relations")]);
  if (error || said.error) throw new Error("Could not load the observers.");
  const { links, lines } = said.data as { links: Record<string, Record<string, Relation>>; lines: Record<string, Relation> };
  return (data as RawObserver[]).map((o) => ({
    kind: o.kind,
    id: o.id,
    name: o.name,
    email: o.email,
    at: o.at,
    expiresAt: o.expires_at ?? null,
    differentEmail: o.different_email === true,
    canLink: o.can_link === true,
    students: o.students.map((s) => ({ studentId: s.id ?? null, lineId: s.line_id ?? null, name: s.name, relation: (s.line_id ? lines[s.line_id] : links[o.id]?.[s.id ?? ""]) ?? null })),
  }));
}

/** Students the office can pick: every one, or the first 12 that match. */
export async function getOfficeStudents(query = ""): Promise<OfficeStudent[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("office_students", { p_query: query });
  if (error) throw new Error("Could not load the students.");
  return data as OfficeStudent[];
}

export type OfficeStaff = { id: string; email: string; name: string | null };

export async function getOfficeStaff(): Promise<OfficeStaff[]> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("office_staff_list");
  if (error) throw new Error("Could not load the office staff.");
  return data as OfficeStaff[];
}
