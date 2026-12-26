// STEMwise staff: the shapes and the words (docs/many-schools-design.md §7).
// Staff see schools, their admins and how many people there are, never a
// student's name, work or grade.

import { ROLE_WORD, type HelpKind, type HelpRole } from "@/lib/help";
import { count, fileSpace, type SchoolLook } from "@/lib/schools";

export type StaffSchool = SchoolLook & {
  /** Null: no sign-in page of its own yet. */
  slug: string | null;
  timeZone: string;
  emailDomains: string[];
  agreement: { on: string; file: string | null } | null;
  openedAt: string | null;
  off: { at: string; reason: string } | null;
  /** The person looking is at this school too. */
  mine: boolean;
  admins: { name: string; email: string; me: boolean; lastHere: string | null }[];
  invited: { id: string; email: string; until: string }[];
  teachers: number;
  students: number;
  people: number;
  classes: number;
  lastUsed: string | null;
  bytes: number;
};

export type StaffPerson = { id: string; name: string; email: string; me: boolean; since: string };
export type StaffNote = { id: number; who: string | null; school: string | null; what: string; detail: Record<string, unknown>; at: string };
export type StaffHelp = { id: string; school: string; role: HelpRole; kind: HelpKind; body: string; page: string; using: string; passedAt: string; passedBy: string | null; doneAt: string | null };

export const schoolName = (s: { name: string }) => s.name || "A school with no name yet";

/** Under a school's name in the list. */
export function schoolStatus(s: Pick<StaffSchool, "off" | "openedAt" | "practice" | "mine">): string {
  if (s.off) return "Turned off";
  if (!s.openedAt) return "Not open yet";
  if (s.practice) return "Practice school";
  return s.mine ? "Your school" : "Open";
}

/** What a school still needs before it opens. */
export function schoolNeeds(s: Pick<StaffSchool, "openedAt" | "off" | "agreement" | "admins">): string[] {
  if (s.openedAt || s.off) return [];
  return [...(s.agreement ? [] : ["Its privacy agreement isn’t in."]), ...(s.admins.length ? [] : ["No admin has joined."])];
}

/** "Ms. Whitfield, you", or who is invited. */
export function adminsText(s: Pick<StaffSchool, "admins" | "invited">): string {
  const names = [...s.admins].sort((a, b) => Number(a.me) - Number(b.me)).map((a) => (a.me ? "you" : a.name));
  if (names.length) return names.join(", ").replace(/^you/, "You");
  return s.invited.length ? `${s.invited[0].email}, invited` : "None yet";
}

export const peopleText = (s: Pick<StaffSchool, "teachers" | "students">) => (s.teachers + s.students === 0 ? "No one yet" : `${count(s.teachers, "teacher")}, ${count(s.students, "student")}`);

/** The free plan's space for files, in bytes. */
export const FREE_SPACE = 1e9;
/** How full it is, and what to say: a note from 80%. */
export function spaceUsed(bytes: number): { percent: number; label: string; full: boolean } {
  const percent = Math.min(100, Math.round((bytes / FREE_SPACE) * 100));
  return { percent, label: `${bytes > 0 ? fileSpace(bytes) : "0 GB"} of 1 GB used`, full: percent >= 80 };
}

/** One line of the record. */
export function recordText(n: Pick<StaffNote, "what" | "detail" | "school">): string {
  const d = n.detail;
  const at = n.school || "a school with no name yet";
  switch (n.what) {
    case "added":
      return `Added ${at}`;
    case "changed":
      return `Changed the details of ${at}`;
    case "agreement":
      return `Added the privacy agreement of ${at}`;
    case "invited_admin":
      return `Invited ${d.email ?? "someone"} as an admin of ${at}`;
    case "canceled_invite":
      return `Canceled an admin’s invitation to ${at}`;
    case "turned_off":
      return `Turned off ${at}: ${d.reason ?? ""}`;
    case "turned_on":
      return `Turned ${at} back on`;
    case "staff_added":
      return `Added ${d.name ?? d.email ?? "someone"} to STEMwise staff`;
    case "staff_removed":
      return `Removed ${d.name ?? d.email ?? "someone"} from STEMwise staff`;
    default:
      return `Changed ${at}`;
  }
}

/** "From a teacher at Oakridge High School". */
export const helpFrom = (h: Pick<StaffHelp, "role" | "school">) => `From ${h.role === "office" ? "the school office" : `${/^[aeio]/.test(ROLE_WORD[h.role]) ? "an" : "a"} ${ROLE_WORD[h.role]}`} at ${h.school || "a school with no name yet"}`;

/** "@oakridge.org, students.oakridge.org" → ["oakridge.org", "students.oakridge.org"]. */
export const domainsFrom = (text: string) => text.split(/[\s,;]+/).map((d) => d.replace(/^@/, "").toLowerCase()).filter(Boolean);
export const domainsText = (domains: string[]) => domains.map((d) => `@${d}`).join(", ");
