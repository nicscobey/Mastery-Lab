import type { AttentionFlag, AttentionTarget } from "@/lib/attention";
import type { SubmitBy } from "@/lib/submit-by";
import type { WatchItem } from "@/lib/dashboard";

// What the teacher's Home lists, and how rows are put together
// (docs/home-news-design.md). Pure functions, safe in client components.

/** How many rows each group on Home shows before "See all". */
export const HOME_LIMITS = { live: 3, reported: 2, help: 3, check: 2, grading: 4, comingUp: 4, posts: 1, pastDue: 3, today: 5, workAhead: 3, scores: 3, practice: 1 } as const;

/** A piece of a sentence: words, or a day to show in the viewer's time zone. */
export type Words = (string | { day: string })[];

/** What Dismiss clears for a flag. */
export const targetOf = (flag: AttentionFlag): AttentionTarget =>
  flag.kind === "inactive"
    ? { kind: "inactive", periodId: flag.periodId }
    : flag.work.kind === "lab"
      ? { kind: "missing_lab", labAssignmentId: flag.work.labAssignmentId }
      : flag.work.kind === "test"
        ? { kind: "missing_test", periodTestId: flag.work.periodTestId }
        : flag.work.kind === "handin"
          ? { kind: "missing_handin", handInAssignmentId: flag.work.handInAssignmentId }
          : { kind: "missing", assignmentId: flag.work.assignmentId };

/** One student in one period, in one of Needs attention's two groups. */
export type AttentionRow = {
  group: "help" | "check";
  key: string;
  studentId: string;
  name: string;
  courseId: string | null;
  /** "Honors Chemistry, Period 2", or what the sign was found across. */
  where: string;
  why: Words[];
  href: string;
  /** Everything one Dismiss clears. Empty: nothing here can be dismissed (a paused quiz waits for a decision). */
  targets: AttentionTarget[];
  /** When the newest thing about them happened (the News list's time). */
  at: string | null;
};

type Place = { courseId: string; course: string; period: string };

const words = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Needs attention, one row per student and period in each group. "May need
 * help": missing or late work, no work in 7 days, struggling. "Work to check":
 * signs from practice. A practice with a sign goes there whole, struggling
 * included: one Dismiss clears that practice's row in both.
 */
export function attentionRows(
  flags: AttentionFlag[],
  watch: WatchItem[],
  places: Map<string, Place>,
  studentHref: (courseId: string, studentId: string, periodId: string) => string,
  targetOf: (f: AttentionFlag) => AttentionTarget,
): AttentionRow[] {
  type Draft = Omit<AttentionRow, "why"> & { missing: { title: string; dueAt: string }[]; late: string[]; paused: string[]; quiet: number | null; other: Words[] };
  const rows = new Map<string, Draft>();
  const row = (group: "help" | "check", studentId: string, name: string, periodId: string | null, fallbackHref: string | null, across: string): Draft => {
    const key = `${group}:${studentId}:${periodId ?? "all"}`;
    let r = rows.get(key);
    if (!r) {
      const place = periodId ? places.get(periodId) : undefined;
      r = {
        group,
        key,
        studentId,
        name,
        courseId: place?.courseId ?? null,
        where: place ? `${place.course}, ${place.period}` : across,
        href: place && periodId ? studentHref(place.courseId, studentId, periodId) : (fallbackHref ?? "/classes"),
        targets: [],
        at: null,
        missing: [],
        late: [],
        paused: [],
        quiet: null,
        other: [],
      };
      rows.set(key, r);
    }
    return r;
  };
  const latest = (r: Draft, at: string | null) => {
    if (at && (!r.at || Date.parse(at) > Date.parse(r.at))) r.at = at;
  };

  for (const f of flags) {
    const r = row("help", f.studentId, f.studentName, f.periodId, null, "");
    if (f.kind === "inactive") {
      r.quiet = f.quietDays;
      r.targets.push(targetOf(f));
      latest(r, f.since);
      continue;
    }
    latest(r, f.dueAt);
    if (f.paused) {
      r.paused.push(f.title);
      continue;
    }
    (f.late ? r.late : []).push(f.title);
    if (!f.late) r.missing.push({ title: f.title, dueAt: f.dueAt });
    r.targets.push(targetOf(f));
  }
  for (const w of watch) {
    const r = row(w.signs ? "check" : "help", w.studentId, w.studentName, w.classId, w.detailsHref, w.context);
    if (w.signs && w.detailsHref) r.href = w.detailsHref;
    const where = w.practiceTitle ? ` in ${w.practiceTitle}` : "";
    for (const reason of w.reasons) r.other.push([reason + where]);
    r.targets.push({ kind: "watch", assignmentId: w.assignmentId });
    latest(r, w.latestAt);
  }

  const out = [...rows.values()].map(({ missing, late, paused, quiet, other, ...r }): AttentionRow => {
    const oldest = [...missing].sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
    const why: Words[] = [
      ...paused.map((t): Words => [`Paused: resume or submit ${t}`]),
      ...(missing.length === 1 ? [[`Missing: ${oldest.title}, due `, { day: oldest.dueAt }] as Words] : []),
      ...(missing.length > 1 ? [[`Missing ${missing.length}: the oldest was due `, { day: oldest.dueAt }] as Words] : []),
      ...(late.length === 1 ? [[`Handed in late: ${late[0]}`]] : late.length > 1 ? [[`${words(late.length, "late hand-in", "late hand-ins")} to look at`]] : []),
      ...(quiet !== null ? [[`No work in ${words(quiet, "day", "days")}`]] : []),
      ...other,
    ];
    return { ...r, why };
  });
  // The student with the most to look at first; then the newest.
  const weight = (r: AttentionRow) => r.targets.length + (r.targets.length === 0 ? 100 : 0);
  return out.sort((a, b) => weight(b) - weight(a) || (b.at ?? "").localeCompare(a.at ?? "") || a.name.localeCompare(b.name));
}

// Work with a date ---------------------------------------------------------------

export type DatedWork = {
  kind: "practice" | "lab" | "test" | "handin" | "video";
  lesson?: true;
  activityId: string;
  itemId: string;
  assignmentId: string;
  courseId: string;
  course: string;
  periodId: string;
  period: string;
  title: string;
  testKind: "quiz" | "test" | null;
  /** How students submit it. */
  submitBy: SubmitBy | null;
  opensAt: string;
  /** For an assessment, when it closes: its grade lock when it has one. */
  dueAt: string | null;
  /** An assessment's own due time; null: none (or not an assessment). */
  testDueAt: string | null;
  /** An assessment's dates for students who have their own and aren't done: make-ups. */
  own: { opensAt: string; dueAt: string; closesAt: string }[];
  questions: number | null;
  total: number;
  done: number;
  working: number;
  left: { name: string; at: string } | null;
};

/** An assessment its whole period can work on now. */
export const periodOpen = (w: DatedWork, now: number) => w.kind === "test" && Date.parse(w.opensAt) <= now && (w.dueAt === null || Date.parse(w.dueAt) > now);

const ownOpen = (o: DatedWork["own"][number], now: number) => Date.parse(o.opensAt) <= now && Date.parse(o.closesAt) > now;

/** An assessment a student can work on now, a make-up included, or is still working on. */
export const isLive = (w: DatedWork, now: number) =>
  periodOpen(w, now) || (w.kind === "test" && Date.parse(w.opensAt) <= now && w.working > 0) || w.own.some((o) => ownOpen(o, now));

/** The day a time ends: midnight is the end of the day before. */
const lastMoment = (iso: string) => new Date(Date.parse(iso) - 1);

/** Whether today is from the day it opens through the day it's due, or only the day it opens without a due time. */
function withinDays(opensAt: string, dueAt: string | null, now: Date): boolean {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const opens = Date.parse(opensAt);
  const last = dueAt ? Math.max(opens, lastMoment(dueAt).getTime()) : opens;
  return day(new Date(opens)) <= day(now) && day(now) <= day(new Date(last));
}

/** Whether today is one of an assessment's days for its period. */
export const onItsDay = (w: DatedWork, now: Date) => withinDays(w.opensAt, w.testDueAt, now);

/** When the last of today's make-ups closes; null: none can be taken now. */
export function makeUpUntil(w: DatedWork, now: Date): string | null {
  const today = w.own.filter((o) => ownOpen(o, now.getTime()) && withinDays(o.opensAt, o.dueAt, now));
  return today.length ? today.reduce((a, b) => (Date.parse(b.closesAt) > Date.parse(a.closesAt) ? b : a)).closesAt : null;
}

/** "Happening now": open on one of its days, on a make-up's day, or with a student on it (waiting to be let back in too) whatever the day. Most students first. */
export const happeningNow = (work: DatedWork[], now: Date) =>
  work
    .filter((w) => isLive(w, now.getTime()) && (w.working > 0 || (periodOpen(w, now.getTime()) && onItsDay(w, now)) || makeUpUntil(w, now) !== null))
    .sort((a, b) => b.working - a.working || a.opensAt.localeCompare(b.opensAt));

/** Assessments left open after their days that someone hasn't finished, and nobody is on. Oldest first. */
export const stillOpen = (work: DatedWork[], now: Date) =>
  work
    .filter((w) => periodOpen(w, now.getTime()) && w.working === 0 && !onItsDay(w, now) && makeUpUntil(w, now) === null && (w.total === 0 || w.done < w.total))
    .sort((a, b) => a.opensAt.localeCompare(b.opensAt) || a.title.localeCompare(b.title));

/** The day it's listed on: when an assessment opens, or when anything else is due. */
export const workDate = (w: DatedWork) => (w.kind === "test" ? w.opensAt : w.dueAt!);

export type ComingItem = {
  /** How students submit it. */
  submitBy: SubmitBy | null;
  key: string;
  kind: DatedWork["kind"];
  lesson?: true;
  title: string;
  courseId: string;
  course: string;
  activityId: string;
  itemId: string;
  testKind: "quiz" | "test" | null;
  /** The soonest period's. */
  at: string;
  /** Another period's is a different day or time. */
  varies: boolean;
  periods: string[];
  questions: number | null;
  total: number;
  done: number;
};

/** Coming up: one row per item, soonest first. */
export function comingUp(work: DatedWork[], now: number): ComingItem[] {
  const items = new Map<string, ComingItem>();
  for (const w of work) {
    const at = workDate(w);
    if (Date.parse(at) <= now) continue;
    const i = items.get(w.activityId);
    if (!i) {
      items.set(w.activityId, {
        key: w.activityId, kind: w.kind, ...(w.lesson && { lesson: w.lesson }), title: w.title, courseId: w.courseId, course: w.course, activityId: w.activityId, itemId: w.itemId, testKind: w.testKind, submitBy: w.submitBy,
        at, varies: false, periods: [w.period], questions: w.questions, total: w.total, done: w.done,
      });
      continue;
    }
    if (Date.parse(at) !== Date.parse(i.at)) i.varies = true;
    if (Date.parse(at) < Date.parse(i.at)) i.at = at;
    i.periods.push(w.period);
    i.total += w.total;
    i.done += w.done;
  }
  return [...items.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.title.localeCompare(b.title));
}

// Today --------------------------------------------------------------------------

export type DayPeriod = {
  courseId: string;
  course: string;
  periodId: string;
  period: string;
  students: number;
  /** Its bell times are typed in. */
  hasTimes: boolean;
  meets: boolean;
  startsAt: string | null;
  endsAt: string | null;
};

/** Today's periods: those that meet; ones without bell times too, on a weekday. */
export function todaysPeriods(periods: DayPeriod[], now: Date): DayPeriod[] {
  const weekday = now.getDay() !== 0 && now.getDay() !== 6;
  return periods.filter((p) => (p.hasTimes ? p.meets : weekday));
}

export const sameDay = (iso: string, now: Date) => new Date(iso).toDateString() === now.toDateString();

/** At midnight tonight counts, and at midnight last night doesn't. */
const endsToday = (iso: string | null, now: Date) => iso !== null && lastMoment(iso).toDateString() === now.toDateString();

/** A period's own work today, soonest first: due today, or an assessment that opens, is due or closes today, or has a student on it. */
export function worksToday(work: DatedWork[], periodId: string, now: Date): DatedWork[] {
  return work
    .filter((w) => w.periodId === periodId)
    .filter((w) => (w.kind === "test" ? sameDay(w.opensAt, now) || endsToday(w.dueAt, now) || endsToday(w.testDueAt, now) || w.working > 0 : sameDay(w.dueAt!, now)))
    .sort((a, b) => Date.parse(workDate(a)) - Date.parse(workDate(b)) || a.title.localeCompare(b.title));
}

export const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/** "8:55–9:45". */
export const clockRange = (from: string, to: string) => `${clock(from).replace(/ [AP]M$/, "")}–${clock(to).replace(/ [AP]M$/, "")}`;

/** What's happening with one item in its period today: "Moles quiz until 9:45 AM". */
export function todayText(w: DatedWork, period: DayPeriod, now: Date): { text: string; more: string | null } {
  const t = now.getTime();
  const counts = w.total > 0 ? `${w.done} of ${w.total} ${w.kind === "practice" || w.kind === "video" ? "done" : "handed in"}` : null;
  if (w.kind === "test") {
    if (Date.parse(w.opensAt) > t) return { text: `${w.title} opens at ${clock(w.opensAt)}`, more: null };
    if ((periodOpen(w, t) || w.working > 0) && (w.total === 0 || w.done < w.total)) return { text: w.dueAt && endsToday(w.dueAt, now) ? `${w.title} until ${clock(w.dueAt)}` : `${w.title} is open`, more: counts };
    return { text: `${w.title} is finished`, more: counts };
  }
  const due = Date.parse(w.dueAt!);
  const when =
    period.startsAt && Math.abs(due - Date.parse(period.startsAt)) < 60_000
      ? "at the start of class"
      : period.endsAt && Math.abs(due - Date.parse(period.endsAt)) < 60_000
        ? "at the end of class"
        : new Date(due).getHours() === 23
          ? "tonight"
          : `at ${clock(w.dueAt!)}`;
  return { text: `${w.title} ${due < t ? "was due" : "due"} ${when}`, more: counts };
}

export function greeting(now: Date): string {
  const h = now.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** "just now", "4 minutes ago", "2 hours ago". */
export function minutesAgo(iso: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${words(m, "minute", "minutes")} ago`;
  return `${words(Math.floor(m / 60), "hour", "hours")} ago`;
}

/** "waiting 5 days", "waiting since yesterday", "since today" (whole local days). */
export function waitingText(iso: string, now: Date): string {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(new Date(iso))) / 86_400_000);
  return days <= 0 ? "since today" : days === 1 ? "waiting since yesterday" : `waiting ${days} days`;
}
