"use server";

import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { RELOAD, saveError } from "@/lib/db-errors";
import { extraCreditPayload, validPoints, validTarget, type ExtraCreditSettings } from "@/lib/star-extra-credit";
import { createClient } from "@/lib/supabase/server";

// Extra credit for stars (GS3): adds or changes one item. The database checks
// the class, the unit or practice and the category are the teacher's, and
// refuses anything else.

export type ExtraCreditResult = { ok?: boolean; id?: string; error?: string; retry?: boolean };

export async function saveStarExtraCredit(courseId: string, id: string | null, settings: ExtraCreditSettings): Promise<ExtraCreditResult> {
  await requireTeacher();
  if (!isUuid(courseId) || (id !== null && !isUuid(id))) return { error: RELOAD, retry: false };
  for (const key of ["unitId", "reviewId", "categoryId"] as const) {
    const v = settings[key];
    if (v !== undefined && v !== null && !isUuid(v)) return { error: RELOAD, retry: false };
  }
  if (settings.points !== undefined && !validPoints(settings.points)) {
    return { error: "Enter points more than 0 and at most 100 (up to 2 decimals).", retry: false };
  }
  if (settings.starTarget !== undefined && !validTarget(settings.starTarget)) {
    return { error: "Enter a star target from 1 to 10000.", retry: false };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_star_extra_credit", {
    p_course_id: courseId,
    p_id: id,
    p_settings: extraCreditPayload(settings),
  });
  if (error) return saveError(error);
  return { ok: true, id: data as string };
}
