// Parents' pages (docs/roles-design.md §3): shapes and helpers with no
// database or framework imports, so unit tests can load them.

import type { SubmitBy } from "@/lib/submit-by";

export type LinkedStudent = { id: string; name: string };

export type FamilyDueItem = {
  kind: "practice" | "lab" | "video" | "handin" | "quiz" | "test";
  lesson?: true;
  id: string;
  title: string;
  courseId: string;
  className: string;
  period: string;
  /** Due time (or, for quizzes and tests, when it opens). */
  at: string;
  /** Quizzes and tests: when it closes. */
  endsAt: string | null;
  /** Their teacher excused them from it. */
  excused?: boolean;
  /** How it's submitted. */
  submitBy?: SubmitBy | null;
};

export type FamilyClass = { courseId: string; course: string; period: string; teacher: string; /** Past due and not finished. */ missing: number };
/** A class from a year before, or one an admin closed. */
export type FamilyPastClass = FamilyClass & { schoolYear: string; closedAt: string | null };
export type FamilySkill = { courseId: string; skill: string; status: "proficient" | "developing" };

export type FamilyStudentView = {
  name: string;
  /** This school year's. */
  classes: FamilyClass[];
  past: FamilyPastClass[];
  due: FamilyDueItem[];
  skills: FamilySkill[];
};

type Invited = { name: string; invitedAt: string }[];
/** Who can see a student's work, and who the office asked who hasn't joined yet. */
export type MyFamily = { parents: { name: string; linkedAt: string }[]; invited: Invited };
/** The same for their teacher, with emails to write to. */
export type StudentObservers = { joined: { name: string; email: string; linkedAt: string }[]; invited: Invited };

const KIND_WORDS: Record<FamilyDueItem["kind"], string> = {
  practice: "Practice",
  lab: "Lab",
  video: "Video",
  handin: "Hand-in",
  quiz: "Quiz",
  test: "Test",
};
export const familyKindWord = (k: FamilyDueItem["kind"]) => KIND_WORDS[k] ?? "Item";

/** Splits a student's due list around now: what's coming (soonest first) and the last week's (latest first). */
export function splitDue(due: FamilyDueItem[], now: Date = new Date()): { coming: FamilyDueItem[]; past: FamilyDueItem[] } {
  const t = now.getTime();
  const isPast = (d: FamilyDueItem) => new Date(d.endsAt ?? d.at).getTime() < t;
  return {
    coming: due.filter((d) => !isPast(d)).sort((a, b) => a.at.localeCompare(b.at)),
    past: due.filter(isPast).sort((a, b) => b.at.localeCompare(a.at)),
  };
}
