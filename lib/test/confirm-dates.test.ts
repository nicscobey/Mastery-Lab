import assert from "node:assert/strict";
import test from "node:test";
import { changedDates, confirmWords, type WorkDates } from "../confirm-dates";

// Dates on assigned work wait for a click (docs/ux-principles.md §5).

const zone = "America/Los_Angeles";
const now = Date.parse("2027-01-06T18:00:00Z"); // Wed, Jan 6, 10:00 AM
const saved: WorkDates = { opensAt: "2027-01-04T16:00:00.000Z", dueAt: "2027-01-08T23:00:00.000Z", locksAt: null, afterLock: "closed" };
const say = (next: WorkDates, from = saved, oneWay = true) => confirmWords("Period 2", from, { ...from, ...next }, { now, oneWay, zone });

test("only a real change counts: seconds, a missing field, and what happens after a lock that isn't set don't", () => {
  assert.deepEqual(changedDates(saved, { ...saved }), []);
  assert.deepEqual(changedDates({ dueAt: "2027-01-08T23:00:42.123Z" }, { dueAt: "2027-01-08T23:00:00.000Z" }), []);
  assert.deepEqual(changedDates({ dueAt: "2027-01-08T23:00:00+00:00" }, { dueAt: "2027-01-08T23:00:00.000Z" }), []);
  assert.deepEqual(changedDates({ dueAt: null }, {}), []);
  assert.deepEqual(changedDates(saved, { ...saved, afterLock: "practice" }), []);
  assert.deepEqual(changedDates(saved, { ...saved, dueAt: "2027-01-08T23:01:00.000Z" }), ["dueAt"]);
  const locked = { ...saved, locksAt: "2027-01-15T23:00:00.000Z" };
  assert.deepEqual(changedDates(locked, { ...locked, afterLock: "practice" }), ["afterLock"]);
  assert.deepEqual(changedDates(saved, { ...locked, opensAt: null, dueAt: null }), ["opensAt", "dueAt", "locksAt"]);
});

test("due: what's still true, a button that says the day, and that it can't go back", () => {
  assert.deepEqual(say({ dueAt: "2027-01-11T23:00:00.000Z" }), {
    still: "Period 2 is still due Fri, Jan 8, 3:00 PM.",
    button: "Move Period 2 to Mon, Jan 11",
    warning: "It’s open, so you can’t set an earlier date once you do this.",
  });
  assert.equal(say({ dueAt: "2027-01-09T00:00:00.000Z" }).button, "Make Period 2 due at 4:00 PM");
  assert.equal(say({ dueAt: null }).button, "Remove Period 2’s due time");
  const none = say({ dueAt: "2027-01-11T23:00:00.000Z" }, { ...saved, dueAt: null });
  assert.deepEqual([none.still, none.button], ["Period 2 still has no due time.", "Make Period 2 due Mon, Jan 11"]);
  // Another year is said; the day is the viewer's, not UTC's.
  assert.equal(say({ dueAt: "2028-01-11T23:00:00.000Z" }).button, "Move Period 2 to Tue, Jan 11, 2028");
  assert.equal(say({ dueAt: "2027-01-12T05:00:00.000Z" }).button, "Move Period 2 to Mon, Jan 11");
  // Hand-ins and videos can move either way: nothing to warn about.
  assert.equal(say({ dueAt: "2027-01-11T23:00:00.000Z" }, saved, false).warning, null);
  // Moved with Opens and Grade locks (+1 day): still the due date's words.
  assert.equal(say({ opensAt: "2027-01-05T16:00:00.000Z", dueAt: "2027-01-11T23:00:00.000Z", locksAt: "2027-01-20T23:00:00.000Z" }).button, "Move Period 2 to Mon, Jan 11");
});

test("opens: a time that has passed says students can start right away", () => {
  const later: WorkDates = { ...saved, opensAt: "2027-01-07T16:00:00.000Z" };
  const soon = say({ opensAt: "2027-01-08T16:00:00.000Z" }, later);
  assert.deepEqual([soon.still, soon.button, soon.warning], ["Period 2 still opens Thu, Jan 7, 8:00 AM.", "Open Period 2 Fri, Jan 8, 8:00 AM", null]);
  const past = say({ opensAt: "2027-01-06T16:00:00.000Z" }, later);
  assert.deepEqual([past.button, past.warning], ["Open Period 2 now", "Students can start right away. After that, its dates can only move later."]);
  assert.equal(say({ opensAt: "2027-01-06T16:00:00.000Z" }, later, false).warning, "Students can start right away.");
  // Also when Due is what the button names.
  assert.match(say({ opensAt: "2027-01-06T16:00:00.000Z", dueAt: "2027-01-11T23:00:00.000Z" }, later).warning!, /^Students can start right away/);
  assert.equal(say({ opensAt: "2027-01-05T16:00:00.000Z" }, saved, false).still, "Period 2 still opened Mon, Jan 4, 8:00 AM.");
});

test("grade locks, the last time to hand in, and what happens after the lock", () => {
  const locks = "2027-01-15T23:00:00.000Z";
  const on = say({ locksAt: locks });
  assert.deepEqual([on.still, on.button], ["Period 2’s grade still never locks.", "Lock Period 2’s grade Fri, Jan 15"]);
  const locked = { ...saved, locksAt: locks };
  const off = say({ locksAt: null }, locked);
  assert.deepEqual([off.still, off.button], ["Period 2’s grade still locks Fri, Jan 15, 3:00 PM.", "Never lock Period 2’s grade"]);
  assert.deepEqual([say({ afterLock: "practice" }, locked).button, say({ afterLock: "practice" }, locked).still], [
    "Let Period 2 keep practicing",
    "Period 2 still closes when the grade locks.",
  ]);
  assert.equal(say({ afterLock: "closed" }, { ...locked, afterLock: "practice" }).button, "Close Period 2 when the grade locks");
  const open: WorkDates = { opensAt: saved.opensAt, dueAt: saved.dueAt, closesAt: null };
  assert.deepEqual([say({ closesAt: locks }, open).still, say({ closesAt: locks }, open).button], ["Period 2 can still hand in at any time.", "Stop taking Period 2’s work Fri, Jan 15"]);
  assert.equal(say({ closesAt: null }, { ...open, closesAt: locks }).button, "Let Period 2 hand in any time");
});
