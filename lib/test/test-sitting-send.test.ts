import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_ANSWER, sendAnswer, worthRetrying, type SittingSave } from "../test-sitting-send";

const save: SittingSave = { do: "choice", attemptId: "a", questionId: "q", choice: "c", flagged: false, at: "2026-12-27T00:00:00Z" };
const reply = (fetcher: typeof fetch) => sendAnswer(save, { fetcher, giveUpMs: 20 });

test("a saved answer comes back as the server said it", async () => {
  const value = { saved: true, status: "in_progress" };
  assert.deepEqual(await reply(async () => Response.json({ ok: true, value })), { ok: true, value });
});
test("lost, failed, signed out or never answered: it didn't get through, and it never throws", async () => {
  const lost = { ok: false, error: NO_ANSWER };
  assert.deepEqual(await reply(async () => { throw new TypeError("Failed to fetch"); }), lost);
  assert.deepEqual(await reply(async () => new Response("busy", { status: 504 })), lost);
  assert.deepEqual(await reply(async () => new Response("<html>sign in</html>")), lost);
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
