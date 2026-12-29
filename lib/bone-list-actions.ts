"use server";

import { revalidatePath } from "next/cache";
import { requireTeacher } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { explain, RELOAD } from "@/lib/db-errors";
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
