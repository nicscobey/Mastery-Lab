// A made-up school's calendar feed, as Google Calendar publishes it: one
// all-day event per school day ("Day A", "Day B", "Day A - Late Start", …)
// in an A/B rotation by date, irregular Fridays, breaks, holidays, and other
// events (multi-day breaks, a timed evening event).
//
// The fixture files beside this one were written by it for 2026-27
// (write-fixtures.mjs); the browser tests call schoolYearFeed() for the
// current school year.

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
const iso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

/**
 * The school year starting in August of `start`. Options: `remove` (dates
 * without school any more), `retitle` ({date: title}) and `last` (the last
 * school day, "YYYY-MM-DD"; June 11 by default; the browser tests use
 * June 30, so the year has school days left until it ends). Returns the
 * feed text and its school days as [date, title].
 * @param {number} start
 * @param {{ remove?: string[], retitle?: Record<string, string>, last?: string }} [options]
 * @returns {{ text: string, days: [string, string][] }}
 */
export function schoolYearFeed(start, { remove = [], retitle = {}, last: lastDay } = {}) {
  const y0 = start;
  const y1 = start + 1;
  const breaks = [[`${y0}-11-23`, `${y0}-11-27`], [`${y0}-12-21`, `${y1}-01-01`], [`${y1}-03-29`, `${y1}-04-02`]];
  const holidays = [`${y0}-09-07`, `${y0}-10-12`, `${y0}-11-11`, `${y1}-01-18`, `${y1}-02-15`, `${y1}-05-31`];
  const first = new Date(Date.UTC(y0, 7, 17));
  const last = lastDay ? new Date(`${lastDay}T00:00:00Z`) : new Date(Date.UTC(y1, 5, 11));
  // Fridays are irregular: school every other week, plus exceptions.
  const extraFridays = [`${y0}-10-30`, `${y1}-03-12`];
  const skippedFridays = [`${y1}-02-05`];
  const noFridaySchool = (d) => {
    if (extraFridays.includes(iso(d))) return false;
    if (skippedFridays.includes(iso(d))) return true;
    return Math.floor((d - first) / (7 * 86400000)) % 2 === 1;
  };
  // Special days keep the day's place in the A/B rotation.
  const specials = {
    [`${y0}-09-16`]: ' - Late Start',
    [`${y0}-10-14`]: ' – Late Start', // the same, with an en dash
    [`${y0}-12-09`]: ' - Late Start',
    [`${y0}-12-16`]: ' - Minimum Day',
    [`${y1}-01-27`]: ' - Minimum Day',
    [`${y1}-03-03`]: ' - Minimum Day',
    [`${y1}-05-26`]: ' - Minimum Day',
    [`${y1}-02-10`]: ' - Pep Rally',
  };
  const lines = ['BEGIN:VCALENDAR', 'PRODID:-//Google Inc//Google Calendar 70.9054//EN', 'VERSION:2.0', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', 'X-WR-CALNAME:Valley High Bell Schedule', 'X-WR-TIMEZONE:America/Los_Angeles'];
  const ev = (uid, date, end, summary) => lines.push('BEGIN:VEVENT', `DTSTART;VALUE=DATE:${ymd(date)}`,
    `DTEND;VALUE=DATE:${ymd(end)}`, `DTSTAMP:${y0}0801T000000Z`, `UID:${uid}@google.com`, `SUMMARY:${summary}`,
    'STATUS:CONFIRMED', 'TRANSP:TRANSPARENT', 'END:VEVENT');
  const days = [];
  let ab = 0;
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const dow = d.getUTCDay();
    const s = iso(d);
    if (dow === 0 || dow === 6) continue;
    if (breaks.some(([a, b]) => s >= a && s <= b) || holidays.includes(s)) continue;
    if (dow === 5 && noFridaySchool(d)) continue;
    const title = (ab % 2 === 0 ? 'Day A' : 'Day B') + (specials[s] ?? '');
    ab += 1;
    if (remove.includes(s)) continue;
    days.push([s, retitle[s] ?? title]);
  }
  for (const [s, title] of days) {
    const d = new Date(`${s}T00:00:00Z`);
    ev(`day-${s}`, d, addDays(d, 1), title);
  }
  ev('winter-break', new Date(Date.UTC(y0, 11, 21)), new Date(Date.UTC(y1, 0, 2)), 'Winter Break');
  ev('thanksgiving', new Date(Date.UTC(y0, 10, 23)), new Date(Date.UTC(y0, 10, 28)), 'Thanksgiving Break');
  ev('spring-break', new Date(Date.UTC(y1, 2, 29)), new Date(Date.UTC(y1, 3, 3)), 'Spring Break');
  lines.push('BEGIN:VEVENT', `DTSTART;TZID=America/Los_Angeles:${y0}0910T180000`, `DTEND;TZID=America/Los_Angeles:${y0}0910T200000`,
    `DTSTAMP:${y0}0801T000000Z`, 'UID:btsn@google.com', 'SUMMARY:Back to School Night', 'END:VEVENT');
  lines.push('END:VCALENDAR');
  return { text: lines.join('\r\n') + '\r\n', days };
}

