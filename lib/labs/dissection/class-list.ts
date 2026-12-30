import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/classes";
import { usesBoneList } from "./labs";
import { explain, RELOAD } from "@/lib/db-errors";
import { listSays, parseList, STANDARD, type BoneList } from "./bones";
import { sameList, sizeOf } from "./choose-bones";

/** A class's list and the work that uses it, for its teachers. This is what a class's other bone work reads too (docs/labs/dissection-lab.md, "What follows the list"). */
export async function classBones(courseId: string): Promise<{ list: BoneList; /** False: nobody has picked one, so it's Standard. */ picked: boolean; assigned: number; students: number }> {
  const { data, error } = await (await createClient()).rpc("class_bone_list", { p_course_id: courseId });
  const list = parseList(data?.list);
  if (error || !data || list === undefined) throw new Error("Could not load the class's bone list.");
  return { list: list ?? STANDARD, picked: list !== null, assigned: Number(data.assigned), students: Number(data.students) };
}

/** The bone list a student's lab will use, for its start card: the attempt they carry on with keeps its own (null: the lab's first version). A teacher's Preview from a class has that class's; any other Preview, and the muscle labs, have the Standard one. */
export async function bonesFor(labId: string, assignmentId: string | null, previewClass: string | null = null): Promise<BoneList | null> {
  // Not a class of theirs: as any Preview.
  if (previewClass && isUuid(previewClass) && usesBoneList(labId)) return classBones(previewClass).then((c) => c.list, () => STANDARD);
  if (!assignmentId || !usesBoneList(labId)) return STANDARD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lab_bone_list", { p_assignment_id: assignmentId });
  // The attempt brings its own list when it starts, so this is only what the start card says.
  return error ? STANDARD : parseList(data) ?? null;
}

/** The list a bone lab just added uses, in words; null if it can't be read now (the lab is in the class all the same). */
export const listNow = (courseId: string): Promise<string | null> => classBones(courseId).then((c) => listSays(c.list), () => null);

/** The list picked while adding a class's first bone lab. If someone picked one first, theirs stays and this says so. */
export async function pickFirstList(courseId: string, sent: unknown): Promise<{ error?: string }> {
  const list = parseList(sent);
  if (!list) return { error: RELOAD };
  if (sizeOf(list).bones === 0) return { error: "Nothing is on this list. Check at least one bone, then add the lab." };
  const { data, error } = await (await createClient()).rpc("save_bone_list", { p_course_id: courseId, p_list: list, p_first: true });
  if (error) return { error: explain(error) };
  const now = parseList(data);
  return now && sameList(now, list) ? {} : { error: `Someone just picked ${now ? listSays(now) : "a list"} for this class, so the lab wasn’t added yet. Look at the list below, then add it again.` };
}
