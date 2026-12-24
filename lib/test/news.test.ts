// The News list's rules (lib/news.ts).
import test from "node:test";
import assert from "node:assert/strict";
import { handedInText, morningOf, newSince, newsList, workNews, zoneOr, type NewsDraft, type NewsKind, type NewsWork } from "../news";

const LA = "America/Los_Angeles";
const now = Date.parse("2026-11-19T20:00:00Z"); // Thu, Nov 19, noon in California
const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
const line = (key: string, at: string, read?: boolean): NewsDraft => ({ key, icon: "file", title: key, detail: "", at, href: "/", read });

test("the last 14 days, newest first, nothing from the future", () => {
  const items = newsList([line("old", ago(24 * 15)), line("b", ago(5)), line("a", ago(1)), line("ahead", ago(-1))], { readTo: null, opened: [] }, now);
  assert.deepEqual(items.map((i) => i.key), ["a", "b"]);
});

test("new: since the list was last read, and not opened or seen elsewhere", () => {
  const drafts = [line("fresh", ago(1)), line("opened", ago(2)), line("seen", ago(3), true), line("before", ago(30))];
  const isNew = (state: { readTo: string | null; opened: string[] }) => newsList(drafts, state, now).filter((i) => i.isNew).map((i) => i.key);
  assert.deepEqual(isNew({ readTo: ago(10), opened: ["opened"] }), ["fresh"]);
  // Never read: only the last 3 days are new, not a whole two weeks.
  assert.deepEqual(isNew({ readTo: null, opened: [] }), ["fresh", "opened", "before"]);
  assert.equal(newsList([line("x", ago(24 * 4))], { readTo: null, opened: [] }, now)[0].isNew, false);
  assert.equal("read" in newsList(drafts, { readTo: null, opened: [] }, now)[2], false);
});

test("hand-ins are one line for each item, and say how many are new", () => {
  const times = [ago(1), ago(2), ago(50)];
  assert.equal(newSince(times, ago(10)), 2);
  assert.equal(newSince(times, null), 3);
  assert.equal(handedInText("Molar mass", 3, 2), "2 more students handed in Molar mass");
  assert.equal(handedInText("Molar mass", 3, 1), "1 more student handed in Molar mass");
  assert.equal(handedInText("Molar mass", 3, 3), "3 students handed in Molar mass");
  // Read already: how many are waiting.
  assert.equal(handedInText("Molar mass", 3, 0), "3 students handed in Molar mass");
});

test("7 in the morning, in the reader's time zone, across a clock change", () => {
  const at = (iso: string, days: number, tz = LA) => new Date(morningOf(iso, days, tz)).toISOString();
  assert.equal(at("2026-11-20T07:59:00Z", 0), "2026-11-19T15:00:00.000Z"); // 11:59 PM on the 19th
  assert.equal(at("2026-11-20T07:59:00Z", 1), "2026-11-20T15:00:00.000Z");
  assert.equal(at("2026-10-31T20:00:00Z", 1), "2026-11-01T15:00:00.000Z"); // the clocks go back on Nov 1
  assert.equal(at("2026-11-20T07:59:00Z", 0, "America/New_York"), "2026-11-20T12:00:00.000Z");
  assert.equal(zoneOr("Europe/Paris"), "Europe/Paris");
  assert.equal(zoneOr("nowhere"), LA);
  assert.equal(zoneOr(null), LA);
});

const work = (o: Partial<NewsWork>): NewsWork => ({
  kind: "handin", id: "w", title: "Problem set", courseName: "Chemistry", opensAt: ago(48), dueAt: null, finished: false, hidden: false, href: "/hand-ins/w", ...o,
});
const lines = (w: Partial<NewsWork>, off: NewsKind[] = []) => workNews([work(w)], new Set(off), now, LA).map((n) => `${n.title}${n.read ? " (read)" : ""}`);

test("new work, and once it's done it isn't new", () => {
  assert.deepEqual(lines({ dueAt: "2026-11-28T07:59:00Z" }), ["New work: Problem set, due Fri, Nov 27"]);
  assert.deepEqual(lines({}), ["New work: Problem set"]);
  assert.deepEqual(lines({ finished: true }), ["New work: Problem set (read)"]);
  assert.deepEqual(lines({ kind: "test", title: "Moles quiz", dueAt: null }), ["Moles quiz is open"]);
  assert.deepEqual(lines({ kind: "test", title: "Moles quiz", opensAt: "2026-11-25T17:00:00Z" }), []);
});

test("due tomorrow, from 7 the morning before, only if it isn't done", () => {
  const due = "2026-11-21T07:59:00Z"; // Friday night
  assert.deepEqual(lines({ dueAt: due }, ["work"]), ["Problem set is due tomorrow"]);
  assert.deepEqual(lines({ dueAt: due, finished: true }, ["work"]), []);
  assert.deepEqual(lines({ dueAt: due }, ["work", "tomorrow"]), []);
  // On the day itself it says so.
  assert.deepEqual(lines({ dueAt: "2026-11-20T07:59:00Z" }, ["work"]), ["Problem set is due today"]);
  assert.deepEqual(lines({ dueAt: "2026-11-22T07:59:00Z" }, ["work"]), []);
  assert.deepEqual(lines({ kind: "test", title: "Moles quiz", opensAt: "2026-11-20T17:00:00Z", dueAt: "2026-11-20T18:00:00Z" }, ["work"]), ["Moles quiz opens tomorrow"]);
  // Given after that morning: as soon as it's given.
  assert.equal(workNews([work({ opensAt: ago(1), dueAt: due })], new Set(["work"]), now, LA)[0].at, ago(1));
});

test("past due once, the morning after, unless it was dismissed", () => {
  const late = { dueAt: "2026-11-19T07:59:00Z" }; // last night
  assert.deepEqual(lines(late, ["work"]), ["Past due: Problem set"]);
  assert.deepEqual(lines({ ...late, hidden: true }, ["work"]), []);
  assert.deepEqual(lines({ dueAt: "2026-11-19T18:00:00Z" }, ["work"]), []); // this morning: tomorrow at 7
  assert.deepEqual(lines({ ...late, kind: "test" }, ["work"]), []);
});
