// The class late and missing policy (docs/one-page-builder-design.md §8,
// §9.2). The rules themselves live in the database (private.late_points,
// private.late_score, private.practice_policy_grade); these are the same
// rules for the page's own example sentences, plus the shapes the RPCs use.

export type LateInterval = "day" | "hour";

export type LatePolicy = {
  missing_on: boolean;
  missing_percent: number;
  late_on: boolean;
  late_percent: number;
  late_interval: LateInterval;
  lowest_percent: number;
};

/** What late_policy_of returns, as the page uses it. */
export type LatePolicyState = {
  /** The policy grading uses; null if none was ever applied. */
  applied: LatePolicy | null;
  appliedAt: string | null;
  /** What the form shows: the draft, else the applied policy, else the defaults. */
  form: LatePolicy;
  /** The form isn't applied yet. */
  pending: boolean;
  /** How many grades students already have an Apply would change (null with no draft). */
  changes: number | null;
  lastApply: { appliedAt: string; gradesChanged: number } | null;
};

export const DEFAULT_LATE_POLICY: LatePolicy = {
  missing_on: false,
  missing_percent: 0,
  late_on: false,
  late_percent: 10,
  late_interval: "day",
  lowest_percent: 0,
};

/** The three things a class can do with late work (class setup and Class settings). */
export type LateChoice = "full" | "off" | "none";
export const LATE_CHOICES: [LateChoice, string, string][] = [
  ["full", "Full credit, marked Late", "The score stays as it is, and the work says Late."],
  ["off", "Take points off late work", "A percent for each day or hour it's late."],
  ["none", "No credit until you change it", "Late and missing work get 0 until you change the grade."],
];

/** What a policy does with late work. A missing grade alone leaves late work at full credit. */
export const lateChoiceOf = (p: LatePolicy): LateChoice => (p.late_on ? (p.late_percent > 0 ? "off" : "full") : p.missing_on ? "full" : "none");

/** The policy with this choice for late work. `percent` is what "Take points off" starts at. */
export function withLateChoice(p: LatePolicy, choice: LateChoice, percent = 10): LatePolicy {
  if (choice === "none") return { ...p, late_on: false, missing_on: false };
  if (choice === "full") return { ...p, late_on: true, late_percent: 0 };
  return { ...p, late_on: true, late_percent: p.late_percent > 0 ? p.late_percent : percent };
}

const num = (v: unknown, fallback: number) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

export function toLatePolicy(raw: unknown): LatePolicy {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    missing_on: r.missing_on === true,
    missing_percent: num(r.missing_percent, 0),
    late_on: r.late_on === true,
    late_percent: num(r.late_percent, 10),
    late_interval: r.late_interval === "hour" ? "hour" : "day",
    lowest_percent: num(r.lowest_percent, 0),
  };
}

export function toLatePolicyState(raw: unknown): LatePolicyState {
  const r = (raw ?? {}) as Record<string, unknown>;
  const last = r.last_apply as { applied_at?: string; grades_changed?: number } | null | undefined;
  return {
    applied: r.applied ? toLatePolicy(r.applied) : null,
    appliedAt: typeof r.applied_at === "string" ? r.applied_at : null,
    form: toLatePolicy(r.form ?? DEFAULT_LATE_POLICY),
    pending: r.pending === true,
    changes: typeof r.changes === "number" ? r.changes : null,
    lastApply: last && typeof last.applied_at === "string" ? { appliedAt: last.applied_at, gradesChanged: Number(last.grades_changed ?? 0) } : null,
  };
}

/** Whether a policy does anything (both switches off is the same as none). */
export function policyIsOn(p: LatePolicy | null): boolean {
  return Boolean(p && (p.missing_on || p.late_on));
}

/** A percent field's text → a number with at most two decimals in [min, max], or null. */
export function parsePercent(text: string, { min = 0, max = 100, aboveMin = false } = {}): number | null {
  const t = text.trim().replace(/%$/, "").trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  if (n > max || n < min || (aboveMin && n === min)) return null;
  return n;
}

/** Points off for work `msLate` milliseconds late: a part of a day or hour counts as a whole, up to 100. */
export function latePoints(p: LatePolicy, msLate: number): number {
  if (!p.late_on || msLate <= 0) return 0;
  const unit = p.late_interval === "hour" ? 3_600_000 : 86_400_000;
  return Math.min(100, Math.ceil(msLate / unit) * p.late_percent);
}

/** A score after points off: never below the lowest grade; a score already below it isn't raised. */
export function lateScore(p: LatePolicy, score: number, points: number): number {
  if (points <= 0 || score <= p.lowest_percent) return score;
  return Math.max(score - points, p.lowest_percent);
}

/**
 * Practice: only the rise after Due is reduced. `onTime` is the share by
 * Due; `rises` are [share reached, ms late] in order. Never below the lowest
 * grade when late work raised it (but not above what was reached).
 */
export function practiceGrade(p: LatePolicy, onTime: number, rises: [number, number][]): number {
  let reached = onTime;
  let total = onTime;
  for (const [pct, msLate] of rises) {
    if (pct > reached) {
      total += (pct - reached) * (1 - latePoints(p, msLate) / 100);
      reached = pct;
    }
  }
  if (reached > onTime) total = Math.max(total, Math.min(reached, p.lowest_percent));
  return Math.round(total * 100) / 100;
}

const pct = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0$/, "")}%`;

/** The examples under the form, in the design's words. */
export function policyExamples(p: LatePolicy): string[] {
  const lines: string[] = [];
  if (p.missing_on) lines.push(`Nothing handed in by Due: ${pct(p.missing_percent)} until they hand it in.`);
  if (lateChoiceOf(p) === "full") lines.push("An assessment at 90% handed in two days late: 90%, marked Late.");
  if (p.late_on && p.late_percent > 0) {
    const unit = p.late_interval === "hour" ? "hour" : "day";
    const two = lateScore(p, 90, latePoints(p, 2 * (p.late_interval === "hour" ? 3_600_000 : 86_400_000)));
    lines.push(`An assessment at 90% handed in two ${unit}s late: ${pct(two)}.`);
    const practice = practiceGrade(p, 80, [[100, 2 * (p.late_interval === "hour" ? 3_600_000 : 86_400_000)]]);
    lines.push(`Practice at 80% by Due, 100% two ${unit}s late: ${pct(practice)} (only the late part loses points).`);
  }
  return lines;
}

/** "Late −20%" style label for a grade cell; null when nothing was taken off. */
export function deductionLabel(points: number | null | undefined): string | null {
  if (!points || points <= 0) return null;
  return `Late −${Number.isInteger(points) ? points : points.toFixed(1)}%`;
}

/** "Apply to 14 grades" / "Apply to 1 grade" / "Apply" (nothing changes yet). */
export function applyLabel(changes: number | null): string {
  if (!changes) return "Apply";
  return `Apply to ${changes} ${changes === 1 ? "grade" : "grades"}`;
}
