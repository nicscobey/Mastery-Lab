import type { Runs } from "@/lib/course-form";
import type { Quarter } from "@/lib/school-years";

// The words for who teaches a class (docs/co-teachers-design.md).

export type StaffRole = "main" | "co_teacher" | "helper";

export const roleNames: Record<StaffRole, string> = { main: "Main teacher", co_teacher: "Co-teacher", helper: "Helper" };

/** Someone who teaches a class or helps in it. */
export type ClassTeacher = {
  /** Null for the teacher who made the class. */
  staffId: string | null;
  teacherId: string;
  name: string;
  role: StaffRole;
  allPeriods: boolean;
  periodIds: string[];
  /** Their last day, as yyyy-mm-dd, or null for all year. */
  lastDay: string | null;
  /** Their last day has passed. */
  ended: boolean;
  showName: boolean;
  you: boolean;
  madeClass: boolean;
};

/** A class another teacher added me to. */
export type SharedClass = {
  id: string;
  name: string;
  subject: string;
  schoolYear: string;
  color: string;
  archived: boolean;
  runs: Runs;
  quarters: Quarter[] | null;
  /** When its school year was closed. */
  closedAt: string | null;
  ownerId: string;
  /** Its main teacher's name. */
  main: string;
  role: StaffRole;
  allPeriods: boolean;
  lastDay: string | null;
  workOnHome: boolean;
  /** They've closed the notice that they were added. */
  told: boolean;
  addedBy: string;
  /** Only the periods they have. */
  periods: { id: string; label: string; archived: boolean; students: number }[];
};

/** "Fri, Mar 12", for a yyyy-mm-dd day. */
export const lastDayText = (day: string) =>
  new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** The teachers whose name has every word typed, in the list's order; at most 50. */
export function matchingTeachers<T extends { name: string }>(people: T[], typed: string): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter((p) => words.every((w) => p.name.toLowerCase().includes(w))).slice(0, 50);
}

/** "every period" or "Periods 2 and 4", for a sentence about someone's place in a class. */
export function periodsPhrase(allPeriods: boolean, labels: string[]): string {
  if (allPeriods) return "every period";
  const sorted = [...labels].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return sorted.length < 2 ? (sorted[0] ?? "no periods") : `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`;
}
