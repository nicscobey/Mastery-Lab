// Student Home's rules (lib/student-home.ts). Dates are built in local time,
// as the student's browser sees them. Dec 10 2026 is a Thursday.
import test from "node:test";
import assert from "node:assert/strict";
import {
  calendarDaysUntil,
  classColorHex,
  distinctClassColors,
  daySummary,
  dayTimeText,
  homeworkLists,
  icalFeed,
  icalText,
  lengthText,
  longDate,
  schoolDayAfter,
  studyLabel,
  testSkillsText,
  tomorrowHeading,
  takeAgain,
  workLists,
  type HomeHomework,
  type HomeTest,
} from "../student-home";

const at = (day: number, h = 9, m = 0) => new Date(2026, 11, day, h, m);
const iso = (day: number, h = 9, m = 0) => at(day, h, m).toISOString();

test("school days are weekdays: Friday's next school day is Monday", () => {
  assert.equal(schoolDayAfter(at(10), 1).getDate(), 11); // Thu → Fri
  assert.equal(schoolDayAfter(at(11), 1).getDate(), 14); // Fri → Mon
  assert.equal(schoolDayAfter(at(12), 1).getDate(), 14); // Sat → Mon
  assert.equal(schoolDayAfter(at(11), 3).getDate(), 16); // Fri → Wed
});

test("days are counted by the calendar", () => {
  assert.equal(calendarDaysUntil(at(10, 23, 30), at(10, 8)), 0);
  assert.equal(calendarDaysUntil(at(11, 0, 5), at(10, 23, 50)), 1);
  assert.equal(calendarDaysUntil(at(9), at(10)), -1);
  // Across the end of daylight saving time (Nov 1 2026) a day is still a day.
  assert.equal(calendarDaysUntil(new Date(2026, 10, 2, 9), new Date(2026, 9, 31, 9)), 2);
});

const quiz = (o: Partial<HomeTest>): HomeTest => ({
  id: "q",
  title: "Quiz",
  kind: "quiz",
  courseId: "c",
  className: "Chemistry",
  color: "blue",
  status: "upcoming",
  opensAt: iso(11),
  closesAt: null,
  minutes: 20,
  skillsTotal: 2,
  skillsProficient: 1,
  ...o,
});

test("length, skills and the study button", () => {
  // One total: 30 minutes with 15 extra reads 45, the same as the clock.
  assert.equal(lengthText(20), "20 min");
  assert.equal(lengthText(45), "45 min");
  assert.equal(testSkillsText(1, 2), "proficient in 1 of 2 skills");
  assert.equal(testSkillsText(1, 1), "proficient in 1 of 1 skill");
  assert.equal(testSkillsText(0, 0), null);
  assert.equal(studyLabel(1, 3), "Study 2 skills");
  assert.equal(studyLabel(0, 1), "Study 1 skill");
  assert.equal(studyLabel(2, 2), "Review");
});

const hw = (o: Partial<HomeHomework>): HomeHomework => ({
  kind: "practice",
  id: "x",
  title: "X",
  courseId: "c",
  className: "Chemistry",
  color: "blue",
  dueAt: null,
  finished: false,
  hidden: false,
  ...o,
});

test("homework lists on a Thursday", () => {
  const now = at(10, 12);
  const items = [
    hw({ id: "past", dueAt: iso(9) }),
    hw({ id: "past-hidden", dueAt: iso(8), hidden: true }),
    hw({ id: "too-old", dueAt: iso(10 - 15) }),
    hw({ id: "past-done", dueAt: iso(9), finished: true }),
    hw({ id: "today", dueAt: iso(10, 23, 59) }),
    hw({ id: "this-morning", dueAt: iso(10, 9) }),
    hw({ id: "tomorrow", dueAt: iso(11, 8) }),
    hw({ id: "monday", dueAt: iso(14) }),
    hw({ id: "none" }),
    hw({ id: "done-friday", dueAt: iso(11), finished: true }),
    hw({ id: "done-last-week", dueAt: iso(4), finished: true }),
    hw({ id: "hidden-not-past", dueAt: iso(12), hidden: true }),
  ];
  const l = homeworkLists(items, now);
  assert.deepEqual(l.pastDue.map((x) => x.id), ["past", "this-morning"]);
  assert.deepEqual(l.hiddenPastDue.map((x) => x.id), ["past-hidden"]);
  assert.deepEqual(l.today.map((x) => x.id), ["today"]);
  assert.deepEqual(l.tomorrow.map((x) => x.id), ["tomorrow"]);
  // Hidden only applies to past due: an extended deadline brings it back.
  assert.deepEqual(l.comingUp.map((x) => x.id), ["hidden-not-past", "monday", "none"]);
  assert.deepEqual(l.doneThisWeek.map((x) => x.id), ["past-done", "done-friday"]);
  assert.equal(l.tomorrowDate.getDate(), 11);
});

test("on a Friday, tomorrow is Monday and the weekend is coming up", () => {
  const now = at(11, 12);
  const l = homeworkLists([hw({ id: "sat", dueAt: iso(12) }), hw({ id: "mon", dueAt: iso(14, 8) })], now);
  assert.deepEqual(l.tomorrow.map((x) => x.id), ["mon"]);
  assert.deepEqual(l.comingUp.map((x) => x.id), ["sat"]);
  assert.equal(tomorrowHeading(l.tomorrowDate, now), "Mon, Dec 14");
  assert.equal(tomorrowHeading(schoolDayAfter(at(10), 1), at(10)), "Tomorrow, Fri, Dec 11");
});

test("class colors fall back to blue", () => {
  assert.equal(classColorHex("teal"), "#0d9488");
  assert.equal(classColorHex("nope"), "#2563eb");
  assert.equal(classColorHex(null), "#2563eb");
});

test("the calendar feed: escaped, folded, CRLF, stable UIDs, UTC times", () => {
  assert.equal(icalText("a, b; c\\d\ne"), "a\\, b\\; c\\\\d\\ne");
  const text = icalFeed(
    [
      {
        kind: "quiz",
        id: "11111111-1111-1111-1111-111111111111",
        title: "Cells, part 1",
        className: "Biology",
        period: "Period 3",
        startsAt: "2026-12-14T17:55:00.000Z",
        endsAt: null,
        url: "https://example.test/tests/1",
      },
      {
        kind: "practice",
        id: "22222222-2222-2222-2222-222222222222",
        title: "A very long practice title that goes on and on so the line has to be folded somewhere",
        className: "Honors Chemistry",
        period: null,
        startsAt: "2026-12-15T07:59:00.000Z",
        endsAt: null,
        url: "https://example.test/assignments/2",
      },
    ],
    "2026-12-10T12:00:00.000Z",
  );
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(text.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(text), "every line ends in CRLF");
  for (const line of text.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, line);
  assert.match(text, /UID:test-11111111-1111-1111-1111-111111111111@stemwise/);
  assert.match(text, /DTSTART:20261214T175500Z\r\nDTEND:20261214T185500Z/);
  assert.match(text, /SUMMARY:Quiz: Cells\\, part 1 \(Biology\)/);
  assert.match(text, /UID:practice-2222/);
  assert.match(text, /DTSTART:20261215T075900Z\r\nDTEND:20261215T081400Z/);
  assert.match(text, /SUMMARY:Due: A very long/);
  assert.match(text, /LAST-MODIFIED:20261210T120000Z/);
});

test("due times read as days", () => {
  const now = at(10, 12);
  const t = (d: number, h: number, m = 0) => dayTimeText(iso(d, h, m), now);
  assert.equal(t(10, 9, 55), "Today, 9:55 AM");
  assert.equal(t(11, 14), "Tomorrow, 2:00 PM");
  assert.equal(t(9, 8), "Yesterday, 8:00 AM");
  assert.equal(t(14, 9, 55), "Mon 9:55 AM");
  assert.equal(t(8, 9, 55), "Tue 9:55 AM");
  assert.equal(t(17, 9, 55), "Thu, Dec 17, 9:55 AM");
  assert.equal(longDate(now), "Thursday, December 10");
});

test("a student's classes get different colors, later classes moving to the next free color", () => {
  const c = (name: string, color: string) => ({ name, color });
  const got = distinctClassColors([c("Algebra", "blue"), c("Biology", "teal"), c("Chemistry", "blue"), c("Physics", "blue"), c("Spanish", "nope")]);
  assert.deepEqual(got.map((x) => x.color), ["blue", "teal", "green", "amber", "purple"]);
  // Unchanged classes are the same objects; the input is not changed.
  const input = [c("A", "pink"), c("B", "pink")];
  const out = distinctClassColors(input);
  assert.equal(out[0], input[0]);
  assert.equal(input[1].color, "pink");
  assert.equal(out[1].color, "blue"); // wraps around the palette
  // Past 8 classes a color repeats.
  const nine = distinctClassColors(Array.from({ length: 9 }, (_, i) => c(`C${i}`, "red")));
  assert.equal(new Set(nine.slice(0, 8).map((x) => x.color)).size, 8);
  assert.equal(nine[8].color, "red");
});

test("My work: quizzes and tests to come go with the homework, each on its day", () => {
  const now = at(10, 12); // Thursday
  const l = workLists(
    [hw({ id: "tonight", dueAt: iso(10, 23, 59) }), hw({ id: "friday", dueAt: iso(11, 15) }), hw({ id: "none" }), hw({ id: "past", dueAt: iso(9) })],
    [
      quiz({ id: "friday-quiz", opensAt: iso(11, 9) }),
      quiz({ id: "late-today", opensAt: iso(10, 14) }),
      // Opened while the page was up.
      quiz({ id: "just-now", opensAt: iso(10, 11) }),
      quiz({ id: "next-week", opensAt: iso(16) }),
      quiz({ id: "open", opensAt: iso(9), status: "open" }),
      quiz({ id: "taking", opensAt: iso(9), closesAt: iso(10, 13), status: "in_progress" }),
      quiz({ id: "done", status: "submitted" }),
      quiz({ id: "closed", status: "closed" }),
      quiz({ id: "excused", opensAt: iso(9), status: "open", excused: true }),
    ],
    now,
  );
  const ids = (rows: typeof l.today) => rows.map((r) => (r.type === "work" ? r.work.id : r.test.id));
  assert.deepEqual(l.open.map((t) => t.id), ["taking", "open"]);
  assert.deepEqual(ids(l.today), ["just-now", "late-today", "tonight"]);
  assert.deepEqual(ids(l.tomorrow), ["friday-quiz", "friday"]);
  assert.deepEqual(ids(l.comingUp), ["next-week", "none"]);
  // Past due, today, tomorrow and coming up; not what's open.
  assert.equal(l.left, 8);
});

test("the line under the greeting", () => {
  const thursday = at(10, 12);
  const say = (work: HomeHomework[], tests: HomeTest[], now: Date) => daySummary(workLists(work, tests, now), now);
  assert.equal(say([], [], thursday), "nothing due tomorrow");
  assert.equal(say([], [], at(11, 12)), "nothing due Monday");
  assert.equal(say([hw({ id: "a", dueAt: iso(10, 23) }), hw({ id: "b", dueAt: iso(11) })], [quiz({ status: "open" })], thursday), "1 quiz open, 1 due today, 1 due tomorrow");
  assert.equal(say([], [quiz({ id: "1", status: "open" }), quiz({ id: "2", status: "open" }), quiz({ id: "3", kind: "test", status: "open" })], thursday), "2 quizzes and 1 test open, nothing due tomorrow");
});

test("another attempt the teacher gave this student is to take again; one everyone may take isn't", () => {
  const now = Date.parse("2026-12-30T18:00:00Z");
  const t = { excused: false, attemptsUsed: 1, own: { attemptsAllowed: 2, opensAt: null }, opensAt: "2026-12-29T18:00:00Z", closesAt: "2026-12-31T18:00:00Z", nextAttemptAt: null };
  assert.deepEqual(takeAgain(t, now), { status: "open", attempt: 2, opensAt: t.opensAt });
  // Nothing of their own, or only extra time: the class's attempts are up to them.
  assert.equal(takeAgain({ ...t, own: null }, now), null);
  assert.equal(takeAgain({ ...t, own: { attemptsAllowed: 1, opensAt: null } }, now), null);
  // Taken, excused, or closed (null: open until the teacher closes it).
  assert.equal(takeAgain({ ...t, attemptsUsed: 2 }, now), null);
  assert.equal(takeAgain({ ...t, excused: true }, now), null);
  assert.equal(takeAgain({ ...t, closesAt: "2026-12-30T18:00:00Z" }, now), null);
  assert.equal(takeAgain({ ...t, closesAt: null }, now)?.status, "open");
  // Its own window, later; or the wait between attempts isn't over.
  const later = "2026-12-31T09:00:00Z";
  assert.deepEqual(takeAgain({ ...t, own: { attemptsAllowed: 2, opensAt: later } }, now), { status: "upcoming", attempt: 2, opensAt: later });
  assert.deepEqual(takeAgain({ ...t, nextAttemptAt: later }, now), { status: "upcoming", attempt: 2, opensAt: later });
  assert.equal(takeAgain({ ...t, nextAttemptAt: "2026-12-30T17:00:00Z" }, now)?.status, "open");
});
