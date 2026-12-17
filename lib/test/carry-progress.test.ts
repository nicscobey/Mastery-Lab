import assert from "node:assert/strict";
import test from "node:test";
import { carryCounts, carryLines } from "@/lib/carry-progress";

const a = (id: string, reviewId: string, periodId: string, archived = false) => ({ id, reviewId, periodId, archived });

test("counts: only practices with answers; the same practice in the new period continues; an archived one there doesn't", () => {
  const assigned = [
    a("a3", "moles", "p3"), a("b3", "gases", "p3"), a("c3", "bonds", "p3"), a("d3", "unstarted", "p3"),
    a("a5", "moles", "p5"), a("b5", "gases", "p5", true), a("d5", "unstarted", "p5"),
    a("a2", "moles", "p2"), a("c2", "bonds", "p2"),
  ];
  const counts = carryCounts("p3", ["p2", "p3", "p5"], assigned, new Set(["a3", "b3", "c3", "a2"]));
  assert.deepEqual(counts, {
    p2: { continues: 2, stays: 1, startedInBoth: 1 },
    p5: { continues: 1, stays: 2, startedInBoth: 0 },
  });
});

test("words: one and many, nothing yet, and started in both", () => {
  assert.deepEqual(carryLines("Period 3", "Period 5", { continues: 3, stays: 1, startedInBoth: 0 }), [
    "3 practices continue in Period 5, with the work done in Period 3 and its real dates.",
    "1 practice isn't assigned in Period 5, so it stays with Period 3.",
    "Labs and assessments stay with Period 3.",
  ]);
  assert.deepEqual(carryLines("Period 3", "Period 5", { continues: 1, stays: 2, startedInBoth: 1 }), [
    "1 practice continues in Period 5, with the work done in Period 3 and its real dates.",
    "2 practices aren't assigned in Period 5, so they stay with Period 3.",
    "They already started 1 of these in Period 5. The newest answers from either period count, so a level there can go up or down.",
    "Labs and assessments stay with Period 3.",
  ]);
  assert.deepEqual(carryLines("Period 3", "Period 5", { continues: 0, stays: 0, startedInBoth: 0 }), [
    "They haven't practiced in Period 3 yet, so there's no progress to bring to Period 5.",
    "Labs and assessments stay with Period 3.",
  ]);
});
