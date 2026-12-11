// The school calendar's pure rules (lib/school-calendar.ts): reading the
// school's iCal feed (fixture files, never the real calendar), the bell
// schedule paste, Calendar IDs, and the year view.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  bellTime,
  bellTimeLabel,
  calendarIdFrom,
  calendarSourceFrom,
  dateLabel,
  dayTitle,
  googleFeedUrl,
  guessSchoolPeriod,
  isDayTitle,
  isoWeekday,
  parentKind,
  reverseOrder,
  shortLabel,
  startsWithKind,
  timesOn,
  weekdaysLabel,
  type DayTypeInfo,
  movesHeading,
  parseBellSchedule,
  parseFeed,
  periodName,
  schoolTimeText,
  schoolYearOf,
  summarizeFeed,
  todayIn,
  yearMonths,
} from "../school-calendar";

const fixture = (name: string) => fs.readFileSync(path.join(import.meta.dirname, "fixtures/school-calendar", name), "utf8");

test("titles: dashes and spaces made one, the kind of day a title starts with, which events are days", () => {
  assert.equal(dayTitle("  Day B –  Pep   Rally "), "Day B - Pep Rally");
  assert.equal(dayTitle("Day B—Minimum Day"), "Day B - Minimum Day");
  // Any kind of day, not only Day A / Day B: the longest one the title starts with, then " - ".
  const kinds = ["Day A", "Day A - Late Start", "Day 3", "Red", "Odd Day"];
  assert.equal(parentKind("Day A - Late Start", kinds), "Day A");
  assert.equal(parentKind("Day A - Late Start - Assembly", kinds), "Day A - Late Start");
  assert.equal(parentKind("Day 3 - Minimum Day", kinds), "Day 3");
  assert.equal(parentKind("red - late start", kinds), "Red");
  assert.equal(parentKind("Odd Day - Late Start", kinds), "Odd Day");
  assert.equal(parentKind("Day A", kinds), null);
  assert.equal(parentKind("Day Assembly", kinds), null);
  assert.equal(parentKind("Reduced Day", kinds), null);
  assert.ok(startsWithKind("Day 3 - Minimum Day", "Day 3") && !startsWithKind("Day 30", "Day 3") && !startsWithKind("Day B staff meeting", "Day B"));
  assert.ok(isDayTitle("Day A"));
  assert.ok(!isDayTitle("Winter Break"));
  assert.ok(isDayTitle("Rally schedule", ["Rally schedule"]));
  assert.ok(isDayTitle("Red - Late Start", ["Red"]) && !isDayTitle("Redwood Trip", ["Red"]));
  assert.deepEqual(["Day A", "Day 3", "Day Red", "Odd Day", "Minimum Day"].map(shortLabel), ["A", "3", "Red", "O", "M"]);
});

test("the fixture school year: A/B days, late starts, minimum days, a pep rally, irregular Fridays, breaks ignored", () => {
  const feed = parseFeed(fixture("ab-days.ics"), "2026-07-01", "2027-06-30");
  assert.equal(feed.timeZone, "America/Los_Angeles");
  const { dayTypes, otherEvents } = summarizeFeed(feed.events);
  assert.deepEqual(dayTypes, [
    { title: "Day B", days: 82 },
    { title: "Day A", days: 79 },
    { title: "Day A - Minimum Day", days: 3 },
    { title: "Day A - Late Start", days: 2 },
    { title: "Day A - Pep Rally", days: 1 },
    { title: "Day B - Late Start", days: 1 },
    { title: "Day B - Minimum Day", days: 1 },
  ]);
  // Multi-day all-day events count each date (DTEND is the day after); the timed one is left out.
  assert.deepEqual(otherEvents, [
    { title: "Winter Break", days: 12 },
    { title: "Spring Break", days: 5 },
    { title: "Thanksgiving Break", days: 5 },
  ]);
  const on = (date: string) => feed.events.filter((e) => e.date === date).map((e) => e.title);
  // Fridays: school on Oct 30, none on Nov 6.
  assert.deepEqual(on("2026-10-30"), ["Day B"]);
  assert.deepEqual(on("2026-11-06"), []);
  // DST weeks: all-day events are plain dates, never shifted.
  assert.deepEqual(on("2026-11-02"), ["Day A"]);
  assert.deepEqual(on("2027-03-15"), ["Day A"]);
  assert.deepEqual(on("2026-12-16"), ["Day B - Minimum Day"]);
  // Only the window asked for.
  assert.ok(parseFeed(fixture("ab-days.ics"), "2026-12-01", "2026-12-31").events.every((e) => e.date.startsWith("2026-12")));
});

test("a changed feed: a day removed and a title changed", () => {
  const before = parseFeed(fixture("ab-days.ics"), "2026-07-01", "2027-06-30").events;
  const after = parseFeed(fixture("ab-days-changed.ics"), "2026-07-01", "2027-06-30").events;
  const key = (e: { date: string; title: string }) => `${e.date} ${e.title}`;
  const was = new Set(before.map(key));
  const now = new Set(after.map(key));
  assert.deepEqual([...was].filter((k) => !now.has(k)).sort(), ["2026-12-15 Day A", "2027-01-08 Day B"]);
  assert.deepEqual([...now].filter((k) => !was.has(k)), ["2026-12-15 Day A - Minimum Day"]);
});

test("recurring events: EXDATE, an edited instance, a cancelled one, multi-day, no DTEND, timed events skipped", () => {
  const feed = parseFeed(fixture("recurring.ics"), "2027-01-01", "2027-01-31");
  assert.equal(feed.timeZone, null);
  assert.deepEqual(
    feed.events.map((e) => `${e.date} ${e.title}`),
    ["2027-01-01 Winter Break", "2027-01-04 Day A", "2027-01-05 Day B", "2027-01-06 Day B", "2027-01-08 Day B", "2027-01-18 Day A - Late Start"],
  );
  assert.throws(() => parseFeed("<html>Not found</html>", "2027-01-01", "2027-01-31"));
});

test("Calendar ID: the ID, the iCal address, the embed link and the share link; anything else is refused", () => {
  const id = "c_abc123@group.calendar.google.com";
  assert.equal(calendarIdFrom(` ${id} `), id);
  assert.equal(calendarIdFrom(googleFeedUrl(id)), id);
  assert.equal(calendarIdFrom(`https://calendar.google.com/calendar/embed?src=${encodeURIComponent(id)}&ctz=America%2FLos_Angeles`), id);
  assert.equal(calendarIdFrom(`https://calendar.google.com/calendar/u/0?cid=${Buffer.from(id).toString("base64")}`), id);
  assert.equal(calendarIdFrom("webcal://calendar.google.com/calendar/ical/school%40example.org/public/basic.ics"), "school@example.org");
  assert.equal(calendarIdFrom("https://example.org/calendar"), null);
  assert.equal(calendarIdFrom("not an id"), null);
  assert.equal(googleFeedUrl(id), "https://calendar.google.com/calendar/ical/c_abc123%40group.calendar.google.com/public/basic.ics");
});

test("the bell schedule paste: periods, AM/PM, spreadsheets; other lines skipped", () => {
  const { rows, skipped } = parseBellSchedule(
    "Bell schedule\nPeriod 1 8:00 8:50\nP2 8:55 AM - 9:45 AM\n3rd period\t9:55\t10:45\nLunch 11:30\nPer. 6 1:15 to 2:05\nAdvisory 12:05pm–12:35pm",
  );
  assert.deepEqual(rows, [
    { period: "Period 1", startsAt: "08:00", endsAt: "08:50" },
    { period: "Period 2", startsAt: "08:55", endsAt: "09:45" },
    { period: "Period 3", startsAt: "09:55", endsAt: "10:45" },
    { period: "Period 6", startsAt: "13:15", endsAt: "14:05" },
    { period: "Advisory", startsAt: "12:05", endsAt: "12:35" },
  ]);
  assert.deepEqual(skipped, ["Bell schedule", "Lunch 11:30"]);
  assert.equal(bellTime("12:30"), "12:30");
  assert.equal(bellTime("12:10 am"), "00:10");
  assert.equal(bellTime("7:45"), "07:45");
  assert.equal(bellTime("25:00"), null);
  assert.equal(periodName("p 4"), "Period 4");
  assert.equal(bellTimeLabel("13:05"), "1:05 PM");
});

test("linking periods: a STEMwise period's label points at its school period by number", () => {
  const sps = [
    { id: "1", name: "Period 1" },
    { id: "3", name: "Period 3" },
    { id: "adv", name: "Advisory" },
  ];
  assert.equal(guessSchoolPeriod("Period 3", sps)?.id, "3");
  assert.equal(guessSchoolPeriod("P1", sps)?.id, "1");
  assert.equal(guessSchoolPeriod("3rd", sps)?.id, "3");
  assert.equal(guessSchoolPeriod("advisory", sps)?.id, "adv");
  assert.equal(guessSchoolPeriod("Period 5", sps), null);
  assert.equal(guessSchoolPeriod(null, sps), null);
});

test("dates and times: the school year, the year view, the school's zone across DST", () => {
  assert.equal(schoolYearOf(new Date(2026, 11, 10)), "2026-27");
  assert.equal(schoolYearOf(new Date(2027, 5, 30)), "2026-27");
  assert.equal(schoolYearOf(new Date(2027, 6, 1)), "2027-28");
  const months = yearMonths("2026-08-17", "2027-06-11");
  assert.equal(months.length, 11);
  assert.equal(months[0].label, "August 2026");
  // Aug 1 2026 is a Saturday: the first week (Monday first) has 5 blanks.
  assert.deepEqual(months[0].weeks[0], [null, null, null, null, null, "2026-08-01", "2026-08-02"]);
  assert.ok(months.every((m) => m.weeks.every((w) => w.length === 7)));
  assert.equal(dateLabel("2026-12-16"), "Wed, Dec 16");
  // 8:00 AM at school on both sides of a DST change.
  assert.equal(schoolTimeText("2026-10-30T15:00:00Z", "America/Los_Angeles"), "Fri, Oct 30, 8:00 AM");
  assert.equal(schoolTimeText("2026-11-02T16:00:00Z", "America/Los_Angeles"), "Mon, Nov 2, 8:00 AM");
  assert.equal(schoolTimeText("2027-03-15T15:00:00Z", "America/Los_Angeles", false), "8:00 AM");
  assert.equal(todayIn("America/Los_Angeles", new Date("2026-12-11T05:00:00Z")), "2026-12-10");
  assert.equal(movesHeading(1), "This moves 1 due time.");
  assert.equal(movesHeading(5), "This moves 5 due times.");
});

// A real school website's export (Pacifica Christian High School, fetched
// 2026-12-10, trimmed: the day events, "No School" and "Minimum Day - No
// Classes" events and a few others, without descriptions). Every event is
// timed: the day events run 6:00 AM–10:00 PM with TZID=America/Los_Angeles.
// The export covers a rolling window (from about two months back), so its
// days start mid-October.
test("a school website's feed: timed Day A / Day B events count on the date they start; No School days are not school days", () => {
  const text = fixture("pacifica-christian.ics");
  const feed = parseFeed(text, "2026-07-01", "2027-06-30");
  assert.equal(feed.timeZone, "America/Los_Angeles");
  const { dayTypes, otherEvents } = summarizeFeed(feed.events);
  const count = Object.fromEntries(dayTypes.map((t) => [t.title, t.days]));
  assert.equal(count["Day A"], 49);
  assert.equal(count["Day B"], 52);
  assert.equal(count["Day B - Late Start"], 1);
  // "Day A - Late Start" and "Day A- Late Start" are one kind of day.
  assert.equal(count["Day A - Late Start"], 3);
  assert.equal(count["Day B - Thanksgiving Potluck"], 1);
  assert.equal(count["Day B - Minimum Day"], 5);
  assert.equal(count["Day B - Pep Rally"], 1);
  assert.equal(dayTypes.length, 12);
  // Other timed events (games, No School, Minimum Day - No Classes) are skipped, not listed.
  assert.deepEqual(otherEvents, []);
  const days = new Set(feed.events.map((e) => e.date));
  assert.equal(feed.events[0].date, "2026-10-13");
  assert.equal(feed.events.at(-1)!.date, "2027-05-14");
  assert.equal(days.size, feed.events.length, "one day event per date");

  // Every "No School - …" and "Minimum Day - No Classes - …" date has no day event.
  const noSchool = text
    .split("BEGIN:VEVENT")
    .filter((e) => /\nSUMMARY:(No School - |Minimum Day - No Classes - )/.test(e))
    .map((e) => /DTSTART;TZID=America\/Los_Angeles:(\d{4})(\d{2})(\d{2})/.exec(e)!)
    .map((m) => `${m[1]}-${m[2]}-${m[3]}`);
  assert.ok(noSchool.length >= 25, `${noSchool.length} no-school dates`);
  for (const date of ["2026-10-12", "2026-10-21", "2026-11-11", "2026-11-23", "2026-11-27"]) assert.ok(noSchool.includes(date), date);
  for (const date of noSchool) assert.equal(days.has(date), false, `${date} is no school`);
  // A Day event at 6:00 AM Pacific is that date, not the UTC date.
  assert.ok(days.has("2026-10-13") && !days.has("2026-10-12"));
});

test("timed day events: the start's date in the feed's zone, from UTC or another zone; other timed events skipped", () => {
  const feed = (events: string) =>
    parseFeed(`BEGIN:VCALENDAR\r\nX-WR-TIMEZONE:America/Los_Angeles\r\n${events}END:VCALENDAR\r\n`, "2026-07-01", "2027-06-30").events.map((e) => [e.date, e.title]);
  const ev = (uid: string, start: string, title: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART${start}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;
  assert.deepEqual(
    feed(
      ev("1", ":20261215T060000Z", "Day A") + // 10 PM Dec 14 in Los Angeles
        ev("2", ";TZID=America/New_York:20261216T010000", "Day B") + // 10 PM Dec 15 in Los Angeles
        ev("3", ";TZID=America/Los_Angeles:20261217T060000", "Day A – Late Start") +
        ev("4", ":20261218T100000", "Day B") + // floating: as written
        ev("5", ";TZID=America/Los_Angeles:20261217T150000", "Basketball - Home") +
        ev("6", ";VALUE=DATE:20261221", "Winter Break") +
        ev("7", ";TZID=America/Los_Angeles:20261222T060000", "Day of Giving") + // not "Day A"/"Day B"
        ev("8", ";VALUE=DATE:20270104", "Day A") +
        ev("9", ";TZID=America/Los_Angeles:20270104T150000", "Day B staff meeting"), // an all-day day event wins
    ),
    [["2026-12-14", "Day A"], ["2026-12-15", "Day B"], ["2026-12-17", "Day A - Late Start"], ["2026-12-18", "Day B"], ["2026-12-21", "Winter Break"], ["2027-01-04", "Day A"]],
  );
});

test("a calendar link: https or webcal (made https), not http; Google links still give the Calendar ID", () => {
  const link = "webcal://www.pacificachristian.org/about/calendar/?export=1&t=1796953589&outlook=1";
  assert.deepEqual(calendarSourceFrom(link), { source: "https://www.pacificachristian.org/about/calendar/?export=1&t=1796953589&outlook=1" });
  assert.deepEqual(calendarSourceFrom(" https://school.example.org/cal.ics#top "), { source: "https://school.example.org/cal.ics" });
  assert.deepEqual(calendarSourceFrom("webcal://calendar.google.com/calendar/ical/school%40example.org/public/basic.ics"), { source: "school@example.org" });
  assert.deepEqual(calendarSourceFrom("c_abc123@group.calendar.google.com"), { source: "c_abc123@group.calendar.google.com" });
  assert.match((calendarSourceFrom("http://school.example.org/cal.ics") as { error: string }).error, /https/);
  for (const bad of ["https://calendar.google.com/calendar/u/0/r", "https://user:pw@school.example.org/c.ics", "https://school.example.org:8443/c.ics", "ftp://x.org/c.ics", "not a link", `https://school.example.org/${"x".repeat(300)}`]) {
    assert.ok("error" in calendarSourceFrom(bad), bad);
  }
});

test("timed day events: any kind of day, from the calendar or named by the feed (\"Day <word>\"), and \"<kind> - …\"", () => {
  const feed = (events: string, kinds: string[] = []) =>
    parseFeed(`BEGIN:VCALENDAR\r\nX-WR-TIMEZONE:America/Los_Angeles\r\n${events}END:VCALENDAR\r\n`, "2026-07-01", "2027-06-30", kinds).events.map((e) => [e.date, e.title]);
  const ev = (uid: string, start: string, title: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTART;TZID=America/Los_Angeles:${start}\r\nSUMMARY:${title}\r\nEND:VEVENT\r\n`;
  const rotation = ev("1", "20261214T070000", "Day 3") + ev("2", "20261215T070000", "Day 4 – Minimum Day") + ev("3", "20261215T150000", "Volleyball");
  // "Day 3" names itself; "Day 4 - Minimum Day" counts only once "Day 4" is a kind of day (the calendar's, or in the feed).
  assert.deepEqual(feed(rotation), [["2026-12-14", "Day 3"]]);
  assert.deepEqual(feed(rotation, ["Day 4"]), [["2026-12-14", "Day 3"], ["2026-12-15", "Day 4 - Minimum Day"]]);
  // A school whose kinds of day don't start with "Day": the teacher's kinds.
  const colors = ev("4", "20261214T060000", "Red") + ev("5", "20261215T060000", "Red - Late Start") + ev("6", "20261216T060000", "Redwood field trip");
  assert.deepEqual(feed(colors), []);
  assert.deepEqual(feed(colors, ["Red"]), [["2026-12-14", "Red"], ["2026-12-15", "Red - Late Start"]]);
});

test("bell times by weekday: the weekday's set, else every weekday; a new kind borrows its parent's, provisionally", () => {
  const t = (p: string, s: string, e: string) => ({ schoolPeriodId: p, startsAt: s, endsAt: e });
  const dayA: DayTypeInfo = { id: "a", title: "Day A", parentId: null, timesSet: true, sets: [
    { weekdays: [1, 5], times: [t("p1", "08:00", "09:15")] },
    { weekdays: [3], times: [t("p1", "13:45", "15:00")] },
  ] };
  const late = { id: "l", title: "Day A - Late Start", parentId: "a", timesSet: true, sets: [{ weekdays: [3], times: [t("p1", "14:00", "15:00")] }] };
  const pep = { id: "r", title: "Day A - Pep Rally", parentId: "a", timesSet: false, sets: [] };
  const regular = { id: "x", title: "Regular", parentId: null, timesSet: true, sets: [{ weekdays: [], times: [t("p1", "08:30", "09:20")] }, { weekdays: [3], times: [] }] };
  const all = [dayA, late, pep, regular];
  const at = (d: DayTypeInfo, date: string) => {
    const r = timesOn(d, isoWeekday(date), all);
    return [r.times.map((x) => `${x.startsAt}-${x.endsAt}`).join(" "), r.provisional, r.from?.title ?? null];
  };
  assert.deepEqual(at(dayA, "2026-12-14"), ["08:00-09:15", false, "Day A"]); // Monday
  assert.deepEqual(at(dayA, "2026-12-16"), ["13:45-15:00", false, "Day A"]); // Wednesday
  assert.deepEqual(at(dayA, "2026-12-15"), ["", false, null]); // Tuesday: no set, no default
  assert.deepEqual(at(late, "2026-12-16"), ["14:00-15:00", false, "Day A - Late Start"]);
  assert.deepEqual(at(late, "2026-12-18"), ["08:00-09:15", true, "Day A"]); // Friday: borrows Day A's
  assert.deepEqual(at(pep, "2026-12-18"), ["08:00-09:15", true, "Day A"]);
  assert.deepEqual(at(regular, "2026-12-17"), ["08:30-09:20", false, "Regular"]);
  assert.deepEqual(at(regular, "2026-12-16"), ["", false, "Regular"]); // an empty Wednesday set: nothing meets
  assert.deepEqual([[], [3], [1, 5], [5, 1, 3]].map(weekdaysLabel), ["Every weekday", "Wed", "Mon & Fri", "Mon, Wed & Fri"]);
  assert.deepEqual([isoWeekday("2026-12-14"), isoWeekday("2026-12-20")], [1, 7]);
});

test("Reverse the order: the same time slots, the periods the other way round", () => {
  const rows = [
    { period: "Period 2", startsAt: "09:25", endsAt: "10:40" },
    { period: "Period 1", startsAt: "08:00", endsAt: "09:15" },
    { period: "Period 3", startsAt: "10:50", endsAt: "12:05" },
    { period: "Period 4", startsAt: "13:10", endsAt: "14:25" },
  ];
  assert.deepEqual(reverseOrder(rows), [
    { period: "Period 4", startsAt: "08:00", endsAt: "09:15" },
    { period: "Period 3", startsAt: "09:25", endsAt: "10:40" },
    { period: "Period 2", startsAt: "10:50", endsAt: "12:05" },
    { period: "Period 1", startsAt: "13:10", endsAt: "14:25" },
  ]);
});
