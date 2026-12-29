import { createClient } from "@/lib/supabase/server";
import { parseList, STANDARD, type BoneList } from "./bones";

/** The bone list a student's lab will use, for its start card: the attempt they carry on with keeps its own (null: the lab's first version). A teacher's Preview, and the muscle labs, have the Standard one. */
export async function bonesFor(labId: string, assignmentId: string | null): Promise<BoneList | null> {
  if (!assignmentId || !labId.endsWith("-bones")) return STANDARD;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lab_bone_list", { p_assignment_id: assignmentId });
  // The attempt brings its own list when it starts, so this is only what the start card says.
  return error ? STANDARD : parseList(data) ?? null;
}
