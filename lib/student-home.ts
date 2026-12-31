// Student Home: what's due next (docs/due-days-design.md §5), using today's
// due times. Pure functions, run in the student's browser (their local
// dates); unit-tested in lib/test/student-home.test.ts.

import { SUBMIT_PHRASES, type SubmitBy } from "@/lib/submit-by";

/** School days are weekdays until a school calendar exists (Q3). */
export const isSchoolDay = (d: Date) => d.getDay() !== 0 && d.getDay() !== 6;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Local midnight of the day `t` falls on. */
export function startOfDay(t: Date): Date {
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}

/** The same local calendar day plus `n` days (DST-safe). */
export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** Calendar days from today to the day of `t` (0 = today), in local time. */
export function calendarDaysUntil(t: Date, now: Date): number {
  return Math.round((startOfDay(t).getTime() - startOfDay(now).getTime()) / DAY_MS);
}

/** The n-th school day after today (n = 1: the next school day; Friday → Monday). */
export function schoolDayAfter(now: Date, n: number): Date {
  let d = startOfDay(now);
  let left = n;
  while (left > 0) {
    d = addDays(d, 1);
    if (isSchoolDay(d)) left -= 1;
  }
  return d;
}

/** "Today, 9:55 AM", "Tomorrow, 9:55 AM", "Thu 9:55 AM" within a week, else "Thu, Dec 17, 9:55 AM". */
export function dayTimeText(iso: string, now: Date): string {
  const t = new Date(iso);
  const time = t.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const n = calendarDaysUntil(t, now);
  if (n === 0) return `Today, ${time}`;
  if (n === 1) return `Tomorrow, ${time}`;
  if (n === -1) return `Yesterday, ${time}`;
  const weekday = t.toLocaleDateString("en-US", { weekday: "short" });
  if (Math.abs(n) < 7) return `${weekday} ${time}`;
  return `${weekday}, ${t.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, ${time}`;
}

/** "Thursday, December 10": the header's date. */
export const longDate = (now: Date) => now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

// Quizzes and tests ------------------------------------------------------------

export type HomeTest = {
  id: string;
  title: string;
  kind: "quiz" | "test";
  courseId: string;
  className: string;
  color: string;
  status: "upcoming" | "open" | "in_progress" | "submitted" | "closed";
  /** Their teacher excused them from it: nothing to take. */
  excused?: boolean;
  /** Their teacher gave them another attempt, not started yet: its number (`takeAgain`). */
  attempt?: number | null;
  opensAt: string;
  /** Null: open until the teacher closes it. */
  closesAt: string | null;
  /** The whole time they have, with any extra time in it. */
  minutes: number;
  skillsTotal: number;
  skillsProficient: number;
};

/** A quiz or test they've handed in, as my_tests has it, with the student's own settings if their teacher made any. */
export type TakenTest = {
  excused: boolean;
  attemptsUsed: number;
  /** The student's own settings: attempts allowed, and when it opens for them. */
  own: { attemptsAllowed: number; opensAt: string | null } | null;
  opensAt: string;
  closesAt: string | null;
  /** The wait between attempts, when there's one. */
  nextAttemptAt: string | null;
};

/**
 * Another attempt the teacher gave this student, still to take: open now, or
 * to come. Only one given to them: where everyone may try more than once, an
 * attempt nobody has to take isn't work to do. Null: nothing to take.
 */
export function takeAgain(t: TakenTest, now: number): { status: "open" | "upcoming"; attempt: number; opensAt: string } | null {
  if (t.excused || !t.own || t.own.attemptsAllowed <= t.attemptsUsed) return null;
  if (t.closesAt !== null && Date.parse(t.closesAt) <= now) return null;
  const opens = t.own.opensAt ?? t.opensAt;
  const opensAt = t.nextAttemptAt && Date.parse(t.nextAttemptAt) > Date.parse(opens) ? t.nextAttemptAt : opens;
  return { status: Date.parse(opensAt) > now ? "upcoming" : "open", attempt: t.attemptsUsed + 1, opensAt };
}

/** "45 min": one total, extra time included, the same number the start page and the clock show. */
export const lengthText = (minutes: number): string => `${minutes} min`;

/** "proficient in 1 of 2 skills", or null when the test has none to count. */
export function testSkillsText(proficient: number, total: number): string | null {
  if (total === 0) return null;
  return `proficient in ${proficient} of ${total} ${total === 1 ? "skill" : "skills"}`;
}

/** "Study 2 skills", or "Review" once every skill is Proficient. */
export function studyLabel(proficient: number, total: number): string {
  const left = total - proficient;
  return left > 0 ? `Study ${left} ${left === 1 ? "skill" : "skills"}` : "Review";
}

// Homework -----------------------------------------------------------------------

export type HomeHomework = {
  kind: "practice" | "lab" | "video" | "handin";
  id: string;
  title: string;
  courseId: string;
  className: string;
  color: string;
  /** Their own due time; null: no due date. */
  dueAt: string | null;
  /** Practice: every skill Proficient. Lab: handed in. */
  finished: boolean;
  hidden: boolean;
};

/** Past-due items drop off Home this long after the due time (Q9). */
export const PAST_DUE_DAYS = 14;

export type HomeworkLists<T> = {
  pastDue: T[];
  hiddenPastDue: T[];
  today: T[];
  /** The next school day (Friday → Monday). */
  tomorrow: T[];
  tomorrowDate: Date;
  comingUp: T[];
  doneThisWeek: T[];
};

const byDue = <T extends HomeHomework>(a: T, b: T) =>
  (a.dueAt ?? "\uffff").localeCompare(b.dueAt ?? "\uffff") || a.title.localeCompare(b.title);

/** Monday 00:00 of the local week `now` is in. */
export function startOfWeek(now: Date): Date {
  const d = startOfDay(now);
  return addDays(d, -((d.getDay() + 6) % 7));
}

export function homeworkLists<T extends HomeHomework>(items: T[], now: Date): HomeworkLists<T> {
  const t = now.getTime();
  const todayEnd = addDays(startOfDay(now), 1).getTime();
  const tomorrowDate = schoolDayAfter(now, 1);
  const tomorrowStart = tomorrowDate.getTime();
  const tomorrowEnd = addDays(tomorrowDate, 1).getTime();
  const weekStart = startOfWeek(now).getTime();
  const weekEnd = addDays(startOfWeek(now), 7).getTime();
  const dropOff = t - PAST_DUE_DAYS * DAY_MS;
  const due = (x: T) => (x.dueAt === null ? null : Date.parse(x.dueAt));

  const open = items.filter((x) => !x.finished);
  const past = open.filter((x) => {
    const d = due(x);
    return d !== null && d < t && d >= dropOff;
  });
  return {
    pastDue: past.filter((x) => !x.hidden).sort(byDue),
    hiddenPastDue: past.filter((x) => x.hidden).sort(byDue),
    today: open.filter((x) => {
      const d = due(x);
      return d !== null && d >= t && d < todayEnd;
    }).sort(byDue),
    tomorrow: open.filter((x) => {
      const d = due(x);
      return d !== null && d >= Math.max(tomorrowStart, todayEnd) && d < tomorrowEnd;
    }).sort(byDue),
    tomorrowDate,
    comingUp: open.filter((x) => {
      const d = due(x);
      // Between today and the next school day (a weekend) counts as coming up too.
      return d === null || (d >= todayEnd && (d < tomorrowStart || d >= tomorrowEnd));
    }).sort(byDue),
    doneThisWeek: items.filter((x) => {
      const d = due(x);
      return x.finished && d !== null && d >= weekStart && d < weekEnd;
    }).sort(byDue),
  };
}

/** One row of My work: homework, or a quiz or test still to come. */
export type WorkRow<H, T> = { type: "work"; key: string; at: string | null; work: H } | { type: "test"; key: string; at: string; test: T };

export type WorkLists<H, T> = {
  /** Quizzes and tests open now, the one closing first at the top. */
  open: T[];
  pastDue: H[];
  hiddenPastDue: H[];
  today: WorkRow<H, T>[];
  tomorrow: WorkRow<H, T>[];
  tomorrowDate: Date;
  comingUp: WorkRow<H, T>[];
  doneThisWeek: H[];
  /** Everything still to do, not counting what's open now. */
  left: number;
};

/** Homework with the quizzes and tests to come, each on its day (a test on the day it opens). */
export function workLists<H extends HomeHomework, T extends HomeTest>(homework: H[], tests: T[], now: Date): WorkLists<H, T> {
  const l = homeworkLists(homework, now);
  const toTake = tests.filter((t) => !t.excused);
  const ahead = toTake.filter((t) => t.status === "upcoming");
  const on = (t: T, d: Date) => startOfDay(new Date(t.opensAt)).getTime() === d.getTime();
  const today = startOfDay(now);
  const rows = (work: H[], some: T[]): WorkRow<H, T>[] =>
    [
      ...work.map((h) => ({ type: "work" as const, key: `${h.kind}:${h.id}`, at: h.dueAt, work: h })),
      ...some.map((t) => ({ type: "test" as const, key: `test:${t.id}`, at: t.opensAt, test: t })),
    ].sort((a, b) => (a.at ? Date.parse(a.at) : Infinity) - (b.at ? Date.parse(b.at) : Infinity));
  // One whose time has come but that the page still calls upcoming belongs to today.
  const isToday = (t: T) => on(t, today) || Date.parse(t.opensAt) < now.getTime();
  const lists = {
    today: rows(l.today, ahead.filter(isToday)),
    tomorrow: rows(l.tomorrow, ahead.filter((t) => !isToday(t) && on(t, l.tomorrowDate))),
    comingUp: rows(l.comingUp, ahead.filter((t) => !isToday(t) && !on(t, l.tomorrowDate))),
  };
  return {
    ...lists,
    open: toTake
      .filter((t) => t.status === "open" || t.status === "in_progress")
      .sort((a, b) => (a.closesAt ?? "\uffff").localeCompare(b.closesAt ?? "\uffff") || a.title.localeCompare(b.title)),
    pastDue: l.pastDue,
    hiddenPastDue: l.hiddenPastDue,
    tomorrowDate: l.tomorrowDate,
    doneThisWeek: l.doneThisWeek,
    left: l.pastDue.length + lists.today.length + lists.tomorrow.length + lists.comingUp.length,
  };
}

/** "1 quiz open, 2 due tomorrow": under the greeting. */
export function daySummary(l: Pick<WorkLists<HomeHomework, HomeTest>, "open" | "today" | "tomorrow" | "tomorrowDate">, now: Date): string {
  const quizzes = l.open.filter((t) => t.kind === "quiz").length;
  const tests = l.open.length - quizzes;
  const some = (n: number, word: string, many: string) => (n ? [`${n} ${n === 1 ? word : many}`] : []);
  const open = [...some(quizzes, "quiz", "quizzes"), ...some(tests, "test", "tests")].join(" and ");
  const when = calendarDaysUntil(l.tomorrowDate, now) === 1 ? "tomorrow" : l.tomorrowDate.toLocaleDateString("en-US", { weekday: "long" });
  return [open && `${open} open`, l.today.length > 0 && `${l.today.length} due today`, l.tomorrow.length > 0 ? `${l.tomorrow.length} due ${when}` : `nothing due ${when}`]
    .filter(Boolean)
    .join(", ");
}

/** The heading for the next school day: "Tomorrow, Thu, Nov 19" or "Mon, Nov 23". */
export function tomorrowHeading(tomorrowDate: Date, now: Date): string {
  const day = tomorrowDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return calendarDaysUntil(tomorrowDate, now) === 1 ? `Tomorrow, ${day}` : day;
}

// Class colors -------------------------------------------------------------------

/** The palette (courses.color): accessible on white; always beside the class name. */
export const CLASS_COLORS: Record<string, { label: string; hex: string }> = {
  blue: { label: "Blue", hex: "#2563eb" },
  teal: { label: "Teal", hex: "#0d9488" },
  green: { label: "Green", hex: "#16a34a" },
  amber: { label: "Amber", hex: "#b45309" },
  purple: { label: "Purple", hex: "#9333ea" },
  red: { label: "Red", hex: "#dc2626" },
  orange: { label: "Orange", hex: "#c2410c" },
  pink: { label: "Pink", hex: "#db2777" },
};

export const classColorHex = (color: string | null | undefined) => CLASS_COLORS[color ?? ""]?.hex ?? CLASS_COLORS.blue.hex;

/**
 * A student's classes in different colors. Colors are given per teacher, so
 * two of a student's classes can share one; going down the list (their order
 * on Home), a class whose color is already taken gets the next palette color
 * this student isn't using yet. Past 8 classes a color repeats. Only what
 * this student sees: the teacher's color is unchanged.
 */
export function distinctClassColors<T extends { color: string }>(classes: T[]): T[] {
  const palette = Object.keys(CLASS_COLORS);
  const used = new Set<string>();
  return classes.map((c) => {
    let color = CLASS_COLORS[c.color] ? c.color : "blue";
    if (used.has(color)) {
      const start = palette.indexOf(color);
      const free = palette.map((_, i) => palette[(start + 1 + i) % palette.length]).find((p) => !used.has(p));
      if (free) color = free;
    }
    used.add(color);
    return color === c.color ? c : { ...c, color };
  });
}

// The calendar feed ----------------------------------------------------------------

export type FeedEvent = {
  kind: "quiz" | "test" | "practice" | "lab" | "video" | "handin";
  id: string;
  title: string;
  className: string;
  period: string | null;
  startsAt: string;
  /** Tests: their close (null: no close time, shown as 1 hour). Homework: null (15 minutes long). */
  endsAt: string | null;
  /** How it's submitted. */
  submitBy?: SubmitBy | null;
  url: string;
};

/** iCal text escaping (RFC 5545 §3.3.11). */
export function icalText(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** 20261210T145500Z */
export function icalTime(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

const bytes = (s: string) => new TextEncoder().encode(s).length;

/** Lines longer than 75 octets are folded (RFC 5545 §3.1). */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (bytes(rest) > 75) {
    let cut = 75;
    while (bytes(rest.slice(0, cut)) > 75) cut -= 1;
    out.push(rest.slice(0, cut));
    rest = " " + rest.slice(cut);
  }
  out.push(rest);
  return out.join("\r\n");
}

/** The whole feed as iCal text. */
export function icalFeed(events: FeedEvent[], generatedAt: string): string {
  const stamp = icalTime(generatedAt);
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//STEMwise//Due dates//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:STEMwise"];
  for (const e of events) {
    const isTest = e.kind === "quiz" || e.kind === "test";
    const start = e.startsAt;
    const end = isTest
      ? (e.endsAt ?? new Date(Date.parse(start) + 60 * 60_000).toISOString())
      : new Date(Date.parse(start) + 15 * 60_000).toISOString();
    const summary = isTest ? `${e.kind === "quiz" ? "Quiz" : "Test"}: ${e.title} (${e.className})` : `Due: ${e.title} (${e.className})`;
    const description = [e.period, e.submitBy ? SUBMIT_PHRASES[e.submitBy] : null, isTest ? (e.endsAt ? null : "Open until your teacher closes it") : null].filter(Boolean).join("\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.kind === "quiz" || e.kind === "test" ? "test" : e.kind}-${e.id}@stemwise`,
      `DTSTAMP:${stamp}`,
      `LAST-MODIFIED:${stamp}`,
      `DTSTART:${icalTime(start)}`,
      `DTEND:${icalTime(end)}`,
      fold(`SUMMARY:${icalText(summary)}`),
      ...(description ? [fold(`DESCRIPTION:${icalText(description)}`)] : []),
      fold(`URL:${e.url}`),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
