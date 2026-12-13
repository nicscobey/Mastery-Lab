"use server";

import { revalidatePath } from "next/cache";
import { isUuid } from "@/lib/classes";
import { explain } from "@/lib/db-errors";
import { MAX_PRINT, type PrintMode, type PrintOptions } from "@/lib/print";
import { createClient } from "@/lib/supabase/server";

// Printing assessments (docs/one-page-builder-design.md §11): saving a print
// set (the database draws every version), and typing a student's paper score.

export async function createPrintSet(
  courseId: string,
  testId: string,
  mode: PrintMode,
  count: number,
  options: PrintOptions,
): Promise<{ error?: string; setId?: string }> {
  if (!isUuid(courseId) || !isUuid(testId)) return { error: "Invalid request." };
  if (mode !== "same" && mode !== "versions") return { error: "Choose the same version or different versions." };
  if (!Number.isInteger(count) || count < 1 || count > MAX_PRINT) return { error: `Print from 1 to ${MAX_PRINT}.` };
  // "Same version" is one copy; the printer's own dialog makes more.
  if (mode === "same") count = 1;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_print_set", {
    p_assessment_id: testId,
    p_mode: mode,
    p_count: count,
    p_options: options,
  });
  if (error) return { error: explain(error) };
  revalidatePath(`/classes/${courseId}/tests/${testId}`);
  return { setId: data as string };
}

export type PaperScoreState = { error?: string; saved?: boolean } | undefined;

export async function recordPaperScore(
  courseId: string,
  periodTestId: string,
  studentId: string,
  _previous: PaperScoreState,
  formData: FormData,
): Promise<PaperScoreState> {
  if (!isUuid(courseId) || !isUuid(periodTestId) || !isUuid(studentId)) return { error: "Invalid request." };
  const raw = String(formData.get("percent") ?? "").trim();
  const percent = Number(raw);
  if (raw === "" || !Number.isFinite(percent) || percent < 0 || percent > 100) return { error: "Enter a score from 0 to 100 percent." };
  const versionRaw = String(formData.get("version") ?? "").trim();
  const version = versionRaw === "" ? null : Number(versionRaw);
  if (version !== null && (!Number.isInteger(version) || version < 1)) return { error: "A version is a whole number, 1 or more." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("record_paper_score", {
    p_assignment_id: periodTestId,
    p_student_id: studentId,
    p_score_percent: percent,
    p_version: version,
  });
  if (error) return { error: explain(error) };
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/");
  return { saved: true };
}
