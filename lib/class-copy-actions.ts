"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth";
import { copyKey } from "@/lib/class-copy";
import { isUuid } from "@/lib/classes";
import { RELOAD, explain } from "@/lib/db-errors";
import { classUnitsPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

// Copying a past class, some of its units or one thing into another class,
// and taking the copy back (docs/school-years-design.md §6). copy_class checks
// that both are the teacher's own.

export type CopyWhat = { units?: string[] | null; item?: string | null; dates: boolean };

/** Copies, then opens the class it went into, where a note says what came. */
export async function copyClass(fromId: string, courseId: string, what: CopyWhat): Promise<{ error?: string }> {
  await requireTeacher();
  const ids = [fromId, courseId, ...(what.units ?? []), ...(what.item ? [what.item] : [])];
  if (!ids.every(isUuid)) return { error: RELOAD };
  if (what.units && what.units.length === 0) return { error: "Pick at least one unit." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("copy_class", {
    p_from_id: fromId, p_course_id: courseId, p_unit_ids: what.units ?? null, p_with_dates: what.dates, p_activity_ids: what.item ? [what.item] : null,
  });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  redirect(classUnitsPath(courseId));
}

export async function undoCopy(copyId: string): Promise<{ error?: string }> {
  await requireTeacher();
  if (!isUuid(copyId)) return { error: RELOAD };
  const { error } = await (await createClient()).rpc("undo_class_copy", { p_copy_id: copyId });
  if (error) return { error: explain(error) };
  revalidatePath("/", "layout");
  return {};
}

/** Puts away "Copied from…", or Home's card about new classes. */
export async function putAwayNote(keys: string[]): Promise<{ error?: string }> {
  await requireTeacher();
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > 50 || !keys.every((k) => isUuid(k.replace(/^copy:/, "")))) return { error: RELOAD };
  const supabase = await createClient();
  const all = await Promise.all(keys.map((k) => supabase.rpc("dismiss_from_home", { p_kind: "newclass", p_item_key: k, p_shown: {} })));
  const failed = all.find((r) => r.error);
  if (failed?.error) return { error: explain(failed.error) };
  revalidatePath("/", "layout");
  return {};
}
export const putAwayCopyNote = async (copyId: string) => putAwayNote([copyKey(copyId)]);
