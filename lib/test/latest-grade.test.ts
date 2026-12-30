import assert from "node:assert/strict";
import { test } from "node:test";
import { latestGrade, rememberSaved } from "../latest-grade";

const g = (points: number | null) => ({ points, comment: "", rows: [], rowComments: [], own: null });

test("a page read before the last save doesn't bring its older points back", () => {
  assert.deepEqual(latestGrade("a", g(3), 100), g(3));
  rememberSaved("a", g(2), 200);
  assert.deepEqual(latestGrade("a", g(3), 199), g(2));
  // Another answer is its own.
  assert.deepEqual(latestGrade("b", g(3), 199), g(3));
});

test("a page read after it is newer: another teacher may have changed the points since", () => {
  rememberSaved("c", g(2), 200);
  assert.deepEqual(latestGrade("c", g(1), 200), g(1));
  assert.deepEqual(latestGrade("c", g(1), 300), g(1));
});
