import fs from "node:fs/promises";
import path from "node:path";
import { safeFetchText } from "@/lib/safe-fetch";
import { googleFeedUrl, isCalendarLink, parseFeed, schoolYearRange, type ParsedFeed } from "@/lib/school-calendar";
import { testFeaturesAllowed } from "@/lib/test-build";

// Reading a school's public Google Calendar (docs/due-days-design.md §2.7):
// the public iCal feed and nothing else, no Google sign-in, no API key. The
// feed is capped at 5 MB and 10 seconds; a larger or slower one is an error,
// never a partial sync.
//
// A school's own calendar link (https://, or webcal:// made https://) is read
// through lib/safe-fetch.ts: public addresses only, after every redirect too.
//
// Browser tests never reach Google: with STEMWISE_ICAL_FIXTURES_DIR set
// (playwright.config.ts) and outside production (or in the browser tests' own
// local build, lib/test-build.ts), a Calendar ID like
// "fixture-ab-days@test" (or the link https://fixture.test/ab-days.ics)
// reads <dir>/ab-days.ics instead.

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

export const SYNC_ERRORS = {
  notPublic:
    "This calendar isn't public. In Google Calendar: Settings and sharing → Access permissions → Make available to public.",
  noAnswer: "Google Calendar didn't answer. STEMwise will try again tomorrow.",
  tooBig: "This calendar's feed is too big to read (over 5 MB).",
  notCalendar: "This calendar's feed couldn't be read. Check the Calendar ID.",
  linkNotFound: "This calendar link didn't work: the website said it isn't there, or isn't shared. Check the link.",
  linkNotAllowed: "This link can't be used: it has to be a public https:// (or webcal://) calendar link.",
  linkNoAnswer: "The calendar's website didn't answer. STEMwise will try again tomorrow.",
  linkNotCalendar: "This link isn't a calendar feed. Look for the calendar's \"Subscribe\", \"iCal\" or \"Export\" link.",
} as const;

export type FeedResult = { ok: true; feed: ParsedFeed } | { ok: false; error: string };

async function fixtureText(calendarId: string): Promise<string | null> {
  const dir = process.env.STEMWISE_ICAL_FIXTURES_DIR;
  const m = /^fixture-([a-z0-9-]{1,40})@test$/.exec(calendarId) ?? /^https:\/\/fixture\.test\/([a-z0-9-]{1,40})\.ics$/.exec(calendarId);
  if (!dir || !m || !testFeaturesAllowed()) return null;
  try {
    return await fs.readFile(path.join(dir, `${m[1]}.ics`), "utf8");
  } catch {
    // No such file: like a calendar that isn't public (Google answers 404).
    return NOT_PUBLIC;
  }
}

const NOT_PUBLIC = "\u0000not-public";

async function readCapped(res: Response): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return null;
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** The school year's day events from a Calendar ID or a calendar link, or a plain-words error. */
/** `kinds`: the calendar's kinds of day, so timed events titled with one count (parseFeed). */
export async function readSchoolCalendar(calendarId: string, schoolYear: string, kinds: readonly string[] = []): Promise<FeedResult> {
  const { from, to } = schoolYearRange(schoolYear);
  const link = isCalendarLink(calendarId);
  let text = await fixtureText(calendarId);
  if (text === NOT_PUBLIC) return { ok: false, error: link ? SYNC_ERRORS.linkNotFound : SYNC_ERRORS.notPublic };
  if (text === null && link) {
    const res = await safeFetchText(calendarId, { timeoutMs: TIMEOUT_MS, maxBytes: MAX_BYTES });
    if (!res.ok) {
      const errors = { unsafe: SYNC_ERRORS.linkNotAllowed, "too-many-redirects": SYNC_ERRORS.linkNotAllowed, "too-big": SYNC_ERRORS.tooBig, "no-answer": SYNC_ERRORS.linkNoAnswer };
      return { ok: false, error: errors[res.reason] };
    }
    if ([401, 403, 404, 410].includes(res.status)) return { ok: false, error: SYNC_ERRORS.linkNotFound };
    if (res.status < 200 || res.status >= 300) return { ok: false, error: SYNC_ERRORS.linkNoAnswer };
    text = res.text;
  }
  if (text === null) {
    let res: Response;
    try {
      res = await fetch(googleFeedUrl(calendarId), {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
        redirect: "follow",
        headers: { accept: "text/calendar" },
      });
    } catch {
      return { ok: false, error: SYNC_ERRORS.noAnswer };
    }
    if (res.status === 404 || res.status === 403 || res.status === 401) return { ok: false, error: SYNC_ERRORS.notPublic };
    if (!res.ok) return { ok: false, error: SYNC_ERRORS.noAnswer };
    try {
      text = await readCapped(res);
    } catch {
      return { ok: false, error: SYNC_ERRORS.noAnswer };
    }
    if (text === null) return { ok: false, error: SYNC_ERRORS.tooBig };
  }
  if (!text || !/BEGIN:VCALENDAR/i.test(text)) return { ok: false, error: link ? SYNC_ERRORS.linkNotCalendar : SYNC_ERRORS.notPublic };
  try {
    return { ok: true, feed: parseFeed(text, from, to, kinds) };
  } catch {
    return { ok: false, error: link ? SYNC_ERRORS.linkNotCalendar : SYNC_ERRORS.notCalendar };
  }
}
