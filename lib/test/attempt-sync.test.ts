import assert from "node:assert/strict";
import { test } from "node:test";
import { createAttemptSync, type SyncStatus } from "../../app/ui/labs/shell/attempt-sync";

// The labs' and lessons' save loop (app/ui/labs/shell/attempt-sync.ts) when a save doesn't go through.

type Answer = { type?: string; status: number; body?: unknown } | Error;
const saved: Answer = { status: 200, body: { revision: 2, last_event_seq: 1 } };

function start(answers: Answer[]) {
  const seen: SyncStatus[] = [];
  const asked: RequestInit[] = [];
  const sync = createAttemptSync({
    attemptId: "a",
    revision: 1,
    lastSeq: 0,
    tabId: "t",
    read: () => ({ events: [{ seq: 1 }], trials: [], answers: {}, resume: {} }),
    onStatus: (s) => seen.push(s),
    fetch: (async (_url: string, init: RequestInit) => {
      asked.push(init);
      const a = answers.shift();
      if (!a || a instanceof Error) throw a ?? new Error("no answer left");
      return { type: a.type ?? "basic", status: a.status, ok: a.status === 200, json: async () => a.body ?? null };
    }) as unknown as typeof fetch,
  });
  return { sync, seen, asked };
}

test("signed out: the Sign in page isn't followed, it says so, and the work saves once they're back", async () => {
  // What a browser hands back for a redirect it was told not to follow.
  const { sync, seen, asked } = start([{ type: "opaqueredirect", status: 0 }, { type: "opaqueredirect", status: 0 }, saved]);
  await sync.saveNow();
  assert.equal(sync.status, "signed-out");
  assert.equal(asked[0].redirect, "manual");
  await sync.saveOnLeave();
  assert.deepEqual(seen, ["saving", "signed-out"], "trying again says nothing new");
  await sync.saveNow();
  assert.deepEqual(seen, ["saving", "signed-out", "saved"]);
  assert.deepEqual((JSON.parse(String(asked[2].body)) as { events: unknown }).events, [{ seq: 1 }], "nothing dropped");
  sync.stop();
});

test("a sign-in an admin ended (401) is signed out too", async () => {
  const { sync } = start([{ status: 401, body: { error: "signed-out" } }]);
  await sync.saveNow();
  assert.equal(sync.status, "signed-out");
  sync.stop();
});

test("no connection: not saved until a save goes through, never “Saving…” in between", async () => {
  const { sync, seen } = start([new Error("offline"), new Error("offline"), saved]);
  await sync.saveNow();
  await sync.saveOnLeave();
  assert.equal(sync.status, "retrying");
  await sync.saveOnLeave();
  assert.deepEqual(seen, ["saving", "retrying", "saved"]);
  sync.stop();
});
