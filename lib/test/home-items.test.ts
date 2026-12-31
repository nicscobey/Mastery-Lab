// The teacher's Home (lib/home-items.ts) and class news words (lib/class-news.ts).
import test from "node:test";
import assert from "node:assert/strict";
import type { AttentionFlag } from "../attention";
import { andList, postClasses, postState } from "../class-news";
import type { WatchItem } from "../dashboard";
import { attentionRows, clockRange, comingUp, greeting, happeningNow, isLive, makeUpUntil, minutesAgo, onItsDay, stillOpen, targetOf, todayText, todaysPeriods, waitingText, worksToday, type DatedWork, type DayPeriod } from "../home-items";

const d = (day: number, h = 9, m = 0) => new Date(2026, 10, day, h, m); // Nov 19 2026 is a Thursday
const iso = (day: number, h = 9, m = 0) => d(day, h, m).toISOString();
const now = d(19, 10);

const work = (o: Partial<DatedWork>): DatedWork => ({
  kind: "test", activityId: "a", itemId: "i", assignmentId: "x", courseId: "c", course: "Chemistry", periodId: "p1", period: "Period 1", title: "Moles quiz",
  testKind: "quiz", opensAt: iso(19, 9), dueAt: iso(19, 11), testDueAt: iso(19, 11), own: [], questions: 12, total: 27, done: 5, working: 20, left: null, submitBy: "online", ...o,
});
const period = (o: Partial<DayPeriod>): DayPeriod => ({ courseId: "c", course: "Chemistry", periodId: "p1", period: "Period 1", students: 27, hasTimes: true, meets: true, startsAt: iso(19, 9), endsAt: iso(19, 10), ...o });

test("happening now: open, or past its close with students still working", () => {
  assert.equal(isLive(work({}), now.getTime()), true);
  assert.equal(isLive(work({ dueAt: null }), now.getTime()), true);
  assert.equal(isLive(work({ opensAt: iso(20) }), now.getTime()), false);
  assert.equal(isLive(work({ dueAt: iso(19, 9, 30), working: 1 }), now.getTime()), true);
  assert.equal(isLive(work({ dueAt: iso(19, 9, 30), working: 0 }), now.getTime()), false);
  assert.equal(isLive(work({ kind: "handin" }), now.getTime()), false);
});

test("a test's days: from the day it opens through the day it's due, or only the day it opens", () => {
  const on = (day: number, o: Partial<DatedWork>, h = 9) => onItsDay(work(o), d(day, h));
  const takeHome = { opensAt: iso(18, 15), dueAt: iso(20, 8), testDueAt: iso(20, 8) };
  assert.deepEqual([17, 18, 19, 20, 21].map((day) => on(day, takeHome)), [false, true, true, true, false]);
  assert.deepEqual([18, 19, 20].map((day) => on(day, { dueAt: null, testDueAt: null })), [false, true, false]);
  // A grade lock two weeks later doesn't keep it there.
  assert.deepEqual([19, 20].map((day) => on(day, { dueAt: iso(30) })), [true, false]);
  assert.equal(on(20, { testDueAt: iso(20, 0), dueAt: iso(20, 0) }, 0), false, "due at midnight: the day before");
  assert.equal(on(19, { dueAt: null, testDueAt: null }, 23), true);
});

test("happening now and still open: the two never share one", () => {
  const all = [
    work({ assignmentId: "today", working: 0 }),
    work({ assignmentId: "old", opensAt: iso(12), dueAt: null, testDueAt: null, working: 0 }),
    work({ assignmentId: "older", opensAt: iso(11), dueAt: null, testDueAt: null, working: 0 }),
    work({ assignmentId: "locks later", opensAt: iso(17), testDueAt: iso(17, 10), dueAt: iso(30), working: 0 }),
    work({ assignmentId: "make-up", opensAt: iso(12), dueAt: null, testDueAt: null, working: 1 }),
    work({ assignmentId: "make-up after it closed", opensAt: iso(10), dueAt: iso(10, 11), testDueAt: iso(10, 11), working: 2 }),
    work({ assignmentId: "closed", opensAt: iso(10), dueAt: iso(10, 11), testDueAt: iso(10, 11), working: 0 }),
    work({ assignmentId: "tomorrow", opensAt: iso(20), dueAt: null, testDueAt: null, working: 0 }),
  ];
  assert.deepEqual(happeningNow(all, now).map((w) => w.assignmentId), ["make-up after it closed", "make-up", "today"]);
  assert.deepEqual(stillOpen(all, now).map((w) => w.assignmentId), ["older", "old", "locks later"]);
});

test("make-ups on their own day; finished by everyone; due at midnight", () => {
  const closed = { opensAt: iso(10), dueAt: iso(10, 11), testDueAt: iso(10, 11), working: 0 };
  const own = (from: number, to: number, h = 15) => [{ opensAt: iso(from, 8), dueAt: iso(to, h), closesAt: iso(to, h) }];
  const listed = (o: Partial<DatedWork>, at = now) => [happeningNow([work(o)], at).length, stillOpen([work(o)], at).length];
  assert.deepEqual(listed({ ...closed, own: own(19, 19) }), [1, 0], "given for today, not begun");
  assert.equal(makeUpUntil(work({ ...closed, own: [...own(19, 19), ...own(19, 20)] }), now), iso(20, 15));
  assert.deepEqual(listed({ ...closed, own: own(20, 20) }), [0, 0], "tomorrow's");
  assert.deepEqual(listed({ ...closed, own: own(18, 18) }), [0, 0], "yesterday's");
  // Theirs is late now, and the period's own has closed: there's nothing to close.
  assert.deepEqual(listed({ ...closed, own: [{ opensAt: iso(17), dueAt: iso(18), closesAt: iso(25) }] }), [0, 0]);
  const old = { opensAt: iso(12), dueAt: null, testDueAt: null, working: 0 };
  assert.deepEqual(listed({ ...old, own: own(19, 19) }), [1, 0], "still open to all, and a make-up's day");
  assert.deepEqual(listed({ ...old, done: 27 }), [0, 0], "everyone has finished");
  assert.deepEqual(listed({ ...old, total: 0, done: 0 }), [0, 1]);
  assert.deepEqual(listed({ done: 27, working: 0 }), [1, 0], "on its day it stays");
  const midnight = work({ opensAt: iso(17), dueAt: iso(20, 0), testDueAt: iso(20, 0), working: 0 });
  assert.deepEqual([18, 19, 20].map((day) => worksToday([midnight], "p1", d(day, 9)).length), [0, 1, 0]);
  assert.equal(todayText(midnight, period({}), d(19, 9)).text, "Moles quiz until 12:00 AM");
  // Closed today, with a make-up to come: finished for the period.
  assert.equal(todayText(work({ dueAt: iso(19, 9, 30), working: 0, own: own(19, 22) }), period({}), now).text, "Moles quiz is finished");
});

test("coming up: one row for each item, on its soonest day", () => {
  const rows = comingUp(
    [
      work({ activityId: "quiz", opensAt: iso(23), periodId: "p2", period: "Period 2" }),
      work({ activityId: "quiz", opensAt: iso(20) }),
      work({ activityId: "open now" }),
      work({ activityId: "set", kind: "handin", title: "Problem set", dueAt: iso(20, 8) }),
    ],
    now.getTime(),
  );
  assert.deepEqual(rows.map((r) => [r.key, r.at, r.varies, r.periods.length, r.total]), [
    ["set", iso(20, 8), false, 1, 27],
    ["quiz", iso(20), true, 2, 54],
  ]);
});

test("coming up: a lesson stays a lesson, though its row says lab", () => {
  const rows = comingUp([work({ activityId: "lesson", kind: "lab", lesson: true, dueAt: iso(20) }), work({ activityId: "lab", kind: "lab", dueAt: iso(21) })], now.getTime());
  assert.deepEqual(rows.map((r) => [r.key, r.lesson]), [["lesson", true], ["lab", undefined]]);
});

test("today: periods that meet, and each one's own work", () => {
  const all = [period({}), period({ periodId: "p2", meets: false }), period({ periodId: "p3", hasTimes: false, meets: false })];
  assert.deepEqual(todaysPeriods(all, now).map((p) => p.periodId), ["p1", "p3"]);
  assert.deepEqual(todaysPeriods(all, d(21)).map((p) => p.periodId), ["p1"]); // Saturday: only bell times know
  const mine = worksToday([work({ assignmentId: "1" }), work({ assignmentId: "2", periodId: "p2" }), work({ assignmentId: "3", kind: "lab", dueAt: iso(20) })], "p1", now);
  assert.deepEqual(mine.map((w) => w.assignmentId), ["1"]);
  assert.equal(worksToday([work({ opensAt: iso(17), testDueAt: iso(19, 11), dueAt: iso(30), working: 0 })], "p1", now).length, 1, "due today, though its grade locks later");
  assert.deepEqual(todayText(work({}), period({}), now), { text: "Moles quiz until 11:00 AM", more: "5 of 27 handed in" });
  assert.equal(todayText(work({ opensAt: iso(19, 13) }), period({}), now).text, "Moles quiz opens at 1:00 PM");
  assert.equal(todayText(work({ dueAt: iso(19, 9, 30), working: 0 }), period({}), now).text, "Moles quiz is finished");
  assert.equal(todayText(work({ kind: "handin", title: "Set", dueAt: iso(19, 9) }), period({}), now).text, "Set was due at the start of class");
  assert.equal(todayText(work({ kind: "handin", title: "Set", dueAt: iso(19, 23, 59) }), period({}), now).text, "Set due tonight");
});

test("words about time", () => {
  assert.equal(clockRange(iso(19, 8, 55), iso(19, 9, 45)), "8:55–9:45");
  assert.deepEqual([greeting(d(19, 8)), greeting(d(19, 12)), greeting(d(19, 18))], ["Good morning", "Good afternoon", "Good evening"]);
  assert.deepEqual([0, 1, 40, 60, 150].map((m) => minutesAgo(new Date(now.getTime() - m * 60_000).toISOString(), now.getTime())), ["just now", "1 minute ago", "40 minutes ago", "1 hour ago", "2 hours ago"]);
  assert.deepEqual([iso(19, 1), iso(18, 23), iso(14)].map((t) => waitingText(t, now)), ["since today", "waiting since yesterday", "waiting 5 days"]);
});

test("needs attention: one row for each student and period, in the group it belongs to", () => {
  const flag = (o: object) => ({ kind: "missing", studentId: "ana", studentName: "Ana", periodId: "p1", title: "Set 1", dueAt: iso(16), late: false, paused: false, work: { kind: "practice", assignmentId: "x", reviewId: "r" }, ...o }) as unknown as AttentionFlag;
  const watch = (o: object) => ({ assignmentId: "w", studentId: "leo", studentName: "Leo", classId: "p1", context: "", practiceTitle: "Moles", reasons: ["12 answers under 3 seconds"], signs: true, latestAt: iso(18), detailsHref: "/details", ...o }) as unknown as WatchItem;
  const rows = attentionRows(
    [flag({}), flag({ title: "Set 2", dueAt: iso(17) })],
    [watch({})],
    new Map([["p1", { courseId: "c", course: "Chemistry", period: "Period 1" }]]),
    (c, s, p) => `/${c}/${s}/${p}`,
    targetOf,
  );
  assert.deepEqual(rows.map((r) => [r.group, r.name, r.where, r.targets.length, r.at, r.href]), [
    ["help", "Ana", "Chemistry, Period 1", 2, iso(17), "/c/ana/p1"],
    ["check", "Leo", "Chemistry, Period 1", 1, iso(18), "/details"],
  ]);
  assert.deepEqual(rows[0].why, [["Missing 2: the oldest was due ", { day: iso(16) }]]);
  assert.deepEqual(rows[1].why, [["12 answers under 3 seconds in Moles"]]);
});

test("class news: where a post is in its life, and who it's for", () => {
  const t = now.getTime();
  assert.equal(postState({ stoppedAt: null, appearsAt: null, showing: false }, t), "draft");
  assert.equal(postState({ stoppedAt: null, appearsAt: iso(20), showing: false }, t), "scheduled");
  assert.equal(postState({ stoppedAt: null, appearsAt: iso(18), showing: true }, t), "showing");
  assert.equal(postState({ stoppedAt: null, appearsAt: iso(18), showing: false }, t), "earlier");
  // Posted a moment after this page's clock last moved.
  assert.equal(postState({ stoppedAt: null, appearsAt: iso(19, 10, 1), showing: true }, t), "showing");
  assert.equal(postState({ stoppedAt: iso(19, 10, 1), appearsAt: iso(19, 10, 1), showing: false }, t), "earlier");
  assert.deepEqual([[], ["Kim"], ["Kim", "Leo"], ["Kim", "Leo", "Ana"]].map(andList), ["", "Kim", "Kim and Leo", "Kim, Leo and Ana"]);
  assert.deepEqual(postClasses([{ classId: "1", courseId: "b", course: "Chemistry", period: "1" }, { classId: "2", courseId: "a", course: "Biology", period: "2" }, { classId: "3", courseId: "b", course: "Chemistry", period: "3" }]), ["Biology", "Chemistry"]);
});
