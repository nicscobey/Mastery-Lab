import assert from "node:assert/strict";
import { test } from "node:test";
import { SIGNED_OUT } from "../db-errors";
import { NO_ANSWER, sendAnswer, sendPatiently, worthRetrying, type SittingSave } from "../test-sitting-send";

const save: SittingSave = { do: "choice", attemptId: "a", questionId: "q", choice: "c", flagged: false, at: "2026-12-27T00:00:00Z" };
const reply = (fetcher: typeof fetch) => sendAnswer(save, { fetcher, giveUpMs: 20 });

test("a saved answer comes back as the server said it", async () => {
  const value = { saved: true, status: "in_progress" };
  assert.deepEqual(await reply(async () => Response.json({ ok: true, value })), { ok: true, value });
});
test("signed out: said as that, whatever way the server puts it, and worth another try", async () => {
  const out = { ok: false, error: SIGNED_OUT };
  assert.deepEqual(await reply(async () => Object.defineProperty(new Response(null), "type", { value: "opaqueredirect" })), out);
  assert.deepEqual(await reply(async () => new Response("", { status: 401 })), out);
  assert.equal(worthRetrying(SIGNED_OUT), true);
});
test("lost, failed or never answered: it didn't get through, and it never throws", async () => {
  const lost = { ok: false, error: NO_ANSWER };
  assert.deepEqual(await reply(async () => { throw new TypeError("Failed to fetch"); }), lost);
  assert.deepEqual(await reply(async () => new Response("busy", { status: 504 })), lost);
  assert.deepEqual(await reply(async () => new Response("<html>one moment</html>")), lost);
  // Node doesn't wait for a timeout signal by itself.
  const awake = setInterval(() => {}, 10);
  assert.deepEqual(await reply((_, init) => new Promise((_ok, no) => init!.signal!.addEventListener("abort", () => no(init!.signal!.reason)))), lost);
  clearInterval(awake);
});
test("busy is worth trying again; refused isn't", () => {
  assert.equal(worthRetrying(NO_ANSWER), true);
  assert.equal(worthRetrying("STEMwise is busy right now. Wait a moment, then try again."), true);
  assert.equal(worthRetrying("That number can't be read."), false);
});

test("slow replies: more are asked for, a late one still counts, and it only fails when none is left", async () => {
  const after = <T>(ms: number, r: T) => new Promise<T>((resolve) => setTimeout(() => resolve(r), ms));
  const yes = (value: number) => ({ ok: true as const, value }), lost = { ok: false as const, error: NO_ANSWER };
  let asked = 0;
  // The first answers after the second was sent.
  assert.deepEqual(await sendPatiently(() => after(60, yes(++asked)), [30, 200]), yes(1));
  assert.equal(asked, 2);
  // The first is lost, the second gets through.
  asked = 0;
  assert.deepEqual(await sendPatiently(() => (++asked === 1 ? after(50, lost) : after(60, yes(asked))), [30, 200]), yes(2));
  // Lost at once, with nothing else on its way: said right away.
  asked = 0;
  assert.deepEqual(await sendPatiently<number>(() => after(5, (asked++, lost)), [500]), lost);
  assert.equal(asked, 1);
  assert.deepEqual(await sendPatiently<number>(() => after(5, { ok: false as const, error: SIGNED_OUT }), [2, 500]), { ok: false, error: SIGNED_OUT });
});
