// The live view's rules (lib/test-live.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  planNotification,
  SUMMARY_TAG,
  studentTag,
  summaryText,
  type AlertedDeparture,
  alertsBrowser,
  alertsComputer,
  alertsOutcome,
  alertText,
  alertsState,
  extraTimeText,
  liveCounts,
  liveOrder,
  liveStatusText,
  liveTitle,
  hiddenByReload,
  logText,
  lookOf,
  needsLookCount,
  needsLookText,
  periodIsLive,
  shouldNotify,
  addMinutesProblem,
  minutesText,
  timeLeftMs,
  anyoneAway,
  applyMessage,
  toLiveState,
  withMessagesSince,
  type LiveMessage,
  type LiveState,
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
    pausedAt: null,
    attemptNumber: 1,
    locked: null,
    lockAsOf: ago(0),
    attemptsAllowed: 1,
    codeLocked: false,
    awayAsOf: 0,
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
  assert.deepEqual([0, 1, 2].map((n) => needsLookText(n)), ["Nobody needs a look", "1 needs a look", "2 need a look"]);
  assert.deepEqual(liveCounts(list, NOW), { notStarted: 0, inProgress: 4, submitted: 1, needsLook: 2 });
});

test("words: status, alerts, the log (excused greyed by the database's decision), extra time", () => {
  assert.equal(liveStatusText(student("A", { away: { since: ago(3), reason: "tab_hidden" } }), NOW), "Away: switched tab");
  assert.equal(liveStatusText(student("A", { lastSeenAt: ago(60) }), NOW), "Lost connection");
  assert.equal(liveStatusText(student("A", { status: "submitted_by_timer" }), NOW), "Submitted (time ran out)");
  assert.equal(alertText("Maya Chen", "quiz", "left", "tab_hidden"), "Maya Chen left the quiz: switched tab");
  assert.equal(alertText("Maya Chen", "test", "connection_lost", null), "Maya Chen lost connection");
  assert.equal(logText({ kind: "left", reason: "fullscreen_exit", excused: true }, "quiz"), "left full screen (excused: reference sheet or calculator open)");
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

test("notifications: one per student, replaced by that student's next; 4 different students in 10 seconds become one summary", () => {
  const d = (at: number, n: number, kind: "left" | "connection_lost" = "left", reason = "tab_hidden"): AlertedDeparture => ({
    at,
    studentId: `s${n}`,
    attemptId: `a${n}`,
    name: ["Maya Chen", "Jordan Lee", "Ava Ruiz", "Sam Patel", "Lena Fox"][n],
    kind,
    reason,
  });
  let recent: AlertedDeparture[] = [];
  const steps = [d(0, 0), d(1000, 1), d(2000, 0), d(3000, 2)].map((next) => {
    const plan = planNotification(recent, next, "test", "Unit 2 Test");
    recent = plan.recent;
    return plan.show;
  });
  // 4 departures but 3 students: still one each (Maya's second replaces her first).
  assert.deepEqual(
    steps.map((s) => s.tag),
    [studentTag("a0"), studentTag("a1"), studentTag("a0"), studentTag("a2")],
  );
  assert.equal(steps[0].title, "Maya Chen left the test: switched tab");

  // The 4th different student within 10 seconds: one summary that closes the burst's own.
  const fourth = planNotification(recent, d(4000, 3, "connection_lost"), "test", "Unit 2 Test");
  assert.equal(fourth.show.kind, "summary");
  assert.equal(fourth.show.tag, SUMMARY_TAG);
  assert.equal(fourth.show.title, "4 students left or lost connection in Unit 2 Test: Maya, Jordan, Ava, +1");
  assert.ok("close" in fourth && ["a0", "a1", "a2", "a3"].every((a) => fourth.close.includes(studentTag(a))));
  const fifth = planNotification(fourth.recent, d(5000, 4), "test", "Unit 2 Test");
  assert.equal(fifth.show.title, "5 students left or lost connection in Unit 2 Test: Maya, Jordan, Ava, +2");

  // Spread out: one each again.
  assert.equal(planNotification(fifth.recent, d(20_000, 4), "test", "Unit 2 Test").show.kind, "student");

  // One student's "left" and its page-hidden pair count once: 3 students, 6 events, no summary.
  let pairs: AlertedDeparture[] = [];
  for (const [at, n, reason] of [[0, 0, "fullscreen_exit"], [50, 0, "tab_hidden"], [1000, 1, "fullscreen_exit"], [1050, 1, "tab_hidden"], [2000, 2, "fullscreen_exit"]] as const) {
    pairs = planNotification(pairs, d(at, n, "left", reason), "test", "T").recent;
  }
  const sixth = planNotification(pairs, d(2050, 2, "left", "tab_hidden"), "test", "T");
  assert.equal(sixth.show.kind, "student");
  assert.equal(sixth.show.tag, studentTag("a2"));

  // One student leaving 4 times in 10 seconds: still just theirs, replaced.
  let one: AlertedDeparture[] = [];
  for (const at of [0, 1000, 2000]) one = planNotification(one, d(at, 0), "test", "T").recent;
  assert.equal(planNotification(one, d(3000, 0), "test", "T").show.tag, studentTag("a0"));
  assert.equal(summaryText([d(0, 0, "connection_lost"), d(1, 1, "connection_lost")], "Quiz 3"), "2 students lost connection in Quiz 3: Maya, Jordan");
});

test("8c: paused is never \"needs a look\"; its time left is frozen at the pause; the controls' words", () => {
  const paused = student("A", { pausedAt: ago(120), deadlineAt: ago(-600), lastSeenAt: ago(300) });
  assert.equal(lookOf(paused, NOW), null);
  assert.equal(liveStatusText(paused, NOW), "Paused");
  // 600 s left now + the 120 s since the pause: 720 s were left when paused.
  assert.equal(timeLeftMs(paused, NOW), 720_000);
  assert.equal(timeLeftMs(student("A", { deadlineAt: ago(-90) }), NOW), 90_000);
  assert.equal(timeLeftMs(student("A", { deadlineAt: ago(30) }), NOW), 0);
  assert.equal(timeLeftMs(student("A", { status: "submitted" }), NOW), null);
  assert.equal(liveStatusText(student("A", { status: "submitted_by_teacher" }), NOW), "Submitted by you");
  assert.equal(liveCounts([student("A", { status: "submitted_by_teacher" }), student("B", { status: "submitted_by_timer" }), paused], NOW).submitted, 2);
  assert.equal(logText({ kind: "time_added", reason: null, excused: false, minutes: 5 }, "quiz"), "got 5 minutes more");
  assert.equal(logText({ kind: "code_wrong", reason: null, excused: false }, "quiz"), "entered a wrong access code");
  assert.equal(logText({ kind: "code_wrong", reason: "locked", excused: false }, "quiz"), "entered a wrong access code and is locked out");
  assert.equal(logText({ kind: "code_unlocked", reason: null, excused: false }, "quiz"), "can try the access code again (you let them)");
  assert.equal(logText({ kind: "time_added", reason: null, excused: false, minutes: 1 }, "quiz"), "got 1 minute more");
  assert.equal(logText({ kind: "paused", reason: null, excused: false }, "quiz"), "was paused");
  assert.equal(logText({ kind: "unpaused", reason: null, excused: false }, "quiz"), "was resumed");
  assert.equal(logText({ kind: "submitted", reason: null, excused: false, by: "teacher" }, "quiz"), "was submitted by you");
  assert.equal(logText({ kind: "submitted", reason: null, excused: false, by: "timer" }, "quiz"), "submitted (time ran out)");
  assert.equal(minutesText(2), "2 minutes");
  assert.equal(addMinutesProblem(5), null);
  for (const bad of [0, 121, 2.5, Number.NaN]) assert.equal(addMinutesProblem(bad), "Add from 1 to 120 minutes.");
});

test("a reload: the excused page_left \"left\" is hidden, the \"reloaded\" is greyed and not counted; other lefts show", () => {
  assert.equal(hiddenByReload({ kind: "left", reason: "page_left", excused: true }), true);
  assert.equal(hiddenByReload({ kind: "left", reason: "page_left", excused: false }), false);
  assert.equal(hiddenByReload({ kind: "left", reason: "tab_hidden", excused: true }), false);
  assert.equal(hiddenByReload({ kind: "reloaded", reason: null, excused: false }), false);
  assert.equal(logText({ kind: "reloaded", reason: null, excused: true }, "quiz"), "reloaded the page (not counted)");
  assert.equal(logText({ kind: "left", reason: "page_left", excused: false }, "quiz"), "left: closed the page");
});

// A student's return reaches the live view right away (docs/review/live-return.md).
function liveState(...students: LiveStudent[]): LiveState {
  return {
    serverNow: ago(0),
    me: "teacher",
    test: { id: "t", title: "Moles check-in", kind: "quiz", timeLimitMinutes: 45 },
    periods: [],
    students,
    events: [],
  };
}
const msg = (kind: string, eventId: number | undefined, over: Partial<LiveMessage> = {}): LiveMessage => ({
  kind,
  event_id: eventId,
  attempt_id: "a",
  student_id: "Lena",
  reason: kind === "left" ? "fullscreen_exit" : null,
  at: ago(0),
  ...over,
});
const lena = (s: LiveState) => s.students.find((x) => x.studentId === "Lena")!;

test("live messages: left then returned; a late \"left\" arriving after her \"returned\" never puts her back to Away", () => {
  let s = liveState(student("Lena"), student("Avery"));
  s = applyMessage(s, msg("left", 10));
  assert.deepEqual(lena(s).away, { since: ago(0), reason: "fullscreen_exit" });
  assert.equal(lena(s).awayAsOf, 10);
  assert.equal(anyoneAway(s.students), true);
  s = applyMessage(s, msg("returned", 11, { excuses_event_id: null }));
  assert.equal(lena(s).away, null);
  assert.equal(anyoneAway(s.students), false);
  // Out of order: her return (12) first, then the "left" (11) it followed.
  let o = liveState(student("Lena"));
  o = applyMessage(o, msg("returned", 12));
  o = applyMessage(o, msg("left", 11));
  assert.equal(lena(o).away, null);
  assert.equal(lena(o).awayAsOf, 12);
  // Both still in the log, newest first.
  assert.deepEqual(o.events.map((e) => [e.id, e.kind]), [[12, "returned"], [11, "left"]]);
  // A stale "connection_lost" doesn't mark her lost either; a newer one does.
  o = applyMessage(o, msg("connection_lost", 9));
  assert.equal(lena(o).lostAt, null);
  o = applyMessage(o, msg("connection_lost", 13));
  assert.equal(lena(o).lostAt, ago(0));
  // Other kinds never move awayAsOf, so a delayed "returned" after an "answered" still counts.
  let a = applyMessage(liveState(student("Lena"), student("Avery")), msg("left", 20));
  a = applyMessage(a, msg("answered", 22));
  a = applyMessage(a, msg("returned", 21));
  assert.equal(lena(a).away, null);
  // Another student's messages leave her alone; a heartbeat clears "lost".
  a = applyMessage(a, msg("left", 30, { student_id: "Avery" }));
  assert.equal(lena(a).away, null);
  assert.notEqual(a.students.find((x) => x.studentId === "Avery")!.away, null);
  const lost = applyMessage(liveState(student("Lena", { lostAt: ago(60) })), msg("seen", undefined));
  assert.equal(lena(lost).lostAt, null);
  // A paused student who is away doesn't need the quick refresh.
  assert.equal(anyoneAway([student("P", { away: { since: ago(5), reason: null }, pausedAt: ago(2) })]), false);
  assert.equal(anyoneAway([student("S", { away: { since: ago(5), reason: null }, status: "submitted" })]), false);
});

test("live messages: a reload's \"reloaded\" clears Away and drops the excused \"left\" from the log; a return marks it excused", () => {
  let s = applyMessage(liveState(student("Lena")), msg("left", 40, { reason: "page_left", may_be_excused: true }));
  s = applyMessage(s, msg("reloaded", 41, { excuses_event_id: 40 }));
  assert.equal(lena(s).away, null);
  assert.deepEqual(s.events.map((e) => e.id), [41]);
  let r = applyMessage(liveState(student("Lena")), msg("left", 50, { reason: "reference_opened", may_be_excused: true }));
  r = applyMessage(r, msg("returned", 51, { excuses_event_id: 50 }));
  assert.equal(r.events.find((e) => e.id === 50)!.excused, true);
});

test("a refresh read before her return doesn't undo it: messages since it started go on top; stale ones are skipped", () => {
  const raw = (away: boolean, eventIds: number[]) => ({
    server_now: ago(0),
    test: { id: "t", title: "Moles check-in", kind: "quiz", time_limit_minutes: 45 },
    periods: [],
    students: [
      { student_id: "Lena", name: "Lena", assignment_id: "p", class_id: "P3", attempt_id: "a", status: "in_progress", away: away ? { since: ago(3), reason: "fullscreen_exit" } : null },
      { student_id: "Avery", name: "Avery", assignment_id: "p", class_id: "P3", attempt_id: null, status: "not_started", away: null },
    ],
    events: eventIds.map((id) => ({ id, student_id: "Lena", assignment_id: "p", attempt_id: "a", kind: id % 2 ? "returned" : "left", at: ago(3) })),
  });
  // The snapshot knows her events up to its newest one; nobody else's.
  const before = toLiveState(raw(true, [10]));
  assert.equal(lena(before).awayAsOf, 10);
  assert.equal(before.students.find((x) => x.studentId === "Avery")!.awayAsOf, 0);
  // Read before her return (11), which arrived while it loaded: she shows Working.
  const shown = withMessagesSince(before, [msg("returned", 11)]);
  assert.equal(lena(shown).away, null);
  assert.equal(anyoneAway(shown.students), false);
  // Read after her return: the "left" that arrived while it loaded is older, and skipped.
  const after = withMessagesSince(toLiveState(raw(false, [11, 10])), [msg("left", 10)]);
  assert.equal(lena(after).away, null);
  assert.deepEqual(after.events.map((e) => e.id), [11, 10]);
  // Nothing arrived: the snapshot as it is.
  assert.deepEqual(withMessagesSince(before, []), before);
  // An empty snapshot (no students yet) takes messages without failing.
  assert.deepEqual(withMessagesSince(liveState(), [msg("returned", 5)]).students, []);
});

test("the Test student is last in the live view and in none of its counts", () => {
  const away = { away: { since: ago(60), reason: null } };
  const real = student("Zed");
  const testStudent = student("Test student", { ...away, isTest: true });
  assert.deepEqual(liveOrder([testStudent, real], NOW).map((s) => s.name), ["Zed", "Test student"]);
  assert.equal(needsLookCount([testStudent], NOW), 0);
  assert.deepEqual(liveCounts([testStudent, real], NOW), liveCounts([real], NOW));
});

test("whose computer it is, for the settings that hold alerts back", () => {
  const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  assert.equal(alertsComputer(mac, 0), "mac");
  assert.equal(alertsComputer(mac, 5), null, "an iPad says it's a Mac");
  assert.equal(alertsComputer("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Edg/143.0", 10), "windows", "with a touch screen");
  assert.equal(alertsComputer("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/143.0", 0), null);
});
