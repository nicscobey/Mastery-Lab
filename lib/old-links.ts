import { getClassChoices } from "@/lib/class-content";
import { classMaterialsPath, newPracticePath, newSkillPath, skillImportPath } from "@/lib/paths";

// Where the retired Reviews and Question Bank addresses go now
// (docs/redesign-phase-3-plan.md §3, decision 8). Kept for at least a school
// year so bookmarks and old links keep working. Call after requireTeacher().

/** /reviews and /question-bank: the only open class's Materials tab on that kind, or My Classes. */
export async function oldListTarget(teacherId: string, show: "practice" | "skills"): Promise<string> {
  const classes = await getClassChoices(teacherId);
  return classes.length === 1 ? classMaterialsPath(classes[0].id, { kind: show }) : "/classes";
}

export type NewKind = "practice" | "skill" | "import";

/**
 * /reviews/new, /question-bank/new and /question-bank/import: the class from
 * ?class= (old + New links), or the only open class; otherwise My Classes,
 * which says to choose a class first.
 */
export async function oldNewTarget(
  teacherId: string,
  kind: NewKind,
  courseId: string | null,
  unitId: string | null,
): Promise<string> {
  const classes = await getClassChoices(teacherId);
  const chosen = classes.find((c) => c.id === courseId) ?? (classes.length === 1 ? classes[0] : null);
  if (!chosen) return `/classes?choose=${kind}`;
  const unit = chosen.units.some((u) => u.id === unitId) ? unitId : null;
  if (kind === "practice") return newPracticePath(chosen.id, unit);
  if (kind === "skill") return newSkillPath(chosen.id, unit);
  return skillImportPath(chosen.id);
}

export const queryParam = (value: string | string[] | undefined) => (typeof value === "string" ? value : null);
