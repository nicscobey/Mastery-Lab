// Class news (docs/home-news-design.md §4): what the pages show of a post.
// Pure functions and types, safe in client components.

export type ShowsFor = "1" | "7" | "14" | "unit";
export const SHOWS_FOR: { value: ShowsFor; label: string }[] = [
  { value: "1", label: "After 1 day" },
  { value: "7", label: "After 7 days" },
  { value: "14", label: "After 14 days" },
  { value: "unit", label: "At the end of the unit" },
];

export const TITLE_MOST = 120;

export type PostPeriod = { classId: string; courseId: string; course: string; period: string };

/** A teacher's own post. */
export type TeacherPost = {
  id: string;
  title: string;
  html: string;
  /** Null: a draft. In the future: scheduled. */
  appearsAt: string | null;
  /** When it leaves Home; null while that's the end of the unit. */
  endsAt: string | null;
  showsFor: ShowsFor;
  stoppedAt: string | null;
  /** The words changed after it was posted. */
  changedAt: string | null;
  updatedAt: string;
  showing: boolean;
  periods: PostPeriod[];
  /** Only while "Show who has seen each post" is on. */
  students: number | null;
  seen: number | null;
};

/** A post as a student sees it. */
export type StudentPost = {
  id: string;
  title: string;
  html: string;
  appearsAt: string;
  changedAt: string | null;
  teacher: string;
  courseIds: string[];
  course: string;
  seen: boolean;
  showing: boolean;
};

/** A post as an observer sees it, with whose class it's for. */
export type FamilyPost = { id: string; title: string; html: string; appearsAt: string; teacher: string; course: string; showing: boolean; students: { id: string; name: string }[] };

export type PostState = "showing" | "scheduled" | "draft" | "earlier";

/** The server says what's showing: the page's own clock can be half a minute behind a post just made. */
export function postState(p: Pick<TeacherPost, "appearsAt" | "showing" | "stoppedAt">, now: number): PostState {
  if (p.appearsAt === null) return "draft";
  if (p.showing) return "showing";
  return Date.parse(p.appearsAt) > now && p.stoppedAt === null ? "scheduled" : "earlier";
}

/** The classes a post is for: "Chemistry", "Chemistry and Biology". */
export function postClasses(periods: PostPeriod[]): string[] {
  return [...new Map(periods.map((p) => [p.courseId, p.course])).values()].sort((a, b) => a.localeCompare(b));
}

/** "Kim and Leo". */
export function andList(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
