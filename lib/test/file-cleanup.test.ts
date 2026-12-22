// Cleaning up unused pictures and files: the run (only the two named buckets,
// in batches; a failure stops it plainly) and the teacher's log line.
import test from "node:test";
import assert from "node:assert/strict";
import { cleanupText, parseCleanupDays, runFileCleanup, sizeText, type CleanupClient } from "../file-cleanup";

function fakeClient(claimed: unknown, opts: { claimError?: boolean; finishError?: boolean; removeThrows?: string } = {}) {
  const calls: { rpc: string[]; removed: Record<string, string[][]> } = { rpc: [], removed: {} };
  const client: CleanupClient = {
    rpc: async (fn) => {
      calls.rpc.push(fn);
      if (fn === "claim_unused_files") return opts.claimError ? { data: null, error: { message: "denied" } } : { data: claimed, error: null };
      if (fn === "finish_file_cleanup") return opts.finishError ? { data: null, error: { message: "x" } } : { data: { removed: 3, kept: 1, bytes: 4200 }, error: null };
      return { data: null, error: { message: "unknown" } };
    },
    storage: {
      from: (bucket) => ({
        remove: async (names) => {
          if (opts.removeThrows === bucket) throw new Error("network");
          (calls.removed[bucket] ??= []).push(names);
          return { data: names.map((name) => ({ name })), error: null };
        },
      }),
    },
  };
  return { client, calls };
}

test("a run removes only from the two picture buckets, whatever the database lists", async () => {
  const { client, calls } = fakeClient([
    { bucket_id: "question-pictures", name: "t/a.webp" },
    { bucket_id: "content-files", name: "t/abc" },
    { bucket_id: "hand-in-photos", name: "t/photo.jpg" },
    { bucket_id: "course-imports", name: "t/x.zip" },
    { bucket_id: "question-pictures", name: 7 },
  ]);
  const r = await runFileCleanup(client, "key");
  assert.deepEqual(calls.rpc, ["claim_unused_files", "finish_file_cleanup"]);
  assert.deepEqual(calls.removed, { "question-pictures": [["t/a.webp"]], "content-files": [["t/abc"]] });
  assert.deepEqual(r, { ok: true, claimed: 3, removed: 3, kept: 1, bytes: 4200 });
});

test("many files go in batches of 100; a batch that fails still lets the run finish", async () => {
  const names = Array.from({ length: 250 }, (_, i) => `t/${i}.webp`);
  const { client, calls } = fakeClient(names.map((name) => ({ bucket_id: "question-pictures", name })));
  await runFileCleanup(client, "key");
  assert.deepEqual(calls.removed["question-pictures"].map((b) => b.length), [100, 100, 50]);

  const broken = fakeClient([{ bucket_id: "content-files", name: "t/abc" }], { removeThrows: "content-files" });
  const r = await runFileCleanup(broken.client, "key");
  assert.equal(r.ok, true);
  assert.deepEqual(broken.calls.rpc, ["claim_unused_files", "finish_file_cleanup"]);
});

test("refused or unreadable claims remove nothing", async () => {
  const refused = fakeClient(null, { claimError: true });
  assert.deepEqual(await runFileCleanup(refused.client, "wrong"), { ok: false, step: "claim" });
  assert.deepEqual(refused.calls.removed, {});
  assert.deepEqual(refused.calls.rpc, ["claim_unused_files"]);
  const odd = fakeClient({ not: "a list" });
  assert.deepEqual(await runFileCleanup(odd.client, "key"), { ok: false, step: "claim" });
  assert.deepEqual(odd.calls.removed, {});
  const unfinished = fakeClient([], { finishError: true });
  assert.deepEqual(await runFileCleanup(unfinished.client, "key"), { ok: false, step: "finish" });
});

test("the log line reads plainly", () => {
  assert.equal(cleanupText({ day: "2026-12-21", pictures: 3, files: 0, bytes: 1.2 * 1024 * 1024 }), "Removed 3 unused pictures (1.2 MB) on Dec 21.");
  assert.equal(cleanupText({ day: "2027-01-02", pictures: 1, files: 1, bytes: 2048 }), "Removed 1 unused picture and 1 unused file (2 KB) on Jan 2.");
  assert.equal(cleanupText({ day: "2027-01-02", pictures: 0, files: 2, bytes: 300 }), "Removed 2 unused files (under 1 KB) on Jan 2.");
  assert.equal(sizeText(3 * 1024 * 1024 * 1024), "3.0 GB");
  assert.equal(sizeText(340 * 1024), "340 KB");
});

test("the log is read defensively", () => {
  assert.equal(parseCleanupDays(null), null);
  assert.equal(parseCleanupDays({}), null);
  assert.deepEqual(parseCleanupDays([{ day: "2026-12-21", pictures: 2, files: 1, bytes: "5000" }, { nope: true }]), [
    { day: "2026-12-21", pictures: 2, files: 1, bytes: 5000 },
  ]);
});
