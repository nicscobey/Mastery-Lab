// Fill in empty scores, curve scores, and type scores and statuses in the
// gradebook (docs/grade-changes-design.md, docs/gradebook-typing-design.md).
// The score itself is never changed: a change sits beside it, and this works
// out what counts. Pure functions, safe in client components.

/**
 * A status the teacher picked. "none" takes away one STEMwise gave.
 * `percent`: late, the points taken off; missing, what it counts as with no
 * score. `over`: picked over a real score; otherwise a real score ends it.
 */
export type GradeMark = { is: "none" | "late" | "missing"; percent: number; over: boolean };

/**
 * `filled`: the score given while there's no real one. `set`: a score typed in
 * place of a real one. `curve`: added to either. Percents.
 */
export type ScoreChange = {
  filled: number | null;
  /** `filled` was typed for this student in Grades, not given by Fill in empty scores. */
  byHand?: boolean;
  curve: { add: number; over: boolean } | null;
  set?: number | null;
  mark?: GradeMark | null;
};

const EMPTY = new Set(["missing", "not_started", "in_progress", "score_pending", "late_score_pending"]);
/** No real score yet, so a filled-in one counts. */
export const noScore = (status: string) => EMPTY.has(status);

const round = (n: number) => Math.round(n * 100) / 100;

/** A curved score: never lower than it was, and never over 100% unless that's allowed. */
export const curved = (score: number, add: number, over: boolean) => round(over ? score + add : Math.max(score, Math.min(100, score + add)));

/** The status the teacher picked, while it applies. */
export const markOf = (status: string, change: ScoreChange | null | undefined): GradeMark | null =>
  change?.mark && status !== "excused" && (change.mark.over || noScore(status)) ? change.mark : null;

/** The score the teacher typed or filled in, while it applies. */
export const typedScore = (status: string, change: ScoreChange | null | undefined): number | null =>
  status === "excused" ? null : (change?.set ?? (noScore(status) ? (change?.filled ?? null) : null));

/** The teacher typed a score for this student, a zero too: a paper has its score. */
export const scoredByHand = (change: ScoreChange | null | undefined): boolean =>
  change?.set != null || (change?.byHand === true && change.filled !== null);

/**
 * What a score counts as with its change. A real score always takes over from
 * a filled-in one, never from one typed over it. `lateScore`: late work's own
 * score, for a class with no late policy, where late work otherwise counts as
 * 0: it takes over too. `whole`: late work's score before any points off,
 * which counts once the teacher says it isn't late, or how much to take off.
 */
export function withChange(
  grade: number | null, status: string, change: ScoreChange | null | undefined, lateScore: number | null = null, whole: number | null = lateScore,
): number | null {
  if (!change || status === "excused" || status === "score_hidden") return grade;
  const mark = markOf(status, change);
  const off = (score: number) => (mark?.is === "late" && mark.percent > 0 ? round(Math.max(0, score - mark.percent)) : score);
  const typed = typedScore(status, change);
  if (noScore(status)) {
    if (typed !== null) return off(typed);
    if (mark?.is === "missing") return mark.percent;
    return mark && status === "missing" ? null : grade;
  }
  let real = change.filled !== null && status === "late" && lateScore !== null ? Math.max(grade ?? 0, lateScore) : grade;
  if (typed !== null) real = off(typed);
  else if (real !== null && mark && mark.is !== "missing") real = off(Math.max(real, whole ?? 0));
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
/** Who gets the score. Work that's open, or waiting to be graded, isn't empty, and neither is a score the teacher typed. */
export function toFill(rows: ScoreRow[], who: FillWho, percent: number | null): NewScore[] {
  if (percent === null) return [];
  return rows
    .filter((r) => (r.status === "missing" || (who === "all" && r.status === "not_started")) && !scoredByHand(r.change) && r.change?.filled !== percent)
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
