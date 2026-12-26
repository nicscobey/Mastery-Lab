"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { colorFrom, type ChoiceClass, type ClassChoice, type SchoolChoices } from "@/lib/schools";
import { createClient } from "@/lib/supabase/server";

// Changing schools, and Admin › Your school (docs/many-schools-design.md).
// The database checks who is asking, every time.

type Done = { error?: string };

export async function chooseSchool(id: string): Promise<Done> {
  if (!isUuid(id)) return { error: RELOAD };
  const supabase = await createClient();
  const { error } = await supabase.rpc("choose_school", { p_school_id: id });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}

/** Hand-ins waiting at each of their schools, asked when the list opens. */
export async function schoolsWaiting(): Promise<Record<string, number>> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("schools_waiting");
  return (data as Record<string, number> | null) ?? {};
}

/** `logo`: a small PNG as base64, "" to remove the one there, null to keep it. */
export async function saveSchoolLook(look: { name: string; short: string; color: string | null; logo: string | null }): Promise<Done> {
  const name = String(look?.name ?? "").trim();
  if (!name) return { error: "Enter the school's name." };
  const color = look.color === null ? null : colorFrom(String(look.color));
  if (look.color !== null && !color) return { error: "That isn't a color code. It looks like #6B1A2B." };
  if (look.logo && (typeof look.logo !== "string" || look.logo.length > 500_000)) return { error: "That picture is too big. Try a smaller one." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_school_look", {
    p_name: name,
    p_short_name: String(look.short ?? "").trim(),
    p_color: color,
    p_logo: look.logo || null,
    p_remove_logo: look.logo === "",
  });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}

type RawClass = { choice: ClassChoice; course_id: string; class: string; teacher: string };
const toClasses = (raw: unknown): ChoiceClass[] => ((raw ?? []) as RawClass[]).map((c) => ({ choice: c.choice, courseId: c.course_id, className: c.class, teacher: c.teacher }));

/** The classes a save would change, before it's saved. */
export async function checkSchoolChoices(choices: SchoolChoices): Promise<{ classes?: ChoiceClass[]; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("check_school_choices", { p_choices: choices });
  return error ? { error: explain(error) } : { classes: toClasses(data) };
}

export async function saveSchoolChoices(choices: SchoolChoices): Promise<{ classes?: ChoiceClass[]; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_school_choices", { p_choices: choices });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return { classes: toClasses(data) };
}

export async function undoSchoolChoices(): Promise<Done> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("undo_school_choices");
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}
