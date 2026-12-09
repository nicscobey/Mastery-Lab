// The test builder's rules (lib/test-rules.ts).
import test from "node:test";
import assert from "node:assert/strict";
import {
  groupBySkill,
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

test("grouped by skill in first-seen order, keeping each item's place in the list", () => {
  const skillOf = (id: string) => ({ a: "s1", b: "s2", c: "s1" })[id]!;
  const groups = groupBySkill([q("a"), q("b"), r("s2", 2), q("c")], skillOf);
  assert.deepEqual(
    groups.map((g) => [g.skillId, g.entries.map((e) => e.index)]),
    [
      ["s1", [0, 3]],
      ["s2", [1, 2]],
    ],
  );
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
