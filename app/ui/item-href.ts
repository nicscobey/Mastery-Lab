import { assignmentPath } from "@/app/ui/student-work";
import type { ClassGradeItem } from "@/lib/class-grade";
import { labPageHref } from "@/lib/labs/registry";
import { studentHandInPath, studentTestPath, studentVideoPath } from "@/lib/paths";

/** A graded item's own page, for its student. */
export function itemHref(i: Pick<ClassGradeItem, "kind" | "itemId" | "labId">): string {
  if (i.kind === "lab") return labPageHref(i.labId!, i.itemId);
  if (i.kind === "test") return studentTestPath(i.itemId);
  if (i.kind === "video") return studentVideoPath(i.itemId);
  if (i.kind === "handin") return studentHandInPath(i.itemId);
  return assignmentPath(i.itemId);
}
