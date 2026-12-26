// Schools: the one being used, how it looks, and what it chose
// (docs/many-schools-design.md). Nothing here reads anything; the reads are in
// lib/schools-data.ts.

import type { LateInterval } from "@/lib/late-policy";

/** How a school looks: its names, its color (as it was picked), and its logo's id. */
export type SchoolLook = { id: string; name: string; short: string; color: string | null; logo: string | null; practice: boolean };

/** A school in the "Schools" menu, and what the person is there. */
export type MySchool = SchoolLook & { teacher: boolean; admin: boolean; office: boolean };

export type MySchools = {
  /** The school being used. Null for someone at none, such as an observer. */
  school: SchoolLook | null;
  teacher: boolean;
  admin: boolean;
  teachersMakeClasses: boolean;
  observersOn: boolean;
  /** Works for STEMwise: adds schools and looks after them. */
  staff: boolean;
  /** The schools they work at, by name. */
  schools: MySchool[];
};

export const NO_SCHOOL: MySchools = { school: null, teacher: false, admin: false, teachersMakeClasses: false, observersOn: true, staff: false, schools: [] };

export function toLook(raw: unknown): SchoolLook | null {
  const r = raw as Partial<SchoolLook> | null;
  if (!r?.id) return null;
  return { id: r.id, name: r.name ?? "", short: r.short || r.name || "", color: r.color ?? null, logo: r.logo ?? null, practice: r.practice === true };
}

export function toMySchools(raw: unknown): MySchools {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    school: toLook(r.school),
    teacher: r.teacher === true,
    admin: r.admin === true,
    teachersMakeClasses: r.teachers_make_classes === true,
    observersOn: r.observers_on !== false,
    staff: r.staff === true,
    schools: ((r.schools ?? []) as Record<string, unknown>[]).flatMap((s) => {
      const look = toLook(s);
      return look ? [{ ...look, teacher: s.teacher === true, admin: s.admin === true, office: s.office === true }] : [];
    }),
  };
}

/** "Teacher and admin", under a school's name in the menu. */
export function roleThere(s: { teacher: boolean; admin: boolean; office: boolean }): string {
  if (s.teacher && s.admin) return "Teacher and admin";
  if (s.teacher) return "Teacher";
  if (s.admin) return "Admin";
  return "School office";
}

/** Whose look the pages have. An observer keeps STEMwise's: the students they follow can be at different schools. */
export const lookFor = (u: { school: SchoolLook | null; isParent: boolean; isTeacher: boolean; isAdmin: boolean; isOffice: boolean }) => (u.isParent && !u.isTeacher && !u.isAdmin && !u.isOffice ? null : u.school);

/** The menu is only for people with somewhere else to go. */
export const hasSchoolMenu = (m: MySchools) => m.schools.length + (m.staff ? 1 : 0) > 1;

export const signInPath = (slug: string) => `/at/${slug}`;
export const logoPath = (logo: string) => `/school-logo/${logo}`;
/** With no logo, the school's first letter. */
export const firstLetter = (name: string) => (name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? "S").toUpperCase();

// Colors -------------------------------------------------------------------------------

export const STEMWISE_NAVY = "#003260";
export const SCHOOL_COLORS: { name: string; value: string }[] = [
  { name: "Maroon", value: "#6b1a2b" },
  { name: "Navy", value: STEMWISE_NAVY },
  { name: "Royal blue", value: "#1f3f8f" },
  { name: "Forest green", value: "#14503a" },
  { name: "Purple", value: "#4a2a7a" },
  { name: "Teal", value: "#0b4f5c" },
  { name: "Gold", value: "#f2b705" },
  { name: "Black", value: "#26292e" },
];

/** "#6B1A2B", "6b1a2b" → "#6b1a2b"; anything else, null. */
export function colorFrom(text: string): string | null {
  const m = text.trim().match(/^#?([0-9a-f]{6})$/i);
  return m ? `#${m[1].toLowerCase()}` : null;
}

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** How far white words stand out on a color, 1 to 21 (WCAG). */
export function whiteOn(hex: string): number {
  const [r, g, b] = parts(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/** White words have to be easy to read on it, so a light color gets darker until they are. The saved color stays as picked. */
export function usedColor(color: string | null): string {
  let c = parts(colorFrom(color ?? "") ?? STEMWISE_NAVY);
  const hex = () => `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
  while (whiteOn(hex()) < 7) c = c.map((v) => Math.floor(v * 0.96));
  return hex();
}

export const colorName = (color: string) => SCHOOL_COLORS.find((c) => c.value === color.toLowerCase())?.name ?? null;

// Time zones -----------------------------------------------------------------------------

export const TIME_ZONES: [string, string][] = [
  ["America/Los_Angeles", "Pacific (Los Angeles)"],
  ["America/Denver", "Mountain (Denver)"],
  ["America/Phoenix", "Arizona (Phoenix)"],
  ["America/Chicago", "Central (Chicago)"],
  ["America/New_York", "Eastern (New York)"],
  ["America/Anchorage", "Alaska (Anchorage)"],
  ["Pacific/Honolulu", "Hawaii (Honolulu)"],
];
export const zoneName = (zone: string) => TIME_ZONES.find(([z]) => z === zone)?.[1] ?? zone.replaceAll("_", " ");

// Choices for classes ----------------------------------------------------------------------

/** "late" is null when late work gets nothing until the teacher changes it, the same as a class with no late rule. */
export type LateNumbers = { late_percent: number; late_interval: LateInterval; lowest_percent: number };
export type SchoolChoices = {
  late: LateNumbers | null;
  late_fixed: boolean;
  comparison_on: boolean;
  comparison_fixed: boolean;
  after_close_on: boolean;
  after_close_fixed: boolean;
  games_on: boolean;
  games_fixed: boolean;
  observers_on: boolean;
  teachers_make_classes: boolean;
};

/** The ones a class has too, so they can be the same in every class. */
export type ClassChoice = "late" | "comparison" | "after_close" | "games";
export type FixedChoices = Record<ClassChoice, boolean>;
export const NOTHING_FIXED: FixedChoices = { late: false, comparison: false, after_close: false, games: false };
export const CHOICE_NAMES: Record<ClassChoice, string> = {
  late: "Late work",
  comparison: "How the class did",
  after_close: "Test questions after a class closes",
  games: "Stars",
};

export type LateKind = "full" | "off" | "none";
export const lateKind = (late: LateNumbers | null): LateKind => (!late || late.late_percent >= 100 ? "none" : late.late_percent === 0 ? "full" : "off");
export function lateFor(kind: LateKind, was: LateNumbers | null): LateNumbers | null {
  if (kind === "none") return null;
  if (kind === "full") return { late_percent: 0, late_interval: "day", lowest_percent: 0 };
  return was && lateKind(was) === "off" ? was : { late_percent: 10, late_interval: "day", lowest_percent: 0 };
}

export function lateText(late: LateNumbers | null): string {
  if (!late || late.late_percent >= 100) return "No credit until the teacher changes it";
  if (late.late_percent === 0) return "Full credit, marked Late";
  return `${late.late_percent}% off for each ${late.late_interval} late${late.lowest_percent > 0 ? `, never below ${late.lowest_percent}%` : ""}`;
}

/** What one choice is, in words. */
export function choiceText(c: SchoolChoices, choice: ClassChoice): string {
  if (choice === "late") return lateText(c.late);
  if (choice === "comparison") return c.comparison_on ? "Shown" : "Hidden";
  if (choice === "after_close") return c.after_close_on ? "Shown" : "Hidden";
  return c.games_on ? "On" : "Off";
}

export const isFixed = (c: SchoolChoices, choice: ClassChoice) => c[`${choice}_fixed`];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const LATE_KEYS = (l: LateNumbers | null) => (l && lateKind(l) === "off" ? [l.late_percent, l.late_interval, l.lowest_percent] : lateKind(l));
/** How many things are different: a choice and who may change it count apart. */
export function choiceChanges(was: SchoolChoices, now: SchoolChoices): number {
  return (Object.keys(now) as (keyof SchoolChoices)[]).filter((k) => (k === "late" ? !same(LATE_KEYS(was.late), LATE_KEYS(now.late)) : was[k] !== now[k])).length;
}

/** A class a change reaches (check_school_choices). */
export type ChoiceClass = { choice: ClassChoice; courseId: string; className: string; teacher: string };
/** "Biology and Marine Biology (Mr. Osei), Physics (Mr. Duarte)", with the rest counted. */
export function classesText(list: ChoiceClass[], most = 6): string {
  const shown = list.slice(0, most);
  const by = new Map<string, string[]>();
  for (const c of shown) by.set(c.teacher, [...(by.get(c.teacher) ?? []), c.className]);
  const said = [...by].map(([teacher, names]) => `${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} (${teacher || "no teacher yet"})`).join(", ");
  return list.length > most ? `${said}, and ${list.length - most} more` : said;
}

/** "1 class", "2 classes". */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
/** "0.4 GB", "12 MB". */
export function fileSpace(bytes: number): string {
  if (bytes >= 1e8) return `${(bytes / 1e9).toFixed(1)} GB`;
  return bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : bytes > 0 ? "Under 1 MB" : "None yet";
}
