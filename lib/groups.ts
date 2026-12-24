// Student groups (docs/some-students-design.md §4): what the pages say about
// them. Pure functions, safe in client components.

import { students as count, type Kid } from "@/lib/who";

/** 'tables': the teacher makes them. 'pick': students pick their own. 'list': only the teacher sees it. */
export type GroupKind = "tables" | "pick" | "list";
export type Group = { id: string | null; name: string; students: string[] };
export type GroupSet = {
  id: string;
  name: string;
  kind: GroupKind;
  studentsSee: boolean;
  /** Teams students pick only. */
  maxSize: number | null;
  pickUntil: string | null;
  /** In the period shown. A list has one group, or none yet. */
  groups: Group[];
  /** Students in the period who are in none of them. */
  left: string[];
};
export type GroupsData = {
  students: Kid[];
  sets: GroupSet[];
  apart: [string, string][];
};

export const isPicking = (s: Pick<GroupSet, "kind" | "pickUntil">, now: number) => s.kind === "pick" && s.pickUntil !== null && Date.parse(s.pickUntil) > now;

/** Under its name in the list on the left. */
export function setLine(s: GroupSet, students: number, now: number): string {
  if (s.kind === "list") return count(students - s.left.length);
  if (s.groups.length === 0) return isPicking(s, now) ? "No teams yet" : "No groups yet";
  if (s.kind === "pick") return s.left.length === 0 ? "Everyone has a team" : isPicking(s, now) ? `${count(s.left.length)} still to pick` : `${count(s.left.length)} without a team`;
  return `${s.groups.length} ${s.groups.length === 1 ? "group" : "groups"}${s.left.length > 0 ? `, ${count(s.left.length)} in none` : ""}`;
}

/** Who sees them, next to its name. */
export function seenLine(s: Pick<GroupSet, "name" | "kind" | "studentsSee">, coTaught = false): string {
  if (s.kind === "list") return `${coTaught ? "Only the class's teachers see" : "Only you see"} this list. Students never do.`;
  if (!s.studentsSee) return `${coTaught ? "Only the class's teachers see" : "Only you see"} these groups.`;
  if (s.kind === "pick") return "Students see every team.";
  return /table/i.test(s.name) ? "Students see who's at their table." : "Students see who's in their group.";
}

/** Moves a student to a group (by place in the list), or out of them all (-1). */
export const moveStudent = (groups: Group[], studentId: string, to: number): Group[] =>
  groups.map((g, i) => {
    const without = g.students.filter((id) => id !== studentId);
    return i === to ? { ...g, students: [...without, studentId] } : without.length === g.students.length ? g : { ...g, students: without };
  });
