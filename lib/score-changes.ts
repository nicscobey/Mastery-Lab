// Fill in empty scores and curve scores (docs/grade-changes-design.md). The
// score itself is never changed: a change sits beside it, and this works out
// what counts. Pure functions, safe in client components.

/** `filled`: the score given while there's no real one. `curve`: added to a real one. Percents. */
export type ScoreChange = { filled: number | null; curve: { add: number; over: boolean } | null };

const EMPTY = new Set(["missing", "not_started", "in_progress", "score_pending", "late_score_pending"]);
/** No real score yet, so a filled-in one counts. */
export const noScore = (status: string) => EMPTY.has(status);

const round = (n: number) => Math.round(n * 100) / 100;

/** A curved score: never lower than it was, and never over 100% unless that's allowed. */
export const curved = (score: number, add: number, over: boolean) => round(over ? score + add : Math.max(score, Math.min(100, score + add)));

/**
 * What a score counts as with its change. A real score always takes over from
 * a filled-in one. `lateScore`: late work's own score, for a class with no late
 * policy, where late work otherwise counts as 0: it takes over too.
 */
export function withChange(grade: number | null, status: string, change: ScoreChange | null | undefined, lateScore: number | null = null): number | null {
  if (!change || status === "excused" || status === "score_hidden") return grade;
  if (noScore(status)) return change.filled ?? grade;
  const real = change.filled !== null && status === "late" && lateScore !== null ? Math.max(grade ?? 0, lateScore) : grade;
  return real === null || !change.curve ? real : curved(real, change.curve.add, change.curve.over);
}

// ---------------------------------------------------------------------------
// The previews

/** One student's score on an item, as Fill in and Curve need it. */
export type ScoreRow = {
  id: string;
  name: string;
  status: string;
  /** What counts now, changes included; null when nothing does. */
  now: number | null;
  /** The real score, without a curve; null without one. */
  score: number | null;
  change: ScoreChange | null;
};
export type NewScore = { id: string; name: string; from: number | null; to: number };

export type FillWho = "missing" | "all";
/** Who gets the score. Work that's open, or waiting to be graded, isn't empty. */
export function toFill(rows: ScoreRow[], who: FillWho, percent: number | null): NewScore[] {
  if (percent === null) return [];
  return rows
    .filter((r) => (r.status === "missing" || (who === "all" && r.status === "not_started")) && r.change?.filled !== percent)
    .map((r) => ({ id: r.id, name: r.name, from: r.now, to: percent }));
}

export type Curve = { by: "add"; add: number | null } | { by: "top" };
/** What a curve adds; null when there's nothing to add. "top": what the highest score lost. */
export function curveAdd(rows: ScoreRow[], curve: Curve): number | null {
  if (curve.by === "add") return curve.add !== null && curve.add > 0 ? round(curve.add) : null;
  const scores = rows.flatMap((r) => (r.score === null ? [] : [r.score]));
  const lost = scores.length > 0 ? round(100 - Math.max(...scores)) : 0;
  return lost > 0 ? lost : null;
}
/** Every real score, always from the real one, so curving twice never adds up. */
export function toCurve(rows: ScoreRow[], curve: Curve, over: boolean): NewScore[] {
  const add = curveAdd(rows, curve);
  if (add === null) return [];
  return rows.flatMap((r) => (r.score === null ? [] : [{ id: r.id, name: r.name, from: r.now, to: curved(r.score, add, over) }]));
}

/** A typed number, or null when it isn't one from 0 to `max`. */
export function readScore(text: string, max: number): number | null {
  const n = Number(text);
  return text.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= max ? n : null;
}
/** Points as a percent of what the item is worth. */
export const toPercent = (n: number, unit: "percent" | "points", worth: number) => round(unit === "points" ? (n * 100) / worth : n);
