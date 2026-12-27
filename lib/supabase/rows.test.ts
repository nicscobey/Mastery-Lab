import assert from "node:assert/strict";
import { test } from "node:test";
import { allRows, atMost, IDS_PER_REQUEST, PAGE_ROWS, rowsByPeriod, rowsFor } from "@/lib/supabase/rows";

/** A pretend table behind the database's own rule: at most 1,000 rows per request. */
function table(rows: string[]) {
  const asked: [number, number][] = [];
  const query = (only?: string[]) => ({
    range: async (from: number, to: number) => {
      asked.push([from, to]);
      const found = only ? rows.filter((r) => only.includes(r.split(":")[0])) : rows;
      return { data: found.slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null };
    },
  });
  return { asked, query };
}
const numbered = (n: number) => Array.from({ length: n }, (_, i) => `r${i}`);

test("a short list takes one request", async () => {
  for (const n of [0, 1, 999]) {
    const t = table(numbered(n));
    const got = await allRows(() => t.query());
    assert.equal(got.data?.length, n);
    assert.equal(t.asked.length, 1);
  }
});

test("a long list comes back whole and in order, also when it ends on a full page", async () => {
  for (const n of [1000, 1001, 2000, 5000, 5001, 12345]) {
    const got = await allRows(() => table(numbered(n)).query());
    assert.deepEqual(got.data, numbered(n));
  }
});

test("a failed page fails the list: never part of it", async () => {
  let calls = 0;
  const got = await allRows<string>(() => ({
    range: async () => (++calls === 1 ? { data: numbered(1000), error: null } : { data: null, error: { message: "no" } }),
  }));
  assert.equal(got.data, null);
  assert.deepEqual(got.error, { message: "no" });
});

test("a long list of ids is split, each id once, and nothing is missed", async () => {
  const ids = numbered(450);
  const rows = ids.flatMap((id) => [`${id}:a`, `${id}:b`, `${id}:c`]);
  const sizes: number[] = [];
  const got = await rowsFor([...ids, ...ids], (some) => {
    sizes.push(some.length);
    return table(rows).query(some);
  });
  assert.deepEqual([...(got.data ?? [])].sort(), [...rows].sort());
  assert.ok(sizes.every((n) => n <= IDS_PER_REQUEST));
  assert.equal(sizes.reduce((a, b) => a + b), 450);
});

test("one request's ids can have more than 1,000 rows", async () => {
  const rows = numbered(90).flatMap((id) => Array.from({ length: 30 }, (_, i) => `${id}:${i}`));
  const got = await rowsFor(numbered(90), (some) => table(rows).query(some));
  assert.equal(got.data?.length, 2700);
});

test("no ids asks for nothing", async () => {
  const got = await rowsFor([], () => assert.fail("asked"));
  assert.deepEqual(got, { data: [], error: null });
});

test("an error in any group of ids fails the list", async () => {
  let calls = 0;
  const got = await rowsFor<string>(numbered(300), () => ({
    range: async () => (++calls === 2 ? { data: null, error: "no" } : { data: ["x"], error: null }),
  }));
  assert.equal(got.data, null);
});

test("a class's grades come back whole and in the same order, asked for by period only when there are many items", async () => {
  // 3 periods, items spread over them, 400 students each.
  const all = ["b1:p1", "b2:p2", "b3:p3", "b4:p1", "b5:p2"].flatMap((x) =>
    Array.from({ length: 400 }, (_, n) => ({ item: x.split(":")[0], period: x.split(":")[1], student: String(n).padStart(3, "0") })),
  );
  for (const [items, lists] of [[5, 1], [200, 3]] as const) {
    const asked = new Set<string>();
    const got = await rowsByPeriod(["p1", "p2", "p3"], items, "item", (ids) => ({
      range: async (from: number, to: number) => {
        asked.add(ids.join());
        return { data: all.filter((r) => ids.includes(r.period)).slice(from, Math.min(to + 1, from + PAGE_ROWS)), error: null };
      },
    }));
    assert.deepEqual(got.data, all);
    assert.equal(asked.size, lists);
  }
});

test("one period that can't be read is an error, never part of a class", async () => {
  const got = await rowsByPeriod(["p1", "p2"], 200, "item", (ids) => ({
    range: async () => (ids[0] === "p2" ? { data: null, error: "no" } : { data: [{ item: "a" }], error: null }),
  }));
  assert.deepEqual(got, { data: null, error: "no" });
});

test("jobs run a few at a time, and one that fails lets the next one in", async () => {
  const gently = atMost(2);
  let now = 0;
  let most = 0;
  const job = (i: number) => async () => {
    now += 1;
    most = Math.max(most, now);
    await new Promise((r) => setTimeout(r, 2));
    now -= 1;
    if (i === 1) throw new Error("one");
    return i;
  };
  const got = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((i) => gently(job(i))));
  assert.deepEqual(got.map((g) => (g.status === "fulfilled" ? g.value : "failed")), [0, "failed", 2, 3, 4, 5]);
  assert.equal(most, 2);
  assert.equal(await gently(job(7)), 7);
});
