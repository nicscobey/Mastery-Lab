import { trialVolumeML, type AttemptRecord, type LabEvent, type TrialData } from "./attempt";
import { ANALYTE_VOLUME_ML, TITRANT_CONCENTRATION_M } from "./constants";

// The scoring module (docs/titration-lab.md, "Scoring rubric"): a guided
// attempt's score out of 100, worked out from its attempt record alone (event
// log, trial data, answers). Screens show what this returns; they never
// compute points. Free play gets no score.
//
// Corrections rule: the first time Salty corrects a kind of mistake is free;
// each repeat of that kind costs points. No area goes below 0.
//
// Every point lost comes with a plain-language reason for the report.

/**
 * Stored with every score. Bump it whenever a change here would change a
 * score: stored scores keep the version they were worked out with.
 */
export const SCORING_VERSION = "1.0.0";

/** Trials in the record: 1 is the rough trial, 2–4 the three accurate ones. */
export const ROUGH_TRIAL = 1;
export const ACCURATE_TRIALS = [2, 3, 4] as const;
/** How the student knows a trial ("trial 1" is record trial 2). */
export const trialName = (trial: number) => (trial === ROUGH_TRIAL ? "the rough trial" : `trial ${trial - 1}`);

/** Where the student's calculations go in `answers`. */
export const ANSWER_IDS = {
  average: "average_titre",
  molesNaOH: "moles_naoh",
  molesHCl: "moles_hcl",
  concentration: "concentration",
} as const;
export type CalculationId = keyof typeof ANSWER_IDS;

/** One of Salty's interpretation questions (multiple choice; the answer stored is the choice's index). */
export type Question = { id: string; text: string; choices: string[]; correct: number };

export type AreaId = "technique" | "readings" | "results" | "calculations";
export type AreaScore = {
  id: AreaId;
  name: string;
  points: number;
  outOf: number;
  /** What lost points, in plain language, each with the points it cost. */
  lost: { why: string; points: number }[];
};
export type Score = { total: number; outOf: 100; areas: AreaScore[] };

// ---------------------------------------------------------------- reading the record

const EPS = 1e-9;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const fmt2 = (n: number) => n.toFixed(2);
const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
/** Points without float noise, to a tenth (2.5 points a question, say). */
const pts = (n: number) => Math.round(n * 10) / 10;

const trialOf = (record: AttemptRecord, trial: number): TrialData | undefined => record.trials.find((t) => t.trial === trial);

/** NaOH needed to reach equivalence for this attempt's unknown, mL. */
export const equivalenceOf = (record: AttemptRecord) => (record.header.unknown.concentrationM * ANALYTE_VOLUME_ML) / TITRANT_CONCENTRATION_M;

/** The accurate trials' titres, mL (null where a trial isn't finished). */
export function accurateTitres(record: AttemptRecord): (number | null)[] {
  return ACCURATE_TRIALS.map((t) => {
    const row = trialOf(record, t);
    return row ? trialVolumeML(row) : null;
  });
}

/** How far past equivalence a trial went, mL: from the flask as the final reading was recorded, or else from its titre (null without a titre). */
export function overshootML(record: AttemptRecord, trial: number): number | null {
  // No titre (unfinished, or a final reading not past the initial): no endpoint.
  const row = trialOf(record, trial);
  const titre = row ? trialVolumeML(row) : null;
  if (titre === null) return null;
  const final = record.events.findLast((e) => e.type === "record_reading" && e.detail.trial === trial && e.detail.field === "finalReadingML");
  const flask = final?.detail.flaskML;
  if (typeof flask === "number") {
    const eq = typeof final?.detail.equivalenceML === "number" ? final.detail.equivalenceML : equivalenceOf(record);
    return round(flask - eq);
  }
  return round(titre - equivalenceOf(record));
}

/**
 * The averages Salty's method allows ("average the ones that agree", within
 * 0.10 mL): all three if they agree, otherwise any pair that agrees; if none
 * do, all three or the closest pair.
 */
export function acceptedAverages(titres: number[]): number[] {
  const mean = (ns: number[]) => sum(ns) / ns.length;
  if (titres.length < 2) return titres.length ? [titres[0]] : [];
  if (Math.max(...titres) - Math.min(...titres) <= 0.1 + EPS) return [mean(titres)];
  const pairs: [number, number][] = [];
  for (let i = 0; i < titres.length; i += 1) for (let j = i + 1; j < titres.length; j += 1) pairs.push([titres[i], titres[j]]);
  const agreeing = pairs.filter(([a, b]) => Math.abs(a - b) <= 0.1 + EPS);
  if (agreeing.length) return agreeing.map(mean);
  const closest = pairs.reduce((best, p) => (Math.abs(p[0] - p[1]) < Math.abs(best[0] - best[1]) ? p : best));
  return [mean(titres), mean(closest)];
}

// ---------------------------------------------------------------- typed answers

export type Dimension = "volume" | "amount" | "concentration";
/** Units the student may use, and what each is in the field's base unit (mL, mol, M). */
const UNITS: Record<Dimension, Record<string, number>> = {
  volume: { ml: 1, cm3: 1, l: 1000, dm3: 1000 },
  amount: { mol: 1, mmol: 1e-3 },
  concentration: { m: 1, "mol/l": 1, "moll-1": 1, "mol/dm3": 1, "moldm-3": 1 },
};
const SUPERSCRIPTS: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-" };

export type Quantity = {
  /** In the field's base unit (mL, mol or M); as typed if the unit is missing or not one of the field's. */
  value: number;
  /** The unit as recognized for this field, or null (missing, or wrong for the field). */
  unit: string | null;
  /** The unit as typed (trimmed), empty if none. */
  typedUnit: string;
  sigFigs: number;
  /** The place value of the last digit typed, in the base unit (e.g. 0.01 for "24.35 mL"). */
  lastPlace: number;
};

/** Reads an answer like "24.35 mL", "0.00244 mol", "2.44 × 10^-3 mol" or "0.0975 M". Null if there's no number. */
export function parseQuantity(text: string, dimension: Dimension): Quantity | null {
  const t = text
    .trim()
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]/g, (c) => SUPERSCRIPTS[c])
    .replace(/−/g, "-");
  const m = /^([+-]?)(\d*\.?\d*)(?:\s*[eE]\s*([+-]?\d+)|\s*[x×*·]\s*10\s*\^?\s*([+-]?\d+))?\s*(.*)$/.exec(t);
  if (!m || !/\d/.test(m[2])) return null;
  const [, sign, mantissa, eExp, tenExp, rest] = m;
  const exponent = Number(eExp ?? tenExp ?? 0);
  const typedUnit = rest.trim();
  const key = typedUnit.toLowerCase().replace(/[\s·.^]/g, "");
  const factor = UNITS[dimension][key];
  const raw = Number(`${sign}${mantissa}`) * 10 ** exponent;
  const decimals = mantissa.includes(".") ? mantissa.split(".")[1].length : 0;
  return {
    value: raw * (factor ?? 1),
    unit: factor === undefined ? null : typedUnit,
    typedUnit,
    sigFigs: sigFigsOf(mantissa),
    lastPlace: 10 ** (exponent - decimals) * (factor ?? 1),
  };
}

/** Significant figures in a written number (trailing zeros in a whole number without a point don't count). */
export function sigFigsOf(mantissa: string): number {
  const digits = mantissa.replace(/^[+-]/, "");
  if (digits.includes(".")) {
    const all = digits.replace(".", "").replace(/^0+/, "");
    return all.length;
  }
  return digits.replace(/^0+/, "").replace(/0+$/, "").length;
}

/** The students' own numbers, worked through their own way (see the rubric: no punishing an early slip twice). */
type Calc = { id: CalculationId; label: string; dimension: Dimension; text: string; parsed: Quantity | null };

const CALCS: { id: CalculationId; label: string; dimension: Dimension }[] = [
  { id: "average", label: "Average titre", dimension: "volume" },
  { id: "molesNaOH", label: "Moles of NaOH", dimension: "amount" },
  { id: "molesHCl", label: "Moles of HCl", dimension: "amount" },
  { id: "concentration", label: "Concentration of HCl", dimension: "concentration" },
];
const BASE_UNIT: Record<Dimension, string> = { volume: "mL", amount: "mol", concentration: "M" };

function readCalcs(record: AttemptRecord): Calc[] {
  return CALCS.map((c) => {
    const a = record.answers[ANSWER_IDS[c.id]];
    const text = a === null || a === undefined ? "" : String(a);
    return { ...c, text: text.trim(), parsed: text.trim() ? parseQuantity(text, c.dimension) : null };
  });
}

/** Close enough to the expected value: within a hundredth of a mL for the average, 1% otherwise. */
function matches(dimension: Dimension, value: number, expected: number) {
  if (dimension === "volume") return Math.abs(value - expected) <= 0.015 + EPS;
  return expected !== 0 && Math.abs(value - expected) / Math.abs(expected) <= 0.01 + EPS;
}

// ---------------------------------------------------------------- the areas

/** The five technique checks: each kind of mistake, and the events that show it. */
const TECHNIQUE: { why: string; is: (e: LabEvent) => boolean }[] = [
  { why: "Handled chemicals without goggles again after Salty's reminder", is: (e) => e.type === "salty_reaction" && e.detail.id === "no-goggles" },
  { why: "Tried to fill the burette with the stopcock open again", is: (e) => e.type === "action_refused" && e.detail.reason === "fill_stopcock_open" },
  {
    why: "Tried to read the burette again before the meniscus was on the scale",
    is: (e) => e.type === "reading_rejected" && e.detail.reason === "off_scale",
  },
  { why: "Tried to add indicator before the sample again", is: (e) => e.type === "action_refused" && e.detail.reason === "indicator_no_sample" },
  { why: "Needed another reminder to swirl near the endpoint", is: (e) => e.type === "salty_reaction" && String(e.detail.id).startsWith("keep-swirling-") },
];

function technique(record: AttemptRecord): AreaScore {
  const lost = TECHNIQUE.filter((check) => record.events.filter(check.is).length >= 2).map((check) => ({ why: check.why, points: 3 }));
  return area("technique", "Technique", 15, lost);
}

const FIELD_NAME = { initialReadingML: "initial", finalReadingML: "final" } as const;

function readings(record: AttemptRecord): AreaScore {
  const lost: AreaScore["lost"] = [];
  // Misreads in order; the first of the attempt is free.
  const misreads = record.events.filter((e) => e.type === "reading_rejected" && e.detail.reason === "misread").slice(1);
  for (const trial of ACCURATE_TRIALS) {
    for (const field of ["initialReadingML", "finalReadingML"] as const) {
      const name = `${trialName(trial)[0].toUpperCase()}${trialName(trial).slice(1)} ${FIELD_NAME[field]} reading`;
      const value = trialOf(record, trial)?.[field] ?? null;
      const last = record.events.findLast((e) => e.type === "record_reading" && e.detail.trial === trial && e.detail.field === field);
      if (value === null) {
        lost.push({ why: `${name}: not recorded`, points: 5 });
        continue;
      }
      if (last && last.detail.correct === false) {
        lost.push({ why: `${name}: recorded as ${fmt2(value)} mL, but the burette read ${fmt2(Number(last.detail.readingML))} mL`, points: 5 });
        continue;
      }
      const tries = misreads.filter((e) => e.detail.trial === trial && e.detail.field === field);
      if (tries.length) {
        const typed = tries.map((e) => e.detail.typedML).filter((v): v is number => typeof v === "number");
        const wrote = typed.length
          ? `You wrote ${typed.map((v) => `${fmt2(v)} mL`).join(", then ")}`
          : `You had ${tries.length} wrong ${tries.length === 1 ? "try" : "tries"}`;
        lost.push({
          why: `${wrote} for the ${trialName(trial)} ${FIELD_NAME[field]} reading. Reading the bottom of the meniscus at eye level gives ${fmt2(value)} mL.`,
          points: Math.min(5, 2 * tries.length),
        });
      }
    }
  }
  return area("readings", "Burette readings", 30, lost);
}

function results(record: AttemptRecord, calcs: Calc[]): AreaScore {
  const lost: AreaScore["lost"] = [];
  // Endpoint: −4 for each accurate trial more than 2 drops past equivalence.
  for (const trial of ACCURATE_TRIALS) {
    const over = overshootML(record, trial);
    if (over === null) lost.push({ why: `No endpoint for ${trialName(trial)}: it wasn't finished`, points: 4 });
    else if (over > 0.1 + EPS) lost.push({ why: `Overshot the endpoint in ${trialName(trial)} by ${fmt2(over)} mL`, points: 4 });
  }
  const endpointLost = sum(lost.map((l) => l.points));
  if (endpointLost > 10) lost[lost.length - 1].points -= endpointLost - 10;

  // Precision: the best two accurate titres.
  const titres = accurateTitres(record).filter((t): t is number => t !== null);
  if (titres.length < 2) lost.push({ why: "Precision: fewer than two accurate titres to compare", points: 10 });
  else {
    let best = Infinity;
    for (let i = 0; i < titres.length; i += 1) for (let j = i + 1; j < titres.length; j += 1) best = Math.min(best, round(Math.abs(titres[i] - titres[j])));
    if (best > 0.2 + EPS) lost.push({ why: `Your two closest titres differ by ${fmt2(best)} mL (good results agree within 0.10 mL)`, points: 10 });
    else if (best > 0.1 + EPS) lost.push({ why: `Your two closest titres differ by ${fmt2(best)} mL (good results agree within 0.10 mL)`, points: 5 });
  }

  // Accuracy: the student's own concentration against the true unknown.
  const truth = record.header.unknown.concentrationM;
  const c = calcs.find((x) => x.id === "concentration");
  if (!c?.parsed) lost.push({ why: "Accuracy: no concentration was given", points: 10 });
  else {
    const off = Math.abs(c.parsed.value - truth) / truth;
    const yours = withUnit(c);
    const why =
      off > 1 + EPS
        ? `Your concentration, ${yours}, is far from the true value (${truth.toFixed(3)} M).`
        : `Your concentration, ${yours}, is ${(off * 100).toFixed(1)}% from the true value (${truth.toFixed(3)} M).`;
    if (off > 0.1 + EPS) lost.push({ why, points: 10 });
    else if (off > 0.05 + EPS) lost.push({ why, points: 5 });
  }
  return area("results", "Results", 30, lost);
}

/** The student's answer as written, with a unit: theirs if it's one for this quantity, otherwise the base unit (what it was marked as). */
function withUnit(c: Calc): string {
  if (!c.parsed || c.parsed.unit) return c.text;
  const number = c.parsed.typedUnit ? c.text.slice(0, c.text.length - c.parsed.typedUnit.length).trim() : c.text;
  return `${number} ${BASE_UNIT[c.dimension]}`;
}

/** A value as the answer should give it: the average to 0.01 mL, the rest to 3 significant figures. */
const formatAnswer = (dimension: Dimension, v: number) => `${dimension === "volume" ? fmt2(v) : v.toPrecision(3)} ${BASE_UNIT[dimension]}`;

/** Each calculation's method, in one short phrase (it starts by naming the quantity). */
const METHOD: Record<CalculationId, string> = {
  average: "Average titre = mean of your accurate titres that agree within 0.10 mL",
  molesNaOH: "Moles of NaOH = 0.100 M × average titre in liters",
  molesHCl: "Moles of HCl = moles of NaOH (they react 1 : 1)",
  concentration: "Concentration of HCl = moles of HCl ÷ 0.02500 L",
};
/** How each answer should be written, for the sig-figs-and-units line. */
const FORMAT: Record<CalculationId, string> = {
  average: "Average titre to 0.01 mL, like the readings",
  molesNaOH: "Moles of NaOH to 3 significant figures, like 0.100 M",
  molesHCl: "Moles of HCl to 3 significant figures, like 0.100 M",
  concentration: "Concentration of HCl to 3 significant figures, like 0.100 M",
};

function calculations(record: AttemptRecord, calcs: Calc[], questions: Question[]): AreaScore {
  const lost: AreaScore["lost"] = [];
  const titres = accurateTitres(record).filter((t): t is number => t !== null);
  const own = (id: CalculationId) => calcs.find((x) => x.id === id)?.parsed ?? null;
  const toConcentration = (mol: number) => mol / (ANALYTE_VOLUME_ML / 1000);
  const toMoles = (mL: number) => (TITRANT_CONCENTRATION_M * mL) / 1000;

  // The correct values, from the student's titres, each step rounded as the
  // answer should be (0.01 mL, then 3 significant figures) before the next,
  // as a student works it, so the lines agree with each other.
  const averages = acceptedAverages(titres);
  const sf3 = (v: number) => Number(v.toPrecision(3));
  const right: Partial<Record<CalculationId, number>> = {};
  if (averages.length) {
    right.average = round(averages[0]);
    right.molesNaOH = sf3(toMoles(right.average));
    right.molesHCl = right.molesNaOH;
    right.concentration = sf3(toConcentration(right.molesHCl));
  }
  // What counts: each step worked from the student's own previous answer (or
  // the right one, if they left it out), so one slip isn't punished twice.
  const avg = own("average")?.value ?? right.average;
  const molesNaOHOwn = own("molesNaOH")?.value ?? (avg === undefined ? undefined : toMoles(avg));
  const molesHClOwn = own("molesHCl")?.value ?? molesNaOHOwn;
  const counts: Record<CalculationId, number[]> = {
    average: averages,
    molesNaOH: avg === undefined ? [] : [toMoles(avg)],
    molesHCl: molesNaOHOwn === undefined ? [] : [molesNaOHOwn],
    concentration: molesHClOwn === undefined ? [] : [toConcentration(molesHClOwn)],
  };

  for (const c of calcs) {
    const value = c.parsed?.value;
    if (value !== undefined && counts[c.id].some((e) => matches(c.dimension, value, e))) continue;
    const correct = right[c.id];
    const answer = correct === undefined ? "" : ` = ${formatAnswer(c.dimension, correct)}`;
    // Marked from an earlier wrong answer: say what would also have counted.
    const carried = counts[c.id][0];
    const also =
      carried !== undefined && correct !== undefined && !matches(c.dimension, carried, correct)
        ? ` (using your earlier answer, ${formatAnswer(c.dimension, carried)} would also have counted)`
        : "";
    const wrote = c.parsed ? `You wrote ${c.text}.` : c.text ? `You wrote "${c.text}", which isn't a number.` : "You left it blank.";
    // A blank answer also has no sig figs or unit: one line for both (4 + 1).
    lost.push({ why: `${wrote} ${METHOD[c.id]}${answer}${also}.`, points: c.parsed ? 4 : 5 });
  }

  // Sig figs and units: a point for each answer with both right.
  for (const c of calcs) {
    const q = c.parsed;
    if (!q) continue;
    const sigFigsRight = c.dimension === "volume" ? Math.abs(Math.log10(q.lastPlace / 0.01)) <= 0.01 : q.sigFigs === 3;
    if (q.unit && sigFigsRight) continue;
    const how = sigFigsRight ? `${c.label}, with its unit` : q.unit ? FORMAT[c.id] : `${FORMAT[c.id]}, with its unit`;
    lost.push({ why: `You wrote ${c.text}. ${how} = ${formatAnswer(c.dimension, q.value)}.`, points: 1 });
  }

  // Salty's questions: 5 points, split evenly.
  const each = questions.length ? 5 / questions.length : 0;
  for (const q of questions) {
    const a = record.answers[q.id];
    if (a === q.correct) continue;
    const picked = typeof a === "number" ? q.choices[a] : undefined;
    lost.push({
      why: picked === undefined ? `"${q.text}": not answered` : `"${q.text}": you chose "${picked}"; the answer is "${q.choices[q.correct]}"`,
      points: pts(each),
    });
  }
  if (!questions.length) lost.push({ why: "Salty's questions weren't asked", points: 5 });
  return area("calculations", "Calculations and questions", 25, lost);
}

function area(id: AreaId, name: string, outOf: number, lost: AreaScore["lost"]): AreaScore {
  return { id, name, outOf, lost, points: pts(Math.max(0, outOf - sum(lost.map((l) => l.points)))) };
}

/** The attempt's score out of 100 (guided mode only: null for free play). */
export function scoreAttempt(record: AttemptRecord, questions: Question[]): Score | null {
  if (record.header.mode !== "guided") return null;
  const calcs = readCalcs(record);
  const areas = [technique(record), readings(record), results(record, calcs), calculations(record, calcs, questions)];
  return { total: pts(sum(areas.map((a) => a.points))), outOf: 100, areas };
}
