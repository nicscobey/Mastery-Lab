import assert from "node:assert/strict";
import { test } from "node:test";
import { allRows, IDS_PER_REQUEST, PAGE_ROWS, rowsFor } from "@/lib/supabase/rows";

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
