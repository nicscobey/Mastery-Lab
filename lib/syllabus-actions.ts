"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { richToPlain, sanitizeRich } from "@/lib/rich-text-levels";
import { createClient } from "@/lib/supabase/server";

// The Syllabus tab (R4): its text, saved as the teacher types, and its
// options (Show to students, and which filled-in blocks it shows). Each RPC
// checks the class is the teacher's (migration 20270126120000).

export type SyllabusResult = { error?: string; retry?: boolean };

const OUT_OF_DATE = "Something on this page is out of date. Reload the page and try again.";
const MAX_LENGTH = 500_000;

function plain(error: { code?: string; message: string }): SyllabusResult {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && error.code === "22023") return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  return { error: "Couldn't save. Check your connection.", retry: true };
}

function refresh(courseId: string) {
  revalidatePath(`/classes/${courseId}/syllabus`);
}

export async function saveSyllabus(courseId: string, html: string): Promise<SyllabusResult> {
  await requireTeacher();
  if (!isUuid(courseId) || typeof html !== "string") return { error: OUT_OF_DATE, retry: false };
  const clean = sanitizeRich(html, "full");
  if (clean.length > MAX_LENGTH) return { error: "The syllabus is too long to save. Move some of it into a resource.", retry: false };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_syllabus", {
    p_course_id: courseId,
    p_body_html: clean,
    p_body_text: richToPlain(clean, "full").slice(0, 200_000),
  });
  if (error) return plain(error);
  refresh(courseId);
  return {};
}

export type SyllabusOptions = { visible?: boolean; showGrading?: boolean; showLate?: boolean; showUnits?: boolean };

export async function setSyllabusOptions(courseId: string, options: SyllabusOptions): Promise<SyllabusResult> {
  await requireTeacher();
  if (!isUuid(courseId) || !options || typeof options !== "object") return { error: OUT_OF_DATE, retry: false };
  const flag = (v: unknown) => (typeof v === "boolean" ? v : null);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_syllabus_options", {
    p_course_id: courseId,
    p_visible: flag(options.visible),
    p_show_grading: flag(options.showGrading),
    p_show_late: flag(options.showLate),
    p_show_units: flag(options.showUnits),
  });
  if (error) return plain(error);
  refresh(courseId);
  return {};
}
