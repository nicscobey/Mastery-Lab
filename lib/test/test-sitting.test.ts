// The sitting's timer and wording (lib/test-sitting.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  clockOffset,
  countsSentence,
  doneHeading,
  formatClock,
  heardTime,
  lateStartNote,
  myMinutes,
  newerNews,
  paperCounts,
  releaseSentence,
  remainingMs,
  savesFailing,
  serverSaysTimeUp,
  sittingLeftMs,
  submitConfirmText,
  timeWarning,
  woke,
} from "../test-sitting";

test("the timer follows the server's clock, whatever the browser's says", () => {
  // The browser is 90 seconds slow.
  const browserNow = Date.parse("2026-12-09T10:00:00Z");
  const offset = clockOffset("2026-12-09T10:01:30Z", browserNow);
  assert.equal(offset, 90_000);
  assert.equal(remainingMs("2026-12-09T10:31:30Z", browserNow, offset), 30 * 60_000);
  assert.equal(remainingMs("2026-12-09T10:31:30Z", browserNow + 31 * 60_000, offset), 0);
});

test("the time left comes from the quickest reply, unless the page's clock stood still", () => {
  const server = Date.parse("2026-12-09T10:00:00Z");
  // The server reads its time `on` ms after it's asked; this page's clock is at 0 then.
  const heard = (was: Parameters<typeof heardTime>[0], asked: number, on: number, took: number, behind = 0) =>
    heardTime(was, new Date(server + behind + asked + on).toISOString(), asked, asked + took);
  const quick = heard(null, 0, 50, 100);
  assert.equal(quick.offset, server);
  // 18 seconds on the way back, or on the way there.
  assert.equal(heard(quick, 20_000, 50, 18_000), quick);
  assert.equal(heard(quick, 20_000, 17_950, 18_000), quick);
  // A quicker one is better.
  assert.equal(heard(heard(null, 0, 50, 18_000), 20_000, 50, 100).offset, server);
  // Asleep for a minute, unnoticed: even a slow reply shows it.
  assert.equal(heard(quick, 20_000, 9_000, 18_000, 60_000).offset, server + 60_000);
});

test("a held-up reply doesn't undo a pause or being let back in", () => {
  const said = (at: number, paused = false, locked = false) => ({ at, paused, locked });
  assert.deepEqual(newerNews(said(20_000, true), said(5_000)), { news: false, ask: false });
  assert.deepEqual(newerNews(said(20_000), said(5_000, false, true)), { news: false, ask: false });
  assert.deepEqual(newerNews(said(20_000, true), said(40_000)), { news: true, ask: false });
  // They may have crossed in the server.
  assert.deepEqual(newerNews(said(20_000, true), said(20_500)), { news: true, ask: true });
  assert.deepEqual(newerNews(said(20_500), said(20_000, true)), { news: false, ask: true });
  assert.deepEqual(newerNews(said(20_000, true), said(20_500, true)), { news: true, ask: false });
});

test("the computer slept, or its clock was set: ask the server again", () => {
  const before = { steady: 10_000, computer: 1_000_000 };
  const after = (steady: number, computer: number) => woke(before, { steady: before.steady + steady, computer: before.computer + computer });
  assert.equal(after(500, 500), false);
  assert.equal(after(1_900, 1_900), false);
  // Asleep for an hour: one clock stood still, or both went on.
  assert.equal(after(500, 3_600_000), true);
  assert.equal(after(3_600_000, 3_600_000), true);
  // Set two hours forward, or back.
  assert.equal(after(500, 7_200_500), true);
  assert.equal(after(500, -7_199_500), true);
});

test("only the server says the time is up", () => {
  const at = { status: "in_progress", server_now: "2026-12-10T10:20:00Z", deadline_at: "2026-12-10T10:30:00Z", paused_at: null };
  assert.equal(serverSaysTimeUp(at), false);
  assert.equal(serverSaysTimeUp({ ...at, server_now: at.deadline_at }), true);
  assert.equal(serverSaysTimeUp({ ...at, server_now: "2026-12-10T10:31:00Z", paused_at: "2026-12-10T10:25:00Z" }), false);
  assert.equal(serverSaysTimeUp({ ...at, status: "submitted_by_timer" }), true);
});

test("clock text and warnings at 5 and 1 minute", () => {
  assert.equal(formatClock(45 * 60_000), "45:00");
  assert.equal(formatClock(299_001), "5:00");
  assert.equal(formatClock(7_000), "0:07");
  assert.equal(formatClock(65 * 60_000), "1:05:00");
  assert.equal(timeWarning(6 * 60_000), null);
  assert.equal(timeWarning(5 * 60_000), "five");
  assert.equal(timeWarning(60_000), "one");
});

test("submit confirmation", () => {
  assert.equal(submitConfirmText(3, 2), "3 unanswered, 2 flagged. Submit anyway?");
  assert.equal(submitConfirmText(0, 1), "1 flagged. Submit anyway?");
  assert.equal(submitConfirmText(0, 0), "Submit your answers? You can't change them after.");
});

test("extra time, a late start, and when results come", () => {
  assert.equal(myMinutes(30, 1.5), 45);
  assert.equal(myMinutes(25, 1.5), 38);
  const now = Date.parse("2026-12-09T10:40:00Z");
  assert.equal(lateStartNote("quiz", "2026-12-09T10:50:00Z", 30, now, "10:50"), "The quiz closes at 10:50, so you'll have 10 minutes.");
  assert.equal(lateStartNote("quiz", "2026-12-09T12:00:00Z", 30, now, "12:00"), null);
  assert.equal(releaseSentence("on_submit"), "You'll see your score right after you submit.");
  assert.equal(releaseSentence("manual"), "You'll see your score when your teacher releases it.");
});

test("navigator counts and the failing-saves banner after 10 seconds", () => {
  const counts = paperCounts([
    { choice_id: "a", flagged: true },
    { choice_id: null, flagged: true },
    { choice_id: null, flagged: false },
  ]);
  assert.deepEqual(counts, { answered: 1, unanswered: 2, flagged: 2 });
  assert.equal(savesFailing(null, 50_000), false);
  assert.equal(savesFailing(1_000, 10_999), false);
  assert.equal(savesFailing(1_000, 11_000), true);
});

test("8c: paused, the clock stops at the pause; the heading when the teacher submitted; which attempt counts", () => {
  const deadline = "2026-12-10T10:30:00Z";
  const pausedAt = "2026-12-10T10:20:00Z";
  const later = Date.parse("2026-12-10T10:29:00Z");
  // Paused with 10 minutes left: still 10 minutes, whatever the time now.
  assert.equal(sittingLeftMs(deadline, pausedAt, later, 0), 600_000);
  assert.equal(sittingLeftMs(deadline, pausedAt, later + 3_600_000, 0), 600_000);
  assert.equal(sittingLeftMs(deadline, null, later, 0), 60_000);
  assert.equal(sittingLeftMs(deadline, null, later, 5_000), 55_000);
  assert.equal(doneHeading("submitted_by_teacher", false), "Your teacher submitted your answers");
  assert.equal(doneHeading("submitted_by_timer", false), "Time's up: your answers were submitted");
  assert.equal(doneHeading(null, true), "Time's up: your answers were submitted");
  assert.equal(doneHeading("submitted", false), "Your answers were submitted");
  assert.equal(countsSentence("highest"), "Your highest score counts.");
  assert.equal(countsSentence("latest"), "Your latest attempt counts.");
});

test("number answers: a typed answer counts as answered; an empty one doesn't", () => {
  const counts = paperCounts([
    { choice_id: null, typed_answer: "0.250", flagged: false },
    { choice_id: null, typed_answer: null, flagged: true },
    { choice_id: "a", flagged: false },
  ]);
  assert.deepEqual(counts, { answered: 2, unanswered: 1, flagged: 1 });
});
