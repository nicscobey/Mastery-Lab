import assert from "node:assert/strict";
import { test } from "node:test";
import { keepSessionFetch, whileBusy } from "@/lib/supabase/busy";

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
