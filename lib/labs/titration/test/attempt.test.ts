import assert from "node:assert/strict";
import { test } from "node:test";
import { LAB_ID, LAB_VERSION } from "../constants";
import { endAttempt, logEvent, recordTrial, setAnswer, startAttempt, trialVolumeML } from "../attempt";

// A clock that advances one second per call.
function fakeClock(start = "2026-12-01T15:00:00.000Z") {
  let t = Date.parse(start);
  return () => {
    const d = new Date(t);
    t += 1000;
    return d;
  };
}
const unknown = { concentrationM: 0.097, seed: 7 };

test("attempt: header has lab ID, version, attempt ID, start time and the unknown", () => {
  const clock = fakeClock();
  const r = startAttempt({ unknown, mode: "guided", attemptId: "a-1", clock });
  assert.deepEqual(r.header, {
    labId: LAB_ID,
    version: LAB_VERSION,
    attemptId: "a-1",
    mode: "guided",
    startedAt: "2026-12-01T15:00:00.000Z",
    endedAt: null,
    unknown,
  });
  assert.deepEqual([r.events, r.trials, r.answers], [[], [], {}]);
  assert.match(startAttempt({ unknown, mode: "free_play" }).header.attemptId, /^[0-9a-f-]{36}$/);
});

test("attempt: events are numbered and timestamped in order", () => {
  const clock = fakeClock();
  let r = startAttempt({ unknown, mode: "guided", clock });
  r = logEvent(r, "pipette_sample", { volumeML: 25 }, clock);
  r = logEvent(r, "add_indicator", { indicator: "phenolphthalein" }, clock);
  assert.deepEqual(
    r.events.map((e) => [e.seq, e.at, e.type]),
    [
      [1, "2026-12-01T15:00:01.000Z", "pipette_sample"],
      [2, "2026-12-01T15:00:02.000Z", "add_indicator"],
    ],
  );
  assert.deepEqual(r.events[0].detail, { volumeML: 25 });
});

test("attempt: trials are recorded, updated by number, and give the volume used", () => {
  let r = startAttempt({ unknown, mode: "guided" });
  r = recordTrial(r, { trial: 2, initialReadingML: 0.5, indicator: "phenolphthalein" });
  r = recordTrial(r, { trial: 1, rough: true, initialReadingML: 0, finalReadingML: 25.4 });
  r = recordTrial(r, { trial: 2, finalReadingML: 24.75 });
  assert.deepEqual(r.trials.map((t) => t.trial), [1, 2]);
  assert.equal(r.trials[1].indicator, "phenolphthalein");
  assert.equal(trialVolumeML(r.trials[1]), 24.25);
  assert.equal(trialVolumeML({ ...r.trials[1], finalReadingML: null }), null);
  // Never zero or negative: no titre at all.
  assert.equal(trialVolumeML({ ...r.trials[1], initialReadingML: 5, finalReadingML: 5 }), null);
  assert.equal(trialVolumeML({ ...r.trials[1], initialReadingML: 24.3, finalReadingML: 0.1 }), null);
  assert.throws(() => recordTrial(r, { trial: 0 }), RangeError);
});

test("attempt: answers are recorded and can be replaced", () => {
  let r = startAttempt({ unknown, mode: "guided" });
  r = setAnswer(r, "concentration", 0.1);
  r = setAnswer(r, "concentration", 0.097);
  r = setAnswer(r, "explain_endpoint", "Faint pink that lasts 30 seconds.");
  assert.deepEqual(r.answers, { concentration: 0.097, explain_endpoint: "Faint pink that lasts 30 seconds." });
});

test("attempt: functions return a new record and leave the old one unchanged", () => {
  const before = startAttempt({ unknown, mode: "guided" });
  const snapshot = structuredClone(before);
  logEvent(before, "x");
  recordTrial(before, { trial: 1 });
  setAnswer(before, "q", 1);
  endAttempt(before);
  assert.deepEqual(before, snapshot);
});

test("attempt: ending sets the end time and locks the record", () => {
  const clock = fakeClock();
  const ended = endAttempt(startAttempt({ unknown, mode: "guided", clock }), clock);
  assert.equal(ended.header.endedAt, "2026-12-01T15:00:01.000Z");
  assert.throws(() => logEvent(ended, "late"), /ended/);
  assert.throws(() => setAnswer(ended, "q", 1), /ended/);
  assert.throws(() => endAttempt(ended), /ended/);
});
