// The test builder's rules (lib/test-rules.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  average,
  departuresLabel,
  durationLabel,
  canCloseNow,
  closeNowAsk,
  eventText,
  pausedLabel,
  releaseConfirmText,
  stillTakingCount,
  median,
  percentLabel,
  scoreLabel,
  testStatusText,
  heldNote,
  itemsPayload,
  moveItem,
  pointsLabel,
  pointsProblem,
  publishProblem,
  questionCount,
  randomBlockProblem,
  readItems,
  timeLimitProblem,
  totalPoints,
  type BuilderItem,
} from "../test-rules";

const q = (questionId: string, points = 1): BuilderItem => ({ kind: "question", questionId, points });
const r = (objectiveId: string, count: number, points = 1): BuilderItem => ({ kind: "random", objectiveId, count, points });
const isId = (v: string) => /^[a-z0-9-]+$/.test(v);

test("a random block counts as N questions and N × points", () => {
  const items = [q("a", 2), r("s", 5, 1.5), q("b")];
  assert.equal(questionCount(items), 7);
  assert.equal(totalPoints(items), 10.5);
  assert.equal(pointsLabel(1), "1 point");
  assert.equal(pointsLabel(10.5), "10.5 points");
});

test("points: more than 0, at most 100, hundredths", () => {
  assert.equal(pointsProblem(1), null);
  assert.equal(pointsProblem(0.25), null);
  assert.ok(pointsProblem(0));
  assert.ok(pointsProblem(101));
  assert.ok(pointsProblem(1.005));
  assert.ok(pointsProblem(Number.NaN));
});

test("random block: 1 to 50, never more than the pool", () => {
  assert.equal(randomBlockProblem(3, 3), null);
  assert.equal(randomBlockProblem(4, 3), "This skill has only 3 questions to draw from.");
  assert.equal(randomBlockProblem(1, 0), "This skill has no questions left to draw from.");
  assert.ok(randomBlockProblem(0, 10));
  assert.ok(randomBlockProblem(51, 100));
  assert.ok(randomBlockProblem(1.5, 10));
});

test("time limit: whole minutes from 1 to 300", () => {
  assert.equal(timeLimitProblem(30), null);
  assert.ok(timeLimitProblem(0));
  assert.ok(timeLimitProblem(301));
  assert.ok(timeLimitProblem(2.5));
});

test("publish: needs a question, no drafts, and random blocks that fit their pools", () => {
  const pools = new Map([["s", 4]]);
  assert.equal(publishProblem([], pools, new Set()), "Add at least one question before publishing.");
  assert.match(publishProblem([q("a")], pools, new Set(["a"]))!, /draft question/);
  assert.match(publishProblem([r("s", 5)], pools, new Set())!, /more questions than its skill has/);
  assert.equal(publishProblem([q("a"), r("s", 4)], pools, new Set()), null);
});

test("moving an item swaps it with its neighbor; nothing at the edges", () => {
  const items = [q("a"), q("b"), q("c")];
  assert.deepEqual(moveItem(items, 1, "up").map((i) => (i as { questionId: string }).questionId), ["b", "a", "c"]);
  assert.equal(moveItem(items, 0, "up"), items);
  assert.equal(moveItem(items, 2, "down"), items);
});

test("items sent from the browser: checked, no repeats, and turned into the RPC's shape", () => {
  const sent = [
    { kind: "question", questionId: "a", points: 2 },
    { kind: "random", objectiveId: "s", count: 3, points: 1 },
  ];
  const items = readItems(sent, isId)!;
  assert.deepEqual(itemsPayload(items), [
    { kind: "question", question_id: "a", points: 2 },
    { kind: "random", objective_id: "s", count: 3, points: 1 },
  ]);
  assert.equal(readItems([...sent, { kind: "question", questionId: "a", points: 1 }], isId), null);
  assert.equal(readItems([{ kind: "random", objectiveId: "s", count: 0, points: 1 }], isId), null);
  assert.equal(readItems([{ kind: "question", questionId: "A B", points: 1 }], isId), null);
  assert.equal(readItems("nope", isId), null);
});

test("held note on the skill page", () => {
  assert.equal(heldNote("Unit 3 quiz", true), "Held for Unit 3 quiz until it closes");
  assert.equal(heldNote("Unit 3 quiz", false), "Held for Unit 3 quiz (not assigned yet)");
});

test("results: median, average, labels for time used and departures", () => {
  assert.equal(median([]), null);
  assert.equal(median([70, 90, 80]), 80);
  assert.equal(median([60, 100, 70, 90]), 80);
  assert.equal(average([]), null);
  assert.equal(average([50, 100]), 75);
  assert.equal(percentLabel(82.456), "82.5%");
  assert.equal(scoreLabel(17, 20), "17 / 20");
  assert.equal(scoreLabel(16.5, 20), "16.5 / 20");
  assert.equal(durationLabel("2026-12-09T10:00:00Z", "2026-12-09T10:00:40Z"), "under 1 min");
  assert.equal(durationLabel("2026-12-09T10:00:00Z", "2026-12-09T10:32:10Z"), "32 min");
  assert.equal(durationLabel("2026-12-09T10:00:00Z", "2026-12-09T11:05:00Z"), "1 h 5 min");
  assert.deepEqual([0, 1, 3].map(departuresLabel), ["Never", "Once", "3 times"]);
  assert.equal(testStatusText("submitted", true), "Submitted (time ran out)");
  assert.equal(testStatusText("not_started"), "Not started");
});

test("results: the paper's timeline in plain words", () => {
  assert.equal(eventText("left", { reason: "tab_hidden" }), "Left the test: switched tabs");
  // Only the database's decision excuses an exit; the page's flag means nothing.
  assert.equal(eventText("left", { reason: "fullscreen_exit", excused: true }), "Left the test: left full screen");
  assert.equal(eventText("left", { reason: "fullscreen_exit" }, true), "Left full screen (excused: reference sheet or calculator open)");
  assert.equal(eventText("connection_lost", {}), "Lost connection");
  assert.equal(eventText("submitted", { by: "timer" }), "Submitted when time ran out");
  assert.equal(eventText("submitted", { by: "student" }), "Submitted");
  assert.equal(eventText("copy_blocked", { action: "copy" }), "Tried to copy (blocked)");
});

test("8c: the controls in the timeline and status words", () => {
  assert.equal(eventText("submitted", { by: "teacher" }), "Submitted by you");
  assert.equal(eventText("submitted", { by: "timer", reason: "still_paused" }), "Submitted automatically: still paused a day after the close");
  assert.equal(eventText("time_added", { minutes: 5 }), "You added 5 minutes");
  assert.equal(eventText("time_added", { minutes: 1 }), "You added 1 minute");
  assert.equal(eventText("paused", {}), "You paused it");
  assert.equal(eventText("unpaused", { paused_seconds: 190 }), "You resumed it (paused 3 min)");
  assert.equal(pausedLabel(45), "45 s");
  assert.equal(pausedLabel(3900), "1 h 5 min");
  assert.equal(testStatusText("submitted", false, { byTeacher: true }), "Submitted by you");
  assert.equal(testStatusText("in_progress", false, { paused: true }), "Paused");
});

test("8c: who can still take it, and the confirm before Release results", () => {
  const r = (over: Partial<Parameters<typeof stillTakingCount>[0][number]>) => ({
    removed: false, status: "not_started" as const, pastClose: false, attemptsUsed: 0, attemptsAllowed: 1, ...over,
  });
  assert.equal(
    stillTakingCount([
      r({}), // not started, open
      r({ status: "in_progress", pastClose: true, attemptsUsed: 1 }), // working (or paused) past the close
      r({ status: "submitted", attemptsUsed: 1 }), // done
      r({ status: "submitted", attemptsUsed: 1, attemptsAllowed: 2 }), // another attempt, window open
      r({ status: "submitted", attemptsUsed: 1, attemptsAllowed: 2, pastClose: true }), // its window closed
      r({ status: "missing", pastClose: true }),
      r({ removed: true }),
    ]),
    3,
  );
  assert.equal(releaseConfirmText("Period 3", "quiz", true, 2), "2 students can still take this quiz. Release answers anyway?");
  assert.equal(releaseConfirmText("Period 3", "quiz", true, 1), "1 student can still take this quiz. Release answers anyway?");
  assert.equal(releaseConfirmText("Period 3", "quiz", true, 0), "Release results in Period 3? Students who have submitted see their scores and the answers now.");
  assert.equal(releaseConfirmText("Period 3", "test", false, 4), "Release results in Period 3? Students who have submitted see their scores now.");
});

test("timeline: a reload reads as not counted", () => {
  assert.equal(eventText("reloaded", {}), "Reloaded the page (not counted)");
});

test("Close now: offered once open and until closed; the confirm says who is taking it", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  assert.equal(canCloseNow("2026-12-10T11:00:00Z", null, false, now), true);
  assert.equal(canCloseNow("2026-12-10T11:00:00Z", "2026-12-10T13:00:00Z", false, now), true);
  assert.equal(canCloseNow("2026-12-10T11:00:00Z", "2026-12-10T11:30:00Z", false, now), false);
  assert.equal(canCloseNow("2026-12-10T13:00:00Z", null, false, now), false);
  assert.equal(canCloseNow("2026-12-10T11:00:00Z", null, true, now), false);
  const ask = (n: number, own: Parameters<typeof closeNowAsk>[3] = []) => closeNowAsk("Period 2", "quiz", n, own, (iso) => iso.slice(5, 10));
  assert.equal(ask(0).message, "Close this quiz in Period 2 now? Nobody can start it after this.");
  assert.equal(
    ask(1).message,
    "Close this quiz in Period 2 now? Nobody can start it after this. 1 student is taking it: their answers are submitted now, as if time ran out (students with extra time get only their extra minutes).",
  );
  // A later date of their own outlasts it: they're named, and not counted among those whose answers go in now.
  const avery = { name: "Avery Test", until: "2026-12-30T23:00:00Z", taking: false };
  assert.deepEqual(ask(0, [avery]), {
    message: "Close this quiz in Period 2 now? Nobody can start it after this, except a student with their own later date:",
    points: ["Avery Test: until 12-30"],
    after: "To close it for them too, remove their different dates under Periods & results.",
  });
  const two = ask(2, [{ ...avery, taking: true }, { ...avery, name: "Blake Test" }]);
  assert.match(two.message, /now\? 1 student is taking it: .* Nobody can start it after this, except 2 students with their own later dates:$/);
  assert.deepEqual(two.points, ["Avery Test: until 12-30 (taking it now)", "Blake Test: until 12-30"]);
  assert.doesNotMatch(ask(1, [{ ...avery, taking: true }]).message, /answers are submitted now/);
  assert.equal(ask(0, Array(9).fill(avery)).points?.at(-1), "and 3 more");
  assert.equal(closeNowAsk("Period 2", "quiz", 0, [], String, "Why bond? Quiz 1").message, "Close “Why bond? Quiz 1” in Period 2 now? Nobody can start it after this.");
  // They couldn't be read: it doesn't promise that nobody can.
  assert.match(ask(0, null).message, /unless you gave them a later date of their own\.$/);
  assert.equal(eventText("submitted", { by: "timer", reason: "closed" }), "Submitted when you closed the test");
});

test("an excused student has nothing left to take", () => {
  assert.equal(testStatusText("excused"), "Excused");
  assert.equal(stillTakingCount([{ removed: false, status: "excused", pastClose: false, attemptsUsed: 0, attemptsAllowed: null }]), 0);
});
