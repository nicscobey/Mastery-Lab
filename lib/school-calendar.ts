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

/** "A" or "B" for a title starting with "Day A" / "Day B". */
export function dayTitleBase(title: string): "A" | "B" | null {
  const m = /^day ([ab])(?:$|[^a-z0-9])/i.exec(title);
  return m ? (m[1].toUpperCase() as "A" | "B") : null;
}

/** An all-day event counts as a school day when its title starts with "Day " (or the teacher added it). */
export function isDayTitle(title: string, extraTitles: readonly string[] = []): boolean {
  return /^day /i.test(title) || extraTitles.includes(title);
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
 * after). A timed event comes back only when its title starts with "Day A" or
 * "Day B" (some school websites export "Day A" as 6:00 AM–10:00 PM), for the
 * date it starts on in the feed's zone, and only on a date without an all-day
 * day event; other timed events are skipped.
 * Throws on text that isn't iCal.
 */
export function parseFeed(text: string, from: string, to: string): ParsedFeed {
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
      if (!dayTitleBase(title)) return;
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
    if (!event.startDate.isDate && !dayTitleBase(dayTitle(String(event.summary ?? "")))) continue;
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
  const allDayDays = new Set(events.filter((e) => isDayTitle(e.title)).map((e) => e.date));
  events.push(...timed.filter((e) => !allDayDays.has(e.date)));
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

export type DayTypeInfo = { id: string; title: string; base: "A" | "B" | null; timesSet: boolean; times: { schoolPeriodId: string; startsAt: string; endsAt: string }[] };

/**
 * The bell times a kind of day uses: its own once set; before that its base
 * day's ("Day B"), provisionally; with no base day, none. As
 * private.day_type_times_of in the database.
 */
export function timesFor(dayType: DayTypeInfo, all: DayTypeInfo[]): { times: DayTypeInfo["times"]; provisional: boolean } {
  if (dayType.timesSet) return { times: dayType.times, provisional: false };
  const base = dayType.base ? all.find((d) => d.title === `Day ${dayType.base}` && d.timesSet && d.id !== dayType.id) : null;
  return base ? { times: base.times, provisional: true } : { times: [], provisional: false };
}
