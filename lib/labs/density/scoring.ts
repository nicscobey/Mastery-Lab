import type { ModelEvent } from "@/lib/labs/core/model";
import { area, band, percentError, pts, questionsScore, relativeRange, sum, techniqueCheck, type Area, type Lost } from "@/lib/labs/core/scoring/blocks";
import { LAB_VERSION, METALS, metalById, type MetalId } from "./constants";
import type { Row } from "./model";

// The density lab's rubric (docs/labs/density-lab.md §8, decided
// 2026-12-13), built from the shared scoring blocks. Out of 100:
// technique 30, data 30, results 15, calculations and questions 25. The
// screens never compute points: only this module reads the record.

// 1.1.0 (2026-12-15): "Eye level" (5 points) became "Fill level": reading
// at eye level is now one click, so it can't be missed. Attempts started on
// lab version 1.0.0 are still scored by 1.0.0 (only new attempts change).
// 1.2.0 (2026-12-25, Nic): a percent error under 1 % gets full credit with
// one significant figure (0.1 %). Attempts started on 1.1.0 keep 1.1.0.
export const SCORING_VERSION = "1.2.0";

/** The rubric version for an attempt, from the lab version it was started on. */
export const scoringVersionFor = (labVersion: string) => (["1.0.0", "1.1.0"].includes(labVersion) ? labVersion : SCORING_VERSION);
/** From 1.2.0, one significant figure is enough for a percent error under 1 %. */
const oneFigureCounts = (labVersion: string) => !["1.0.0", "1.1.0"].includes(scoringVersionFor(labVersion));

export type AnswerValue = string | number | null;
/** What scoring reads: the log, the data table, and the answers by id. */
export type DensityRecord = { events: ModelEvent[]; rows: Row[]; answers: Record<string, AnswerValue> };

export type Question = { id: string; text: string; choices: string[]; correct: number };
export const QUESTIONS: Question[] = [
  {
    id: "q-slide",
    text: "Why slide the sample in instead of dropping it?",
    choices: ["Dropping makes the metal heavier", "A splash loses water and can crack the cylinder", "Sliding makes the level rise faster", "It doesn't matter"],
    correct: 1,
  },
  {
    id: "q-bubble",
    text: "If an air bubble stuck to the sample, would your density be too high or too low?",
    choices: ["Too high", "Too low: the volume reads too big", "No change"],
    correct: 1,
  },
  { id: "q-intensive", text: "Is density an intensive or an extensive property?", choices: ["Intensive", "Extensive"], correct: 0 },
  {
    id: "q-bigger",
    text: "Would a bigger piece of the same metal have a different density?",
    choices: ["Yes, a bigger density", "Yes, a smaller density", "No, the same density"],
    correct: 2,
  },
];

/** Answer ids: volume and density per sample, the average, the metal (an index into METALS), the percent error. */
export const ANSWER_IDS = {
  volume: (n: number) => `volume_${n + 1}`,
  density: (n: number) => `density_${n + 1}`,
  average: "average_density",
  metal: "metal",
  percentError: "percent_error",
} as const;

// ---------------------------------------------------------------- the student's own data

/** Each sample's volume and density from the data table (null where a reading is missing). */
export function ownResults(rows: Row[]) {
  const volumes = rows.map((r) => (r.initialML === null || r.finalML === null ? null : r.finalML - r.initialML));
  const densities = rows.map((r, i) => (r.massG === null || volumes[i] === null || volumes[i]! <= 0 ? null : r.massG / volumes[i]!));
  const known = densities.filter((d): d is number => d !== null);
  const average = known.length === rows.length && known.length > 0 ? sum(known) / known.length : null;
  return { volumes, densities, average };
}

// ---------------------------------------------------------------- reading a typed answer

const VOLUME_UNITS = ["ml", "cm3", "cm^3", "cm³", "cc"];
const DENSITY_UNITS = ["g/ml", "g/cm3", "g/cm^3", "g/cm³", "g/cc"];
const PERCENT_UNITS = ["%"];

/** "20.3 mL" → its number, how it was written, and its unit (lowercase, no spaces). */
export function parseAnswer(text: string): { value: number; digits: string; unit: string } | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(.*?)\s*$/.exec(text);
  if (!m) return null;
  const value = Number(m[1]);
  return Number.isFinite(value) ? { value, digits: m[1].replace(/^[+-]/, ""), unit: m[2].toLowerCase().replace(/\s+/g, "") } : null;
}

/** Significant figures as written ("20.30" → 4, "0.0938" → 3, "120" → 2). */
export function sigFigs(digits: string): number {
  const [whole, frac = ""] = digits.split(".");
  if (digits.includes(".")) return (whole.replace(/^0+/, "") + frac).replace(/^0+/, "").length || 1;
  return whole.replace(/^0+/, "").replace(/0+$/, "").length || 1;
}
const decimals = (digits: string) => (digits.includes(".") ? digits.split(".")[1].length : 0);

export type Kind = "volume" | "density" | "percent";
const UNITS: Record<Kind, string[]> = { volume: VOLUME_UNITS, density: DENSITY_UNITS, percent: PERCENT_UNITS };

/** Is a typed answer right against the expected value: the number, the unit, and the precision. */
export function judge(text: AnswerValue, expected: number | null, kind: Kind, labVersion: string = LAB_VERSION): { number: boolean; unit: boolean; precision: boolean } {
  const a = typeof text === "string" ? parseAnswer(text) : null;
  if (!a || expected === null) return { number: false, unit: false, precision: false };
  // Right within the lab's leeway, or right as rounded to the precision the
  // student wrote (7.1 for 7.14 is the right number, with too few sig figs).
  const leeway = kind === "volume" ? 0.05 : kind === "percent" ? 0.15 : Math.abs(expected) * 0.005;
  const rounding = 0.5 * 10 ** -decimals(a.digits);
  const number = Math.abs(a.value - expected) <= Math.max(leeway, rounding) + 1e-9;
  const unit = UNITS[kind].includes(a.unit);
  // Close enough itself, not only once rounded: "1 %" isn't one good figure for 0.6 %.
  const oneFigure = kind === "percent" && oneFigureCounts(labVersion) && expected < 1 && sigFigs(a.digits) === 1 && Math.abs(a.value - expected) <= leeway + 1e-9;
  const precision = kind === "volume" ? decimals(a.digits) === 1 : kind === "density" ? sigFigs(a.digits) === 3 : oneFigure || [2, 3].includes(sigFigs(a.digits));
  return { number, unit, precision };
}

// ---------------------------------------------------------------- the rubric

export type AreaId = "technique" | "data" | "results" | "calculations";
export type Score = { total: number; outOf: 100; version: string; areas: Area<AreaId>[] };

const TECHNIQUE: { type: string; why: string }[] = [
  { type: "no_goggles", why: "Goggles: reminded more than once" },
  { type: "not_tared", why: "Tare: massed with the boat's mass included more than once" },
  { type: "wet_sample", why: "Dry samples: massed a wet sample more than once" },
  { type: "dropped_sample", why: "Slide, don't drop: dropped a sample in more than once" },
  { type: "unreadable_level", why: "Fill level: started a sample with the water under 30 mL or over 70 mL more than once" },
  { type: "samples_together", why: "One sample at a time: put a second sample in more than once" },
];
/** Rubric 1.0.0's technique checks: eye level where fill level is now. */
const TECHNIQUE_1_0: typeof TECHNIQUE = TECHNIQUE.map((t) => (t.type === "unreadable_level" ? { type: "parallax_reading", why: "Eye level: read the cylinder from above more than once" } : t));

const MASS_POINTS = 3;
const VOLUME_POINTS = 3.5;
const REJECTION_COST = 2;

function dataLost(record: DensityRecord): Lost[] {
  const lost: Lost[] = [];
  const readings = record.rows.flatMap((r, n) => [
    { key: `${n}:mass`, name: `Sample ${n + 1} mass`, value: r.massG, points: MASS_POINTS },
    { key: `${n}:initialML`, name: `Sample ${n + 1} initial volume`, value: r.initialML, points: VOLUME_POINTS },
    { key: `${n}:finalML`, name: `Sample ${n + 1} final volume`, value: r.finalML, points: VOLUME_POINTS },
  ]);
  // The first rejected reading is free; each later one costs 2 from its reading.
  const rejected = record.events.filter((e) => e.type === "reading_rejected").slice(1);
  for (const reading of readings) {
    if (reading.value === null) {
      lost.push({ why: `${reading.name}: not recorded`, points: reading.points });
      continue;
    }
    const n = rejected.filter((e) => `${e.detail.sample}:${e.detail.instrument === "balance" ? "mass" : e.detail.field}` === reading.key).length;
    if (n) lost.push({ why: `${reading.name}: ${n} more ${n === 1 ? "reading" : "readings"} not accepted`, points: Math.min(reading.points, n * REJECTION_COST) });
  }
  return lost;
}

/** The score, from the record and the true metal (on a saved attempt, the server's: lib/density-attempt-actions.ts). */
export function scoreAttempt(record: DensityRecord, r: { metal: MetalId }, labVersion: string = LAB_VERSION): Score {
  const version = scoringVersionFor(labVersion);
  const technique = area<AreaId>(
    "technique",
    "Technique",
    30,
    (version === "1.0.0" ? TECHNIQUE_1_0 : TECHNIQUE).map((t) => techniqueCheck(record.events, { why: t.why, is: (e) => e.type === t.type }, 5)).filter((l): l is Lost => l !== null),
  );
  const data = area<AreaId>("data", "Data", 30, dataLost(record));

  const own = ownResults(record.rows);
  const truth = metalById(r.metal)!;
  const named = typeof record.answers[ANSWER_IDS.metal] === "number" ? METALS[record.answers[ANSWER_IDS.metal] as number] ?? null : null;
  const results: Lost[] = [];
  if (!named || named.id !== truth.id) results.push({ why: named ? `Identification: you named ${named.name}` : "Identification: no metal named", points: 5 });
  if (own.average === null) results.push({ why: "Accuracy: no average density from your data", points: 5 }, { why: "Precision: not every sample measured", points: 5 });
  else {
    const off = percentError(own.average, truth.density);
    const accuracy = band(off, [[0.02, 0], [0.05, 2]], 5);
    if (accuracy) results.push({ why: `Accuracy: your average density is ${(off * 100).toFixed(1)} % from the true value`, points: accuracy });
    const range = relativeRange(own.densities as number[]);
    const precision = band(range, [[0.03, 0], [0.06, 2]], 5);
    if (precision) results.push({ why: `Precision: your three densities are ${(range * 100).toFixed(1)} % apart`, points: precision });
  }
  const resultsArea = area<AreaId>("results", "Results", 15, results);

  // Calculations: each checked against the student's own data; percent error against the metal they named.
  const calc: Lost[] = [];
  let style = 0;
  const mark = (id: string, expected: number | null, kind: Kind, points: number, name: string) => {
    const text = record.answers[id] ?? null;
    const j = judge(text, expected, kind, labVersion);
    if (!j.number) calc.push({ why: `${name}: ${typeof text === "string" && parseAnswer(text) ? "the number is off" : "no answer"}`, points });
    // Units and sig figs are earned by an answer that has them: a blank has neither.
    if (!j.unit || !j.precision) style += 1;
  };
  own.volumes.forEach((v, n) => mark(ANSWER_IDS.volume(n), v, "volume", 1, `Sample ${n + 1} volume`));
  own.densities.forEach((d, n) => mark(ANSWER_IDS.density(n), d, "density", 2, `Sample ${n + 1} density`));
  mark(ANSWER_IDS.average, own.average, "density", 3, "Average density");
  const pe = own.average !== null && named ? percentError(own.average, named.density) * 100 : null;
  mark(ANSWER_IDS.percentError, pe, "percent", 4, "Percent error");
  if (style) calc.push({ why: `Units and significant figures: ${style} ${style === 1 ? "answer" : "answers"} off`, points: Math.min(4, style) });
  // 1.25 each: the shared block rounds to 0.1 (1.3 × 4 would lose 5.2 of 5).
  calc.push(...questionsScore(QUESTIONS, record.answers, 5).map((l) => ({ ...l, points: 5 / QUESTIONS.length })));
  const calculations = area<AreaId>("calculations", "Calculations and questions", 25, calc);

  const areas = [technique, data, resultsArea, calculations];
  return { total: pts(sum(areas.map((a) => a.points))), outOf: 100, version, areas };
}

// ---------------------------------------------------------------- Check my answers

/** The calculations the notebook asks for, in order, with their kind (what a right answer looks like). */
export const CALCULATIONS: { id: string; label: string; kind: Kind; hint: string }[] = [
  ...[0, 1, 2].map((n) => ({ id: ANSWER_IDS.volume(n), label: `Volume of sample ${n + 1}`, kind: "volume" as Kind, hint: "Final minus initial, to 0.1 mL." })),
  ...[0, 1, 2].map((n) => ({ id: ANSWER_IDS.density(n), label: `Density of sample ${n + 1}`, kind: "density" as Kind, hint: "Mass ÷ volume, to 3 significant figures, with its unit." })),
  { id: ANSWER_IDS.average, label: "Average density", kind: "density", hint: "The mean of your three densities, to 3 significant figures." },
  { id: ANSWER_IDS.percentError, label: "Percent error", kind: "percent", hint: "|yours − the table's| ÷ the table's × 100, for the metal you named, to 2 significant figures. Under 1 %, one is enough." },
];

/**
 * What "Check my answers" finds for one calculation, from the student's own
 * data (and, for percent error, the metal they named). The screens show
 * this; only scoreAttempt gives points.
 */
export function checkAnswer(id: string, rows: Row[], answers: Record<string, AnswerValue>, labVersion: string = LAB_VERSION): { right: boolean; off: "number" | "unit" | "sigfigs" | null } {
  const calc = CALCULATIONS.find((c) => c.id === id);
  if (!calc) return { right: false, off: "number" };
  const own = ownResults(rows);
  const metal = typeof answers[ANSWER_IDS.metal] === "number" ? (METALS[answers[ANSWER_IDS.metal] as number] ?? null) : null;
  const n = Number(id.split("_").at(-1)) - 1;
  const expected =
    id === ANSWER_IDS.average
      ? own.average
      : id === ANSWER_IDS.percentError
        ? own.average !== null && metal
          ? percentError(own.average, metal.density) * 100
          : null
        : calc.kind === "volume"
          ? own.volumes[n]
          : own.densities[n];
  const j = judge(answers[id] ?? null, expected, calc.kind, labVersion);
  if (!j.number) return { right: false, off: "number" };
  if (!j.unit) return { right: false, off: "unit" };
  if (!j.precision) return { right: false, off: "sigfigs" };
  return { right: true, off: null };
}
