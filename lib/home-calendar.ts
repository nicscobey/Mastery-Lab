// The calendar view on student Home (docs/hand-in-grader-calendar-design.md,
// Part 3; queue C1). Pure functions on the same rows as the List, run in the
// student's browser (their local days). Unit-tested in
// lib/test/home-calendar.test.ts.

import type { SubmitBy } from "@/lib/submit-by";
import { addDays, startOfDay, startOfWeek } from "@/lib/student-home";

export type CalendarStatus = {
  word: string;
  tone: "done" | "missing" | "late" | "due";
};

export type CalendarItem = {
  key: string;
  kind: "practice" | "lab" | "video" | "handin" | "quiz" | "test";
  title: string;
  courseId: string;
  className: string;
  color: string;
  /** Homework: its due time. Quizzes and tests: when they open. */
  at: string;
  href: string;
  /** Quizzes and tests (shown in bold on the day they open). */
  bold: boolean;
  status: CalendarStatus;
  submitBy: SubmitBy;
};

type HomeworkRow = {
  kind: "practice" | "lab" | "video" | "handin";
  id: string;
  title: string;
  courseId: string;
  className: string;
  color: string;
  dueAt: string | null;
  finished: boolean;
  late?: boolean;
  excused?: boolean;
  submitBy: SubmitBy;
  /** On paper, and not checked in or marked missing by the teacher. */
  unchecked?: boolean;
  page: string;
};

type TestRow = {
  id: string;
  title: string;
  kind: "quiz" | "test";
  courseId: string;
  className: string;
  color: string;
  status: "upcoming" | "open" | "in_progress" | "submitted" | "closed";
  excused?: boolean;
  opensAt: string;
  submitBy: SubmitBy;
  href: string;
};

/** "10:42 PM". */
export const timeText = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });

/** Past due on paper: the teacher may have it already. */
export const NOT_CHECKED = "Not checked in yet";

/** Done, Late (handed in after the due time), Missing (past due, not done), or the due time. */
export function homeworkStatus(h: Pick<HomeworkRow, "dueAt" | "finished" | "late" | "excused" | "unchecked"> & { submitBy?: SubmitBy }, now: Date): CalendarStatus {
  if (h.excused) return { word: "Excused", tone: "done" };
  if (h.finished) return h.late ? { word: "Late", tone: "late" } : { word: "Done", tone: "done" };
  if (h.dueAt && Date.parse(h.dueAt) < now.getTime() && h.unchecked) return h.submitBy === "class" ? { word: "Done", tone: "done" } : { word: NOT_CHECKED, tone: "due" };
  if (h.dueAt && Date.parse(h.dueAt) < now.getTime()) return { word: "Missing", tone: "missing" };
  return { word: h.dueAt ? timeText(h.dueAt) : "", tone: "due" };
}

/** Handed in: Done. Closed without it: Missing. Otherwise the time it opens. */
export function testStatus(t: Pick<TestRow, "status" | "opensAt" | "excused">): CalendarStatus {
  if (t.excused) return { word: "Excused", tone: "done" };
  if (t.status === "submitted") return { word: "Done", tone: "done" };
  if (t.status === "closed") return { word: "Missing", tone: "missing" };
  if (t.status === "open" || t.status === "in_progress") return { word: "Open", tone: "due" };
  return { word: timeText(t.opensAt), tone: "due" };
}

/** Everything with a date, from the List's own rows. Homework without a due date isn't on the calendar. */
export function calendarItems(homework: HomeworkRow[], tests: TestRow[], now: Date): CalendarItem[] {
  const items: CalendarItem[] = [];
  for (const h of homework) {
    if (!h.dueAt) continue;
    items.push({
      key: `${h.kind}:${h.id}`,
      kind: h.kind,
      title: h.title,
      courseId: h.courseId,
      className: h.className,
      color: h.color,
      at: h.dueAt,
      href: h.page,
      bold: false,
      submitBy: h.submitBy,
      status: homeworkStatus(h, now),
    });
  }
  for (const t of tests) {
    items.push({
      key: `test:${t.id}`,
      kind: t.kind,
      title: t.title,
      courseId: t.courseId,
      className: t.className,
      color: t.color,
      at: t.opensAt,
      href: t.href,
      bold: true,
      submitBy: t.submitBy,
      status: testStatus(t),
    });
  }
  return items.sort((a, b) => a.at.localeCompare(b.at) || a.title.localeCompare(b.title));
}

/** "2026-12-17", the local day. */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export const fromDayKey = (k: string) => {
  const [y, m, d] = k.split("-").map(Number);
  return new Date(y, m - 1, d);
};

/** Items by their local day. */
export function byDay(items: CalendarItem[]): Map<string, CalendarItem[]> {
  const out = new Map<string, CalendarItem[]>();
  for (const i of items) {
    const k = dayKey(new Date(i.at));
    const list = out.get(k) ?? [];
    list.push(i);
    out.set(k, list);
  }
  return out;
}

/** The month's grid: whole weeks, Monday first (the school week, as Home's "this week"). */
export function monthDays(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const start = startOfWeek(first);
  const end = addDays(startOfWeek(last), 7);
  const days: Date[] = [];
  for (let d = start; d < end; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Monday to Sunday of the week `d` is in. */
export function weekDays(d: Date): Date[] {
  const start = startOfWeek(d);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** The first of `d`'s month plus `n` months. */
export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

/** "December 2026" or "Dec 14 – 20, 2026" (week). */
export function rangeTitle(mode: "month" | "week", anchor: Date): string {
  if (mode === "month")
    return anchor.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
    });
  const [first, last] = [weekDays(anchor)[0], weekDays(anchor)[6]];
  const sameMonth = first.getMonth() === last.getMonth();
  const a = first.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
  const b = sameMonth ? String(last.getDate()) : last.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${a} – ${b}, ${last.getFullYear()}`;
}

/** What a screen reader hears for a day: "Thursday, December 17, 2 items". */
export function dayLabel(d: Date, count: number, noSchool = false): string {
  const date = d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const items = count === 0 ? "nothing due" : `${count} ${count === 1 ? "item" : "items"}`;
  return `${date}, ${items}${noSchool ? ", no school" : ""}`;
}

/** Where an arrow key (or Home/End, Page Up/Down) moves the focused day. Null: not a moving key. */
export function moveDay(d: Date, key: string): Date | null {
  switch (key) {
    case "ArrowLeft":
      return addDays(d, -1);
    case "ArrowRight":
      return addDays(d, 1);
    case "ArrowUp":
      return addDays(d, -7);
    case "ArrowDown":
      return addDays(d, 7);
    case "Home":
      return startOfWeek(d);
    case "End":
      return addDays(startOfWeek(d), 6);
    case "PageUp":
    case "PageDown": {
      const n = key === "PageUp" ? -1 : 1;
      const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
      const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
      return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), lastDay));
    }
    default:
      return null;
  }
}

/** The visible days' range, for the no-school read: [first, last] as day keys. */
export function visibleRange(mode: "month" | "week", anchor: Date): [string, string] {
  const days = mode === "month" ? monthDays(anchor) : weekDays(anchor);
  return [dayKey(days[0]), dayKey(days[days.length - 1])];
}

/** "3 of 4 shown". */
export const shownText = (shown: number, total: number) => `${shown} of ${total} shown`;

export const sameDay = (a: Date, b: Date) => dayKey(a) === dayKey(b);
export { startOfDay };
