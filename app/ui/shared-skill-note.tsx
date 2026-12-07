import { otherClassesWithSkill } from "@/lib/class-content";
import { sharedEditNote } from "@/lib/class-units";

/**
 * On the pages that edit a skill or its questions: if the skill is in more
 * than one class, say where else the change shows up. These pages don't know
 * which class the teacher came from, so it names every class that has it.
 */
export async function SharedSkillNote({ teacherId, skillId }: { teacherId: string; skillId: string }) {
  const note = sharedEditNote(await otherClassesWithSkill(teacherId, skillId));
  if (!note) return null;
  return <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700">{note}</p>;
}
