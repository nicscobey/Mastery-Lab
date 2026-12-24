import { plural } from "@/lib/admin-people";
import { periodNames } from "@/lib/class-overview";
import type { Meets } from "@/lib/school-years";

// Admin › Classes: the shapes and the words (docs/admin-pages-design.md §7).
// Plain functions, tested on their own (lib/test/admin-classes.test.ts).

export type AdminClass = {
  id: string;
  name: string;
  teacherId: string;
  teacher: string;
  /** The teacher's sign-in is off, so no one is teaching it. */
  teacherOff: boolean;
  meets: Meets;
  /** Its school year is closed. */
  closed: boolean;
  periods: string[];
  students: number;
  lastUsed: string | null;
  /** A test going on now: the class can't move until it ends. */
  test: { period: string; title: string; until: string } | null;
};
export type AdminTeacher = { id: string; name: string; classes: number; students: number };
/** Made without a teacher. */
export type PlannedRow = { id: string; name: string; periods: string; meets: string };
export type MovedClass = {
  id: number;
  courseId: string;
  name: string;
  from: string | null;
  by: string | null;
  periods: string[];
  students: number;
  nextTest: { title: string; at: string } | null;
};

const and = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
const each = (names: (string | null)[]) => [...new Set(names.filter((n) => n !== null))];

/** "Honors Chemistry" or "2 classes". */
export const classWords = (classes: { name: string }[]) => (classes.length === 1 ? classes[0].name : plural(classes.length, "class", "classes"));

/** "Periods 2 and 3 · 58 students". */
export const periodsAndStudents = (c: { periods: string[]; students: number }) =>
  `${c.periods.length === 0 ? "No periods" : periodNames(c.periods)} · ${plural(c.students, "student")}`;

export const teacherHas = (t: AdminTeacher) => (t.classes === 0 ? "No classes yet" : `${plural(t.classes, "class", "classes")}, ${plural(t.students, "student")}`);

/** What moving does, for the pop-up. `from` and `to` as you'd call them. */
export function moveSays(count: number, from: string[], to: string): string[] {
  const them = count === 1 ? "this class" : "these classes";
  return [
    `${to} gets everything in ${them}: units, dates, hand-ins, scores and grades.`,
    `Students keep all their work. They and their observers see ${to}’s name.`,
    `${and(from)} can’t open ${them} any more, and ${from.length === 1 ? "keeps" : "keep"} a copy of the units and questions with no students.`,
    "Grades from semesters already closed don’t change.",
  ];
}

/** "Honors Chemistry is now Mr. Osei’s." */
export const movedSays = (classes: { name: string }[], to: string) => `${classWords(classes)} ${classes.length === 1 ? "is" : "are"} now ${to}’s.`;

/** "3 classes need a teacher. Mr. Duarte’s sign-in is off." */
export function needsTeacherSays(classes: { teacher: string }[]): [string, string] {
  const who = each(classes.map((c) => c.teacher));
  return [
    `${plural(classes.length, "class", "classes")} ${classes.length === 1 ? "needs" : "need"} a teacher.`,
    who.length === 1 ? `${who[0]}’s sign-in is off.` : `Sign-in is off for ${and(who)}.`,
  ];
}

/** The new teacher's Home: "Ms. Whitfield moved these from Ms. Rivera." */
export function movedToYouSays(moves: MovedClass[]): string {
  const from = each(moves.map((m) => m.from));
  const by = each(moves.map((m) => m.by));
  return `${by.length === 1 ? by[0] : "The school office"} moved ${moves.length === 1 ? "this" : "these"}${from.length > 0 ? ` from ${and(from)}` : ""}.`;
}
