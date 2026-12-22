// Random draws pull whole passage groups (lib/passage-draw.ts; the database
// draws the same way: supabase/tests/passage-draw.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { canDraw, drawExactly, drawGroups, nearestDrawable, poolSize } from "../passage-draw";
import { publishProblem, randomBlockProblem, PASSAGE_GROUPS_PROBLEM, type BuilderItem } from "../test-rules";
import { assignBlocker } from "../assessment-page";

// A seeded random, so each run checks many different orders the same way.
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

type Q = { id: string; passageId: string | null };
const q = (id: string, passageId: string | null = null): Q => ({ id, passageId });

test("groups: one per passage, where its first question is, in the pool's order; singles on their own", () => {
  const pool = [q("a", "P"), q("s1"), q("b", "P"), q("c", "R"), q("s2"), q("d", "P")];
  assert.deepEqual(
    drawGroups(pool, (x) => x.passageId).map((g) => g.map((x) => x.id)),
    [["a", "b", "d"], ["s1"], ["c"], ["s2"]],
  );
  assert.deepEqual(drawGroups([], (x: Q) => x.passageId), []);
});

test("can N be made exactly from whole groups", () => {
  assert.equal(canDraw([3, 3], 4), false);
  assert.equal(canDraw([3, 3], 3), true);
  assert.equal(canDraw([3, 3], 6), true, "N exactly filled by groups");
  assert.equal(canDraw([3, 3], 2), false, "every group bigger than N");
  assert.equal(canDraw([3, 2, 2], 4), true, "two 2s, leaving the 3");
  assert.equal(canDraw([5, 1], 4), false);
  assert.equal(canDraw([], 1), false);
  assert.equal(canDraw(4, 4), true, "a number: that many singles");
  assert.equal(canDraw(3, 4), false);
  assert.equal(poolSize([3, 1, 2]), 6);
  assert.equal(poolSize(5), 5);
});

test("nearest counts that can be drawn", () => {
  assert.deepEqual(nearestDrawable([3, 3], 4, 6), { below: 3, above: 6 });
  assert.deepEqual(nearestDrawable([3, 3], 2, 6), { below: null, above: 3 });
  assert.deepEqual(nearestDrawable([4], 5, 4), { below: 4, above: null });
});

test("the draw: exactly N, whole groups in their own order, every time; nothing when it can't be made", () => {
  const groups = [["a1", "a2", "a3"], ["b1", "b2"], ["s1"], ["s2"], ["s3"]];
  const seen = new Set<string>();
  for (let seed = 1; seed <= 300; seed += 1) {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const drawn = drawExactly(groups, n, seeded(seed * 10 + n));
      assert.ok(drawn, `${n} can be made`);
      assert.equal(drawn.length, n);
      assert.equal(new Set(drawn).size, n);
      for (const g of groups) {
        const at = drawn.indexOf(g[0]);
        const any = g.some((x) => drawn.includes(x));
        if (any) assert.deepEqual(drawn.slice(at, at + g.length), g, "whole, together, in order");
      }
      if (n === 4) seen.add([...drawn].sort().join());
    }
  }
  assert.ok(seen.size > 3, "still random");
  // Only passages: 4 from 3 and 3 can't be made; 3 gives one of them whole.
  assert.equal(drawExactly([["a", "b", "c"], ["d", "e", "f"]], 4), null);
  assert.equal(drawExactly([["a", "b", "c"]], 2), null, "a group bigger than N never splits");
  const three = drawExactly([["a", "b", "c"], ["d", "e", "f"]], 3);
  assert.ok(three?.join() === "a,b,c" || three?.join() === "d,e,f");
  // When a greedy pick would fail, the draw still finds N: 3, 2, 2 → 4 is the two 2s.
  for (let seed = 1; seed <= 50; seed += 1) {
    assert.deepEqual([...drawExactly([["x", "x2", "x3"], ["y", "y2"], ["z", "z2"]], 4, seeded(seed))!].sort(), ["y", "y2", "z", "z2"]);
  }
});

test("the builder's messages: plain words, with what to do", () => {
  assert.equal(randomBlockProblem(3, [3, 3]), null);
  assert.equal(
    randomBlockProblem(4, [3, 3]),
    "A passage's questions are drawn together, so 4 can't be made exactly from this skill. Draw 3 or 6 instead, or add questions that don't use a passage.",
  );
  assert.equal(
    randomBlockProblem(2, [3]),
    "A passage's questions are drawn together, so 2 can't be made exactly from this skill. Draw 3 instead, or add questions that don't use a passage.",
  );
  assert.equal(randomBlockProblem(7, [3, 3]), "This skill has only 6 questions to draw from.");
  assert.equal(randomBlockProblem(4, [3, 1]), null);
  const r = (count: number): BuilderItem => ({ kind: "random", objectiveId: "s", count, points: 1 });
  assert.equal(publishProblem([r(4)], new Map([["s", [3, 3]]]), new Set()), PASSAGE_GROUPS_PROBLEM);
  assert.equal(publishProblem([r(6)], new Map([["s", [3, 3]]]), new Set()), null);
  assert.match(publishProblem([r(7)], new Map([["s", [3, 3]]]), new Set())!, /more questions than its skill has/);
  assert.equal(assignBlocker([{ kind: "random", objectiveId: "s", count: 4 }], new Map([["s", [3, 3]]]), new Set()), PASSAGE_GROUPS_PROBLEM);
  assert.equal(assignBlocker([{ kind: "random", objectiveId: "s", count: 3 }], new Map([["s", [3, 3]]]), new Set()), null);
  assert.doesNotMatch(PASSAGE_GROUPS_PROBLEM, /master/i);
});
