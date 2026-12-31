import { stillGrading, type SoFar } from "@/lib/score-so-far";
import { toDrop } from "@/lib/drop-lowest";
import { markOf, noScore, scoredByHand, typedScore, withChange, type ScoreChange } from "@/lib/score-changes";
import { letterFor, oneDecimal, type Letters } from "@/lib/letters";
import { partsOf, termName, type Place, type Term, type Terms } from "@/lib/semesters";
import { countedGrade, mean, pickCell, type CellStatus, type GradeCell } from "@/lib/grades";

// The class grade (docs/class-grade-design.md): one calculation, for the
// teacher's Grades table, a student's page and the student's own Grades page.
// Pure functions, safe in client components; nothing here is stored.

/** `drop`: how many of its scores are left out, whichever hurt it most. */
export type GradeCategory = { id: string; name: string; weight: number; drop?: number };
export type GradeSetup = {
  weighted: boolean;
  categories: GradeCategory[];
  /** The school's letter scale and rounding; null when the class shows no letters. */
  letters?: Letters | null;
};

/** One item: its category, what it's worth, and its grade once it counts (null: it doesn't count yet). `id` says which was dropped. */
export type CountedItem = { id?: string; categoryId: string | null; points: number; grade: number | null };
/** Extra credit for stars that counts now: points earned in its category, on top of what's possible. */
export type CountedExtra = { categoryId: string; points: number; term?: Place | null; part?: Place | null };

export type CategoryGrade = GradeCategory & {
  /** Points earned out of points possible, as a percent; null with nothing graded yet. */
  average: number | null;
  /** Points earned, extra credit included, and possible, in items that count now. */
  earned: number;
  possible: number;
  /** Items that count now, without any dropped. */
  counted: number;
  /** Items left out by "drop the lowest". */
  dropped: number;
  /** Extra credit points in it (0 until something is graded). */
  extra: number;
};

export type ClassGrade = {
  /** Null until something counts. */
  overall: number | null;
  /** Its letter; null with no grade, or when the class shows none. */
  letter: string | null;
  /** Items in it. */
  counted: number;
  /** The ids of the items left out by "drop the lowest". */
  dropped: string[];
  categories: CategoryGrade[];
  /** When it's put together from other grades (quarters and an exam, or the semesters): each, and its share out of 100. */
  parts?: { name: string; share: number; overall: number | null }[];
};

type Total = Pick<CategoryGrade, "earned" | "possible">;
const percentOf = ({ earned, possible }: Total) => (possible > 0 ? (earned / possible) * 100 : null);

function add(items: CountedItem[]): Total & { counted: number } {
  let earned = 0;
  let possible = 0;
  let counted = 0;
  for (const i of items) {
    if (i.grade === null || i.points <= 0) continue;
    earned += (i.grade * i.points) / 100;
    possible += i.points;
    counted += 1;
  }
  return { earned, possible, counted };
}

/**
 * Points earned out of points possible, as in Canvas, so a bigger item counts
 * more. Weighted: that percent for each category, then the categories by
 * weight, leaving out one with nothing graded yet. Not weighted, or with no
 * categories: all the points together. Extra credit adds points earned, never
 * points possible, once its category has something graded. An item in no
 * category doesn't count once the class has them. A category that drops its
 * lowest leaves out the scores that hurt it most, before any extra credit.
 */
export function classGrade(setup: GradeSetup, items: CountedItem[], extra: CountedExtra[] = []): ClassGrade {
  const withLetter = (g: Omit<ClassGrade, "letter">): ClassGrade => ({ ...g, letter: letterFor(g.overall, setup.letters ?? null) });
  if (setup.categories.length === 0) {
    const all = add(items);
    return withLetter({ overall: percentOf(all), counted: all.counted, dropped: [], categories: [] });
  }
  const dropped: string[] = [];
  const categories = setup.categories.map((c): CategoryGrade => {
    const inIt = items.flatMap((i, at) =>
      i.categoryId === c.id && i.grade !== null && i.points > 0 ? [{ ...i, id: i.id ?? String(at), grade: i.grade }] : [],
    );
    const out = toDrop(inIt, c.drop ?? 0);
    for (const id of out) dropped.push(id);
    const { earned, possible, counted } = add(inIt.filter((i) => !out.has(i.id)));
    const bonus = possible > 0 ? extra.filter((x) => x.categoryId === c.id).reduce((n, x) => n + x.points, 0) : 0;
    const total = { earned: earned + bonus, possible };
    return { ...c, ...total, average: percentOf(total), counted, dropped: out.size, extra: bonus };
  });
  const counted = categories.reduce((n, c) => n + c.counted, 0);
  if (!setup.weighted) {
    const total = { earned: categories.reduce((n, c) => n + c.earned, 0), possible: categories.reduce((n, c) => n + c.possible, 0) };
    return withLetter({ overall: percentOf(total), counted, dropped, categories });
  }
  let sum = 0;
  let weights = 0;
  for (const c of categories) {
    if (c.average === null) continue;
    sum += c.weight * c.average;
    weights += c.weight;
  }
  return withLetter({ overall: weights > 0 ? sum / weights : null, counted, dropped, categories });
}

/**
 * A quarter's, semester's or year's grade. Usually its work all together
 * (`plain`); a school can instead put a semester's together from its quarters
 * and exam, and a year's from its semesters. One with no grade yet is left
 * out, and the others share its part. `saved`: a closed one's saved grade.
 */
export function termGrade(
  letters: Letters | null | undefined, terms: Terms | null, view: Term | null, plain: (v: Place | null) => ClassGrade, saved: (t: Term) => ClassGrade | null | undefined,
): ClassGrade {
  const from = partsOf(terms, view);
  if (!from) return plain(view);
  const parts = from.map(({ term, share }) => ({
    term, share, grade: term > 20 ? plain(term) : (saved(term as Term) ?? termGrade(letters, terms, term as Term, plain, saved)),
  }));
  const got = parts.filter((p) => p.grade.overall !== null);
  const shares = got.reduce((n, p) => n + p.share, 0);
  const overall = shares > 0 ? got.reduce((n, p) => n + p.share * p.grade.overall!, 0) / shares : null;
  return {
    overall, letter: letterFor(overall, letters ?? null),
    counted: parts.reduce((n, p) => n + p.grade.counted, 0),
    dropped: parts.flatMap((p) => p.grade.dropped),
    categories: [],
    parts: parts.map((p) => ({ name: termName(p.term), share: p.share, overall: p.grade.overall })),
  };
}

/** "89.6%", "90%": one decimal place, dropped when it's zero. */
export const gradeText = (n: number) => `${oneDecimal(n)}%`;

// ---------------------------------------------------------------------------
// One student's items (my_class_grade, student_class_grade)

export type ClassGradeItem = {
  kind: "practice" | "lab" | "test" | "video" | "handin";
  /** The practice, lab, test, video or hand-in in the student's period. */
  itemId: string;
  activityId: string;
  periodId: string;
  categoryId: string | null;
  title: string;
  testKind: "quiz" | "test" | null;
  labId: string | null;
  graded: boolean;
  /** What it's worth in the class grade. */
  points: number;
  opensAt: string;
  dueAt: string | null;
  /** "score_hidden": handed in, and the teacher hasn't shared the score. */
  status: CellStatus | "score_hidden";
  gradePct: number | null;
  /** The score so far, before it counts. */
  scorePct: number | null;
  earned: number | null;
  possible: number | null;
  lateDeduction: number;
  /** What the teacher entered: a score, a status or a curve (lib/score-changes.ts). */
  change?: ScoreChange | null;
  /** The teacher's note to the student (rich text, Short level). */
  note?: string | null;
  policyOn?: boolean;
  /** The student can see its score. */
  released: boolean;
  /** Not yet, and the teacher is still grading it: the points so far. Never part of a grade. */
  soFar?: SoFar | null;
  /** The semester it counts in, and its quarter or exam; null when the class has none. */
  term: Place | null;
  part: Place | null;
};

/**
 * What an item adds to a grade now; null when it doesn't count. Work that
 * already has its score counts without waiting for its due date: an assessment, lab or video that's handed
 * in, and practice that's proficient in every skill. Practice under way waits.
 */
export function itemGrade(i: Pick<ClassGradeItem, "graded" | "status" | "gradePct" | "scorePct" | "change" | "policyOn"> & { lateDeduction?: number }): number | null {
  if (!i.graded || i.status === "score_hidden") return null;
  const late = i.status === "late" || (i.lateDeduction ?? 0) > 0;
  return withChange(ownGrade(i), i.status, i.change, i.policyOn ? null : i.scorePct, late ? i.scorePct : null);
}

/** Without what the teacher entered. */
function ownGrade(i: Pick<ClassGradeItem, "status" | "gradePct" | "scorePct">): number | null {
  if (i.status === "score_hidden") return null;
  const due = countedGrade({ status: i.status, gradePct: i.gradePct });
  if (due !== null) return due;
  if (i.status === "submitted" || i.status === "handed_in") return i.scorePct;
  if (i.status === "complete" || i.status === "proficient") return 100;
  return null;
}

/** The same for a Grades table cell, whether or not the score is shared. */
export const cellGrade = (cell: GradeCell | null): number | null =>
  cell && itemGrade({ graded: cell.mode === "graded", status: cell.status, gradePct: cell.gradePct, scorePct: cell.currentPct, change: cell.change, policyOn: cell.policyOn, lateDeduction: cell.lateDeduction });

/** A cell's score before any curve, typed over or not; null without a real one. */
export const realScore = (cell: GradeCell | null): number | null =>
  !cell || noScore(cell.status) ? null : cellGrade({ ...cell, change: cell.change ? { ...cell.change, curve: null } : null });

/** A score that can be shared or hidden: a real one, or one typed for a paper that's in. */
export const hasOwnScore = (cell: GradeCell): boolean =>
  realScore(cell) !== null || (cell.kind === "handin" && cell.toGrade === false && cell.status === "score_pending" && scoredByHand(cell.change));

/** What the teacher's change makes of a cell, for the table and the export; null when it changes nothing. A null `pct`: it no longer counts. */
export function cellChanged(cell: GradeCell): GradeCell["changed"] {
  const { change, status } = cell;
  if (!change || status === "excused" || cell.mode !== "graded") return null;
  const pct = cellGrade(cell);
  if (noScore(status)) {
    if (typedScore(status, change) !== null) return { word: scoredByHand(change) ? "Entered" : "Filled in", pct };
    return markOf(status, change) ? { word: "Entered", pct } : null;
  }
  if (pct === null) return markOf(status, change) ? { word: "Entered", pct } : null;
  if (change.curve) return { word: "Curved", pct };
  return typedScore(status, change) !== null || markOf(status, change) ? { word: "Entered", pct } : null;
}

/** The Unit average: what's handed in, graded and shared (and Missing), every item the same. */
export const unitAverage = (cells: (GradeCell | null)[]): number | null => mean(cells.map((c) => (c?.unshared ? null : cellGrade(c))));

/** One row per item: a moved student's current period's, else the latest opened. */
export function onePerActivity(items: ClassGradeItem[], currentPeriodId: string): ClassGradeItem[] {
  const by = new Map<string, ClassGradeItem[]>();
  for (const i of items) by.set(i.activityId, [...(by.get(i.activityId) ?? []), i]);
  return [...by.values()].map((rows) => pickCell(rows, currentPeriodId)!);
}

/** Newest first: by due date, and work with none by when it opened. */
export const newestFirst = (items: ClassGradeItem[]) =>
  [...items].sort((a, b) => Date.parse(b.dueAt ?? b.opensAt) - Date.parse(a.dueAt ?? a.opensAt) || a.title.localeCompare(b.title));

export type ItemWords = {
  /** The grade, or what stands in for it: "92%", "Missing", "Not graded yet". */
  main: string;
  /** Why it is or isn't in the grade, when that isn't plain. */
  note: string | null;
  tone: "grade" | "missing" | "late" | "waiting";
};

/**
 * An item on the student's Grades page, in words. `inCategory`: false when the
 * class has categories and it's in none. `droppedFrom`: the category that left it out.
 */
export function itemWords(i: ClassGradeItem, inCategory = true, droppedFrom: string | null = null): ItemWords {
  const words = countedWords(i);
  if (droppedFrom) {
    const why = i.status === "missing" ? "Dropped for now. You can still hand it in." : `Dropped. Leaving this one out helps your ${droppedFrom} score most.`;
    return { ...words, note: i.status !== "missing" && words.note ? `${why} ${words.note}` : why };
  }
  const counts = itemGrade(i) !== null;
  return !inCategory && counts ? { ...words, note: "Doesn’t count toward your class grade" } : words;
}

const HIDDEN: ItemWords = { main: "Handed in", note: "Your teacher hasn’t shared this score yet", tone: "waiting" };

/** A score or a status the teacher entered. */
function enteredWords(i: ClassGradeItem, grade: number | null, typed: number | null): ItemWords {
  const mark = markOf(i.status, i.change);
  const missing = mark ? mark.is === "missing" : i.status === "missing";
  const late = mark ? mark.is === "late" : i.status === "late" || i.status === "late_score_pending" || i.lateDeduction > 0;
  const off = mark?.is === "late" && mark.percent > 0 ? `Late: ${gradeText(mark.percent)} off` : late ? "Late" : null;
  if (grade === null) {
    if (late) return { main: "Late", note: "Doesn’t count until there’s a score", tone: "late" };
    return { main: missing ? "Missing" : i.status === "missing" ? "No score yet" : countedWords({ ...i, change: null }).main, note: "Doesn’t count for or against you", tone: missing ? "missing" : "waiting" };
  }
  if (missing && typed === null && noScore(i.status)) return { main: "Missing", note: `Counts as ${gradeText(grade)}`, tone: "missing" };
  const by = typed === null ? null : noScore(i.status) && !scoredByHand(i.change) ? "Filled in by your teacher" : "Entered by your teacher";
  const why = missing ? (by ? "Missing." : "Marked missing by your teacher") : off;
  return { main: gradeText(grade), note: by && why ? `${by}. ${why}` : (by ?? why), tone: missing ? "missing" : late ? "late" : "grade" };
}

function countedWords(i: ClassGradeItem): ItemWords {
  const grade = itemGrade(i);
  if (i.status === "score_hidden") return i.soFar ? { main: "Being graded", note: stillGrading(i.soFar), tone: "waiting" } : HIDDEN;
  if (i.change) {
    const typed = typedScore(i.status, i.change);
    const mark = markOf(i.status, i.change);
    if (!i.change.curve && (typed !== null || mark)) return enteredWords(i, grade, typed);
  }
  if (i.change && grade !== null) {
    if (i.change.curve && !noScore(i.status)) {
      const was = countedWords({ ...i, change: { ...i.change, curve: null } });
      return { ...was, main: gradeText(grade), note: `Curved by your teacher (it was ${was.main})${was.note ? `. ${was.note}` : ""}` };
    }
  }
  if (i.status === "missing") {
    return { main: "Missing", note: `Counts as ${gradeText(grade ?? 0)}`, tone: "missing" };
  }
  if (grade !== null) {
    const off = i.lateDeduction > 0 ? `Late: ${gradeText(i.lateDeduction)} off` : null;
    if (i.status === "late" && !off && grade === 0 && !i.policyOn) {
      // No late policy: 0 until the teacher says otherwise. A 0 with no reason looks like a mistake.
      const got = i.scorePct !== null && i.scorePct > 0 ? `You got ${gradeText(i.scorePct)}. ` : "";
      return { main: gradeText(grade), note: `${got}Late work counts as 0 here until your teacher decides.`, tone: "late" };
    }
    if (i.status === "late" || off) return { main: gradeText(grade), note: off ?? "Late", tone: "late" };
    return { main: gradeText(grade), note: null, tone: "grade" };
  }
  switch (i.status) {
    case "excused":
      return { main: "Excused", note: "Doesn’t count for or against you", tone: "waiting" };
    case "score_pending":
      return { main: "Handed in", note: "Not graded yet", tone: "waiting" };
    case "late_score_pending":
      return { main: "Handed in late", note: "Not graded yet", tone: "waiting" };
    case "not_started":
      return { main: "Not started", note: i.dueAt ? "Not due yet" : null, tone: "waiting" };
    default:
      // Under way, and not due yet.
      return i.scorePct !== null
        ? { main: `${gradeText(i.scorePct)} so far`, note: i.dueAt ? "Counts after it’s due" : null, tone: "waiting" }
        : { main: i.status === "in_progress" ? "In progress" : "Handed in", note: i.dueAt ? "Counts after it’s due" : null, tone: "waiting" };
  }
}
