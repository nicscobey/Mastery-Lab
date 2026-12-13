import assert from "node:assert/strict";
import { test } from "node:test";
import { eventsNamed, isEvent, standardName } from "../events";
import { goldenRun } from "../golden";
import type { LabModel } from "../model";
import { area, band, percentError, pts, questionsScore, spread, techniqueCheck } from "../scoring/blocks";
import { TITRATION_ALIASES } from "@/lib/labs/titration/events";

test("events: titration's names read as the standard ones; stored names stay", () => {
  assert.equal(standardName("put_on_goggles", TITRATION_ALIASES), "goggles_on");
  assert.equal(standardName("record_reading", TITRATION_ALIASES), "reading_taken");
  assert.equal(standardName("new_trial", TITRATION_ALIASES), "trial_started");
  assert.equal(standardName("hand_in", TITRATION_ALIASES), "handed_in");
  assert.equal(standardName("fill_burette", TITRATION_ALIASES), "fill_burette", "a lab's own name is kept");
  assert.equal(standardName("toString", TITRATION_ALIASES), "toString", "only the lab's own aliases");
  const log = [{ type: "put_on_goggles" }, { type: "goggles_on" }, { type: "hand_in" }];
  assert.equal(eventsNamed(log, "goggles_on", TITRATION_ALIASES).length, 2);
  assert.ok(isEvent(log[2], "handed_in", TITRATION_ALIASES));
  assert.equal(log[0].type, "put_on_goggles", "never rewritten");
});

test("scoring blocks: the corrections rule, bands, precision, questions", () => {
  const check = { why: "again", is: (e: string) => e === "x" };
  assert.equal(techniqueCheck(["x"], check, 5), null, "the first is free");
  assert.deepEqual(techniqueCheck(["x", "y", "x", "x"], check, 5), { why: "again", points: 5 }, "repeats cost once");
  assert.equal(band(0.2, [[0.2, 0], [0.4, 2]], 5), 0);
  assert.equal(band(0.3, [[0.2, 0], [0.4, 2]], 5), 2);
  assert.equal(band(0.41, [[0.2, 0], [0.4, 2]], 5), 5);
  assert.equal(percentError(0.105, 0.1).toFixed(3), "0.050");
  assert.equal(spread([24.1, 24.35, 24.15]), 0.05);
  assert.equal(spread([24.1]), Infinity);
  assert.deepEqual(area("a", "A", 10, [{ why: "w", points: 12 }]).points, 0, "never below 0");
  assert.equal(pts(0.1 + 0.2), 0.3);
  const qs = [
    { id: "q1", text: "One?", choices: ["a", "b"], correct: 0 },
    { id: "q2", text: "Two?", choices: ["a", "b"], correct: 1 },
  ];
  assert.deepEqual(questionsScore(qs, { q1: 0, q2: 0 }, 5), [{ why: '"Two?": you chose "a"; the answer is "b"', points: 2.5 }]);
  assert.deepEqual(questionsScore(qs, { q1: 0 }, 5), [{ why: '"Two?": not answered', points: 2.5 }]);
});

test("golden runner: actions, refusals with their events, ticks and the after hook", () => {
  type S = { n: number; open: boolean };
  type A = { type: "inc" } | { type: "open"; on: boolean };
  const model: LabModel<S, A, "closed"> = {
    apply(s, a) {
      if (a.type === "open") return { state: { ...s, open: a.on }, events: [] };
      if (!s.open) return { refused: "closed", events: [{ type: "action_refused", detail: { reason: "closed" } }] };
      return { state: { ...s, n: s.n + 1 }, events: [{ type: "inc", detail: { n: s.n + 1 } }] };
    },
    tick(s, _c, dt) {
      return s.open ? { state: { ...s, n: s.n + dt * 10 }, events: [] } : { state: s, events: [] };
    },
  };
  const seen: number[] = [];
  const run = goldenRun(model, { n: 0, open: false }, { dt: 0.1, after: (_b, now) => (seen.push(now.n), now.n >= 3 ? [{ type: "three", detail: {} }] : []) });
  assert.equal(run.act({ type: "inc" }), "closed");
  assert.throws(() => run.must({ type: "inc" }), /refused \(closed\)/);
  run.must({ type: "open", on: true });
  run.must({ type: "inc" });
  run.wait(10, undefined, (s) => s.n >= 3);
  assert.ok(Math.abs(run.seconds - 0.2) < 1e-9, "stops when the condition holds");
  assert.deepEqual(run.events.map((e) => e.type), ["action_refused", "action_refused", "inc", "three"]);
  assert.equal(run.refusals.length, 2);
  run.adjust((s) => ({ ...s, n: 100 }));
  assert.equal(run.state.n, 100);
  assert.ok(seen.length >= 4);
});
