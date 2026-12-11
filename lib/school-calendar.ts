import ICAL from "ical.js";

// The school calendar (docs/due-days-design.md Part C): reading a school's
// public Google Calendar feed, the bell-schedule paste, and the small rules
// the School calendar page shares with its tests. No database or network
// here; the feed is fetched in lib/school-calendar-feed.ts and stored by
// public.sync_school_calendar, which applies the same title rules again.

/** An all-day event on one date (a multi-day event gives one per date). */
export type DayEvent = { date: string; title: string; uid: string };

export type ParsedFeed = {
  /** X-WR-TIMEZONE, when the feed has one. */
  timeZone: string | null;
  events: DayEvent[];
};

/**
 * "Day B – Pep Rally" and "Day B -  Pep Rally" are one title: trimmed, runs
 * of spaces made one, and the dash variants with the spaces round them made
 * " - ". The same as private.day_title in the database.
 */
export function dayTitle(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\s*[-–—]\s*/g, " - ")
    .trim();
}

/** The title is this kind of day, or "<kind> - <anything>" (titles normalized by dayTitle). */
export function startsWithKind(title: string, kind: string): boolean {
  const t = title.toLowerCase();
  const k = kind.toLowerCase();
  return t === k || t.startsWith(`${k} - `);
}

/**
 * An all-day event counts as a school day when its title starts with "Day ",
 * is a title the teacher counts as a kind of day, or is "<one of those> -
 * <anything>". As private.is_day_title in the database.
 */
export function isDayTitle(title: string, extraTitles: readonly string[] = []): boolean {
  return /^day /i.test(title) || extraTitles.some((k) => startsWithKind(title, k));
}

/** The kind of day a title borrows times from: the longest other kind it starts with, followed by " - ". */
export function parentKind(title: string, kinds: readonly string[]): string | null {
  let best: string | null = null;
  for (const k of kinds) {
    if (k.length + 3 < title.length && startsWithKind(title, k) && title.toLowerCase() !== k.toLowerCase() && (!best || k.length > best.length)) best = k;
  }
  return best;
}

/** A short label for a kind of day's badge: "A" for "Day A", "3" for "Day 3", else its first letter. */
export function shortLabel(title: string): string {
  return /^day (\S{1,3})$/i.exec(title)?.[1] ?? title.slice(0, 1).toUpperCase();
}

/** Jul 1 – Jun 30: "2026-27". */
export function schoolYearOf(date: Date): string {
  const y = date.getFullYear();
  const start = date.getMonth() >= 6 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** Jul 1 and Jun 30 of a school year, as "YYYY-MM-DD". */
export function schoolYearRange(schoolYear: string): { from: string; to: string } {
  const start = Number(schoolYear.slice(0, 4));
  return { from: `${start}-07-01`, to: `${start + 1}-06-30` };
}

const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

/** Every date from a (inclusive) to b (exclusive), as "YYYY-MM-DD". */
function datesBetween(start: ICAL.Time, end: ICAL.Time, cap = 60): string[] {
  const out: string[] = [];
  const d = start.clone();
  while (d.compare(end) < 0 && out.length < cap) {
    out.push(isoDate(d));
    d.adjust(1, 0, 0, 0);
  }
  return out;
}

/** A zone's offset from UTC (ms) at an instant. */
function zoneOffset(zone: string, at: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - at;
}

const validZone = (zone: string | null | undefined): zone is string => {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/**
 * The date a timed event starts on, in the feed's zone. A start in the feed's
 * own zone, or floating, is read as written; a UTC start, or one in another
 * named zone, is moved into the feed's zone first.
 */
function timedStartDate(t: ICAL.Time, tzid: string | null, feedZone: string | null): string {
  const zone = t.zone?.tzid === "UTC" ? "UTC" : tzid;
  if (!zone || zone === "floating" || !validZone(feedZone) || zone === feedZone) return isoDate(t);
  const wall = Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second);
  const instant = zone === "UTC" ? wall : validZone(zone) ? wall - zoneOffset(zone, wall) : null;
  if (instant === null) return isoDate(t);
  return new Intl.DateTimeFormat("en-CA", { timeZone: feedZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(instant));
}

/**
 * The day events of a feed between two dates (inclusive), recurring ones
 * expanded (with EXDATE and edited instances, by ical.js) and cancelled ones
 * left out. All-day events all come back (other events are listed as
 * ignored); a multi-day one counts for each date it covers (DTEND is the day
 * after). A timed event comes back only when its title is one of the calendar's
 * kinds of day (`kinds`), or one the feed itself names ("Day <word>", or an
 * all-day day title), or starts with one followed by " - " (some school
 * websites export "Day A" as 6:00 AM–10:00 PM): for the date it starts on in
 * the feed's zone, and only on a date without an all-day day event; other
 * timed events are skipped.
 * Throws on text that isn't iCal.
 */
export function parseFeed(text: string, from: string, to: string, kinds: readonly string[] = []): ParsedFeed {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== "vcalendar") throw new Error("not a calendar");
  const tz = root.getFirstPropertyValue("x-wr-timezone");
  const feedZone = typeof tz === "string" && tz ? tz : (root.getFirstSubcomponent("vtimezone")?.getFirstPropertyValue("tzid") as string | null) ?? null;
  const vevents = root.getAllSubcomponents("vevent");

  // Edited instances (RECURRENCE-ID) belong to their series.
  const masters = new Map<string, ICAL.Event>();
  const exceptions: ICAL.Component[] = [];
  for (const c of vevents) {
    if (c.hasProperty("recurrence-id")) exceptions.push(c);
    else {
      const uid = String(c.getFirstPropertyValue("uid") ?? "");
      masters.set(uid || `no-uid-${masters.size}`, new ICAL.Event(c));
    }
  }
  const standalone: ICAL.Event[] = [];
  for (const c of exceptions) {
    const master = masters.get(String(c.getFirstPropertyValue("uid") ?? ""));
    if (master) master.relateException(c);
    else standalone.push(new ICAL.Event(c));
  }

  const windowStart = ICAL.Time.fromDateString(from);
  const windowEnd = ICAL.Time.fromDateString(to);
  windowEnd.adjust(1, 0, 0, 0);
  const events: DayEvent[] = [];
  const timed: DayEvent[] = [];
  const add = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time | null) => {
    if (String(item.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    const title = dayTitle(String(item.summary ?? ""));
    if (!title) return;
    if (!start.isDate) {
      const tzid = item.component.getFirstProperty("dtstart")?.getParameter("tzid");
      const date = timedStartDate(start, typeof tzid === "string" ? tzid : null, feedZone);
      if (date >= from && date <= to) timed.push({ date, title, uid: item.uid ?? "" });
      return;
    }
    let last = end && end.isDate && end.compare(start) > 0 ? end : null;
    if (!last) {
      last = start.clone();
      last.adjust(1, 0, 0, 0);
    }
    for (const date of datesBetween(start, last)) {
      if (date >= from && date <= to) events.push({ date, title, uid: item.uid ?? "" });
    }
  };

  for (const event of [...masters.values(), ...standalone]) {
    if (!event.startDate) continue;
    if (!event.startDate.isDate && !dayTitle(String(event.summary ?? ""))) continue;
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate);
      continue;
    }
    const it = event.iterator();
    for (let next = it.next(), n = 0; next && n < 2000; next = it.next(), n += 1) {
      if (next.compare(windowEnd) >= 0) break;
      const o = event.getOccurrenceDetails(next);
      const end = o.endDate;
      if (end.compare(windowStart) <= 0 && o.startDate.compare(windowStart) < 0) continue;
      add(o.item, o.startDate, end);
    }
  }

  // A timed day event counts only on a date without an all-day one (a timed
  // "Day B staff meeting" doesn't turn that Day B into a new kind of day).
  const allDayDays = new Set(events.filter((e) => isDayTitle(e.title, kinds)).map((e) => e.date));
  const roots = [
    ...kinds,
    ...new Set([...events, ...timed].map((e) => e.title).filter((t) => /^day \S+$/i.test(t))),
    ...new Set(events.map((e) => e.title).filter((t) => isDayTitle(t, kinds))),
  ];
  events.push(...timed.filter((e) => !allDayDays.has(e.date) && roots.some((k) => startsWithKind(e.title, k))));
  events.sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1));
  return { timeZone: typeof tz === "string" && tz ? tz : null, events };
}

/** What a feed holds, for setup step 3: the kinds of day by count, and the other events. */
export function summarizeFeed(events: DayEvent[], extraTitles: readonly string[] = []) {
  const days = new Map<string, Set<string>>();
  const other = new Map<string, Set<string>>();
  for (const e of events) {
    const into = isDayTitle(e.title, extraTitles) ? days : other;
    if (!into.has(e.title)) into.set(e.title, new Set());
    into.get(e.title)!.add(e.date);
  }
  const list = (m: Map<string, Set<string>>) =>
    [...m].map(([title, dates]) => ({ title, days: dates.size })).sort((a, b) => b.days - a.days || a.title.localeCompare(b.title));
  return { dayTypes: list(days), otherEvents: list(other) };
}

/**
 * The Calendar ID from what the teacher pasted: the ID itself, the public
 * iCal address, or the calendar's embed or share link. Null when it's none
 * of those.
 */
export function calendarIdFrom(input: string): string | null {
  const text = input.trim();
  if (!text) return null;
  const valid = (id: string) => (/^[^\s/?#]{1,200}@[^\s/?#]{1,100}$/.test(id) ? id : null);
  if (!/^(https?:|webcal:)/i.test(text)) return valid(text);
  let url: URL;
  try {
    url = new URL(text.replace(/^webcal:/i, "https:"));
  } catch {
    return null;
  }
  const ical = /\/calendar\/ical\/([^/]+)\//.exec(url.pathname);
  if (ical) return valid(decodeURIComponent(ical[1]));
  const param = url.searchParams.get("src") ?? url.searchParams.get("cid");
  if (!param) return null;
  // A share link's cid is the ID in base64.
  if (!param.includes("@")) {
    try {
      return valid(Buffer.from(param, "base64").toString("utf8"));
    } catch {
      return null;
    }
  }
  return valid(param);
}

const NOT_A_CALENDAR =
  "That doesn't look like a Calendar ID or a calendar link. A Calendar ID ends in @group.calendar.google.com; a link starts with https:// or webcal://.";

/**
 * What the teacher pasted, as it's stored on the calendar: a Google Calendar
 * ID (from the ID or any Google Calendar link, as before), or another
 * school's calendar link (https://, or webcal:// made https://). A link is
 * not a secret. It's only fetched under lib/safe-fetch.ts's rules.
 */
export function calendarSourceFrom(input: string): { source: string } | { error: string } {
  const id = calendarIdFrom(input);
  if (id) return { source: id };
  const text = input.trim();
  if (/^http:\/\//i.test(text)) return { error: "Use the calendar's https:// (or webcal://) link: STEMwise doesn't read http:// links." };
  if (!/^(https|webcal):\/\//i.test(text)) return { error: NOT_A_CALENDAR };
  let url: URL;
  try {
    url = new URL(text.replace(/^webcal:/i, "https:"));
  } catch {
    return { error: NOT_A_CALENDAR };
  }
  // A Google Calendar link without the calendar's ID in it (calendarIdFrom found none).
  if (/(^|\.)google\.com$/i.test(url.hostname)) return { error: NOT_A_CALENDAR };
  if (url.username || url.password || (url.port !== "" && url.port !== "443")) {
    return { error: "This link can't be used. Paste a calendar link like https://school.org/calendar.ics." };
  }
  url.hash = "";
  if (url.href.length > 300) return { error: "This calendar link is too long (over 300 characters)." };
  return { source: url.href };
}

/** A stored calendar source that's a link, not a Google Calendar ID. */
export const isCalendarLink = (source: string) => /^https:\/\//i.test(source);

export const googleFeedUrl = (calendarId: string) =>
  `https://calendar.google.com/calendar/ical/${encodeURIComponent(calendarId)}/public/basic.ics`;

// Bell times -----------------------------------------------------------------

export type BellRow = { period: string; startsAt: string; endsAt: string };

/** "P3", "Per. 3", "3rd period", "Period 3" → "Period 3"; anything else as typed. */
export function periodName(raw: string): string {
  const t = raw.replace(/\s+/g, " ").trim().replace(/[:\-–—]+$/, "").trim();
  const m = /^(?:p|per\.?|period)\s*(\d{1,2})$/i.exec(t) ?? /^(\d{1,2})(?:st|nd|rd|th)?\s*(?:period|per\.?)?$/i.exec(t);
  return m ? `Period ${Number(m[1])}` : t;
}

/**
 * "9:55", "9:55 AM", "1:15pm" → "09:55", "13:15". Without AM or PM, hours
 * 1 to 5 are afternoon (a school day runs about 7 to 4). Null when it isn't a time.
 */
export function bellTime(raw: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])?\.?\s*m?\.?$/i.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (h > 23 || min > 59) return null;
  const ap = m[3]?.toLowerCase();
  if (ap === "p" && h < 12) h += 12;
  else if (ap === "a" && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 5) h += 12;
  return `${pad(h)}:${pad(min)}`;
}

/**
 * Rows pasted from a bell schedule: "Period 3 9:55 10:45", "P3 9:55 AM -
 * 10:45 AM", or a spreadsheet's tab-separated cells. Lines without two
 * times (a heading, "Lunch 11:30") are left out and returned as skipped.
 */
export function parseBellSchedule(text: string): { rows: BellRow[]; skipped: string[] } {
  const rows: BellRow[] = [];
  const skipped: string[] = [];
  const time = String.raw`\d{1,2}:\d{2}\s*(?:[ap]\.?m?\.?)?`;
  const re = new RegExp(String.raw`^(.*?)[\s,]+(${time})(?:\s*(?:[-–—,]|to)\s*|\s+)(${time})\s*$`, "i");
  for (const line of text.split(/\r?\n/)) {
    const l = line.replace(/ /g, " ").trim();
    if (!l) continue;
    const m = re.exec(l);
    const start = m && bellTime(m[2]);
    const end = m && bellTime(m[3]);
    const name = m ? periodName(m[1]) : "";
    if (!m || !start || !end || !name || start >= end) {
      skipped.push(l);
      continue;
    }
    rows.push({ period: name, startsAt: start, endsAt: end });
  }
  return { rows, skipped };
}

/** The school period a STEMwise period's label points at ("Period 3", "P3", "3rd"), by its number. */
export function guessSchoolPeriod<T extends { id: string; name: string }>(label: string | null, schoolPeriods: T[]): T | null {
  if (!label) return null;
  const exact = schoolPeriods.find((p) => p.name.toLowerCase() === label.trim().toLowerCase());
  if (exact) return exact;
  const num = /(\d{1,2})/.exec(label)?.[1];
  if (!num) return null;
  return schoolPeriods.find((p) => periodName(p.name) === `Period ${Number(num)}`) ?? null;
}

// The year view ----------------------------------------------------------------

/** The months from a school year's first to last day, each as its weeks of dates (null outside the month). */
export function yearMonths(first: string, last: string): { key: string; label: string; weeks: (string | null)[][] }[] {
  const out: { key: string; label: string; weeks: (string | null)[][] }[] = [];
  let y = Number(first.slice(0, 4));
  let m = Number(first.slice(5, 7));
  const endKey = last.slice(0, 7);
  for (let guard = 0; guard < 24; guard += 1) {
    const key = `${y}-${pad(m)}`;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    // Monday first.
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
    const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${key}-${pad(i + 1)}`)];
    while (cells.length % 7) cells.push(null);
    const weeks: (string | null)[][] = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    out.push({
      key,
      label: new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
      weeks,
    });
    if (key >= endKey) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/** "Mon, Dec 14" for a "YYYY-MM-DD" date (no time zone involved). */
export function dateLabel(date: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}

/** "9:55 AM" for "09:55". */
export function bellTimeLabel(t: string): string {
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${pad(m)} ${h < 12 ? "AM" : "PM"}`;
}

/** A moment shown in the school's zone ("Wed, Dec 16, 9:55 AM"). */
export function schoolTimeText(iso: string, timeZone: string, withDate = true): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone,
    ...(withDate ? { weekday: "short", month: "short", day: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Today's date in a zone, "YYYY-MM-DD". */
export function todayIn(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parts;
}

/** "This moves 5 due times." */
export const movesHeading = (n: number) => `This moves ${n} due ${n === 1 ? "time" : "times"}.`;

// Which periods meet on a day (the day panel) ------------------------------------

export type BellTime = { schoolPeriodId: string; startsAt: string; endsAt: string };
/** A set of bell times: weekdays [] is "Every weekday"; [1, 5] is Mon & Fri (ISO: 1 = Monday). */
export type TimeSet = { weekdays: number[]; times: BellTime[] };
export type DayTypeInfo = { id: string; title: string; parentId: string | null; timesSet: boolean; sets: TimeSet[] };

/** ISO weekday (1 = Monday … 7 = Sunday) of a "YYYY-MM-DD" date. */
export function isoWeekday(date: string): number {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "Every weekday", "Wed", "Mon & Fri", "Mon, Wed & Fri". */
export function weekdaysLabel(weekdays: readonly number[]): string {
  if (weekdays.length === 0) return "Every weekday";
  const names = [...weekdays].sort((a, b) => a - b).map((w) => WEEKDAY_SHORT[w - 1]);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} & ${names.at(-1)}`;
}

/**
 * The bell times a kind of day uses on a weekday: its set for that weekday,
 * else its "Every weekday" set; a kind with neither borrows from its parent
 * ("Day B" for "Day B - Pep Rally"), provisionally. As private.day_times in
 * the database. `from` is the kind of day whose times they are.
 */
export function timesOn(dayType: DayTypeInfo, weekday: number, all: readonly DayTypeInfo[]): { times: BellTime[]; provisional: boolean; from: DayTypeInfo | null } {
  let d: DayTypeInfo | undefined = dayType;
  for (let depth = 0; d && depth < 20; depth += 1) {
    const set = d.sets.find((x) => x.weekdays.includes(weekday)) ?? d.sets.find((x) => x.weekdays.length === 0);
    if (set) return { times: set.times, provisional: depth > 0, from: d };
    const parentId: string | null = d.parentId;
    d = parentId ? all.find((x) => x.id === parentId) : undefined;
  }
  return { times: [], provisional: false, from: null };
}

/** The kind of day whose times a kind borrows until it has its own (its nearest parent with times). */
export function borrowsFrom(dayType: DayTypeInfo, all: readonly DayTypeInfo[]): DayTypeInfo | null {
  if (dayType.sets.length > 0) return null;
  let d = dayType.parentId ? all.find((x) => x.id === dayType.parentId) : undefined;
  for (let depth = 0; d && depth < 20; depth += 1) {
    if (d.sets.length > 0) return d;
    const parentId: string | null = d.parentId;
    d = parentId ? all.find((x) => x.id === parentId) : undefined;
  }
  return null;
}

/** "Reverse the order": the same time slots, the periods in the opposite order. */
export function reverseOrder<T extends { period: string; startsAt: string; endsAt: string }>(rows: readonly T[]): T[] {
  const sorted = [...rows].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const periods = sorted.map((r) => r.period).reverse();
  return sorted.map((r, i) => ({ ...r, period: periods[i] }));
}
