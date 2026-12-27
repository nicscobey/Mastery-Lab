import { gradedBy, type GraderGrade } from "@/lib/grader-data";
import { rowsLeft, rowsSum, takesScore, type RowPoints, type RubricUse } from "@/lib/rubric";

// One score, open in two windows or by two teachers (docs/review/live-site-fixes-2.md).
// A save sends the whole score, so before it does, what someone else changed
// since it was opened here is put in, and only what was changed here goes
// over it. Pure functions, tested in lib/test/score-merge.test.ts.

/** What the score panel holds. `typed`: the teacher's own total, over a rubric's. */
export type ScoreInput = { points: RowPoints; comments: string[]; typed: number | null; note: string };

/** What grading goes by, for finishing a score. */
export type ScoreRules = Pick<ReturnType<typeof gradedBy>, "rubric" | "setsScore"> & {
  /** A total typed over unfinished rows, from before every row was needed: it counts until it's taken back or the rows are done. */
  older: boolean;
  /** Being graded again with a changed rubric. */
  again: boolean;
  /** Scored before the rubric changed, and still by the rubric it had then. */
  kept: boolean;
};

export type Score = {
  points: RowPoints;
  comments: string[];
  total: number | null;
  /** The teacher's own, over a rubric's. */
  own: number | null;
  note: string;
  /** Scored all the way: the student is graded. */
  done: boolean;
};

/** A saved grade, as the panel opens with it. */
export function openScore(grade: GraderGrade | null, handIn: { points: number; rubric: RubricUse | null }): { by: ReturnType<typeof gradedBy>; input: ScoreInput; rules: ScoreRules } {
  const by = gradedBy(grade, handIn);
  const again = grade?.regrade != null;
  const byRubric = by.rubric !== null && by.setsScore;
  let typed: number | null = null;
  if (grade) {
    if (!byRubric) typed = grade.total;
    else if (grade.regrade) typed = grade.regrade.own_total ?? null;
    else typed = grade.own ?? (rowsSum(by.points) === grade.total ? null : grade.total);
  }
  return {
    by,
    input: { points: by.points, comments: by.comments, typed, note: grade?.note ?? "" },
    rules: { rubric: by.rubric, setsScore: by.setsScore, again, kept: by.kept, older: byRubric && !again && grade?.total != null && rowsLeft(by.rubric!, by.points) > 0 },
  };
}

/** The whole score, from what the panel holds. */
export function finishScore({ rubric, setsScore, older, again }: ScoreRules, input: ScoreInput): Score {
  const byRubric = rubric !== null && setsScore;
  const all = rubric !== null && rowsLeft(rubric, input.points) === 0 && (rubric.rows.some((r) => takesScore(rubric, r)) || input.comments.some((c) => c.trim()));
  const sum = rowsSum(input.points);
  const total = input.typed ?? (byRubric && all ? sum : null);
  // Grading again is finished once every row is scored.
  const done = byRubric ? all || (older && input.typed !== null) : again ? all : total !== null || all;
  return { points: input.points, comments: input.comments, total, own: byRubric && !(all && input.typed === sum) ? input.typed : null, note: input.note, done };
}

export type Clash = "score" | "comments" | "note";

/** `was`: as it was opened here. `mine`: as it is here now. `now`: as it's saved now. `clash`: changed in both, and not to the same thing (`merged` has mine). */
export function mergeScores(was: ScoreInput, mine: ScoreInput, now: ScoreInput): { merged: ScoreInput; clash: Clash[] } {
  const clash = new Set<Clash>();
  const pick = <T,>(what: Clash, w: T, m: T, n: T, same = (a: T, b: T) => a === b): T => {
    if (same(m, w)) return n;
    if (!same(n, w) && !same(n, m)) clash.add(what);
    return m;
  };
  const text = (a: string, b: string) => a.trim() === b.trim();
  const rowsMoved = (a: ScoreInput) => a.points.some((p, i) => p !== (was.points[i] ?? null));
  const merged: ScoreInput = {
    points: mine.points.map((p, i) => pick("score", was.points[i] ?? null, p, now.points[i] ?? null)),
    comments: mine.comments.map((c, i) => pick("comments", was.comments[i] ?? "", c, now.comments[i] ?? "", text)),
    typed: pick("score", was.typed, mine.typed, now.typed),
    note: pick("note", was.note, mine.note, now.note, text),
  };
  // A total typed over the rows was typed over those rows, not over ones scored since.
  if ((mine.typed !== was.typed && rowsMoved(now) && !same(now, mine)) || (now.typed !== was.typed && rowsMoved(mine) && !same(now, mine))) clash.add("score");
  return { merged, clash: [...clash] };
}

const same = (a: ScoreInput, b: ScoreInput) => a.typed === b.typed && a.points.every((p, i) => p === (b.points[i] ?? null));

/** Whether two are saved as the same score. */
export function sameScore(rules: ScoreRules, a: ScoreInput, b: ScoreInput): boolean {
  const saved = (i: ScoreInput) => {
    const s = finishScore(rules, i);
    return JSON.stringify([s.points, s.comments.map((c) => c.trim()), s.total, s.own, s.note.trim()]);
  };
  return saved(a) === saved(b);
}

/** What's in the panel after a merge: anything typed since `sent` stays. */
export function takeMerged(here: ScoreInput, sent: ScoreInput, merged: ScoreInput): ScoreInput {
  return {
    points: here.points.map((p, i) => (p === sent.points[i] ? merged.points[i] : p)),
    comments: here.comments.map((c, i) => (c === sent.comments[i] ? merged.comments[i] : c)),
    typed: here.typed === sent.typed ? merged.typed : here.typed,
    note: here.note === sent.note ? merged.note : here.note,
  };
}
