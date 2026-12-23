// Number answers (docs/number-and-picture-questions-design.md, Part 1;
// docs/review/number-answers.md). What a student types, read into the one
// plain form the database accepts ("-0.250e3": an optional minus, digits,
// an optional point and digits, an optional e and exponent) plus a unit; and
// the same check the database makes (private.check_number_spec), for the
// editor's window line and its live hints. Exact decimals throughout
// (BigInt), never floating point. Safe in the browser and on the server.
// lib/test/number-answer-cases.json holds the cases both sides are tested on.

import { unitParts, type UnitParts } from "@/lib/units";

export type OffPart = "number" | "sig_figs" | "units";
export type ToleranceKind = "exact" | "absolute" | "percent" | "range";

/** One accepted answer. Numbers are strings in the plain form. */
export type NumberAnswer =
  | { kind: "exact"; written: string }
  | { kind: "absolute" | "percent"; written: string; tolerance: string }
  | { kind: "range"; low: string; high: string };

/** A number question's key, as the editor saves it (create_number_question's p_number). */
export type NumberSpec = {
  answers: NumberAnswer[];
  sig_figs: number | null;
  unit: string | null;
  unit_aliases: string[];
  /** Accept the same amount in other units (250. mL for 0.250 L). Missing is off. */
  convert_units?: boolean;
  /** On a test: the share (0 to 100) the right number earns when its units or sig figs are off. Missing is 0. */
  part_percent?: number;
};

/** What a student sees after answering: the first answer and the unit. */
export type ShownAnswer = { written: string | null; kind: ToleranceKind; low: string | null; high: string | null; unit: string | null };

// ---------------------------------------------------------------------------
// Exact decimals: value = m × 10^e.

export type Dec = { m: bigint; e: number };

const PLAIN = /^(-?)(\d+)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/;

/** The plain form's value, or null. */
export function decOf(plain: string): Dec | null {
  const p = PLAIN.exec(plain);
  if (!p) return null;
  const exp = p[4] ? Number(p[4]) : 0;
  if (Math.abs(exp) > 400) return null;
  const frac = p[3] ?? "";
  const m = BigInt(`${p[1]}${p[2]}${frac}`);
  return { m, e: exp - frac.length };
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const e = Math.min(a.e, b.e);
  return [a.m * BigInt(10) ** BigInt(a.e - e), b.m * BigInt(10) ** BigInt(b.e - e), e];
}
const cmp = (a: Dec, b: Dec) => {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
};
const sub = (a: Dec, b: Dec): Dec => {
  const [x, y, e] = align(a, b);
  return { m: x - y, e };
};
const add = (a: Dec, b: Dec): Dec => {
  const [x, y, e] = align(a, b);
  return { m: x + y, e };
};
const mul = (a: Dec, b: Dec): Dec => ({ m: a.m * b.m, e: a.e + b.e });
const abs = (a: Dec): Dec => ({ m: a.m < BigInt(0) ? -a.m : a.m, e: a.e });
/** Exact decimal arithmetic for other modules (the Canvas import's windows). */
export const decCompare = cmp;
export const decMinus = sub;
export const decTimes = mul;

/** A decimal written out plainly ("0.2475", "1200", "-3.5"), trailing zeros after the point dropped. */
export function decText(d: Dec): string {
  let m = d.m;
  let e = d.e;
  while (e < 0 && m % BigInt(10) === BigInt(0) && m !== BigInt(0)) {
    m /= BigInt(10);
    e += 1;
  }
  const neg = m < BigInt(0);
  let digits = (neg ? -m : m).toString();
  if (e >= 0) return `${neg ? "-" : ""}${digits}${"0".repeat(e)}`;
  const places = -e;
  if (digits.length <= places) digits = "0".repeat(places - digits.length + 1) + digits;
  const out = `${digits.slice(0, digits.length - places)}.${digits.slice(digits.length - places)}`;
  return `${neg && m !== BigInt(0) ? "-" : ""}${out}`;
}

// ---------------------------------------------------------------------------
// Reading what a student types

const SUPERSCRIPT: Record<string, string> = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "⁺": "+" };

export type Reading = { plain: string; unit: string | null };

/**
 * Reads a typed number (and an optional "× 10^" box) into the plain form,
 * splitting off a unit typed after it. Null when it can't be read: never a
 * guess. Accepts 6.02e23, 6.02E23, 6.02x10^23, 6.02*10^23, 6.02 × 10²³,
 * 10^-3, .5, a minus (− too), and commas only as thousands groups (1,250).
 */
export function readNumber(text: string, exponentBox = ""): Reading | null {
  const s = text
    // 10³ is 10^3, never 103.
    .replace(/(10)\s*(?=[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺])/g, "$1^")
    .normalize("NFKC")
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (c) => SUPERSCRIPT[c] ?? c)
    .replace(/[−–]/g, "-")
    .trim();
  if (!s || s.length > 100) return null;
  // A power of ten on its own: 10^-3 is 1 × 10^-3.
  const typed = s.replace(/^([+-]?)\s*10\s*\^(?=\s*[+-]?\d)/, "$11 x 10^");
  const m = /^([+-]?)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?|\.\d+)(?:\s*[eE]\s*([+-]?\d+)|\s*[x×*·]\s*10\s*\^?\s*([+-]?\d+))?(.*)$/.exec(typed);
  if (!m) return null;
  const sign = m[1];
  let mantissa = m[2];
  const expTyped = m[3] ?? m[4];
  const rest = m[5].trim();
  // A unit is letters (and / ^ ° µ digits after a letter); anything else after the number isn't readable.
  if (rest && !/^[A-Za-zµμΩÅ°%][A-Za-z0-9µμΩÅ°/^·.*\- ]*$/.test(rest)) return null;
  if (mantissa.includes(",")) {
    // Commas only as thousands groups ("1,250"; never "1,25").
    mantissa = mantissa.replace(/,/g, "");
  }
  if (mantissa.startsWith(".")) mantissa = `0${mantissa}`;
  const box = exponentBox.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]/g, (c) => SUPERSCRIPT[c] ?? c).replace(/[−–]/g, "-").trim();
  if (box && !/^[+-]?\d{1,3}$/.test(box)) return null;
  if (box && expTyped !== undefined) return null;
  const expText = box || expTyped;
  const exp = expText === undefined ? 0 : Number(expText);
  if (!Number.isFinite(exp) || Math.abs(exp) > 400) return null;
  // Leading zeros before other digits don't change the value or sig figs.
  mantissa = mantissa.replace(/^0+(?=\d)/, "");
  const plain = `${sign === "-" ? "-" : ""}${mantissa}${exp !== 0 ? `e${exp}` : ""}`;
  if (plain.length > 100 || !decOf(plain)) return null;
  return { plain, unit: rest ? rest.replace(/\s+/g, " ") : null };
}

/** The ± key: changes the sign of the power when the text ends in one ("6 × 10^2"), or else of the number. */
export function flipSign(text: string): string {
  const power = /^(.*(?:\^|\d\s*[eE]))\s*([-−+]?)(\d*)\s*$/.exec(text);
  const [before, sign, after] = power ? [power[1], power[2], power[3]] : ["", ...(/^\s*([-−+]?)(.*)$/.exec(text) ?? ["", "", ""]).slice(1)];
  return `${before}${sign === "-" || sign === "−" ? "" : "-"}${after}`;
}

/** The × 10ⁿ key in a box with no box of its own for the power. */
export const addPower = (text: string) => (/\^|[eE]/.test(text) ? text : `${text.trim()}${text.trim() && !/^[-−+]$/.test(text.trim()) ? " × " : ""}10^`);

/** The plain form shown to people: "6.02 × 10²³", "0.250", "-1200." */
export function showNumber(plain: string): string {
  const p = PLAIN.exec(plain);
  if (!p) return plain;
  const mant = `${p[1] === "-" ? "−" : ""}${p[2]}${p[3] !== undefined ? `.${p[3]}` : ""}`;
  if (!p[4]) return mant;
  const sup = String(Number(p[4]))
    .split("")
    .map((c) => Object.keys(SUPERSCRIPT).find((k) => SUPERSCRIPT[k] === c) ?? c)
    .join("");
  return `${mant} × 10${sup}`;
}

/** "The answer: 0.250 M" (or "between 2 and 3 M"). */
export function shownAnswerText(a: ShownAnswer): string {
  const unit = a.unit ? ` ${a.unit}` : "";
  if (a.kind === "range" && a.low !== null && a.high !== null) {
    return `between ${showNumber(plainOfDb(a.low))} and ${showNumber(plainOfDb(a.high))}${unit}`;
  }
  return `${a.written ? showNumber(a.written) : ""}${unit}`;
}

/** A number the database wrote out (numeric::text, maybe "1.5" or "-0.25") as the plain form. */
function plainOfDb(text: string): string {
  return text.startsWith(".") ? `0${text}` : text.replace(/^-\./, "-0.");
}

// ---------------------------------------------------------------------------
// Significant figures and units (as private.number_sig_figs, unit_matches)

/** Sig figs as written: leading zeros never count; trailing zeros only after a point. */
export function sigFigs(plain: string): number | null {
  if (!decOf(plain)) return null;
  const mant = plain.split("e")[0].replace(/^-/, "");
  const digits = mant.replace(".", "").replace(/^0+/, "");
  if (digits === "") return Math.max(1, (mant.split(".")[1] ?? "").length);
  if (mant.includes(".")) return digits.length;
  return Math.max(1, digits.replace(/0+$/, "").length);
}

const squash = (s: string) => s.trim().replace(/\s+/g, " ");

const decimal = (t: string): Dec => decOf(t)!;

/** What to multiply a typed amount and the key by to compare them, or null when the units aren't of one kind. */
function unitScale(typed: UnitParts | null, unit: UnitParts | null): { typed: Dec; key: Dec } | null {
  if (!typed || !unit || typed.kind !== unit.kind) return null;
  return { typed: mul(decimal(typed.top), decimal(unit.bottom)), key: mul(decimal(unit.top), decimal(typed.bottom)) };
}

/** Two spellings of the same unit: L and liters, mol/L and M, cm³ and mL. */
function sameUnit(a: string, b: string): boolean {
  const scale = unitScale(unitParts(a), unitParts(b));
  return !!scale && cmp(scale.typed, scale.key) === 0;
}

/** STEMwise can convert this unit to others. */
export function canConvert(unit: string): boolean {
  const u = unitParts(unit);
  return !!u && !["celsius", "kelvin", "fahrenheit"].includes(u.kind);
}

/**
 * The teacher's unit, one of its other spellings, or a spelling STEMwise
 * knows for either. Case matters ("mL" isn't "ML") except in words.
 */
export function unitMatches(typed: string | null, unit: string, aliases: string[]): boolean {
  const t = squash(typed ?? "");
  return [unit, ...aliases].some((a) => {
    const s = squash(a);
    return t === s || sameUnit(t, s) || (/^[a-z]{3,}( [a-z]+)*$/.test(a.trim()) && t.toLowerCase() === a.trim());
  });
}

// ---------------------------------------------------------------------------
// The check (as private.check_number_spec)

export type CheckResult = { isCorrect: boolean; offPart: OffPart | null };

const ONE: Dec = { m: BigInt(1), e: 0 };

/** A value inside an accepted answer's window. `scale` multiplies the key (to compare amounts in two units exactly). */
export function inWindow(v: Dec, a: NumberAnswer, scale: Dec = ONE): boolean {
  const scaled = (t: string) => {
    const d = decOf(t);
    return d && mul(d, scale);
  };
  if (a.kind === "range") {
    const lo = scaled(a.low);
    const hi = scaled(a.high);
    return !!lo && !!hi && cmp(v, lo) >= 0 && cmp(v, hi) <= 0;
  }
  const key = scaled(a.written);
  if (!key) return false;
  if (a.kind === "exact") return cmp(v, key) === 0;
  const tol = decOf(a.tolerance);
  if (!tol) return false;
  const diff = abs(sub(v, key));
  if (a.kind === "absolute") return cmp(diff, mul(tol, scale)) <= 0;
  // |v − key| × 100 ≤ |key| × tolerance
  return cmp(mul(diff, { m: BigInt(100), e: 0 }), mul(abs(key), tol)) <= 0;
}

/** The database's check, here. Throws on a typed answer that isn't the plain form. */
export function checkNumber(spec: NumberSpec, plain: string, unit: string | null): CheckResult {
  const v = decOf(plain);
  if (!v || plain.length > 100) throw new Error("unreadable");
  // The same amount in another unit counts as the number and the unit both right.
  const scale = spec.convert_units && spec.unit !== null && unit ? unitScale(unitParts(unit), unitParts(spec.unit)) : null;
  const converted = !!scale && spec.answers.some((a) => inWindow(mul(v, scale.typed), a, scale.key));
  if (!converted && !spec.answers.some((a) => inWindow(v, a))) return { isCorrect: false, offPart: "number" };
  if (spec.sig_figs !== null && sigFigs(plain) !== spec.sig_figs) return { isCorrect: false, offPart: "sig_figs" };
  if (spec.unit !== null && !converted && !unitMatches(unit, spec.unit, spec.unit_aliases)) return { isCorrect: false, offPart: "units" };
  return { isCorrect: true, offPart: null };
}

/** A decimal for people: plain when short, else "6.01 × 10²³". */
export function decShow(d: Dec): string {
  const text = decText(d);
  if (text.replace(/^-/, "").length <= 12) return text.replace(/^-/, "−");
  // Scientific: the significant digits and the exponent.
  const neg = d.m < BigInt(0);
  let m = neg ? -d.m : d.m;
  let e = d.e;
  while (m % BigInt(10) === BigInt(0) && m !== BigInt(0)) {
    m /= BigInt(10);
    e += 1;
  }
  const ds = m.toString();
  const exp = e + ds.length - 1;
  const mant = ds.length > 1 ? `${ds[0]}.${ds.slice(1, 7)}` : ds;
  return showNumber(`${neg ? "-" : ""}${mant}e${exp}`);
}

/** "accepts 0.2475 to 0.2525" (or "accepts exactly 0.25"), or null when the answer isn't complete. */
export function windowText(a: NumberAnswer): string | null {
  if (a.kind === "range") {
    const lo = decOf(a.low);
    const hi = decOf(a.high);
    if (!lo || !hi) return null;
    return cmp(lo, hi) > 0 ? null : `accepts ${decShow(lo)} to ${decShow(hi)}`;
  }
  const key = decOf(a.written);
  if (!key) return null;
  if (a.kind === "exact") return `accepts exactly ${decShow(key)}`;
  const tol = decOf(a.tolerance);
  if (!tol || tol.m < BigInt(0)) return null;
  const width = a.kind === "absolute" ? tol : mul(abs(key), mul(tol, { m: BigInt(1), e: -2 }));
  return `accepts ${decShow(sub(key, width))} to ${decShow(add(key, width))}`;
}

/** The hint after a wrong answer, in the design's order. */
export function hintFor(off: OffPart | null): string {
  if (off === "sig_figs") return "Your number is right. Check your significant figures.";
  if (off === "units") return "Your number is right. Check your units.";
  return "Not quite.";
}

/** A saved accepted answer (a question_number_keys row) as the editor's NumberAnswer. */
export function numberAnswerOf(k: {
  tolerance_kind: string;
  written: string | null;
  tolerance: number | string | null;
  low: number | string | null;
  high: number | string | null;
}): NumberAnswer {
  const plain = (v: number | string | null) => {
    const d = v === null ? null : decOf(String(v));
    return d ? decText(d) : String(v ?? "");
  };
  if (k.tolerance_kind === "range") return { kind: "range", low: plain(k.low), high: plain(k.high) };
  if (k.tolerance_kind === "exact") return { kind: "exact", written: k.written ?? "" };
  return { kind: k.tolerance_kind === "absolute" ? "absolute" : "percent", written: k.written ?? "", tolerance: plain(k.tolerance) };
}

/** The key in one line for the question list: "0.250 (accepts 0.2475 to 0.2525) · 3 significant figures · units: M or mol/L". */
export function numberKeySummary(spec: NumberSpec): string {
  const answers = spec.answers.map((a) => {
    const w = windowText(a);
    if (a.kind === "range") return w ?? "";
    return `${showNumber(a.written)}${w && a.kind !== "exact" ? ` (${w})` : a.kind === "exact" ? " exactly" : ""}`;
  });
  const parts = [`Answer: ${answers.join(" or ")}`];
  if (spec.sig_figs !== null) parts.push(`${spec.sig_figs} significant ${spec.sig_figs === 1 ? "figure" : "figures"}`);
  if (spec.unit) parts.push(`units: ${[spec.unit, ...spec.unit_aliases].join(" or ")}${spec.convert_units ? ", or the same amount in other units" : ""}`);
  if (spec.part_percent) parts.push(`the right number with ${spec.unit ? (spec.sig_figs !== null ? "the units or significant figures" : "the units") : "the significant figures"} off earns ${spec.part_percent}% on tests`);
  return parts.join(" · ");
}

/** An accepted answer as "The answer: …" shows it (the first answer, with the unit). */
export function shownOf(a: NumberAnswer, unit: string | null): ShownAnswer {
  return a.kind === "range"
    ? { written: null, kind: "range", low: a.low, high: a.high, unit }
    : { written: a.written, kind: a.kind, low: null, high: null, unit };
}

export const CANT_READ = "STEMwise can't read that as a number. Try 0.025 or 2.5 × 10^-2.";
