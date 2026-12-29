"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD, TRY_AGAIN } from "@/lib/db-errors";
import { parseList, type BoneList } from "@/lib/labs/dissection/bones";
import { sizeOf } from "@/lib/labs/dissection/choose-bones";
import { classBones } from "@/lib/labs/dissection/class-list";
import { createClient } from "@/lib/supabase/server";

// A class's bone list (docs/labs/dissection-lab.md). The database checks that
// the class's settings are the caller's to change, and the list's shape.

export async function saveBoneList(courseId: string, list: BoneList): Promise<{ error?: string }> {
  await requireTeacher();
  const clean = parseList(list);
  if (!isUuid(courseId) || !clean) return { error: RELOAD };
  if (sizeOf(clean).bones === 0) return { error: "Nothing is on this list. Check at least one bone, then save." };
  const { error } = await (await createClient()).rpc("save_bone_list", { p_course_id: courseId, p_list: clean });
  if (error) return { error: explain(error) };
  revalidatePath(`/classes/${courseId}`, "layout");
  revalidatePath("/labs", "layout");
  return {};
}

/** The bone labs that are assigned now, and how many students have started: said before a change is saved. */
export async function boneListUse(courseId: string): Promise<{ assigned: number; students: number } | null> {
  await requireTeacher();
  if (!isUuid(courseId)) return null;
  return classBones(courseId).then(({ assigned, students }) => ({ assigned, students }), () => null);
}

/** A class's list, for adding a bone lab to it. `picked` false: nobody has yet, so it's Standard. */
export type ClassList = { list: BoneList; picked: boolean; canChange: boolean; assigned: number; students: number };

/** The lists of the classes a lab is about to go in. */
export async function boneListsOf(courseIds: string[]): Promise<{ error?: string; lists?: Record<string, ClassList> }> {
  await requireTeacher();
  if (!Array.isArray(courseIds) || courseIds.length > 50 || !courseIds.every(isUuid)) return { error: RELOAD };
  try {
    const got = await Promise.all(courseIds.map(async (id) => [id, { ...(await classBones(id)), canChange: Boolean((await getClassAccess(id))?.canChangeSettings) }] as const));
    return { lists: Object.fromEntries(got) };
  } catch {
    return { error: TRY_AGAIN };
  }
}
