import assert from "node:assert/strict";
import { test } from "node:test";
import { parseResumeState, parseSavedAttempt, recordOf, type ResumeState } from "../saved";

const resume: ResumeState = {
  v: 1,
  stepId: "look-2",
  fired: ["no-goggles"],
  goggles: true,
  indicator: "phenolphthalein",
  fillDrops: -4,
  dispensedDrops: 12,
  landedDrops: 0,
  wasteDrops: 12,
  sampleIn: true,
  calculated: [1],
  selected: { column: 1, field: "initialReadingML" },
  misreads: 1,
};

const payload = (over: Record<string, unknown> = {}) => ({
  attempt_id: "a1",
  student_id: "s1",
  lab_id: "titration",
  lab_version: "1.0.0",
  mode: "guided",
  status: "in_progress",
  started_at: "2026-12-05T10:00:00Z",
  ended_at: null,
  revision: 3,
  last_event_seq: 2,
  trials: [{ trial: 2, indicator: "phenolphthalein", initialReadingML: 0.2, finalReadingML: null, rough: false }, { trial: 1, rough: true, initialReadingML: 0.4, finalReadingML: 25.1 }],
  answers: { average_titre: "24.00 mL", q1: 1, bad: { x: 1 } },
  resume_state: resume,
  events: [
    { seq: 1, at: "2026-12-05T10:00:01Z", type: "put_on_goggles", detail: {} },
    { seq: 2, at: null, received_at: "2026-12-05T10:00:05Z", type: "record_reading", detail: { trial: 2 } },
  ],
  sim: { c: 0.096 },
  unknown: null,
  score: null,
  ...over,
});

test("resume state: a valid one round-trips through JSON", () => {
  assert.deepEqual(parseResumeState(JSON.parse(JSON.stringify(resume))), resume);
});

test("resume state: empty, an old format or bad values give null (the step starts afresh)", () => {
  assert.equal(parseResumeState({}), null);
  assert.equal(parseResumeState(null), null);
  assert.equal(parseResumeState({ ...resume, v: 2 }), null);
  assert.equal(parseResumeState({ ...resume, indicator: "litmus" }), null);
  assert.equal(parseResumeState({ ...resume, dispensedDrops: 1.5 }), null);
  assert.equal(parseResumeState({ ...resume, fired: [1] }), null);
  assert.equal(parseResumeState({ ...resume, selected: { column: 0, field: "notes" } }), null);
});

test("saved attempt: parsed and checked; trials sorted; bad answers dropped", () => {
  const a = parseSavedAttempt(payload());
  assert.equal(a.attemptId, "a1");
  assert.equal(a.studentId, "s1");
  assert.equal(a.sim, 0.096);
  assert.equal(a.unknown, null);
  assert.deepEqual(a.trials.map((t) => t.trial), [1, 2]);
  assert.deepEqual(a.answers, { average_titre: "24.00 mL", q1: 1 });
  assert.equal(a.events[1].at, "2026-12-05T10:00:05Z", "falls back to the server's time");
  assert.deepEqual(a.resume, resume);
});

test("saved attempt: anything that isn't one is refused", () => {
  assert.throws(() => parseSavedAttempt(null));
  assert.throws(() => parseSavedAttempt(payload({ lab_id: "flame-test" })));
  assert.throws(() => parseSavedAttempt(payload({ mode: "exam" })));
  assert.throws(() => parseSavedAttempt(payload({ revision: -1 })));
});

test("saved attempt: numeric strings from Postgres become numbers; the score comes through", () => {
  const a = parseSavedAttempt(
    payload({
      status: "handed_in",
      ended_at: "2026-12-05T10:30:00Z",
      sim: null,
      unknown: { concentration_m: "0.096", seed: 7 },
      score: { scoring_version: "1.0.0", total: "87.5", areas: [] },
    }),
  );
  assert.deepEqual(a.unknown, { concentrationM: 0.096, seed: 7 });
  assert.deepEqual(a.score, { scoringVersion: "1.0.0", total: 87.5, areas: [] });
  const record = recordOf(a, "1.0.0");
  assert.equal(record.header.endedAt, "2026-12-05T10:30:00Z");
  assert.equal(record.header.unknown.concentrationM, 0.096);
});

test("record: in progress, the unknown is the simulation's copy", () => {
  const record = recordOf(parseSavedAttempt(payload()), "1.0.0");
  assert.equal(record.header.unknown.concentrationM, 0.096);
  assert.equal(record.header.attemptId, "a1");
  assert.equal(record.events.length, 2);
});
