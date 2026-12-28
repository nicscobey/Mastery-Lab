import assert from "node:assert/strict";
import { test } from "node:test";
import { askedOnce, keepSessionFetch, serverFetch, whileBusy } from "@/lib/supabase/busy";

const AUTH = "https://x.supabase.co/auth/v1";
const answer = (status: number) => (async () => new Response('{"code":"x"}', { status })) as typeof fetch;
const quick = { wait: async () => {}, random: () => 0 };

/** A clock that only moves when something waits. */
function clock() {
  let t = 0;
  return { now: () => t, wait: async (ms: number) => void (t += ms), random: () => 0.5 };
}

test("a busy sign-in is tried again until it gets in", async () => {
  let tries = 0;
  const got = await whileBusy(async () => (++tries < 4 ? "busy" : "in"), (r) => r === "busy", clock());
  assert.deepEqual([got, tries], ["in", 4]);
});

test("a wrong password isn't tried again", async () => {
  let tries = 0;
  const got = await whileBusy(async () => (tries++, "wrong"), (r) => r === "busy", clock());
  assert.deepEqual([got, tries], ["wrong", 1]);
});

test("it gives up in time and says it's busy", async () => {
  const c = clock();
  const got = await whileBusy(async () => "busy", (r) => r === "busy", { ...c, forMs: 25_000 });
  assert.equal(got, "busy");
  assert.ok(c.now() <= 25_000);
});

test("a renewal refused for being busy becomes 503, so the session is kept", async () => {
  const r = await keepSessionFetch(`${AUTH}/token?grant_type=refresh_token`, {}, { ...quick, send: answer(429) });
  assert.equal(r.status, 503);
});

test("everything else passes through: an ended session, a password sign-in, other requests", async () => {
  for (const [url, status] of [
    [`${AUTH}/token?grant_type=refresh_token`, 400],
    [`${AUTH}/token?grant_type=refresh_token`, 200],
    [`${AUTH}/token?grant_type=password`, 429],
    [`${AUTH}/signup`, 429],
    ["https://x.supabase.co/rest/v1/rpc/x", 429],
  ] as const) {
    const r = await keepSessionFetch(new URL(url), {}, { ...quick, send: answer(status) });
    assert.equal(r.status, status, url);
  }
});

const REST = "https://x.supabase.co/rest/v1";
/** A database that never answers: it only stops when it's told to. */
const stalled = ((_: unknown, init?: RequestInit) =>
  new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;

test("a read the database never answers is given up, as an abort (which isn't tried again)", async () => {
  await assert.rejects(serverFetch(`${REST}/courses`, {}, { send: stalled, readMs: 20, callMs: 60_000 }), { name: "AbortError" });
});

test("a call gets longer than a read", async () => {
  let ended = false;
  const call = serverFetch(`${REST}/rpc/save`, { method: "POST" }, { send: stalled, readMs: 5, callMs: 80 }).finally(() => (ended = true));
  call.catch(() => {});
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ended, false);
  await assert.rejects(call, { name: "AbortError" });
});

test("rows that stop coming halfway are given up too", async () => {
  const half = (async (_: unknown, init?: RequestInit) =>
    new Response(new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode("[")); init?.signal?.addEventListener("abort", () => c.error(init.signal!.reason)); } }))) as typeof fetch;
  await assert.rejects(serverFetch(`${REST}/courses`, {}, { send: half, readMs: 20 }), { name: "AbortError" });
});

test("an answer in time comes through whole, also an empty one", async () => {
  const send = (async () => new Response('[{"id":1}]', { status: 206, headers: { "content-range": "0-0/5" } })) as typeof fetch;
  const r = await serverFetch(`${REST}/courses`, {}, { send });
  assert.deepEqual([r.status, r.headers.get("content-range"), await r.json()], [206, "0-0/5", [{ id: 1 }]]);
  const none = await serverFetch(`${REST}/courses`, { method: "PATCH" }, { send: (async () => new Response(null, { status: 204 })) as typeof fetch });
  assert.equal(none.status, 204);
});

test("files and signing in have no limit", async () => {
  for (const url of ["https://x.supabase.co/storage/v1/object/a", `${AUTH}/user`]) {
    let signal: unknown = "not asked";
    await serverFetch(url, {}, { send: (async (_: unknown, init?: RequestInit) => ((signal = init?.signal), new Response("{}"))) as typeof fetch, readMs: 1 });
    assert.equal(signal, undefined, url);
  }
});

test("one page asks the same thing once; another person's, a change, or one that failed is asked again", async () => {
  const sent: string[] = [];
  let status = 200;
  const send = (async (input: unknown, init?: RequestInit) => (sent.push(`${init?.method ?? "GET"} ${input}`), new Response("[1]", { status }))) as typeof fetch;
  const page = new Map<string, Promise<Response>>();
  const as = (who: string, more: RequestInit = {}) => ({ headers: { authorization: who }, ...more });
  const [a, b] = await Promise.all([askedOnce(page, `${REST}/a`, as("ann"), send), askedOnce(page, `${REST}/a`, as("ann"), send)]);
  assert.deepEqual([await a.json(), await b.json(), sent.length], [[1], [1], 1]);
  await askedOnce(page, `${REST}/a`, as("bo"), send);
  await askedOnce(page, `${REST}/b`, as("ann"), send);
  assert.equal(sent.length, 3);
  await askedOnce(page, `${REST}/rpc/x`, as("ann", { method: "POST" }), send);
  await askedOnce(page, `${REST}/rpc/x`, as("ann", { method: "POST" }), send);
  assert.equal(sent.length, 5);
  status = 503;
  await askedOnce(page, `${REST}/c`, as("ann"), send);
  status = 200;
  assert.equal((await askedOnce(page, `${REST}/c`, as("ann"), send)).status, 200);
  await askedOnce(new Map(), `${REST}/a`, as("ann"), send);
  assert.equal(sent.length, 8);
});
