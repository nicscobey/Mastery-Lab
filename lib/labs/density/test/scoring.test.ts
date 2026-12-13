import assert from "node:assert/strict";
import { test } from "node:test";
import { METALS } from "../constants";
import { ANSWER_IDS, judge, parseAnswer, scoreAttempt, sigFigs, type DensityRecord } from "../scoring";
import { perfectRun } from "./golden/runs";

const lostOf = (s: ReturnType<typeof scoreAttempt>) => s.areas.flatMap((a) => a.lost.map((l) => `${a.id} −${l.points}: ${l.why}`));
const ev = (type: string, detail: Record<string, unknown> = {}) => ({ type, detail }) as DensityRecord["events"][number];

test("reading answers: numbers, units and significant figures", () => {
  assert.deepEqual(parseAnswer("7.14 g/cm³"), { value: 7.14, digits: "7.14", unit: "g/cm³" });
  assert.equal(parseAnswer("about seven"), null);
  assert.equal(sigFigs("7.10"), 3);
  assert.equal(sigFigs("0.0420"), 3);
  assert.deepEqual(judge("7.14 g/mL", 7.141, "density"), { number: true, unit: true, precision: true });
  assert.equal(judge("7.14", 7.141, "density").unit, false);
  assert.equal(judge("7.1 g/mL", 7.141, "density").precision, false);
  assert.equal(judge("8.2 g/mL", 7.141, "density").number, false);
  assert.equal(judge(null, 7.141, "density").number, false);
});

test("a wrong metal costs only identification; percent error is marked against the metal named", () => {
  const { b, record } = perfectRun(15);
  const truth = METALS.findIndex((m) => m.id === b.r.metal);
  const wrong = (truth + 1) % METALS.length;
  const own = record.rows.map((r) => r.massG! / (r.finalML! - r.initialML!));
  const avg = own.reduce((a, d) => a + d, 0) / own.length;
  const pe = (Math.abs(avg - METALS[wrong].density) / METALS[wrong].density) * 100;
  const answers = { ...record.answers, [ANSWER_IDS.metal]: wrong, [ANSWER_IDS.percentError]: `${pe.toPrecision(2)} %` };
  const score = scoreAttempt({ ...record, answers }, b.r);
  assert.deepEqual(lostOf(score), [`results −5: Identification: you named ${METALS[wrong].name}`]);
  assert.equal(score.total, 95);
});

test("technique: the first slip of each kind is free, a repeat costs 5", () => {
  const { b, record } = perfectRun(15);
  const once = scoreAttempt({ ...record, events: [...record.events, ev("parallax_reading", { sample: 0 })] }, b.r);
  assert.equal(once.total, 100);
  const twice = scoreAttempt({ ...record, events: [...record.events, ev("parallax_reading"), ev("parallax_reading"), ev("dropped_sample"), ev("dropped_sample"), ev("dropped_sample")] }, b.r);
  assert.deepEqual(lostOf(twice), ["technique −5: Slide, don't drop: dropped a sample in more than once", "technique −5: Eye level: read the cylinder from above more than once"]);
});

test("data: first rejection free; later ones −2 from their reading, never more than it's worth", () => {
  const { b, record } = perfectRun(15);
  const rej = (sample: number, instrument: string, field?: string) => ev("reading_rejected", { sample, instrument, field });
  const events = [...record.events, rej(0, "balance"), rej(0, "balance"), rej(1, "cylinder", "finalML"), rej(1, "cylinder", "finalML")];
  assert.deepEqual(lostOf(scoreAttempt({ ...record, events }, b.r)), [
    "data −2: Sample 1 mass: 1 more reading not accepted",
    "data −3.5: Sample 2 final volume: 2 more readings not accepted",
  ]);
});

test("an empty attempt scores what it earned: technique only", () => {
  const { b } = perfectRun(15);
  const empty = { massG: null, initialML: null, finalML: null };
  const score = scoreAttempt({ events: [], rows: [empty, empty, empty], answers: {} }, b.r);
  assert.equal(score.total, 30);
  assert.ok(score.areas.every((a) => a.points >= 0));
});

test("results: accuracy and precision bands", () => {
  const { b, record } = perfectRun(15);
  // Sample 3's final reading 1.5 mL high: its density low, the average off, the spread wide.
  const rows = record.rows.map((r, i) => (i === 2 ? { ...r, finalML: r.finalML! + 1.5 } : r));
  const lost = lostOf(scoreAttempt({ ...record, rows }, b.r)).filter((l) => l.startsWith("results"));
  assert.equal(lost.length, 2, lost.join("\n"));
  assert.match(lost[0], /^results −2: Accuracy: /);
  assert.match(lost[1], /^results −(2|5): Precision: /);
});
