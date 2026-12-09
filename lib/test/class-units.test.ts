// Labels and rules for the class pages (lib/class-units.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  correctLabel,
  dueSummary,
  matchesSearch,
  periodsLabel,
  periodsSentence,
  proficientLabel,
  readiness,
  sharedEditNote,
  sharedWithLabel,
  shortPeriod,
  startsExpanded,
  stepAmong,
  unitStates,
  unitSummary,
} from "../class-units";

test("units before the current one are done, after it upcoming; with none current all are open", () => {
  assert.deepEqual([...unitStates(["a", "b", "c"], "b").values()], ["done", "current", "upcoming"]);
  assert.deepEqual([...unitStates(["a", "b"], null).values()], ["open", "open"]);
  assert.deepEqual([...unitStates(["a", "b"], "gone").values()], ["open", "open"]);
  assert.ok(startsExpanded("current") && startsExpanded("open"));
  assert.ok(!startsExpanded("done") && !startsExpanded("upcoming"));
});

test("unit summaries", () => {
  assert.equal(unitSummary({ practice: 1, labs: 1, tests: 2, skills: 3 }, "current"), "1 practice · 1 lab · 2 tests · 3 skills");
  assert.equal(unitSummary({ practice: 0, tests: 1, skills: 0 }, "open"), "1 test");
  assert.equal(unitSummary({ practice: 2, skills: 6 }, "done"), "Done · 2 practice · 6 skills");
  assert.equal(unitSummary({ practice: 1, skills: 1 }, "upcoming"), "1 practice · 1 skill · not started");
  assert.equal(unitSummary({ practice: 0, skills: 0 }, "open"), "Empty");
  assert.equal(unitSummary({ practice: 0, skills: 3 }, "current"), "3 skills");
  assert.equal(unitSummary({ practice: 2, labs: 1, skills: 6 }, "done"), "Done · 2 practice · 1 lab · 6 skills");
  assert.equal(unitSummary({ practice: 0, labs: 2, skills: 0 }, "open"), "2 labs");
});

test("short period labels", () => {
  assert.equal(shortPeriod("Period 3"), "P3");
  assert.equal(shortPeriod(" period 3B "), "P3B");
  assert.equal(shortPeriod("Block A"), "Block A");
  assert.equal(periodsLabel(["Period 10", "Period 2", "Period 3"]), "P2 · P3 · P10");
});

test("due summary: soonest upcoming, dates vary, or the latest past date", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  assert.equal(dueSummary([], now), null);
  assert.equal(dueSummary([null, null], now), null);
  assert.deepEqual(dueSummary(["2026-12-10T00:00:00Z", "2026-12-10T00:00:00Z"], now), {
    dueAt: "2026-12-10T00:00:00Z",
    varies: false,
    past: false,
  });
  assert.deepEqual(dueSummary(["2026-12-12T00:00:00Z", "2026-12-01T00:00:00Z", "2026-12-08T00:00:00Z"], now), {
    dueAt: "2026-12-08T00:00:00Z",
    varies: true,
    past: false,
  });
  assert.deepEqual(dueSummary(["2026-12-01T00:00:00Z", "2026-12-03T00:00:00Z"], now), {
    dueAt: "2026-12-03T00:00:00Z",
    varies: true,
    past: true,
  });
  // One period has no due date: the dates vary.
  assert.equal(dueSummary(["2026-12-10T00:00:00Z", null], now)?.varies, true);
});

test("readiness and statistics labels", () => {
  assert.deepEqual(readiness(6), { ready: false, needed: 4 });
  assert.deepEqual(readiness(10), { ready: true, needed: 0 });
  assert.deepEqual(correctLabel(0, 0), { text: "—", note: "No answers yet" });
  assert.deepEqual(correctLabel(3, 3), { text: "—", note: "3 answers" });
  assert.deepEqual(correctLabel(1, 1), { text: "—", note: "1 answer" });
  assert.deepEqual(correctLabel(20, 19), { text: "95%", note: "20 answers" });
  assert.equal(proficientLabel(0, 0), "—");
  assert.equal(proficientLabel(3, 1), "33%");
});

test("search, shared labels and the shared-edit note", () => {
  assert.ok(matchesSearch("Mole Conversions", "mole"));
  assert.ok(matchesSearch("Énergie", "energie"));
  assert.ok(matchesSearch("Anything", "  "));
  assert.ok(!matchesSearch("Gases", "mole"));
  assert.equal(sharedWithLabel([]), null);
  assert.equal(sharedWithLabel(["Chemistry"]), "Shared with Chemistry");
  assert.equal(sharedWithLabel(["Chemistry", "Physics", "Biology"]), "Shared with Chemistry, Physics and Biology");
  assert.equal(sharedEditNote([]), null);
  assert.equal(
    sharedEditNote(["Chemistry", "Physics"]),
    "This skill is shared, so changes also apply in Chemistry and Physics.",
  );
});

test("one step up or down, as a 1-based position among the others", () => {
  const all = ["a", "b", "c"];
  assert.equal(stepAmong(all, all, "a", "up"), null);
  assert.equal(stepAmong(all, all, "b", "up"), 1);
  assert.equal(stepAmong(all, all, "a", "down"), 2);
  assert.equal(stepAmong(all, all, "c", "down"), null);
});

test("a step passes hidden items (archived, or not matching a search)", () => {
  const all = ["a", "hidden", "b", "c"];
  const shown = ["a", "b", "c"];
  assert.equal(stepAmong(all, shown, "b", "up"), 1);
  assert.equal(stepAmong(all, shown, "a", "down"), 3);
  assert.equal(stepAmong(all, shown, "b", "down"), 4);
  assert.equal(stepAmong(all, shown, "hidden", "up"), null);
});

test("periods in a sentence", () => {
  assert.equal(periodsSentence([]), "No periods");
  assert.equal(periodsSentence(["Period 5", "Period 2", "Period 3"]), "Periods 2, 3, 5");
  assert.equal(periodsSentence(["Period 1"]), "Period 1");
  assert.equal(periodsSentence(["Block B", "Period 1"]), "Block B, Period 1");
});
