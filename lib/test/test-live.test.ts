// The live view's rules (lib/test-live.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  alertsBrowser,
  alertsOutcome,
  alertText,
  alertsState,
  extraTimeText,
  liveCounts,
  liveOrder,
  liveStatusText,
  liveTitle,
  logText,
  lookOf,
  needsLookCount,
  needsLookText,
  periodIsLive,
  shouldNotify,
  type LiveStudent,
} from "@/lib/test-live";

const NOW = Date.parse("2026-12-10T10:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

function student(name: string, over: Partial<LiveStudent> = {}): LiveStudent {
  return {
    studentId: name,
    name,
    periodTestId: "p",
    periodId: "P2",
    attemptId: "a",
    status: "in_progress",
    startedAt: ago(600),
    deadlineAt: ago(-1200),
    submittedAt: null,
    lastSeenAt: ago(5),
    extraMinutes: 0,
    answered: 3,
    questions: 10,
    departures: 0,
    away: null,
    lostAt: null,
    ...over,
  };
}

test("needs a look: away, or lost after 45 seconds without a sign of life; never once submitted", () => {
  assert.equal(lookOf(student("A"), NOW), null);
  assert.equal(lookOf(student("A", { away: { since: ago(10), reason: "tab_hidden" } }), NOW), "away");
  assert.equal(lookOf(student("A", { lastSeenAt: ago(44) }), NOW), null);
  assert.equal(lookOf(student("A", { lastSeenAt: ago(45) }), NOW), "lost");
  assert.equal(lookOf(student("A", { lostAt: ago(1) }), NOW), "lost");
  assert.equal(lookOf(student("A", { status: "submitted", away: { since: ago(10), reason: null }, lastSeenAt: ago(900) }), NOW), null);
  assert.equal(lookOf(student("A", { status: "not_started", attemptId: null, lastSeenAt: null, startedAt: null }), NOW), null);
});

test("order: who needs a look first (longest first), then everyone by name; the count and its words", () => {
  const list = [
    student("Zed"),
    student("Maya", { away: { since: ago(30), reason: "tab_hidden" } }),
    student("Abe"),
    student("Lena", { lastSeenAt: ago(120) }),
    student("Bo", { status: "submitted" }),
  ];
  assert.deepEqual(liveOrder(list, NOW).map((s) => s.name), ["Lena", "Maya", "Abe", "Bo", "Zed"]);
  assert.equal(needsLookCount(list, NOW), 2);
  assert.deepEqual([0, 1, 2].map(needsLookText), ["Nobody needs a look", "1 needs a look", "2 need a look"]);
  assert.deepEqual(liveCounts(list, NOW), { notStarted: 0, inProgress: 4, submitted: 1, needsLook: 2 });
});

test("words: status, alerts, the log (excused greyed by the database's decision), extra time", () => {
  assert.equal(liveStatusText(student("A", { away: { since: ago(3), reason: "tab_hidden" } }), NOW), "Away: switched tab");
  assert.equal(liveStatusText(student("A", { lastSeenAt: ago(60) }), NOW), "Lost connection");
  assert.equal(liveStatusText(student("A", { status: "submitted_by_timer" }), NOW), "Submitted (time ran out)");
  assert.equal(alertText("Maya Chen", "quiz", "left", "tab_hidden"), "Maya Chen left the quiz: switched tab");
  assert.equal(alertText("Maya Chen", "test", "connection_lost", null), "Maya Chen lost connection");
  assert.equal(logText({ kind: "left", reason: "fullscreen_exit", excused: true }, "quiz"), "left full screen (excused: reference sheet)");
  assert.equal(logText({ kind: "left", reason: "window_blur", excused: false }, "quiz"), "left: switched to another window");
  assert.equal(extraTimeText(15), "+15 min");
  assert.equal(extraTimeText(0), null);
});

test("notify only when the teacher isn't looking and no pop-out is open; the title count", () => {
  assert.equal(shouldNotify({ hidden: false, focused: true, popoutOpen: false }), false);
  assert.equal(shouldNotify({ hidden: true, focused: false, popoutOpen: false }), true);
  assert.equal(shouldNotify({ hidden: false, focused: false, popoutOpen: false }), true);
  assert.equal(shouldNotify({ hidden: true, focused: false, popoutOpen: true }), false);
  assert.equal(liveTitle("Unit 3 quiz", 0), "Live: Unit 3 quiz");
  assert.equal(liveTitle("Unit 3 quiz", 2), "(2) Live: Unit 3 quiz");
});

test("alerts set-up states from the browser's permission; when a period is live", () => {
  assert.deepEqual(
    (["unsupported", "default", "granted", "denied"] as const).map(alertsState),
    ["unsupported", "ask", "on", "blocked"],
  );
  assert.equal(periodIsLive(ago(600), ago(-600), 0, NOW), true);
  assert.equal(periodIsLive(ago(-60), ago(-600), 0, NOW), false);
  assert.equal(periodIsLive(ago(6000), ago(60), 0, NOW), false);
  assert.equal(periodIsLive(ago(6000), ago(60), 1, NOW), true);
});

test("alerts: the browser from its user agent, and what a click ended in", () => {
  const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
  const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const edge = `${chrome} Edg/131.0.0.0`;
  const firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0";
  assert.equal(alertsBrowser(safari), "safari");
  assert.equal(alertsBrowser(chrome), "chrome");
  assert.equal(alertsBrowser(edge), "edge");
  assert.equal(alertsBrowser(firefox), "firefox");
  assert.equal(alertsBrowser("curl/8"), "other");
  assert.equal(alertsOutcome("granted", 3000), "on");
  assert.equal(alertsOutcome("denied", 5), "blocked");
  // Safari with "Allow websites to ask…" off: denied at once, permission still "default".
  assert.equal(alertsOutcome("denied", 0, "default"), "not_asked");
  assert.equal(alertsOutcome("default", 20), "not_asked");
  assert.equal(alertsOutcome("default", 4000), "dismissed");
});
