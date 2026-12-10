import fs from "node:fs/promises";
import path from "node:path";
import { googleFeedUrl, parseFeed, schoolYearRange, type ParsedFeed } from "@/lib/school-calendar";

// Reading a school's public Google Calendar (docs/due-days-design.md §2.7):
// the public iCal feed and nothing else, no Google sign-in, no API key. The
// feed is capped at 5 MB and 10 seconds; a larger or slower one is an error,
// never a partial sync.
//
// Browser tests never reach Google: with STEMWISE_ICAL_FIXTURES_DIR set
// (playwright.config.ts) and outside production, a Calendar ID like
// "fixture-ab-days@test" reads <dir>/ab-days.ics instead.

const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

export const SYNC_ERRORS = {
  notPublic:
    "This calendar isn't public. In Google Calendar: Settings and sharing → Access permissions → Make available to public.",
  noAnswer: "Google Calendar didn't answer. STEMwise will try again tomorrow.",
  tooBig: "This calendar's feed is too big to read (over 5 MB).",
  notCalendar: "This calendar's feed couldn't be read. Check the Calendar ID.",
} as const;

export type FeedResult = { ok: true; feed: ParsedFeed } | { ok: false; error: string };

async function fixtureText(calendarId: string): Promise<string | null> {
  const dir = process.env.STEMWISE_ICAL_FIXTURES_DIR;
  const m = /^fixture-([a-z0-9-]{1,40})@test$/.exec(calendarId);
  if (!dir || !m || process.env.NODE_ENV === "production") return null;
  try {
    return await fs.readFile(path.join(dir, `${m[1]}.ics`), "utf8");
  } catch {
    return "";
  }
}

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

/** The school year's all-day events from a Calendar ID, or a plain-words error. */
export async function readSchoolCalendar(calendarId: string, schoolYear: string): Promise<FeedResult> {
  const { from, to } = schoolYearRange(schoolYear);
  let text = await fixtureText(calendarId);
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
  if (!text || !/BEGIN:VCALENDAR/i.test(text)) return { ok: false, error: SYNC_ERRORS.notPublic };
  try {
    return { ok: true, feed: parseFeed(text, from, to) };
  } catch {
    return { ok: false, error: SYNC_ERRORS.notCalendar };
  }
}
