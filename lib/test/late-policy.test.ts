// The class late and missing policy's rules (lib/late-policy.ts), the same as
// the database's (supabase/tests/late-policy.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLabel,
  DEFAULT_LATE_POLICY,
  deductionLabel,
  lateChoiceOf,
  latePoints,
  lateScore,
  parsePercent,
  policyExamples,
  policyIsOn,
  practiceGrade,
  toLatePolicyState,
  withLateChoice,
  type LatePolicy,
} from "../late-policy";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const P: LatePolicy = { missing_on: true, missing_percent: 50, late_on: true, late_percent: 10, late_interval: "day", lowest_percent: 0 };

test("latePoints: per day or hour, a part counts whole, up to 100; off or on time is 0", () => {
  assert.equal(latePoints(P, 2 * DAY), 20);
  assert.equal(latePoints(P, 47 * HOUR), 20);
  assert.equal(latePoints(P, 60_000), 10);
  assert.equal(latePoints({ ...P, late_interval: "hour", late_percent: 5 }, 150 * 60_000), 15);
  assert.equal(latePoints({ ...P, late_percent: 40 }, 5 * DAY), 100);
  assert.equal(latePoints({ ...P, late_on: false }, 5 * DAY), 0);
  assert.equal(latePoints(P, 0), 0);
});

test("lateScore: points off the total, never below the lowest grade; a lower score isn't raised", () => {
  assert.equal(lateScore(P, 90, 20), 70);
  assert.equal(lateScore({ ...P, lowest_percent: 50 }, 60, 20), 50);
  assert.equal(lateScore({ ...P, lowest_percent: 50 }, 40, 20), 40);
  assert.equal(lateScore(P, 90, 0), 90);
});

test("practiceGrade: only the rise after Due loses points (80 + 20 × 0.8 = 96)", () => {
  assert.equal(practiceGrade(P, 80, [[100, 2 * DAY]]), 96);
  // Each rise by its own lateness: +10 one day late, +10 three days late.
  assert.equal(practiceGrade(P, 80, [[90, DAY], [85, 2 * DAY], [100, 3 * DAY]]), 80 + 9 + 7);
  assert.equal(practiceGrade(P, 80, []), 80);
  // Nothing on time, everything 100% off: the lowest grade, but never above what was reached.
  const harsh = { ...P, late_percent: 100, lowest_percent: 60 };
  assert.equal(practiceGrade(harsh, 0, [[100, DAY]]), 60);
  assert.equal(practiceGrade(harsh, 0, [[40, DAY]]), 40);
});

test("parsePercent: 0 to 100 with up to two decimals; a trailing % is fine", () => {
  assert.equal(parsePercent("10"), 10);
  assert.equal(parsePercent(" 12.5% "), 12.5);
  assert.equal(parsePercent("0"), 0);
  assert.equal(parsePercent("0", { aboveMin: true }), null);
  assert.equal(parsePercent("101"), null);
  assert.equal(parsePercent("-1"), null);
  assert.equal(parsePercent("1.234"), null);
  assert.equal(parsePercent("ten"), null);
});

test("policyExamples, labels and the state from late_policy_of", () => {
  assert.deepEqual(policyExamples(DEFAULT_LATE_POLICY), []);
  assert.deepEqual(policyExamples(P), [
    "Nothing handed in by Due: 50% until they hand it in.",
    "An assessment at 90% handed in two days late: 70%.",
    "Practice at 80% by Due, 100% two days late: 96% (only the late part loses points).",
  ]);
  assert.equal(deductionLabel(20), "Late −20%");
  assert.equal(deductionLabel(0), null);
  assert.equal(deductionLabel(null), null);
  assert.equal(applyLabel(14), "Apply to 14 grades");
  assert.equal(applyLabel(1), "Apply to 1 grade");
  assert.equal(applyLabel(0), "Apply");
  assert.equal(policyIsOn(null), false);
  assert.equal(policyIsOn({ ...P, missing_on: false, late_on: false }), false);
  const state = toLatePolicyState({
    applied: null,
    applied_at: null,
    form: { ...P, missing_percent: "50.00" },
    pending: true,
    changes: 3,
    last_apply: null,
  });
  assert.deepEqual(state, { applied: null, appliedAt: null, form: P, pending: true, changes: 3, lastApply: null });
});

test("the three choices for late work: what each means for the policy, and back again", () => {
  const none = { ...P, missing_on: false, late_on: false };
  assert.equal(lateChoiceOf(none), "none");
  const full = withLateChoice(none, "full");
  assert.deepEqual([full.late_on, full.late_percent, lateChoiceOf(full)], [true, 0, "full"]);
  assert.equal(lateScore(full, 90, latePoints(full, 5 * DAY)), 90);
  assert.equal(practiceGrade(full, 80, [[100, 2 * DAY]]), 100);
  assert.deepEqual(policyExamples(full), ["An assessment at 90% handed in two days late: 90%, marked Late."]);
  assert.equal(withLateChoice(full, "off").late_percent, 10, "back to a real percent");
  assert.equal(withLateChoice({ ...P, late_percent: 25 }, "off").late_percent, 25);
  assert.deepEqual([withLateChoice(P, "none").late_on, withLateChoice(P, "none").missing_on], [false, false]);
  assert.equal(lateChoiceOf({ ...P, late_on: false }), "full", "a missing grade alone leaves late work at full credit");
});
