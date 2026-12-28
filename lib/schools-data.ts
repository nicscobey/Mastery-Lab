import { cache } from "react";
import { io } from "next/cache";
import { phoneClient } from "@/lib/hand-in/phone-db";
import { NOTHING_FIXED, toLook, toMySchools, NO_SCHOOL, type FixedChoices, type MySchools, type SchoolChoices, type SchoolLook } from "@/lib/schools";
import { createClient } from "@/lib/supabase/server";

// What pages read about the school (docs/many-schools-design.md). Every
// function in the database answers only for the school being used.

export const getMySchools = cache(async (): Promise<MySchools | null> => {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_schools");
  // Null: no answer. Not "no school", which would take an admin's pages away.
  if (error) {
    console.error("my_schools failed", error.code, error.message);
    return null;
  }
  return data ? toMySchools(data) : NO_SCHOOL;
});

/** A school's own sign-in page, before anyone has signed in. Null: no school has that address. */
export const getSchoolAt = cache(async (slug: string): Promise<{ look: SchoolLook; phone: string; email: string } | null> => {
  await io();
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return null;
  const { data, error } = await phoneClient().rpc("school_office_contact", { p_slug: slug });
  if (error) throw new Error("Could not load the school.");
  const o = data as { look?: unknown; phone?: string; email?: string } | null;
  const look = toLook(o?.look);
  return look && { look, phone: o?.phone ?? "", email: o?.email ?? "" };
});

export type SchoolSettings = { look: SchoolLook; name: string; shortName: string; slug: string | null; timeZone: string; choices: SchoolChoices; canUndo: boolean };

/** Admin › Your school. Admins only. */
export async function getSchoolSettings(): Promise<SchoolSettings> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("school_settings");
  const r = data as { look: unknown; name: string; short_name: string; slug: string | null; time_zone: string; choices: SchoolChoices; undo: boolean } | null;
  const look = toLook(r?.look);
  if (error || !r || !look) throw new Error("Could not load your school.");
  return { look, name: r.name, shortName: r.short_name, slug: r.slug, timeZone: r.time_zone, choices: r.choices, canUndo: r.undo };
}

/** Which of a class's settings its school keeps the same everywhere. */
export async function getFixedChoices(courseId: string): Promise<FixedChoices> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_choices_fixed", { p_course_id: courseId });
  if (error) throw new Error("Could not load your class's settings.");
  return { ...NOTHING_FIXED, ...(data as FixedChoices | null) };
}

/** A class of theirs at their other school, when its address was opened from this one. */
export async function getClassElsewhere(id: string): Promise<{ school: SchoolLook; className: string } | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("class_elsewhere", { p_id: id });
  const school = toLook(data);
  return school && { school, className: (data as { class: string }).class };
}
