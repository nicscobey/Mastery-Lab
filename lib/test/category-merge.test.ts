import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCategories, ownCategories, sameCategories, type CategoryRow, type KnownCategories, type KnownCategory, type SentCategories } from "../category-merge";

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

// A save whose answer got lost: this window's own, not another's.
const sent = (rows: { key: number; id: string | null; name: string; weight?: number }[], weighted = true): SentCategories => ({ weighted, rows: rows.map((r) => ({ weight: 0, ...r })) });
const was: KnownCategories = { weighted: true, list: [a] };
test("a new category this window saved without an answer gets its id, so typing on renames it", () => {
  const now = { weighted: true, list: [a, n] };
  const own = ownCategories(was, [sent([{ key: 1, id: "a", name: "Quizzes", weight: 40 }, { key: 5, id: null, name: "Projects" }])], now);
  assert.equal(own.ids.get(5), "n");
  assert.equal(sameCategories(own.known, now), true);
  const rows: CategoryRow[] = [row(a), { key: 5, id: "n", name: "Projects and more", weight: "0", used: 0, items: 0 }];
  assert.deepEqual(mergeCategories(own.known.list, rows, now.list, {}).map((r) => r.name), ["Quizzes", "Projects and more"]);
});
test("one added in another window meanwhile is still news", () => {
  const now = { weighted: true, list: [a, b, n] };
  const own = ownCategories(was, [sent([{ key: 1, id: "a", name: "Quizzes", weight: 40 }, { key: 5, id: null, name: "Projects" }])], now);
  assert.deepEqual(own.known.list.map((c) => c.id), ["a", "n"]);
  assert.deepEqual([...own.ids], [[5, "n"]]);
});
test("a rename, a removal and the switch saved without an answer aren't news either", () => {
  const now = { weighted: false, list: [{ ...a, name: "Tests" }] };
  const own = ownCategories({ weighted: true, list: [a, b] }, [sent([{ key: 1, id: "a", name: "Tests", weight: 40 }], false)], now);
  assert.equal(sameCategories(own.known, now), true);
});
test("nothing sent without an answer: everything is news", () => {
  const own = ownCategories(was, [], { weighted: false, list: [a, b] });
  assert.deepEqual([own.known, own.ids.size], [was, 0]);
});
