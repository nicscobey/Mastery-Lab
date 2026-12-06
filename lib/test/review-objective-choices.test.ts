// The review objective picker's "Add" list (app/ui/objective-picker.tsx).
import test from "node:test";
import assert from "node:assert/strict";
import { addableObjectives, mergeObjectives, type PickerObjective } from "../review-objective-choices";

const obj = (id: string, over: Partial<PickerObjective> = {}): PickerObjective => ({
  id,
  code: null,
  title: id,
  archived: false,
  activeQuestions: 12,
  ready: true,
  ...over,
});
const ids = (list: PickerObjective[]) => list.map((o) => o.id);

test("an objective removed in this session is offered back before saving", () => {
  // Loaded with a and b in the review, c available; the teacher removes b.
  const selected = [obj("a"), obj("b")];
  const available = [obj("c")];
  const all = mergeObjectives([...selected, ...available], selected, available);
  assert.deepEqual(ids(addableObjectives(all, ["a"])), ["b", "c"]);
});

test("after saving, the removed objective stays addable whatever the new props hold", () => {
  const start = [obj("a"), obj("b"), obj("c")];
  // Fresh props from the server: b is now available.
  const refreshed = mergeObjectives(start, [obj("a")], [obj("b"), obj("c")]);
  assert.deepEqual(ids(addableObjectives(refreshed, ["a"])), ["b", "c"]);
  // Props not refreshed yet: b is only known from the session start.
  const stale = mergeObjectives(start, [obj("a"), obj("b")], [obj("c")]);
  assert.deepEqual(ids(addableObjectives(stale, ["a"])), ["b", "c"]);
});

test("archived and selected objectives are never offered; the latest props win", () => {
  const start = [obj("a"), obj("old", { archived: true }), obj("b", { activeQuestions: 3, ready: false })];
  const all = mergeObjectives(start, [obj("a"), obj("old", { archived: true })], [obj("b")]);
  const addable = addableObjectives(all, ["a", "old"]);
  assert.deepEqual(ids(addable), ["b"]);
  assert.equal(addable[0].ready, true);
  assert.deepEqual(ids(addableObjectives(all, ["a"])), ["b"]);
  // Each objective once, even when it appears in several lists.
  assert.equal(all.size, 3);
});
