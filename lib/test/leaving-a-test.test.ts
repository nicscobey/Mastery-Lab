import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { departureReported, inMacApp, lockMac, missedDepartures, readDeparture, unlockMac } from "@/lib/mac-app-lock";
import { applyMessage, letAllText, liveStatusText, logText, needsLookText, toLiveState, waitingLine, waitingStudents, waitingText, type LiveMessage } from "@/lib/test-live";
import { eventText } from "@/lib/test-rules";
import { isSlip } from "@/lib/test-sitting";

// Leaving a quiz or test locks the student out (docs/assessments-design.md,
// decision 3): the words a teacher reads, the live view's own bookkeeping,
// and how the page talks to the Mac app.

const NOW = Date.parse("2026-12-10T10:00:00Z");
const ago = (s: number) => new Date(NOW - s * 1000).toISOString();

test("a slip is only what can happen with the test still on screen", () => {
  assert.deepEqual(["window_blur", "fullscreen_exit", "tab_hidden", "page_left", "other_app", "mac_slept"].map(isSlip), [true, true, false, false, false, false]);
});

test("who is waiting, in words", () => {
  const w = { reason: "tab_hidden", from: ago(197), back: ago(125), deadlineAt: ago(-1595) };
  assert.equal(waitingLine(w, "test", NOW), "Switched tab for 1:12. Waiting 2:05. 26:35 left.");
  assert.equal(waitingLine({ ...w, reason: "opened_again" }, "quiz", NOW), "Opened the quiz again. Waiting 2:05. 26:35 left.");
  // A teacher's pause stops the clock; no deadline, no time left.
  assert.equal(waitingLine({ ...w, pausedAt: ago(60) }, "test", NOW), "Switched tab for 1:12. Waiting 2:05. 27:35 left.");
  assert.equal(waitingLine({ ...w, deadlineAt: null }, "test", NOW), "Switched tab for 1:12. Waiting 2:05.");
  assert.equal(waitingText(2), "2 waiting to get back in");
  assert.deepEqual([2, 3].map(letAllText), ["Let both back in", "Let all 3 back in"]);
  assert.deepEqual([0, 1, 2].map((n) => needsLookText(n, true)), ["Nobody needs a look", "1 more needs a look", "2 more need a look"]);
});

const raw = {
  server_now: ago(100),
  me: "t1",
  test: { id: "t", title: "Unit 3 Test", kind: "test", time_limit_minutes: 45 },
  periods: [],
  students: ["Leo Park", "Maya Diaz", "Test student"].map((name, i) => ({
    student_id: name, name, attempt_id: `a${i}`, status: "in_progress", started_at: ago(600), deadline_at: ago(-1200), last_seen_at: ago(1), answered: 3, questions: 10, is_test: name === "Test student",
  })),
  events: [],
};
const lock = (id: string, over: Partial<LiveMessage>): LiveMessage => ({ kind: "lock", attempt_id: "a0", student_id: id, at: ago(0), ...over }) as LiveMessage;

test("the live view: locked and away, then waiting, then let in; the Test student never counts", () => {
  let s = toLiveState(raw as never);
  s = applyMessage(s, lock("Leo Park", { locked_at: ago(30), locked_from: ago(30), reason: "tab_hidden", back_at: null, at: ago(30) }));
  assert.equal(waitingStudents(s.students, NOW).length, 0);
  s = applyMessage(s, lock("Leo Park", { locked_at: ago(30), locked_from: ago(30), reason: "tab_hidden", back_at: ago(10), at: ago(10) }));
  s = applyMessage(s, lock("Maya Diaz", { locked_at: ago(40), locked_from: ago(40), reason: "page_left", back_at: ago(20), at: ago(20) }));
  s = applyMessage(s, lock("Test student", { locked_at: ago(40), locked_from: ago(40), reason: "page_left", back_at: ago(20), at: ago(20) }));
  // Longest waiting first.
  assert.deepEqual(waitingStudents(s.students, NOW).map((x) => x.name), ["Maya Diaz", "Leo Park"]);
  assert.equal(liveStatusText(s.students.find((x) => x.name === "Leo Park")!, NOW), "Waiting for you");
  // An older message, arriving late, doesn't bring an old lock back.
  s = applyMessage(s, lock("Leo Park", { locked_at: null, at: ago(2) }));
  s = applyMessage(s, lock("Leo Park", { locked_at: ago(30), locked_from: ago(30), reason: "tab_hidden", back_at: ago(10), at: ago(10) }));
  assert.deepEqual(waitingStudents(s.students, NOW).map((x) => x.name), ["Maya Diaz"]);
});

test("the paper's history says who was locked out", () => {
  assert.equal(eventText("left", { reason: "tab_hidden", locked: true }), "Left the test: switched tabs. Locked out");
  for (const kind of ["locked", "let_in"]) assert.doesNotMatch(eventText(kind, { reason: "window_blur" }), /_/);
  assert.ok(logText({ kind: "let_in", reason: null, excused: false }, "quiz").length > 0);
});

/** A pretend Mac app. */
function app(answer: (ask: { type: string; ids?: string[] }) => unknown) {
  const asked: unknown[] = [];
  (globalThis as { window?: unknown }).window = {
    webkit: {
      messageHandlers: {
        stemwiseLock: {
          postMessage: async (ask: { type: string }) => {
            asked.push(ask);
            return answer(ask);
          },
        },
      },
    },
  };
  return asked;
}
afterEach(() => void delete (globalThis as { window?: unknown }).window);

test("in a browser there's no app: nothing to lock, nothing missed", async () => {
  (globalThis as { window?: unknown }).window = {};
  assert.equal(inMacApp(), false);
  assert.equal(await lockMac(), null);
  assert.deepEqual(await missedDepartures(), []);
  await unlockMac();
  delete (globalThis as { document?: unknown }).document;
});

test("the Mac app: locked only when it says so (true arrives as 1), its own words when it can't", async () => {
  const page = { hidden: false, hasFocus: () => true };
  (globalThis as { document?: unknown }).document = page;
  app(() => ({ ok: 1 }));
  assert.equal(inMacApp(), true);
  assert.equal(await lockMac(), null);
  // Locked, but its window isn't in front: the questions wait.
  page.hasFocus = () => false;
  assert.match((await lockMac())!, /isn’t in front yet/);
  app(() => ({ ok: 0, code: "apps_open", message: "Close Safari first." }));
  assert.equal(await lockMac(), "Close Safari first.");
  app(() => ({ ok: 0 }));
  assert.match((await lockMac())!, /couldn’t be locked/);
  app(() => {
    throw new Error("rejected");
  });
  assert.match((await lockMac())!, /couldn’t be locked/);
  await unlockMac();
});

test("what the app saw: only reasons we know, each forgotten once reported", async () => {
  const asked = app(() => ({ departures: [{ id: "d1", reason: "mac_slept", at: ago(9) }, { id: "d2", reason: "made up" }, { reason: "other_app" }, null, { id: 7, reason: "lock_ended" }] }));
  assert.deepEqual(await missedDepartures(), [
    { id: "d1", reason: "mac_slept", at: NOW - 9000 },
    { id: "7", reason: "lock_ended", at: null },
  ]);
  departureReported("d1");
  assert.deepEqual(asked.at(-1), { type: "reported", ids: ["d1"] });
  assert.equal(readDeparture({ id: "x", reason: "tab_hidden" }), null);
});
