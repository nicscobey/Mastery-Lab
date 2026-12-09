import assert from "node:assert/strict";
import { test } from "node:test";
import { labScoreFor } from "../pending-score";
import type { SavedAttempt } from "../saved";

const handedIn = (over: Partial<SavedAttempt> = {}): SavedAttempt => ({
  attemptId: "a1",
  studentId: "s1",
  mode: "guided",
  status: "handed_in",
  startedAt: "2026-12-05T10:00:00Z",
  endedAt: "2026-12-05T10:40:00Z",
  revision: 5,
  lastEventSeq: 0,
  events: [],
  trials: [],
  answers: {},
  resume: null,
  sim: null,
  unknown: { concentrationM: 0.096, seed: 1 },
  score: null,
  ...over,
});

test("retry: a handed-in guided attempt with no stored score is scored again, to be stored", () => {
  const first = labScoreFor(handedIn());
  assert.ok(first.score);
  assert.ok(first.toStore, "there's a score to sign and store");
  assert.deepEqual(JSON.parse(first.toStore!).total, first.score!.total);
  // Every load gives the same score (the record is frozen), until it's stored.
  assert.equal(labScoreFor(handedIn()).toStore, first.toStore);
});

test("retry: a stored score counts and nothing is stored again", () => {
  const r = labScoreFor(handedIn({ score: { scoringVersion: "0.9.0", total: 42, areas: [] } }));
  assert.equal(r.score?.total, 42, "the stored score, even from an older scoring version");
  assert.equal(r.score?.scoringVersion, "0.9.0", "with its version, so the report can say it used the earlier rubric");
  assert.equal(r.toStore, null);
});

test("retry: nothing to score in progress, in free play, or without the unknown", () => {
  for (const a of [handedIn({ status: "in_progress", endedAt: null }), handedIn({ mode: "free_play" }), handedIn({ unknown: null })]) {
    assert.deepEqual(labScoreFor(a), { score: null, toStore: null });
  }
});

test("retry: a 1.0.0 score stays as stored when the rubric moves to 2.0.0", () => {
  const areas = [{ id: "technique", name: "Technique", points: 15, outOf: 15, lost: [] }];
  const r = labScoreFor(handedIn({ score: { scoringVersion: "1.0.0", total: 88, areas } }));
  assert.deepEqual(r.score, { total: 88, outOf: 100, areas, scoringVersion: "1.0.0" });
  assert.equal(r.toStore, null, "never rescored");
});
