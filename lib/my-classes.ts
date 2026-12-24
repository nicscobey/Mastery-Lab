import type { SharedClass } from "@/lib/class-staff";
import type { TeacherCourse } from "@/lib/classes";
import { formatSchoolYear } from "@/lib/school-year";
import { meetsText } from "@/lib/school-years";
import { dayText } from "@/lib/semesters";

// How My Classes is grouped and worded (docs/school-years-design.md §5): next
// year, this year, what's finished in it, and every year before.

export type ClassYears = {
  current: string;
  today: string;
  /** Who can make a class: up to three names. */
  admins: string[];
  years: { schoolYear: string; startsOn: string; s1EndsOn: string; endsOn: string }[];
  empty: string[];
  copied: Record<string, { name: string; schoolYear: string }>;
};

export function toClassYears(raw: unknown): ClassYears {
  const r = raw as { current: string; today: string; admins: string[]; years: Record<string, string>[]; empty: string[]; copied: Record<string, { name: string; school_year: string }> };
  return {
    current: r.current, today: r.today, admins: r.admins, empty: r.empty,
    years: r.years.map((y) => ({ schoolYear: y.school_year, startsOn: y.starts_on, s1EndsOn: y.s1_ends_on, endsOn: y.ends_on })),
    copied: Object.fromEntries(Object.entries(r.copied).map(([id, f]) => [id, { name: f.name, schoolYear: f.school_year }])),
  };
}

/** A class someone else shares, for the lists and menus that have every class. */
export const asTeacherCourse = (c: SharedClass): TeacherCourse => ({
  id: c.id, name: c.name, subject: c.subject, schoolYear: c.schoolYear, color: c.color, runs: c.runs, quarters: c.quarters, closedAt: c.closedAt, archived: c.archived,
  periods: c.periods.map((p) => ({ id: p.id, label: p.label, archived: p.archived, activeStudents: p.students })),
  activeStudents: c.periods.filter((p) => !p.archived).reduce((n, p) => n + p.students, 0),
  handedOver: false,
  shared: { whole: c.allPeriods && c.role !== "helper", main: c.role === "main" ? null : c.main },
});

export type ClassGroups = {
  /** Years that haven't started, soonest first. */
  ahead: { year: string; classes: TeacherCourse[] }[];
  now: TeacherCourse[];
  /** This year's classes whose semester or quarter is over. */
  finished: TeacherCourse[];
  /** Newest first; `closedAt`: when the last of them closed. */
  past: { year: string; closedAt: string | null; classes: TeacherCourse[] }[];
  /** Emptied by "Merge with another class", or put away one period at a time. */
  archived: TeacherCourse[];
};

/** Its last day has passed, for a class that doesn't meet all year. */
export function finishedOn(c: Pick<TeacherCourse, "runs" | "quarters" | "schoolYear">, y: ClassYears): string | null {
  const dates = y.years.find((x) => x.schoolYear === c.schoolYear);
  if (!dates) return null;
  // A class for quarters of the first semester only; which quarter ended isn't said, so the semester decides.
  const firstHalf = c.quarters ? c.quarters.every((q) => q <= 12) : c.runs === "s1";
  return firstHalf && y.today > dates.s1EndsOn ? dates.s1EndsOn : null;
}

export function groupClasses(courses: TeacherCourse[], y: ClassYears): ClassGroups {
  const live = courses.filter((c) => !c.archived || c.closedAt);
  const isPast = (c: TeacherCourse) => c.closedAt !== null || c.schoolYear < y.current;
  const byYear = (list: TeacherCourse[]) => [...new Set(list.map((c) => c.schoolYear))].map((year) => ({ year, classes: list.filter((c) => c.schoolYear === year) }));
  const now = live.filter((c) => !isPast(c) && c.schoolYear === y.current);
  return {
    ahead: byYear(live.filter((c) => !isPast(c) && c.schoolYear > y.current)).sort((a, b) => a.year.localeCompare(b.year)),
    now: now.filter((c) => !finishedOn(c, y)),
    finished: now.filter((c) => finishedOn(c, y)),
    past: byYear(live.filter(isPast))
      .sort((a, b) => b.year.localeCompare(a.year))
      .map((g) => ({ ...g, closedAt: g.classes.every((c) => c.closedAt) ? g.classes.map((c) => c.closedAt!).sort().at(-1)! : null })),
    archived: courses.filter((c) => c.archived && !c.closedAt),
  };
}

const students = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "student" : "students"}`;

/** The line under a class's name. */
export function classLine(c: TeacherCourse, y: ClassYears, where: "ahead" | "now" | "past", periods: string): string {
  const copied = y.copied[c.id];
  const ended = where === "now" ? finishedOn(c, y) : null;
  return [
    c.shared?.main && `With ${c.shared.main}`,
    periods,
    where === "ahead" && c.activeStudents === 0 ? null : students(c.activeStudents),
    where === "past" && meetsText(c) === "All year" ? null : meetsText(c),
    ended && `Ended ${dayText(ended).replace(/, \d{4}$/, "")}`,
    where !== "past" && y.empty.includes(c.id) ? "Empty" : where !== "past" && copied ? `Copied from ${copied.name === c.name ? "" : `${copied.name}, `}${formatSchoolYear(copied.schoolYear)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "2025", "chem", "2025-26 chem": every word is somewhere in the name, a period or the year. */
export function matchesClass(c: Pick<TeacherCourse, "name" | "schoolYear" | "periods">, typed: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[–—]/g, "-");
  const [from, to] = c.schoolYear.split("-");
  const text = plain([c.name, c.schoolYear, `20${to}`, from, ...c.periods.map((p) => p.label)].join(" "));
  return plain(typed).split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}

/** Who to ask for a class: "Dr. Whitfield", "Dr. Whitfield or Mr. Lee". */
export const askWho = (admins: string[]) => (admins.length === 0 ? null : admins.length === 1 ? admins[0] : `${admins.slice(0, -1).join(", ")} or ${admins.at(-1)}`);
