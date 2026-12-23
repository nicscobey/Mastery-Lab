import { io } from "next/cache";
import {
  classGrade,
  termGrade,
  itemGrade,
  newestFirst,
  onePerActivity,
  type ClassGrade,
  type ClassGradeItem,
  type CountedExtra,
  type GradeSetup,
} from "@/lib/class-grade";
import type { GradeMark, ScoreChange } from "@/lib/score-changes";
import { toLetters } from "@/lib/letters";
import { countsIn, semesterOf, shownTerm, toPlace, toTerm, toTerms, type Place, type Term, type Terms } from "@/lib/semesters";
import { fromSaved } from "@/lib/semester-close";
import { getSemesterState } from "@/lib/semester-close-data";
import { getLab } from "@/lib/labs/registry";
import { createClient } from "@/lib/supabase/server";

// Reads for the class grade (docs/class-grade-design.md). The database gives
// a student only their own rows, with scores not shared yet blanked; a
// teacher, only their own classes.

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
  /** The student's open periods: an item from an old one can't be opened. */
  periodIds: string[];
  /** Extra credit for stars that counts now. */
  extra: { id: string; title: string; categoryId: string; points: number; possible: number }[];
};

type RawItem = {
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
  grade_pct: number | null;
  score_pct: number | null;
  earned: number | null;
  possible: number | null;
  late_deduction: number | null;
  policy_on?: boolean | null;
  filled?: number | null;
  curve?: number | null;
  curve_over?: boolean;
  set?: number | null;
  mark?: GradeMark["is"] | null;
  mark_percent?: number | null;
  mark_over?: boolean | null;
  note?: string | null;
  released: boolean;
  term: number | null;
  part: number | null;
};
type Raw = {
  current_year: boolean;
  terms: unknown;
  weighted: boolean;
  letters: unknown;
  categories: { id: string; name: string; weight: number; drop?: number }[];
  periods: string[];
  items: RawItem[];
  extra: { id: string; category_id: string; title: string; points: number; possible: number; term: number | null; part: number | null }[];
};

/** Null when the teacher changed nothing. */
export function toChange(r: Pick<RawItem, "filled" | "curve" | "curve_over" | "set" | "mark" | "mark_percent" | "mark_over">): ScoreChange | null {
  if (r.filled == null && r.curve == null && r.set == null && r.mark == null) return null;
  return {
    filled: num(r.filled ?? null),
    curve: r.curve == null ? null : { add: Number(r.curve), over: r.curve_over === true },
    set: num(r.set ?? null),
    mark: r.mark == null ? null : { is: r.mark, percent: Number(r.mark_percent ?? 0), over: r.mark_over === true },
  };
}
const num = (n: number | null) => (n === null ? null : Number(n));
const toSetup = (r: Pick<Raw, "weighted" | "letters" | "categories">): GradeSetup => ({
  weighted: r.weighted,
  letters: toLetters(r.letters),
  categories: r.categories.map((c) => ({ id: c.id, name: c.name, weight: Number(c.weight), drop: Number(c.drop ?? 0) })),
});

type Closed = { term: Term; waiting: boolean; grade: ClassGrade | null };

function toStudentClassGrade(raw: Raw, asked: Term | null, closed: Closed[]): StudentClassGrade {
  const setup = toSetup(raw);
  const terms = toTerms(raw.terms);
  const term = shownTerm(terms, asked);
  const was = closed.find((c) => c.term === (term ?? terms?.only));
  const all = newestFirst(
    onePerActivity(
      raw.items.map((r) => ({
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
        term: toPlace(r.term),
        part: toPlace(r.part),
      })),
      raw.periods[0] ?? "",
    ),
  ).filter((i) => i.graded);
  const inIt = (v: Place | null, x: { term: Place | null; part: Place | null }) => (v !== null && v > 20 ? x.part === v : countsIn(terms, v as Term | null, x.term, x.part));
  const items = all.filter((i) => inIt(term, i));
  const extraIn = (v: Place | null) => raw.extra.filter((x) => inIt(v, { term: toPlace(x.term), part: toPlace(x.part) })).map((x) => ({
    id: x.id,
    title: `${x.title} stars`,
    categoryId: x.category_id,
    points: Number(x.points),
    possible: Number(x.possible),
  }));
  const plain = (v: Place | null) =>
    classGrade(
      setup,
      all.filter((i) => i.released && inIt(v, i)).map((i) => ({ id: i.activityId, categoryId: i.categoryId, points: i.points, grade: itemGrade(i) })),
      extraIn(v),
    );
  // A closed one the student can't see yet is worked out from what they can.
  const saved = (t: Term) => closed.find((c) => c.term === t && !c.waiting)?.grade;
  const gradeOf = (t: Term | null) => termGrade(setup.letters, terms, t, plain, saved);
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
    grade: was ? (was.grade ?? classGrade(setup, [])) : gradeOf(term),
    beside: beside && !wasBeside?.waiting ? { term: beside, grade: wasBeside ? (wasBeside.grade ?? classGrade(setup, [])) : gradeOf(beside) } : null,
    items,
    periodIds: raw.periods,
    extra: extraIn(term),
  };
}

/** The signed-in student's own class grade. Call after requireUser(), inside <Suspense>. */
export async function getMyClassGrade(courseId: string, term: Term | null = null): Promise<StudentClassGrade> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_class_grade", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load your grades.");
  if (!(data as Raw).terms) return toStudentClassGrade(data as Raw, term, []);
  const saved = await supabase.rpc("my_semester_grades", { p_course_id: courseId });
  if (saved.error) throw new Error("Could not load your grades.");
  const closed = (saved.data as { term: number; waiting: boolean; grade: { percent: unknown; letter: unknown; detail: unknown } | null }[]).map((c) => ({
    term: toTerm(c.term) ?? 1, waiting: c.waiting === true, grade: c.grade ? fromSaved(c.grade) : null,
  }));
  return toStudentClassGrade(data as Raw, term, closed);
}

/** One student's class grade, for the class's teacher. Call after requireTeacher(). */
export async function getStudentClassGrade(courseId: string, studentId: string, term: Term | null = null): Promise<StudentClassGrade> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("student_class_grade", { p_course_id: courseId, p_student_id: studentId });
  if (error || !data) throw new Error("Could not load this student's class grade.");
  const state = (data as Raw).terms ? await getSemesterState(courseId) : null;
  const closed = (state?.terms ?? []).filter((t) => t.closedAt).map((t) => ({
    term: t.term, waiting: false, grade: state!.grades.find((g) => g.term === t.term && g.studentId === studentId) ?? null,
  }));
  return toStudentClassGrade(data as Raw, term, closed);
}

export type ClassGradeTableSetup = GradeSetup & {
  /** The class's semesters; null when it has one grade for the year. */
  terms: Terms | null;
  /** Which semester, and quarter or exam, each period's item (its assignment) counts in. */
  termOf: Map<string, { term: Place; part: Place | null }>;
  /** Each class item's category. */
  categoryOf: Map<string, string>;
  /** What each class item is worth. */
  pointsOf: Map<string, number>;
  /** Extra credit that counts now, by student. */
  extraOf: Map<string, CountedExtra[]>;
  /** Scores students can't see yet: "period:item:student". */
  hidden: Set<string>;
};

/** What the teacher's Grades table needs besides its cells. */
export async function getClassGradeSetup(courseId: string): Promise<ClassGradeTableSetup> {
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("class_grade_setup", { p_course_id: courseId });
  if (error || !data) throw new Error("Could not load this class's gradebook categories.");
  const raw = data as Pick<Raw, "weighted" | "letters" | "categories"> & {
    item_categories: Record<string, string>;
    item_points: Record<string, number>;
    terms: unknown;
    item_terms: Record<string, number>;
    item_parts: Record<string, number>;
    extra: { student_id: string; category_id: string; points: number; term: number | null; part: number | null }[];
    hidden: string[];
  };
  const extraOf = new Map<string, CountedExtra[]>();
  for (const x of raw.extra) {
    extraOf.set(x.student_id, [...(extraOf.get(x.student_id) ?? []), { categoryId: x.category_id, points: Number(x.points), term: toPlace(x.term), part: toPlace(x.part) }]);
  }
  return {
    ...toSetup(raw),
    terms: toTerms(raw.terms),
    termOf: new Map(Object.entries(raw.item_terms).map(([id, t]) => [id, { term: toPlace(t) ?? 1, part: toPlace(raw.item_parts[id]) }])),
    categoryOf: new Map(Object.entries(raw.item_categories)),
    pointsOf: new Map(Object.entries(raw.item_points).map(([id, points]) => [id, Number(points)])),
    extraOf,
    hidden: new Set(raw.hidden),
  };
}

export type ItemGrading = {
  /** The class's gradebook categories, in order; empty before the teacher sets them up. */
  categories: { id: string; name: string }[];
  categoryId: string | null;
  points: number;
};

/** An item's category and points, for its own page. Call after requireTeacher(). */
export async function getItemGrading(courseId: string, activityId: string): Promise<ItemGrading> {
  await io();
  const supabase = await createClient();
  const [categories, activity] = await Promise.all([
    supabase.from("gradebook_categories").select("id, name").eq("course_id", courseId).order("position"),
    supabase.from("activities").select("category_id, points").eq("id", activityId).single(),
  ]);
  if (categories.error || activity.error) throw new Error("Could not load this item's grade category.");
  return {
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    categoryId: (activity.data.category_id as string | null) ?? null,
    points: Number(activity.data.points),
  };
}

/** The class's categories and the one a new lab starts in, for the lab picker's Assign now. */
export async function getLabPickerCategories(courseId: string): Promise<{ categories: { id: string; name: string }[]; labDefault: string | null }> {
  await io();
  const supabase = await createClient();
  const [categories, defaults] = await Promise.all([
    supabase.from("gradebook_categories").select("id, name").eq("course_id", courseId).order("position"),
    supabase.rpc("course_defaults_of", { p_course_id: courseId }),
  ]);
  if (categories.error || defaults.error) throw new Error("Could not load the gradebook categories.");
  return {
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, name: c.name as string })),
    labDefault: (defaults.data as { lab?: { category_id?: string | null } } | null)?.lab?.category_id ?? null,
  };
}
