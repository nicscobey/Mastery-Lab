import type { ClassWork } from "@/lib/class-content";
import { getLab } from "@/lib/labs/registry";
import { handInPath, labActivityPath, practicePath, testPath, videoPath } from "@/lib/paths";
import type { WorkKind } from "@/lib/unassign-actions";
import { lessonMark } from "@/lib/lessons/kind";

// "Give these 5 some work" on a list (docs/some-students-design.md §4): the
// class's work, and whether it's assigned to that period yet. Pure.

export type ListWork = { key: string; title: string; kind: WorkKind; lesson?: true; testKind?: "quiz" | "test"; /** Its assignment in the period; null: not assigned there yet. */ assignmentId: string | null; /** Its Periods & dates page, with the list's students chosen. */ href: string };

export function workFor(content: ClassWork, periodId: string, groupId: string): ListWork[] {
  const at = (a: { assignments: { id: string; periodId: string; archived: boolean }[] }) => a.assignments.find((x) => x.periodId === periodId) ?? null;
  const c = content.course.id;
  const go = (href: string) => `${href}${href.includes("?") ? "&" : "?"}for=${groupId}`;
  const row = (kind: WorkKind, title: string, a: { activityId: string; assignments: { id: string; periodId: string; archived: boolean }[] }, href: string, testKind?: "quiz" | "test"): ListWork[] => {
    const placed = at(a);
    return placed?.archived ? [] : [{ key: a.activityId, title, kind, testKind, assignmentId: placed?.id ?? null, href: go(href) }];
  };
  return [
    ...content.activities.filter((a) => !a.archived).flatMap((a) => row("practice", a.title, a, `${practicePath(c, a.reviewId)}?tab=periods`)),
    ...content.tests.filter((t) => !t.archived).flatMap((t) => row("test", t.title, t, testPath(c, t.testId, "periods"), t.kind)),
    ...content.videos.filter((v) => !v.archived).flatMap((v) => row("video", v.title, v, videoPath(c, v.videoId, "periods"))),
    ...content.handIns.filter((h) => !h.archived).flatMap((h) => row("handin", h.title, h, handInPath(c, h.handInId, "periods"))),
    ...content.labs.filter((l) => !l.archived).flatMap((l) => row("lab", getLab(l.labId)?.name ?? l.labId, l, labActivityPath(c, l.activityId)).map((w) => ({ ...w, ...lessonMark(l.labId) }))),
  ].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
}
