import { otherClassesWithSkill } from "@/lib/class-content";
import { sharedEditNote } from "@/lib/class-units";

/**
 * On the pages that edit a skill or its questions: if the skill is in more
 * than one class, say where else the change shows up (the classes other than
 * the one the teacher is working in).
 */
export async function SharedSkillNote({ teacherId, skillId, courseId }: { teacherId: string; skillId: string; courseId: string }) {
  const note = sharedEditNote(await otherClassesWithSkill(teacherId, skillId, courseId));
  if (!note) return null;
  return <p className="mt-4 rounded-lg border-[1.5px] border-navy bg-paleblue px-4 py-2.5 text-sm text-slate-700">{note}</p>;
}
