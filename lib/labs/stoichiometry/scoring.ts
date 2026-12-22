import type { ModelEvent } from "@/lib/labs/core/model";
import { area, pts, questionsScore, sum, techniqueCheck, type Area, type Lost } from "@/lib/labs/core/scoring/blocks";
import { CONSTANT_MASS_G, NACL_MOLAR_MASS, RATIO_CHOICES, ratioIndex, variantById, type VariantId } from "./constants";
import type { Rows } from "./model";

// The stoichiometry lab's rubric (docs/labs/stoichiometry-lab.md §8), from
// the shared scoring blocks. Out of 100: technique 30, readings 15, result
// 20, calculations and questions 35. The screens never compute points:
// only this module reads the record.

export const SCORING_VERSION = "1.0.0";

export type AnswerValue = string | number | null;
/** What scoring reads: the log, the data table, and the answers by id. */
export type StoichRecord = { events: ModelEvent[]; rows: Rows; answers: Record<string, AnswerValue> };

export type Question = { id: string; text: string; choices: string[]; correct: number };
export const QUESTIONS: Question[] = [
  {
    id: "q-limiting",
    text: "Which reactant was the limiting reactant, and how do you know?",
    choices: [
      "The carbonate: acid went in until the fizzing stopped, so acid was left over",
      "The hydrochloric acid: it was used up first",
      "Neither: they ran out at the same moment",
    ],
    correct: 0,
  },
  {
    id: "q-damp",
    text: "If the salt was still a little damp when you weighed it, your percent yield would come out…",
    choices: ["Too high: the water adds mass", "Too low: the water hides some salt", "The same: water doesn't count"],
    correct: 0,
  },
];

/** Answer ids for the calculations (the ratio is an index into RATIO_CHOICES). */
export const ANSWER_IDS = {
  molesCarbonate: "moles_carbonate",
  ratio: "mole_ratio",
  molesSalt: "moles_nacl",
  theoretical: "theoretical_yield",
  percentYield: "percent_yield",
} as const;

// ---------------------------------------------------------------- the student's own data

/** From the data table: the carbonate's mass, the salt's (the last dry weighing), and the yield those give. */
export function ownResults(rows: Rows, variant: VariantId) {
  const v = variantById(variant)!;
  const carbonateG = rows.dishG !== null && rows.dishCarbonateG !== null ? rows.dishCarbonateG - rows.dishG : null;
  const last = rows.dryG.at(-1);
  const saltG = rows.dishG !== null && last !== undefined ? last - rows.dishG : null;
  const molesCarbonate = carbonateG !== null && carbonateG > 0 ? carbonateG / v.molarMass : null;
  const molesSalt = molesCarbonate !== null ? molesCarbonate * v.saltPer : null;
  const theoreticalG = molesSalt !== null ? molesSalt * NACL_MOLAR_MASS : null;
  const percentYield = theoreticalG !== null && saltG !== null ? (saltG / theoreticalG) * 100 : null;
  return { carbonateG, saltG, molesCarbonate, molesSalt, theoreticalG, percentYield };
}

// ---------------------------------------------------------------- reading a typed answer

/** "0.0238 mol" → its number, how it was written, and its unit (lowercase, no spaces). */
export function parseAnswer(text: string): { value: number; digits: string; unit: string } | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:[x×]\s*10\^?\s*([+-]?\d+))?\s*(.*?)\s*$/.exec(text);
  if (!m) return null;
  const value = Number(m[1]) * (m[2] ? 10 ** Number(m[2]) : 1);
  return Number.isFinite(value) ? { value, digits: m[1].replace(/^[+-]/, ""), unit: m[3].toLowerCase().replace(/\s+/g, "") } : null;
}

/** Significant figures as written ("0.0238" → 3, "1.40" → 3, "120" → 2). */
export function sigFigs(digits: string): number {
  const [whole, frac = ""] = digits.split(".");
  if (digits.includes(".")) return (whole.replace(/^0+/, "") + frac).replace(/^0+/, "").length || 1;
  return whole.replace(/^0+/, "").replace(/0+$/, "").length || 1;
}
const decimals = (digits: string) => (digits.includes(".") ? digits.split(".")[1].length : 0);

export type Kind = "mol" | "g" | "percent";
const UNITS: Record<Kind, string[]> = { mol: ["mol", "mole", "moles"], g: ["g", "gram", "grams"], percent: ["%", "percent"] };

/** Is a typed answer right: the number (within 0.5 %, or right as rounded), the unit, and 3 or 4 significant figures. */
export function judge(text: AnswerValue, expected: number | null, kind: Kind): { number: boolean; unit: boolean; precision: boolean } {
  const a = typeof text === "string" ? parseAnswer(text) : null;
  if (!a || expected === null || !Number.isFinite(expected)) return { number: false, unit: false, precision: false };
  const leeway = kind === "percent" ? 0.15 : Math.abs(expected) * 0.005;
  const rounding = 0.5 * 10 ** -decimals(a.digits);
  const number = Math.abs(a.value - expected) <= Math.max(leeway, kind === "percent" ? rounding : Math.min(rounding, Math.abs(expected) * 0.02)) + 1e-12;
  const unit = UNITS[kind].includes(a.unit);
  const precision = [3, 4].includes(sigFigs(a.digits));
  return { number, unit, precision };
}

/** A typed number, or null. */
const typed = (v: AnswerValue) => (typeof v === "string" ? (parseAnswer(v)?.value ?? null) : null);

/**
 * What each calculation should be, from the student's own data and their
 * own earlier answers (so one slip isn't counted again at every later step).
 */
export function expectedAnswers(rows: Rows, variant: VariantId, answers: Record<string, AnswerValue>) {
  const own = ownResults(rows, variant);
  const v = variantById(variant)!;
  const molesCarbonate = own.molesCarbonate;
  const theirMoles = typed(answers[ANSWER_IDS.molesCarbonate] ?? null) ?? molesCarbonate;
  const ratioPicked = typeof answers[ANSWER_IDS.ratio] === "number" ? (answers[ANSWER_IDS.ratio] as number) : null;
  // Their ratio, if they picked one (1 : 2 means 2 NaCl per carbonate; 2 : 1 means half).
  const saltPer = ratioPicked === 0 ? 1 : ratioPicked === 1 ? 2 : ratioPicked === 2 ? 0.5 : v.saltPer;
  const molesSalt = theirMoles !== null ? theirMoles * saltPer : null;
  const theirSalt = typed(answers[ANSWER_IDS.molesSalt] ?? null) ?? molesSalt;
  const theoretical = theirSalt !== null ? theirSalt * NACL_MOLAR_MASS : null;
  const theirTheoretical = typed(answers[ANSWER_IDS.theoretical] ?? null) ?? theoretical;
  const percentYield = theirTheoretical && own.saltG !== null ? (own.saltG / theirTheoretical) * 100 : null;
  return { molesCarbonate, ratio: ratioIndex(v), molesSalt, theoretical, percentYield };
}

// ---------------------------------------------------------------- the rubric

export type AreaId = "technique" | "readings" | "result" | "calculations";
export type Score = { total: number; outOf: 100; version: string; areas: Area<AreaId>[] };

const TECHNIQUE: { type: string; why: string }[] = [
  { type: "no_goggles", why: "Goggles: reminded more than once" },
  { type: "heated_on_high", why: "Medium heat: heated the liquid on High more than once" },
  { type: "hot_by_hand", why: "Tongs: picked up the hot dish by hand more than once" },
  { type: "weighed_hot", why: "Cool before weighing: tried to weigh it hot more than once" },
];

/** The readings that score: the dish, dish + carbonate, the first dry weighing and the last one. */
const READINGS = [
  { key: "dish:0", name: "Empty dish", points: 3.75 },
  { key: "dish_carbonate:0", name: "Dish and carbonate", points: 3.75 },
  { key: "dry:first", name: "Dish and salt, first heating", points: 3.75 },
  { key: "dry:last", name: "Dish and salt, last heating", points: 3.75 },
];
const REJECTION_COST = 2;

function readingsLost(record: StoichRecord): Lost[] {
  const lost: Lost[] = [];
  const r = record.rows;
  const lastIndex = r.dryG.length - 1;
  const keyOf = (e: ModelEvent) => {
    const f = e.detail.field as string;
    if (f !== "dry") return `${f}:0`;
    return e.detail.index === 0 ? "dry:first" : "dry:last";
  };
  const has: Record<string, boolean> = {
    "dish:0": r.dishG !== null,
    "dish_carbonate:0": r.dishCarbonateG !== null,
    "dry:first": r.dryG.length >= 1,
    "dry:last": lastIndex >= 1,
  };
  // The first rejected reading is free; each later one costs 2 from its reading.
  const rejected = record.events.filter((e) => e.type === "reading_rejected").slice(1);
  for (const reading of READINGS) {
    if (!has[reading.key]) {
      lost.push({ why: `${reading.name}: not recorded`, points: reading.points });
      continue;
    }
    const n = rejected.filter((e) => keyOf(e) === reading.key).length;
    if (n) lost.push({ why: `${reading.name}: ${n} more ${n === 1 ? "reading" : "readings"} not accepted`, points: Math.min(reading.points, n * REJECTION_COST) });
  }
  return lost;
}

/** The score (guided only), from the record and the attempt's carbonate. */
export function scoreAttempt(record: StoichRecord, r: { variant: VariantId }): Score {
  const tech: Lost[] = TECHNIQUE.map((t) => techniqueCheck(record.events, { why: t.why, is: (e) => e.type === t.type }, 5)).filter((l): l is Lost => l !== null);
  // Acid: until the fizzing stopped, and not far past it.
  const early = record.events.filter((e) => e.type === "acid_stopped_early").length;
  const tooMuch = record.events.some((e) => e.type === "too_much_acid");
  if (early >= 2) tech.push({ why: "Acid until the fizzing stops: started heating while it was still fizzing more than once", points: 5 });
  else if (tooMuch) tech.push({ why: "Acid until the fizzing stops: added over twice the acid needed", points: 5 });
  // Constant mass: the last two dry weighings within 0.02 g.
  const d = record.rows.dryG;
  if (d.length < 2) tech.push({ why: "Constant mass: weighed the salt only once", points: 5 });
  else if (Math.abs(d[d.length - 1] - d[d.length - 2]) > CONSTANT_MASS_G + 1e-9) tech.push({ why: "Constant mass: your last two weighings differ by more than 0.02 g", points: 5 });
  const technique = area<AreaId>("technique", "Technique", 30, tech);

  const readings = area<AreaId>("readings", "Readings", 15, readingsLost(record));

  const own = ownResults(record.rows, r.variant);
  const res: Lost[] = [];
  if (own.percentYield === null) res.push({ why: "Percent yield: not every mass recorded", points: 20 });
  else {
    const y = own.percentYield;
    const shown = `${y.toFixed(1)} %`;
    if (y >= 95 - 1e-9 && y <= 101 + 1e-9) {
      // Full marks.
    } else if ((y >= 90 && y < 95) || (y > 101 && y <= 104)) res.push({ why: `Percent yield: ${shown} (95–101 % is full marks)`, points: 10 });
    else res.push({ why: `Percent yield: ${shown}, far from 100 %`, points: 20 });
  }
  const result = area<AreaId>("result", "Result", 20, res);

  // Calculations, each from the student's own data and earlier answers; then the questions.
  const calc: Lost[] = [];
  let style = 0;
  const ex = expectedAnswers(record.rows, r.variant, record.answers);
  const mark = (id: string, expected: number | null, kind: Kind, name: string) => {
    const text = record.answers[id] ?? null;
    const j = judge(text, expected, kind);
    if (!j.number) calc.push({ why: `${name}: ${typeof text === "string" && parseAnswer(text) ? "the number is off" : "no answer"}`, points: 4 });
    if (!j.unit || !j.precision) style += 1;
  };
  mark(ANSWER_IDS.molesCarbonate, ex.molesCarbonate, "mol", "Moles of carbonate");
  const picked = record.answers[ANSWER_IDS.ratio];
  if (picked !== ex.ratio) {
    calc.push({ why: typeof picked === "number" ? `Mole ratio: you chose ${RATIO_CHOICES[picked] ?? "?"}; the equation gives ${RATIO_CHOICES[ex.ratio]}` : "Mole ratio: not chosen", points: 4 });
  }
  mark(ANSWER_IDS.molesSalt, ex.molesSalt, "mol", "Moles of NaCl");
  mark(ANSWER_IDS.theoretical, ex.theoretical, "g", "Theoretical yield");
  mark(ANSWER_IDS.percentYield, ex.percentYield, "percent", "Percent yield");
  if (style) calc.push({ why: `Units and significant figures: ${style} ${style === 1 ? "answer" : "answers"} off`, points: Math.min(5, style * 1.25) });
  calc.push(...questionsScore(QUESTIONS, record.answers, 10));
  const calculations = area<AreaId>("calculations", "Calculations and questions", 35, calc);

  const areas = [technique, readings, result, calculations];
  return { total: pts(sum(areas.map((a) => a.points))), outOf: 100, version: SCORING_VERSION, areas };
}

// ---------------------------------------------------------------- Check my answers

/** The calculations the notebook asks for, in order. The ratio is a choice; the rest are typed. */
export const CALCULATIONS: { id: string; label: string; kind: Kind | "ratio"; hint: string }[] = [
  { id: ANSWER_IDS.molesCarbonate, label: "Moles of carbonate", kind: "mol", hint: "Its mass ÷ its molar mass, to 3 significant figures, in mol." },
  { id: ANSWER_IDS.ratio, label: "Mole ratio, carbonate : NaCl", kind: "ratio", hint: "Read it from the balanced equation's numbers in front." },
  { id: ANSWER_IDS.molesSalt, label: "Moles of NaCl expected", kind: "mol", hint: "Moles of carbonate × the ratio." },
  { id: ANSWER_IDS.theoretical, label: "Theoretical yield of NaCl", kind: "g", hint: "Moles of NaCl × 58.44 g/mol." },
  { id: ANSWER_IDS.percentYield, label: "Percent yield", kind: "percent", hint: "Actual ÷ theoretical × 100. Your actual yield is your last weighing minus the dish." },
];

/** What "Check my answers" finds for one calculation (the screens show this; only scoreAttempt gives points). */
export function checkAnswer(
  id: string,
  rows: Rows,
  variant: VariantId,
  answers: Record<string, AnswerValue>,
): { right: boolean; off: "number" | "unit" | "sigfigs" | null } {
  const calc = CALCULATIONS.find((c) => c.id === id);
  if (!calc) return { right: false, off: "number" };
  const ex = expectedAnswers(rows, variant, answers);
  if (calc.kind === "ratio") return answers[id] === ex.ratio ? { right: true, off: null } : { right: false, off: "number" };
  const expected =
    id === ANSWER_IDS.molesCarbonate ? ex.molesCarbonate : id === ANSWER_IDS.molesSalt ? ex.molesSalt : id === ANSWER_IDS.theoretical ? ex.theoretical : ex.percentYield;
  const j = judge(answers[id] ?? null, expected, calc.kind);
  if (!j.number) return { right: false, off: "number" };
  if (!j.unit) return { right: false, off: "unit" };
  if (!j.precision) return { right: false, off: "sigfigs" };
  return { right: true, off: null };
}
