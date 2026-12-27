// The News list (docs/home-news-design.md §6): what happened, newest first.
// Nothing is stored for it: each line comes from what Home and the class pages
// already read. Pure functions, safe in client components; unit-tested in
// lib/test/news.test.ts.

import { STATUS_WORD, oneLine, type HelpKind, type MyHelpNote } from "@/lib/help";

/** Lines stay this long. */
export const NEWS_DAYS = 14;
export const NEWS_MOST = 50;
/** Before "Mark all as read" was ever pressed, only the last days' lines are new. */
const FIRST_DAYS = 3;
const DAY_MS = 86_400_000;

export type NewsIcon = "left" | "handin" | "person" | "calendar" | "file" | "class" | "news" | "score" | "note" | "practice" | "lab" | "test" | "video" | HelpKind;

export type NewsItem = {
  /** What opening it remembers. A new thing about the same item has another key. */
  key: string;
  icon: NewsIcon;
  title: string;
  detail: string;
  at: string;
  href: string;
  isNew: boolean;
};
/** A line before it's known whether it's new. `read`: it's been seen some other way. */
export type NewsDraft = Omit<NewsItem, "isNew"> & { read?: boolean };

// What a person can turn off --------------------------------------------------

export type NewsKind = "left" | "grading" | "attention" | "calendar" | "import" | "work" | "tomorrow" | "pastdue";
export type NewsChoice = { kind: NewsKind | null; label: string; help: string };

const HELP_CHOICE: NewsChoice = { kind: null, label: "What you sent with Help", help: "When it’s planned or fixed, or someone writes back. Always on." };
export const TEACHER_CHOICES: NewsChoice[] = [
  { kind: "left", label: "A student leaves a quiz or test", help: "As it happens." },
  { kind: "grading", label: "Work to grade", help: "One line for each item, not one for each student." },
  { kind: "attention", label: "Needs attention", help: "Missing work, no work in 7 days, struggling, or work to check." },
  { kind: "calendar", label: "School calendar changes", help: "When a change moves a due date." },
  { kind: "import", label: "Canvas imports", help: "When a course finishes importing." },
  HELP_CHOICE,
  { kind: null, label: "Changes to who teaches your classes", help: "When the school office moves a class to you, or to another teacher. Always on." },
];
/** Without a kind: always on. */
export const STUDENT_CHOICES: NewsChoice[] = [
  { kind: null, label: "Class news", help: "What your teachers post. Always on." },
  { kind: null, label: "Scores and feedback", help: "When a score is ready, or a teacher leaves a note. Always on." },
  { kind: "work", label: "New work", help: "When a teacher gives you something new." },
  { kind: "tomorrow", label: "Due tomorrow", help: "Only if it isn’t done." },
  { kind: "pastdue", label: "Past due", help: "Once, the morning after." },
  HELP_CHOICE,
];
export const isNewsKind = (v: unknown): v is NewsKind => [...TEACHER_CHOICES, ...STUDENT_CHOICES].some((c) => c.kind !== null && c.kind === v);

// New or read -------------------------------------------------------------------

export type NewsState = { readTo: string | null; opened: string[]; off: NewsKind[] };

/** The list: the last 14 days, newest first, each line new or not. */
export function newsList(drafts: NewsDraft[], state: Pick<NewsState, "readTo" | "opened">, now: number): NewsItem[] {
  const readTo = state.readTo ? Date.parse(state.readTo) : now - FIRST_DAYS * DAY_MS;
  const opened = new Set(state.opened);
  return drafts
    .filter((d) => Date.parse(d.at) <= now && Date.parse(d.at) > now - NEWS_DAYS * DAY_MS)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || a.key.localeCompare(b.key))
    .slice(0, NEWS_MOST)
    .map(({ read, ...d }) => ({ ...d, isNew: !read && Date.parse(d.at) > readTo && !opened.has(d.key) }));
}

/** How many of an item's hand-ins came after the person last read the list. */
export const newSince = (times: string[], readTo: string | null) => (readTo ? times.filter((t) => Date.parse(t) > Date.parse(readTo)).length : times.length);

/** "8 more students handed in the Molar mass problem set", "2 students handed in …". */
export function handedInText(title: string, waiting: number, fresh: number): string {
  const n = fresh > 0 ? fresh : waiting;
  return `${n}${n < waiting ? " more" : ""} ${n === 1 ? "student" : "students"} handed in ${title}`;
}

// Days, in the reader's own time zone ---------------------------------------------

/** The browser's time zone, or Pacific when it sent something else. */
/** The cookie that remembers this browser's time zone, so Home can read the News list along with itself. */
export const ZONE_COOKIE = "news-zone";

export function zoneOr(tz: string | null): string {
  try {
    if (tz) return new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    // Not a time zone.
  }
  return "America/Los_Angeles";
}

/** "Fri, Nov 20" there. */
export const dayIn = (iso: string, tz: string) => new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: tz });

/** How far ahead of UTC the zone is at `t`, in ms. */
function offsetAt(t: number, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
      .formatToParts(t)
      .map((x) => [x.type, Number(x.value)]),
  );
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

/** 7 in the morning there, `days` after the day `iso` falls on. */
export function morningOf(iso: string, days: number, tz: string): number {
  const t = Date.parse(iso);
  const local = new Date(t + offsetAt(t, tz));
  const wanted = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, 7);
  // Twice: the clocks may have changed in between.
  return wanted - offsetAt(wanted - offsetAt(wanted, tz), tz);
}

// A student's work ------------------------------------------------------------------

export type NewsWork = {
  kind: "practice" | "lab" | "video" | "handin" | "test";
  id: string;
  title: string;
  courseName: string;
  opensAt: string;
  /** Homework: when it's due. A quiz or test: when it closes. */
  dueAt: string | null;
  finished: boolean;
  /** Dismissed from Past due. */
  hidden: boolean;
  href: string;
};

/** New work, "due tomorrow" the morning before, and "past due" the morning after. */
export function workNews(work: NewsWork[], off: ReadonlySet<NewsKind>, now: number, tz: string): NewsDraft[] {
  const out: NewsDraft[] = [];
  for (const w of work) {
    const base = { icon: w.kind, detail: w.courseName, href: w.href } as const;
    const id = `${w.kind}:${w.id}`;
    const opens = Date.parse(w.opensAt);
    const test = w.kind === "test";
    if (!off.has("work") && opens <= now) {
      out.push({
        ...base,
        key: `work:${id}`,
        title: test ? `${w.title} is open` : `New work: ${w.title}${w.dueAt ? `, due ${dayIn(w.dueAt, tz)}` : ""}`,
        at: w.opensAt,
        read: w.finished,
      });
    }
    if (w.finished) continue;
    const reminder = (iso: string, title: string) => {
      const at = Math.max(morningOf(iso, -1, tz), test && iso === w.opensAt ? 0 : opens);
      if (at <= now && Date.parse(iso) > now) out.push({ ...base, key: `tomorrow:${id}:${iso}`, title, at: new Date(at).toISOString() });
    };
    if (!off.has("tomorrow")) {
      const word = (iso: string) => (morningOf(iso, 0, tz) === morningOf(new Date(now).toISOString(), 0, tz) ? "today" : "tomorrow");
      if (test && opens > now) reminder(w.opensAt, `${w.title} opens ${word(w.opensAt)}`);
      else if (w.dueAt) reminder(w.dueAt, `${w.title} ${test ? "closes" : "is due"} ${word(w.dueAt)}`);
    }
    if (!off.has("pastdue") && !test && w.dueAt && !w.hidden) {
      const at = morningOf(w.dueAt, 1, tz);
      if (at <= now) out.push({ ...base, key: `pastdue:${id}:${w.dueAt}`, title: `Past due: ${w.title}`, at: new Date(at).toISOString() });
    }
  }
  return out;
}

// Help --------------------------------------------------------------------------------

/** What a line from Help opens, instead of a page: Help itself, at "What you've sent". */
export const OPENS_HELP = "#help";

/** What happened with what they sent: "Fixed: “My photo came out sideways”". */
export function helpNews(notes: MyHelpNote[]): NewsDraft[] {
  return notes.flatMap((n) =>
    n.changedAt && (n.status !== "new" || n.reply)
      ? [
          {
            key: `help:${n.id}:${n.changedAt}`,
            icon: n.kind,
            title: `${n.status === "new" ? "A message about" : `${STATUS_WORD[n.status]}:`} “${oneLine(n.body)}”`,
            detail: n.reply ? `“${oneLine(n.reply, 160)}”` : "You sent this with Help",
            at: n.changedAt,
            href: OPENS_HELP,
          },
        ]
      : [],
  );
}

/** An admin's: one line for everything new. */
export function helpWaitingNews(w: Record<"new" | HelpKind, number> & { latest: string | null }, href: string): NewsDraft[] {
  if (w.new === 0 || !w.latest) return [];
  const kinds = [w.broken && `${w.broken} broken`, w.confusing && `${w.confusing} confusing`, w.idea && `${w.idea} ${w.idea === 1 ? "idea" : "ideas"}`].filter(Boolean);
  const icon = w.broken ? "broken" : w.confusing ? "confusing" : "idea";
  return [{ key: `help-new:${w.latest}`, icon, title: w.new === 1 ? "1 new problem or idea" : `${w.new} new problems and ideas`, detail: kinds.join(", "), at: w.latest, href }];
}
