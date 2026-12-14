import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { METALS, SAMPLE_VOLUME, START_WATER, VOLUME_NOISE } from "../constants";
import { initialBench } from "../model";
import { densityScoreFor, storedDensityScore } from "../pending-score";
import { densityProgressOf } from "../progress";
import { benchFrom, parseResumeState, parseSavedDensityAttempt, parseSim, recordOf, resumeOf } from "../saved";
import { scoreAttempt } from "../scoring";
import { perfectRun } from "./golden/runs";

// Saved density attempts: what the server sends is checked before use; the
// bench comes back as it was left; the score is worked out from the frozen
// record and the server's metal.

const payload = (extra: Record<string, unknown> = {}) => ({
  attempt_id: "00000000-0000-4000-8000-000000000001",
  student_id: "00000000-0000-4000-8000-000000000002",
  lab_id: "density",
  mode: "guided",
  status: "in_progress",
  started_at: "2026-12-13T10:00:00Z",
  revision: 0,
  last_event_seq: 0,
  events: [],
  trials: [],
  answers: {},
  resume_state: {},
  sim: { start_water_ml: 45.3, samples: [{ mass_g: 140.21, volume_ml: 19.64 }, { mass_g: 120.5, volume_ml: 16.88 }, { mass_g: 170.02, volume_ml: 23.8 }] },
  unknown: null,
  score: null,
  ...extra,
});

test("the server's bench: three samples and the starting water; anything else is refused", () => {
  const a = parseSavedDensityAttempt(payload());
  assert.deepEqual(a.sim, { startWaterML: 45.3, samples: [{ massG: 140.21, volumeML: 19.64 }, { massG: 120.5, volumeML: 16.88 }, { massG: 170.02, volumeML: 23.8 }] });
  assert.equal(a.unknown, null);
  assert.equal(parseSim({ start_water_ml: 45, samples: [] }), null);
  assert.equal(parseSim({ start_water_ml: "x", samples: payload().sim.samples }), null);
  assert.equal(parseSim({ start_water_ml: 45, samples: [{ mass_g: -1, volume_ml: 2 }, ...payload().sim.samples.slice(1)] }), null);
  assert.throws(() => parseSavedDensityAttempt({ ...payload(), lab_id: "titration" }));
  assert.throws(() => parseSavedDensityAttempt({ ...payload(), mode: "speedrun" }));
  // The metal, once the server sends it; a name it doesn't know is ignored.
  assert.deepEqual(parseSavedDensityAttempt(payload({ unknown: { metal: "zinc" } })).unknown, { metal: "zinc" });
  assert.equal(parseSavedDensityAttempt(payload({ unknown: { metal: "gold" } })).unknown, null);
});

test("resume: the bench saved mid-sample comes back the same, the balance steady", () => {
  const { b } = perfectRun(9);
  const setup = { samples: b.r.samples, startWaterML: b.r.startWaterML };
  const mid = { ...initialBench(setup, "guided"), goggles: true, boat: true, tareG: 1.84, waterML: 44.1, samples: [{ at: "towel" as const, wet: true }, { at: "balance" as const, wet: false }, { at: "dish" as const, wet: false }] };
  const rows = [{ massG: 140.21, initialML: 45.2, finalML: 64.8 }, { massG: null, initialML: null, finalML: null }, { massG: null, initialML: null, finalML: null }];
  const resume = resumeOf(mid, { beakerML: 150, briefing: 4, checks: { volume_1: { tries: 1, right: true, locked: true, off: null, lastText: "19.6 mL" } } });
  const round = parseResumeState(JSON.parse(JSON.stringify(resume)));
  assert.deepEqual(round, resume);
  const back = benchFrom(setup, "guided", round, rows);
  assert.deepEqual({ goggles: back.goggles, boat: back.boat, tareG: back.tareG, waterML: back.waterML, samples: back.samples, rows: back.rows }, { goggles: true, boat: true, tareG: 1.84, waterML: 44.1, samples: mid.samples, rows });
  // Nothing saved: the fresh bench.
  assert.deepEqual(benchFrom(setup, "free_play", null, rows), { ...initialBench(setup, "free_play"), rows });
});

test("resume: a bad saved bench is ignored, never half-used", () => {
  const good = resumeOf(initialBench({ samples: [{ massG: 1, volumeML: 1 }, { massG: 1, volumeML: 1 }, { massG: 1, volumeML: 1 }], startWaterML: 45 }, "guided"), { beakerML: 200, briefing: 0, checks: {} });
  assert.ok(parseResumeState(good));
  assert.equal(parseResumeState({ ...good, v: 2 }), null);
  assert.equal(parseResumeState({ ...good, waterML: 500 }), null);
  assert.equal(parseResumeState({ ...good, samples: good.samples.slice(1) }), null);
  assert.equal(parseResumeState({ ...good, samples: good.samples.map(() => ({ at: "balance", wet: false })) }), null, "two on the balance");
  assert.equal(parseResumeState({ ...good, samples: [{ at: "pocket", wet: false }, ...good.samples.slice(1)] }), null);
  assert.equal(parseResumeState({ ...good, splashed: 7 }), null);
  // A bad check is dropped, not the bench.
  assert.deepEqual(parseResumeState({ ...good, checks: { volume_1: { tries: "x" } } })?.checks, {});
});

test("score: worked out from the frozen record and the server's metal, and only for a handed-in guided attempt", () => {
  const { b, record } = perfectRun(21);
  const handedIn = parseSavedDensityAttempt(
    payload({ status: "handed_in", ended_at: "2026-12-13T10:30:00Z", trials: record.rows, answers: record.answers, events: record.events.map((e, i) => ({ seq: i + 1, at: "", ...e })), unknown: { metal: b.r.metal }, sim: null }),
  );
  const { score, toStore } = densityScoreFor(handedIn);
  assert.equal(score?.total, scoreAttempt(recordOf(handedIn), { metal: b.r.metal }).total);
  assert.equal(score?.total, 100);
  assert.deepEqual(JSON.parse(toStore!), { total: 100, outOf: 100, areas: score!.areas });
  // A stored score counts as it is, and isn't stored again.
  const stored = densityScoreFor({ ...handedIn, score: { scoringVersion: "1.0.0", total: 88, areas: [] } });
  assert.deepEqual(stored, { score: storedDensityScore({ total: 88, areas: [], scoringVersion: "1.0.0" }), toStore: null });
  // Not handed in, free play, or no metal: nothing.
  assert.deepEqual(densityScoreFor({ ...handedIn, status: "in_progress" }), { score: null, toStore: null });
  assert.deepEqual(densityScoreFor({ ...handedIn, mode: "free_play" }), { score: null, toStore: null });
  assert.deepEqual(densityScoreFor({ ...handedIn, unknown: null }), { score: null, toStore: null });
});

test("progress: where a saved attempt is, from its data table", () => {
  const row = (m: number | null, i: number | null, f: number | null) => ({ massG: m, initialML: i, finalML: f });
  const empty = row(null, null, null);
  assert.deepEqual(densityProgressOf("guided", []), { label: "Getting set up", percent: 0 });
  assert.equal(densityProgressOf("guided", [row(50, null, null), empty, empty]).label, "Sample 1 of 3");
  assert.equal(densityProgressOf("guided", [row(50, 45, 52), row(40, null, null), empty]).label, "Sample 2 of 3");
  assert.equal(densityProgressOf("guided", [row(50, 45, 52), row(40, 45, 51), row(60, 44, 52)]).label, "Calculations");
  assert.deepEqual(densityProgressOf("free_play", [row(50, 45, 52), empty, empty]), { label: "1 sample measured", percent: null });
  assert.equal(densityProgressOf("free_play", "junk").label, "No samples measured yet");
});

test("the database draws as randomize.ts does: the same metals, densities and ranges", () => {
  const sql = readFileSync(new URL("../../../../supabase/migrations/20261229120000_mastery_lab_density_attempts.sql", import.meta.url), "utf8");
  const list = (name: string) => /:= array\[([^\]]+)\]/.exec(sql.slice(sql.indexOf(name)))![1].split(",").map((x) => x.trim().replace(/'/g, ""));
  assert.deepEqual(list("v_metals"), METALS.map((m) => m.id));
  assert.deepEqual(list("v_densities").map(Number), METALS.map((m) => m.density));
  assert.match(sql, new RegExp(`v_nominal := ${SAMPLE_VOLUME.min} \\+ random\\(\\)::numeric \\* ${SAMPLE_VOLUME.max - SAMPLE_VOLUME.min};`));
  assert.match(sql, new RegExp(`\\* ${VOLUME_NOISE};`));
  assert.match(sql, new RegExp(`least\\(${START_WATER.max}, round\\(${START_WATER.min} \\+ random\\(\\)::numeric \\* ${START_WATER.max - START_WATER.min}, 1\\)\\)`));
  assert.match(sql, new RegExp(`metal in \\(${METALS.map((m) => `'${m.id}'`).join(", ")}\\)`));
});
