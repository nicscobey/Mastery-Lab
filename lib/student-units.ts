import type { StudentAssignment, StudentCourse, StudentNoteItem, StudentResourceItem, StudentSkill, StudentUpcomingItem } from "@/lib/student-pages-data";

// A student's class, unit by unit.

export type UnitGroup = {
  id: string;
  title: string;
  assignments: StudentAssignment[];
  skills: StudentSkill[];
  /** Visible resources (R3), placed among the work by position. */
  resources: StudentResourceItem[];
  /** Shown headings and text (U2), placed among the work by position. */
  notes: StudentNoteItem[];
  /** Practice and labs that open later (U4): "Opens Mon, Jan 12". */
  upcoming: StudentUpcomingItem[];
  /** The unit's overview (U2); "" if none. */
  overviewHtml: string;
};

/** Units with work for the student: current first, then newest first; "Other assignments" last. */
export function unitGroups(course: StudentCourse): UnitGroup[] {
  const byUnit = (unitId: string | null) =>
    course.assignments
      .filter((a) => a.unitId === unitId)
      .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  const groups: UnitGroup[] = course.units.map((u) => ({
    id: u.id,
    title: u.title,
    assignments: byUnit(u.id),
    skills: course.skills.filter((s) => s.unitId === u.id),
    resources: (course.resources ?? []).filter((r) => r.unitId === u.id),
    notes: (course.notes ?? []).filter((n) => n.unitId === u.id),
    upcoming: (course.upcoming ?? []).filter((x) => x.unitId === u.id),
    overviewHtml: u.overviewHtml ?? "",
  }));
  const known = new Set(course.units.map((u) => u.id));
  const other = course.assignments
    .filter((a) => a.unitId === null || !known.has(a.unitId))
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
  groups.push({
    id: "other",
    title: "Other assignments",
    assignments: other,
    skills: course.skills.filter((s) => s.unitId === null || !known.has(s.unitId)),
    resources: (course.resources ?? []).filter((r) => r.unitId === null || !known.has(r.unitId)),
    notes: (course.notes ?? []).filter((n) => n.unitId === null || !known.has(n.unitId)),
    upcoming: (course.upcoming ?? []).filter((x) => x.unitId === null || !known.has(x.unitId)),
    overviewHtml: "",
  });
  return groups.filter(
    (g) => g.assignments.length > 0 || g.resources.length > 0 || g.notes.length > 0 || g.upcoming.length > 0 || g.overviewHtml !== "",
  );
}
