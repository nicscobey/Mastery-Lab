import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCategories, sameCategories, type CategoryRow, type KnownCategory } from "../category-merge";

const cat = (id: string, name: string, weight = 0): KnownCategory => ({ id, name, weight, used: weight, items: 0 });
const row = (c: KnownCategory, change: Partial<CategoryRow> = {}): CategoryRow => ({ key: c.id.charCodeAt(0), id: c.id, name: c.name, weight: String(c.weight), used: c.used, items: c.items, ...change });
const [a, b, n] = [cat("a", "Quizzes", 40), cat("b", "Labs", 60), cat("n", "Projects")];

test("a rename here keeps a category added somewhere else", () => {
  assert.deepEqual(
    mergeCategories([a, b], [row(a, { name: "Tests" }), row(b)], [a, b, n], { n: 9 }).map((r) => [r.key, r.name]),
    [[97, "Tests"], [98, "Labs"], [9, "Projects"]],
  );
});
test("one removed here stays removed; one removed there goes; a new one here stays", () => {
  const mine: CategoryRow = { key: 5, id: null, name: "Homework", weight: "0", used: 0, items: 0 };
  assert.deepEqual(mergeCategories([a, b], [row(b), mine], [a], {}).map((r) => r.name), ["Homework"]);
});
test("a name and a weight changed there show, unless they were typed over here", () => {
  const [r] = mergeCategories([a], [row(a, { weight: "50" })], [{ ...a, name: "Tests", weight: 30 }], {});
  assert.deepEqual([r.name, r.weight], ["Tests", "50"]);
});
test("only names, weights, order and the switch make it another list", () => {
  assert.equal(sameCategories({ weighted: true, list: [a] }, { weighted: true, list: [{ ...a, items: 3 }] }), true);
  assert.equal(sameCategories({ weighted: true, list: [a, b] }, { weighted: true, list: [b, a] }), false);
});
