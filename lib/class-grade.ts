import { countedGrade, mean, pickCell, type CellStatus } from "@/lib/grades";

// The class grade (docs/class-grade-design.md): one calculation, for the
// teacher's Grades table, a student's page and the student's own Grades page.
// Pure functions, safe in client components; nothing here is stored.

export type GradeCategory = { id: string; name: string; weight: number };
export type GradeSetup = { weighted: boolean; categories: GradeCategory[] };

/** One item: its category, and its grade once it counts (null: it doesn't count yet). */
export type CountedItem = { categoryId: string | null; grade: number | null };
/** Extra credit for stars that counts now: points added to its category's average. */
export type CountedExtra = { categoryId: string; points: number };

export type CategoryGrade = GradeCategory & {
  /** Its items' average with extra credit added; null with nothing graded yet. */
  average: number | null;
  /** Items that count now. */
  counted: number;
  /** Extra credit points in the average (0 until something is graded). */
  extra: number;
};

export type ClassGrade = {
  /** Null until something counts. */
  overall: number | null;
  /** Items in it. */
  counted: number;
  categories: CategoryGrade[];
};

/**
 * Each category is the average of its items that count, plus its extra
 * credit. Weighted: the categories' averages by weight, leaving out a category
 * with nothing graded yet. Not weighted: every item counts the same (so a
 * category's average counts once per item). With no categories: the average of
 * every item. An item in no category doesn't count once the class has them.
 */
export function classGrade(setup: GradeSetup, items: CountedItem[], extra: CountedExtra[] = []): ClassGrade {
  if (setup.categories.length === 0) {
    const grades = items.map((i) => i.grade);
    return { overall: mean(grades), counted: grades.filter((g) => g !== null).length, categories: [] };
  }
  const categories = setup.categories.map((c): CategoryGrade => {
    const grades = items.filter((i) => i.categoryId === c.id && i.grade !== null).map((i) => i.grade);
    const average = mean(grades);
    const points = average === null ? 0 : extra.filter((x) => x.categoryId === c.id).reduce((n, x) => n + x.points, 0);
    return { ...c, average: average === null ? null : average + points, counted: grades.length, extra: points };
  });
  let sum = 0;
  let total = 0;
  for (const c of categories) {
    if (c.average === null) continue;
    const weight = setup.weighted ? c.weight : c.counted;
    sum += weight * c.average;
    total += weight;
  }
  return { overall: total > 0 ? sum / total : null, counted: categories.reduce((n, c) => n + c.counted, 0), categories };
}

/** "89.6%", "90%": one decimal place, dropped when it's zero. */
export const gradeText = (n: number) => `${Math.round(n * 10) / 10}%`;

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
  /** The student can see its score. */
  released: boolean;
};

/** What an item adds to the class grade now, by the Grades table's rule; null when it doesn't count. */
export const itemGrade = (i: Pick<ClassGradeItem, "status" | "gradePct">) =>
  i.status === "score_hidden" ? null : countedGrade({ status: i.status, gradePct: i.gradePct });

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

/** An item on the student's Grades page, in words. `inCategory`: false when the class has categories and it's in none. */
export function itemWords(i: ClassGradeItem, inCategory = true): ItemWords {
  const words = countedWords(i);
  const counts = itemGrade(i) !== null;
  return !inCategory && counts ? { ...words, note: "Doesn’t count toward your class grade" } : words;
}

function countedWords(i: ClassGradeItem): ItemWords {
  const grade = itemGrade(i);
  if (i.status === "missing") {
    return { main: "Missing", note: `Counts as ${gradeText(grade ?? 0)}`, tone: "missing" };
  }
  if (grade !== null) {
    const off = i.lateDeduction > 0 ? `Late: ${gradeText(i.lateDeduction).replace("%", "")} points off` : null;
    if (i.status === "late" || off) return { main: gradeText(grade), note: off ?? "Late", tone: "late" };
    return { main: gradeText(grade), note: null, tone: "grade" };
  }
  switch (i.status) {
    case "excused":
      return { main: "Excused", note: "Doesn’t count for or against you", tone: "waiting" };
    case "score_hidden":
      return { main: "Handed in", note: "Your teacher hasn’t shared this score yet", tone: "waiting" };
    case "score_pending":
      return { main: "Handed in", note: "Not graded yet", tone: "waiting" };
    case "late_score_pending":
      return { main: "Handed in late", note: "Not graded yet", tone: "waiting" };
    case "not_started":
      return { main: "Not started", note: i.dueAt ? "Not due yet" : null, tone: "waiting" };
    default:
      // Scored or under way, and not due yet.
      return i.scorePct !== null
        ? { main: `${gradeText(i.scorePct)} so far`, note: i.dueAt ? "Counts after it’s due" : null, tone: "waiting" }
        : { main: i.status === "in_progress" ? "In progress" : "Handed in", note: i.dueAt ? "Counts after it’s due" : null, tone: "waiting" };
  }
}
