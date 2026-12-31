// The calendar view on student Home (lib/home-calendar.ts). Dates are local
// time, as the student's browser sees them. Dec 17 2026 is a Thursday.
import test from "node:test";
import assert from "node:assert/strict";
import {
  byDay,
  calendarItems,
  dayKey,
  dayLabel,
  homeworkStatus,
  monthDays,
  moveDay,
  rangeTitle,
  shownText,
  testStatus,
  visibleRange,
  weekDays,
} from "../home-calendar";

const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min);
const iso = (y: number, m: number, d: number, h = 0, min = 0) => at(y, m, d, h, min).toISOString();
const NOW = at(2026, 12, 17, 12);

const hw = (over: Partial<Parameters<typeof calendarItems>[0][number]> = {}) => ({
  kind: "practice" as const,
  id: "p1",
  title: "Moles",
  courseId: "c1",
  className: "Chemistry",
  color: "teal",
  dueAt: iso(2026, 12, 18, 22),
  finished: false,
  page: "/practice/p1",
  submitBy: "online" as const,
  ...over,
});

test("homework status: Done, Late, Missing, or the due time", () => {
  assert.deepEqual(homeworkStatus({ dueAt: iso(2026, 12, 16, 22), finished: true }, NOW), { word: "Done", tone: "done" });
  assert.deepEqual(homeworkStatus({ dueAt: iso(2026, 12, 16, 22), finished: true, late: true }, NOW), { word: "Late", tone: "late" });
  assert.deepEqual(homeworkStatus({ dueAt: iso(2026, 12, 16, 22), finished: false }, NOW), { word: "Missing", tone: "missing" });
  assert.deepEqual(homeworkStatus({ dueAt: iso(2026, 12, 18, 22), finished: false }, NOW), { word: "10:00 PM", tone: "due" });
});

test("quiz and test status: Done, Missing, Open, or when it opens", () => {
  const opens = iso(2026, 12, 18, 9, 55);
  assert.equal(testStatus({ status: "submitted", opensAt: opens }).word, "Done");
  assert.equal(testStatus({ status: "closed", opensAt: opens }).word, "Missing");
  assert.equal(testStatus({ status: "open", opensAt: opens }).word, "Open");
  assert.equal(testStatus({ status: "in_progress", opensAt: opens }).word, "Open");
  assert.equal(testStatus({ status: "upcoming", opensAt: opens }).word, "9:55 AM");
});

test("calendar items: dated homework on its due day, quizzes and tests in bold on the day they open", () => {
  const items = calendarItems(
    [hw(), hw({ id: "p2", title: "No date", dueAt: null }), hw({ kind: "lab", id: "l1", title: "Titration", dueAt: iso(2026, 12, 17, 8), finished: true, late: true })],
    [
      {
        id: "t1",
        title: "Unit 3 quiz",
        kind: "quiz",
        courseId: "c2",
        className: "Physics",
        color: "amber",
        status: "upcoming",
        opensAt: iso(2026, 12, 18, 9, 55),
        submitBy: "online",
        href: "/tests/t1",
      },
    ],
    NOW,
  );
  assert.deepEqual(
    items.map((i) => [i.key, i.bold, i.status.word]),
    [
      ["lab:l1", false, "Late"],
      ["test:t1", true, "9:55 AM"],
      ["practice:p1", false, "10:00 PM"],
    ],
  );
  const days = byDay(items);
  assert.deepEqual([...days.keys()], ["2026-12-17", "2026-12-18"]);
  assert.equal(days.get("2026-12-18")?.length, 2);
});

test("month grid: whole weeks, Monday first; week: Monday to Sunday", () => {
  const dec = monthDays(at(2026, 12, 17));
  assert.equal(dayKey(dec[0]), "2026-11-30");
  assert.equal(dayKey(dec[dec.length - 1]), "2027-01-03");
  assert.equal(dec.length % 7, 0);
  assert.deepEqual(weekDays(at(2026, 12, 17)).map(dayKey), [
    "2026-12-14",
    "2026-12-15",
    "2026-12-16",
    "2026-12-17",
    "2026-12-18",
    "2026-12-19",
    "2026-12-20",
  ]);
  // Sunday belongs to the week before it.
  assert.equal(dayKey(weekDays(at(2026, 12, 20))[0]), "2026-12-14");
  assert.deepEqual(visibleRange("week", at(2026, 12, 17)), ["2026-12-14", "2026-12-20"]);
  // Across the DST change (Nov 1, 2026 in the US) days stay whole days.
  assert.ok(monthDays(at(2026, 11, 5)).every((d) => d.getHours() === 0));
});

test("titles and what a screen reader hears", () => {
  assert.equal(rangeTitle("month", at(2026, 12, 17)), "December 2026");
  assert.equal(rangeTitle("week", at(2026, 12, 17)), "Dec 14 – 20, 2026");
  assert.equal(rangeTitle("week", at(2026, 12, 31)), "Dec 28 – Jan 3, 2027");
  assert.equal(dayLabel(at(2026, 12, 17), 2), "Thursday, December 17, 2 items");
  assert.equal(dayLabel(at(2026, 12, 17), 1), "Thursday, December 17, 1 item");
  assert.equal(dayLabel(at(2026, 12, 24), 0, true), "Thursday, December 24, nothing due, no school");
  assert.equal(shownText(3, 4), "3 of 4 shown");
});

test("arrow keys move between days; Page Up/Down by month; other keys do nothing", () => {
  const d = at(2026, 12, 17);
  assert.equal(dayKey(moveDay(d, "ArrowLeft")!), "2026-12-16");
  assert.equal(dayKey(moveDay(d, "ArrowRight")!), "2026-12-18");
  assert.equal(dayKey(moveDay(d, "ArrowUp")!), "2026-12-10");
  assert.equal(dayKey(moveDay(d, "ArrowDown")!), "2026-12-24");
  assert.equal(dayKey(moveDay(d, "Home")!), "2026-12-14");
  assert.equal(dayKey(moveDay(d, "End")!), "2026-12-20");
  assert.equal(dayKey(moveDay(at(2027, 1, 31), "PageDown")!), "2027-02-28");
  assert.equal(dayKey(moveDay(d, "PageUp")!), "2026-11-17");
  assert.equal(moveDay(d, "a"), null);
});

test("a hand-in is homework on the calendar: on its due day, Late when handed in late (release-dec20)", () => {
  const items = calendarItems(
    [
      hw({ kind: "handin", id: "h1", title: "Lab photos", dueAt: iso(2026, 12, 16, 22), finished: true, late: true, page: "/hand-ins/h1" }),
      hw({ kind: "handin", id: "h2", title: "Worksheet", dueAt: iso(2026, 12, 18, 15), page: "/hand-ins/h2" }),
    ],
    [],
    NOW,
  );
  assert.deepEqual(
    items.map((i) => [i.key, i.kind, i.href, i.status.word, dayKey(new Date(i.at))]),
    [
      ["handin:h1", "handin", "/hand-ins/h1", "Late", "2026-12-16"],
      ["handin:h2", "handin", "/hand-ins/h2", "3:00 PM", "2026-12-18"],
    ],
  );
});

test("excused work says so, past due or not", () => {
  const excused = { word: "Excused", tone: "done" };
  assert.deepEqual(homeworkStatus({ dueAt: iso(2026, 12, 16, 22), finished: false, excused: true }, NOW), excused);
  assert.deepEqual(testStatus({ status: "closed", opensAt: iso(2026, 12, 16), excused: true }), excused);
});
