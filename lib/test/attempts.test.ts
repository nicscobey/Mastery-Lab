// Class-wide attempts (docs/one-page-builder-design.md §7, step 7): the
// settings' choices and labels, what the student's result offers next, and
// who can still take it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { settingsFromDefaults, settingsSummary } from "../assessment-page";
import { attemptsChoices, attemptsKey, attemptsLabel, fromAttemptsKey, toAttemptCounts, toAttemptsAllowed, toAttemptWait } from "../gradebook";
import { stillTakingCount } from "../test-rules";
import { attemptOf, countsSentence, nextStep } from "../test-sitting";

test("attempts: stored values, radio keys and labels", () => {
  assert.equal(toAttemptsAllowed(null), null, "null is unlimited");
  assert.equal(toAttemptsAllowed(3), 3);
  assert.equal(toAttemptsAllowed(11), 1);
  assert.equal(toAttemptsAllowed("x"), 1);
  assert.equal(attemptsKey(null), "unlimited");
  assert.equal(fromAttemptsKey("unlimited"), null);
  assert.equal(fromAttemptsKey("2"), 2);
  assert.deepEqual(attemptsChoices(2).map(([k]) => k), ["1", "2", "3", "unlimited"]);
  assert.deepEqual(attemptsChoices(5).map(([k]) => k), ["1", "2", "3", "5", "unlimited"], "a number set elsewhere stays a choice");
  assert.equal(attemptsLabel(1), "1 attempt");
  assert.equal(attemptsLabel(3), "3 attempts");
  assert.equal(attemptsLabel(null), "Unlimited attempts");
  assert.equal(toAttemptCounts("average"), "average");
  assert.equal(toAttemptCounts("other"), "highest");
  assert.equal(toAttemptWait("next_day"), "next_day");
  assert.equal(toAttemptWait(undefined), "none");
});

test("settings: the status line counts attempts; old course defaults mean one attempt, no wait", () => {
  assert.equal(settingsSummary(25, "Quizzes", true, 3), "25 min · Quizzes · 3 attempts");
  assert.equal(settingsSummary(25, "Quizzes", true, null), "25 min · Quizzes · Unlimited attempts");
  const base = {
    category_id: null,
    time_limit_minutes: 30,
    shuffle_questions: true,
    shuffle_choices: true,
    reference_sheet_ids: [],
    results_release: "on_submit" as const,
    show_answers: false,
    attempt_counts: "average" as const,
  };
  const old = settingsFromDefaults(base);
  assert.deepEqual([old.attemptsAllowed, old.attemptWait, old.attemptCounts], [1, "none", "average"]);
  const unlimited = settingsFromDefaults({ ...base, attempts_allowed: null, attempt_wait: "hour" });
  assert.deepEqual([unlimited.attemptsAllowed, unlimited.attemptWait], [null, "hour"]);
});

test("student: 'Attempt 2 of 3', the average sentence, and what the result offers next", () => {
  assert.equal(attemptOf(2, 3), "Attempt 2 of 3");
  assert.equal(attemptOf(4, null), "Attempt 4");
  assert.equal(countsSentence("average"), "The average of your attempts counts.");
  const now = Date.parse("2026-12-11T12:00:00Z");
  const t = { anotherAttempt: true, nextAttemptAt: null, practiceRetake: false, attemptsUsed: 1 };
  assert.deepEqual(nextStep(t, now), { kind: "start", attempt: 2 });
  assert.deepEqual(nextStep({ ...t, nextAttemptAt: "2026-12-11T13:00:00Z" }, now), { kind: "wait", attempt: 2, until: "2026-12-11T13:00:00Z" });
  assert.deepEqual(nextStep({ ...t, nextAttemptAt: "2026-12-11T11:00:00Z" }, now), { kind: "start", attempt: 2 }, "the wait is over");
  assert.deepEqual(nextStep({ ...t, anotherAttempt: false, practiceRetake: true }, now), { kind: "practice" });
  assert.equal(nextStep({ ...t, anotherAttempt: false }, now), null);
});

test("still taking: unlimited attempts keep a student who can still take it", () => {
  const row = { removed: false, status: "submitted" as const, pastClose: false, attemptsUsed: 4 };
  assert.equal(stillTakingCount([{ ...row, attemptsAllowed: null }]), 1);
  assert.equal(stillTakingCount([{ ...row, attemptsAllowed: 4 }]), 0);
  assert.equal(stillTakingCount([{ ...row, attemptsAllowed: null, pastClose: true }]), 0);
});
