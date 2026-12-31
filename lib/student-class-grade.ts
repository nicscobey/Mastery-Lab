import { classGrade, itemGrade, itemWords, newestFirst, onePerActivity, type ClassGrade, type ClassGradeItem, type GradeSetup } from "@/lib/class-grade";
import { gradeFrom, isIn, type GradeExtra, type GradeInputs } from "@/lib/grade-inputs";
import { pointsText } from "@/lib/hand-in/settings";
import { getLab } from "@/lib/labs/registry";
import { toLetters } from "@/lib/letters";
import { toSoFar } from "@/lib/score-so-far";
import { noScore, scoredByHand, type GradeMark, type ScoreChange } from "@/lib/score-changes";
import { semesterOf, shownTerm, termsOf, toPlace, toTerms, type Term, type Terms } from "@/lib/semesters";

// One student's class grade, shaped from what the database sends
// (lib/class-grade-data.ts reads it). No database or framework imports, so
// unit tests can load it.

export type StudentClassGrade = {
  /** False for a class from another school year: grades show the current one only. */
  currentYear: boolean;
  setup: GradeSetup;
  /** The class's semesters; null when it has one grade for the year. */
  terms: Terms | null;
  /** The semester this is for; null without them. */
  term: Term | null;
  /** The semester is closed, and `grade` is the one saved then. "waiting": a score in it isn't shared yet; "none": they had none. Null while it's open. */
  closed: "saved" | "waiting" | "none" | null;
  /** Graded items in the other semester. */
  elsewhere: number;
  /** From only the scores shared with the student: the same number for them and their teacher. */
  grade: ClassGrade;
  /** With a quarter's grade: its semester's. */
  beside: { term: Term; grade: ClassGrade } | null;
  /** Graded items, newest first, one per item. */
  items: ClassGradeItem[];
  /** Tests and labs in it that haven't opened yet, soonest first (the Grades page only). */
  toCome: ClassGradeItem[];
  /** The student's open periods: an item from an old one can't be opened. */
  periodIds: string[];
  /** Extra credit for stars that counts now. */
  extra: { id: string; title: string; categoryId: string; points: number; possible: number }[];
  /** What the grade is worked out from. */
  inputs: GradeInputs;
  /** By item (the one in the student's period); the Grades page only. */
  times: Map<string, ItemTimes>;
  /** The teacher shows how the class did on a score. */
  comparisons: boolean;
  /** This person chose not to see that. */
  hideComparisons: boolean;
  /** When the student last looked; null the first time, and for an observer. */
  seenAt: string | null;
  /** What earlier grades are worked out from (lib/grades-over-time.ts), for every semester. Stays on the server: pages take it off first. */
  past?: GradePast | null;
};

export type GradePast = {
  items: ClassGradeItem[];
  /** By item. */
  history: Map<string, ItemHistory>;
  /** What missing work counts as, in percent. */
  missingPercent: number;
  joinedAt: string | null;
  /** When each extra credit began to count, by its id. */
  extraAt: Map<string, string | null>;
  closed: ClosedGrade[];
};
export type ItemHistory = {
  /** First handed in. */
  firstAt: string | null;
  /** Practice: its percent when it was due. */
  atDue: number | null;
  /** What the teacher changed, in order; only for a score they can see. A null value: taken away. */
  log: { at: string; kind: "fill" | "curve" | "set" | "mark" | "excused"; value: unknown }[];
};

/** When things happened to an item, and what can still be done about it. */
export type ItemTimes = {
  /** Handed in, or practice finished. */
  handedAt: string | null;
  /** When its score came in; null while there's none they can see. */
  countedAt: string | null;
  /** When the teacher last changed the score or its status. */
  changedAt: string | null;
  /** Missing, and it can still be handed in. */
  canHandIn: boolean;
  /** The most that would earn now, in percent; null when the teacher decides. */
  most: number | null;
  /** Practice: its skills, and how many are proficient. */
  skills: { done: number; total: number } | null;
};

export type RawItem = {
  kind: ClassGradeItem["kind"];
  item_id: string;
  activity_id: string;
  class_id: string;
  category_id: string | null;
  title: string | null;
  test_kind: "quiz" | "test" | null;
  lab_id: string | null;
  graded: boolean;
  points: number;
  opens_at: string;
  due_at: string | null;
  status: ClassGradeItem["status"];
  grade_pct?: number | null;
  score_pct?: number | null;
  earned?: number | null;
  possible?: number | null;
  late_deduction?: number | null;
  policy_on?: boolean | null;
  filled?: number | null;
  /** The teacher typed it for this student: not from Fill in empty scores. */
  filled_by_hand?: boolean;
  curve?: number | null;
  curve_over?: boolean;
  set?: number | null;
  mark?: GradeMark["is"] | null;
  mark_percent?: number | null;
  mark_over?: boolean | null;
  note?: string | null;
  so_far?: unknown;
  released: boolean;
  term: number | null;
  part: number | null;
};
type RawTimes = {
  handed_at: string | null;
  counted_at: string | null;
  changed_at: string | null;
  can_hand_in: boolean;
  most: number | null;
  skills: number | null;
  skills_done: number | null;
};
export type RawClassGrade = {
  current_year: boolean;
  terms: unknown;
  weighted: boolean;
  letters: unknown;
  categories: { id: string; name: string; weight: number; drop?: number }[];
  periods: string[];
  items: RawItem[];
  extra: { id: string; category_id: string; title: string; points: number; possible: number; term: number | null; part: number | null }[];
  // my_grades_page and observer_grades_page only.
  to_come?: RawItem[];
  times?: Record<string, RawTimes>;
  comparisons?: boolean;
  hide_comparisons?: boolean;
  seen_at?: string | null;
  history?: Record<string, { first_at: string | null; at_due: number | null; log: ItemHistory["log"] }>;
  missing_percent?: number;
  joined_at?: string | null;
  extra_at?: Record<string, string | null>;
};

const num = (n: number | null | undefined) => (n == null ? null : Number(n));

/** Null when the teacher changed nothing. */
export function toChange(r: Pick<RawItem, "filled" | "filled_by_hand" | "curve" | "curve_over" | "set" | "mark" | "mark_percent" | "mark_over">): ScoreChange | null {
  if (r.filled == null && r.curve == null && r.set == null && r.mark == null) return null;
  return {
    filled: num(r.filled),
    ...(r.filled != null && r.filled_by_hand ? { byHand: true } : {}),
    curve: r.curve == null ? null : { add: Number(r.curve), over: r.curve_over === true },
    set: num(r.set),
    mark: r.mark == null ? null : { is: r.mark, percent: Number(r.mark_percent ?? 0), over: r.mark_over === true },
  };
}

export const toSetup = (r: Pick<RawClassGrade, "weighted" | "letters" | "categories">): GradeSetup => ({
  weighted: r.weighted,
  letters: toLetters(r.letters),
  categories: r.categories.map((c) => ({ id: c.id, name: c.name, weight: Number(c.weight), drop: Number(c.drop ?? 0) })),
});

export const toItem = (r: RawItem): ClassGradeItem => ({
  kind: r.kind,
  itemId: r.item_id,
  activityId: r.activity_id,
  periodId: r.class_id,
  categoryId: r.category_id,
  title: r.title ?? (r.lab_id ? (getLab(r.lab_id)?.name ?? r.lab_id) : "Untitled"),
  testKind: r.test_kind,
  labId: r.lab_id,
  graded: r.graded,
  points: Number(r.points),
  opensAt: r.opens_at,
  dueAt: r.due_at,
  status: r.status,
  gradePct: num(r.grade_pct),
  scorePct: num(r.score_pct),
  earned: num(r.earned),
  possible: num(r.possible),
  lateDeduction: Number(r.late_deduction ?? 0),
  policyOn: r.policy_on === true,
  change: toChange(r),
  note: r.note ?? null,
  released: r.released,
  soFar: toSoFar(r.so_far),
  term: toPlace(r.term),
  part: toPlace(r.part),
});

/** A score the teacher typed for work with no file graded, in the words Grades uses. */
export type PaperScore = { main: string; why: string | null; points: string | null; noteHtml: string | null };
export function paperScoreOf(i: ClassGradeItem): PaperScore | null {
  if (!noScore(i.status) || !scoredByHand(i.change)) return null;
  const { main, note } = itemWords(i);
  const grade = itemGrade(i);
  return { main, why: note, points: grade === null || i.points === 0 ? null : `${Number(((grade * i.points) / 100).toFixed(2))} out of ${pointsText(i.points)}`, noteHtml: i.note ?? null };
}

/** A grade in a list of classes: a semester's, or the class's. "waiting": a score in it isn't shared yet. */
export type GradeLine = { term: Term | null; overall: number | null; letter: string | null; waiting: boolean };

/** Each semester's grade (and the year's), or the class's one. */
export function gradeLines(g: StudentClassGrade, closed: ClosedGrade[]): GradeLine[] {
  const terms = termsOf(g.terms).filter((t) => t < 10 || t === 20);
  if (terms.length === 0) return [{ term: null, overall: g.grade.overall, letter: g.grade.letter, waiting: g.closed === "waiting" }];
  return terms.map((term) => {
    const was = closed.find((c) => c.term === term);
    const { overall, letter } = was ? (was.grade ?? classGrade(g.setup, [])) : gradeFrom(g.inputs, term);
    return { term, overall, letter, waiting: was?.waiting === true };
  });
}

export type ClosedGrade = { term: Term; waiting: boolean; grade: ClassGrade | null };

export function toStudentClassGrade(raw: RawClassGrade, asked: Term | null, closed: ClosedGrade[]): StudentClassGrade {
  const setup = toSetup(raw);
  const terms = toTerms(raw.terms);
  const term = shownTerm(terms, asked);
  const was = closed.find((c) => c.term === (term ?? terms?.only));
  const graded = (rows: RawItem[]) => onePerActivity(rows.map(toItem), raw.periods[0] ?? "").filter((i) => i.graded);
  const all = newestFirst(graded(raw.items));
  const toCome = newestFirst(graded(raw.to_come ?? [])).reverse();
  const items = all.filter((i) => isIn(terms, term, i));
  const extra = raw.extra.map((x): GradeExtra => ({
    id: x.id,
    title: `${x.title} stars`,
    categoryId: x.category_id,
    points: Number(x.points),
    possible: Number(x.possible),
    term: toPlace(x.term),
    part: toPlace(x.part),
  }));
  const inputs: GradeInputs = {
    setup,
    terms,
    term,
    work: [...all, ...toCome].map((i) => ({ id: i.activityId, categoryId: i.categoryId, points: i.points, grade: i.released ? itemGrade(i) : null, term: i.term, part: i.part })),
    extra,
    // A closed one the student can't see yet is worked out from what they can.
    saved: closed.flatMap((c) => (!c.waiting && c.grade ? [{ term: c.term, grade: c.grade }] : [])),
  };
  // Beside a quarter's grade, its semester's.
  const beside = term !== null && term > 10 && term < 20 ? semesterOf(term) : null;
  const wasBeside = closed.find((c) => c.term === beside);
  return {
    currentYear: raw.current_year,
    setup,
    terms,
    term,
    closed: was ? (was.waiting ? "waiting" : was.grade?.overall == null ? "none" : "saved") : null,
    elsewhere: all.length - items.length,
    grade: was ? (was.grade ?? classGrade(setup, [])) : gradeFrom(inputs),
    beside: beside && !wasBeside?.waiting ? { term: beside, grade: wasBeside ? (wasBeside.grade ?? classGrade(setup, [])) : gradeFrom(inputs, beside) } : null,
    items,
    toCome: toCome.filter((i) => isIn(terms, term, i)),
    periodIds: raw.periods,
    extra: extra.filter((x) => isIn(terms, term, x)).map(({ id, title, categoryId, points, possible }) => ({ id, title, categoryId, points, possible })),
    inputs,
    times: new Map(
      Object.entries(raw.times ?? {}).map(([id, t]) => [
        id,
        {
          handedAt: t.handed_at,
          countedAt: t.counted_at,
          changedAt: t.changed_at,
          canHandIn: t.can_hand_in === true,
          most: num(t.most),
          skills: t.skills ? { done: Number(t.skills_done ?? 0), total: Number(t.skills) } : null,
        },
      ]),
    ),
    comparisons: raw.comparisons === true,
    hideComparisons: raw.hide_comparisons === true,
    seenAt: raw.seen_at ?? null,
    past: raw.history
      ? {
          items: all,
          history: new Map(Object.entries(raw.history).map(([id, h]) => [id, { firstAt: h.first_at, atDue: num(h.at_due), log: h.log }])),
          missingPercent: Number(raw.missing_percent ?? 0),
          joinedAt: raw.joined_at ?? null,
          extraAt: new Map(Object.entries(raw.extra_at ?? {})),
          closed,
        }
      : null,
  };
}
