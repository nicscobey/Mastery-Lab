import assert from "node:assert/strict";
import { test } from "node:test";
import { METALS } from "../constants";
import { ANSWER_IDS, judge, parseAnswer, scoreAttempt, sigFigs, type DensityRecord, scoringVersionFor } from "../scoring";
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
  const once = scoreAttempt({ ...record, events: [...record.events, ev("unreadable_level", { sample: 0 })] }, b.r);
  assert.equal(once.total, 100);
  const twice = scoreAttempt({ ...record, events: [...record.events, ev("unreadable_level"), ev("unreadable_level"), ev("dropped_sample"), ev("dropped_sample"), ev("dropped_sample")] }, b.r);
  assert.deepEqual(lostOf(twice), ["technique −5: Slide, don't drop: dropped a sample in more than once", "technique −5: Fill level: started a sample with the water under 30 mL or over 70 mL more than once"]);
  assert.equal(twice.version, "1.1.0");
});

test("rubric by lab version: attempts started on 1.0.0 keep Eye level; new ones have Fill level instead", () => {
  const { b, record } = perfectRun(15);
  const events = [...record.events, ev("parallax_reading"), ev("parallax_reading"), ev("unreadable_level"), ev("unreadable_level")];
  const old = scoreAttempt({ ...record, events }, b.r, "1.0.0");
  assert.equal(old.version, "1.0.0");
  assert.deepEqual(lostOf(old), ["technique −5: Eye level: read the cylinder from above more than once"]);
  const now = scoreAttempt({ ...record, events }, b.r, "1.1.0");
  assert.equal(now.version, "1.1.0");
  assert.deepEqual(lostOf(now), ["technique −5: Fill level: started a sample with the water under 30 mL or over 70 mL more than once"]);
  // Six checks, 5 points each, either way.
  assert.equal(scoringVersionFor("1.0.0"), "1.0.0");
  assert.equal(scoringVersionFor("1.1.0"), "1.1.0");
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

test("Check my answers: from the student's own data; percent error against the metal named", async () => {
  const { checkAnswer, CALCULATIONS } = await import("../scoring");
  const { b, record } = perfectRun(15);
  for (const c of CALCULATIONS) assert.deepEqual(checkAnswer(c.id, record.rows, record.answers), { right: true, off: null }, c.id);
  const v1 = record.answers[ANSWER_IDS.volume(0)] as string;
  assert.deepEqual(checkAnswer(ANSWER_IDS.volume(0), record.rows, { ...record.answers, [ANSWER_IDS.volume(0)]: v1.replace(" mL", "") }).off, "unit");
  assert.deepEqual(checkAnswer(ANSWER_IDS.volume(0), record.rows, { ...record.answers, [ANSWER_IDS.volume(0)]: "1.0 mL" }).off, "number");
  const d1 = parseFloat(record.answers[ANSWER_IDS.density(0)] as string);
  assert.equal(checkAnswer(ANSWER_IDS.density(0), record.rows, { ...record.answers, [ANSWER_IDS.density(0)]: `${d1.toPrecision(2)} g/cm³` }).off, "sigfigs");
  // No metal named: percent error can't be checked right.
  const noMetal = Object.fromEntries(Object.entries(record.answers).filter(([k]) => k !== ANSWER_IDS.metal));
  assert.equal(checkAnswer(ANSWER_IDS.percentError, record.rows, noMetal).right, false);
  // Unknown ids are never right.
  assert.equal(checkAnswer("nope", record.rows, record.answers).right, false);
  assert.ok(b);
});
