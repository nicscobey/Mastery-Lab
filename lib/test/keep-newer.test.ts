import assert from "node:assert/strict";
import { test } from "node:test";
import { daysLater } from "../day-later";
import { keepNewer, keepNewerIds, keepNewerItems } from "../keep-newer";
import type { BuilderItem } from "../test-rules";

const q = (id: string, points = 1): BuilderItem => ({ kind: "question", questionId: id, points });
const ids = (list: BuilderItem[]) => list.map((i) => (i.kind === "question" ? i.questionId : i.objectiveId)).join("");

test("setting only Grade locks keeps a due date moved somewhere else", () => {
  const was = { dueAt: "2026-12-29T07:59:00+00:00", rule: null, locksAt: null as string | null };
  const now = { ...was, dueAt: "2027-01-02T07:59:00+00:00" };
  assert.deepEqual(keepNewer(was, { ...was, dueAt: "2026-12-29T07:59:00.000Z", locksAt: "2027-01-09T07:59:00Z" }, now, [["dueAt", "rule"]]), { ...now, locksAt: "2027-01-09T07:59:00Z" });
});
test("the same date changed in both: nothing is saved; to the same time: fine", () => {
  const was = { dueAt: "2026-12-29T07:59:00Z" };
  assert.equal(keepNewer(was, { dueAt: "2026-12-30T07:59:00Z" }, { dueAt: "2027-01-02T07:59:00Z" }), null);
  assert.deepEqual(keepNewer(was, { dueAt: "2026-12-30T07:59:00Z" }, { dueAt: "2026-12-30T07:59:00+00:00" }), { dueAt: "2026-12-30T07:59:00Z" });
});
test("a question written in another tab stays when this one moves, removes or re-points", () => {
  assert.equal(ids(keepNewerItems([q("a"), q("b")], [q("b"), q("a")], [q("a"), q("b"), q("n")])), "ban");
  assert.equal(ids(keepNewerItems([q("a"), q("b")], [q("a")], [q("a"), q("b"), q("n")])), "an");
  assert.equal(ids(keepNewerItems([q("a"), q("b")], [q("b"), q("a")], [q("a")])), "a");
  assert.deepEqual(keepNewerItems([q("a"), q("b")], [q("a", 3), q("b")], [q("a"), q("b", 5)]), [q("a", 3), q("b", 5)]);
});
test("two tabs' lists: both added, one taken off in each, and the order of whoever moved something", () => {
  const list = (was: string, mine: string, now: string) => keepNewerIds([...was], [...mine], [...now]).join("");
  assert.equal(list("ab", "abx", "abn"), "abnx");
  assert.equal(list("ab", "axb", "abn"), "axbn");
  assert.equal(list("abc", "bcx", "ab"), "bx");
  assert.equal(list("abc", "abcx", "cba"), "cbax"); // moved there
  assert.equal(list("abc", "cab", "abcn"), "cabn"); // moved here
  assert.equal(list("ab", "abx", "abx"), "abx"); // both added the same one, or the answer was lost
  assert.equal(list("ab", "ba", "ba"), "ba");
  assert.equal(list("ab", "abxy", "b"), "bxy");
  assert.equal(list("", "x", "n"), "nx");
  assert.equal(list("ab", "", "ab"), "");
});
test("a day later is the same time on the clock when the clocks change", () => {
  const la = "America/Los_Angeles";
  assert.equal(daysLater("2027-03-14T07:59:00Z", 1, la), "2027-03-15T06:59:00.000Z"); // 11:59 PM both days
  assert.equal(daysLater("2027-11-07T06:59:00Z", 1, la), "2027-11-08T07:59:00.000Z");
  assert.equal(daysLater("2027-05-01T07:00:00Z", 2, la), "2027-05-03T07:00:00.000Z");
  assert.equal(daysLater("2027-03-14T07:59:00Z", 1, "America/Phoenix"), "2027-03-15T07:59:00.000Z");
});
