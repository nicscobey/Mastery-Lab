import { classGrade, termGrade, type ClassGrade, type GradeSetup } from "@/lib/class-grade";
import { countsIn, type Place, type Term, type Terms } from "@/lib/semesters";

// Everything one student's grade is worked out from (docs/grades-page-design.md),
// so the page can work it out again with a pretend score. The same
// calculation as the real grade: gradeFrom with nothing changed is the grade.
// Pure functions, safe in client components.

/** One item. `grade` null: it doesn't count yet. */
export type GradeWork = { id: string; categoryId: string | null; points: number; grade: number | null; term: Place | null; part: Place | null };
export type GradeExtra = { id: string; title: string; categoryId: string; points: number; possible: number; term: Place | null; part: Place | null };
export type GradeInputs = {
  setup: GradeSetup;
  terms: Terms | null;
  /** The semester on the page; null without them. */
  term: Term | null;
  work: GradeWork[];
  extra: GradeExtra[];
  /** Closed semesters' saved grades, as far as the student can see them. */
  saved: { term: Term; grade: ClassGrade }[];
};

/** Whether something counts in a grade: a semester's, a quarter's or an exam's. */
export const isIn = (terms: Terms | null, view: Place | null, x: { term: Place | null; part: Place | null }) =>
  view !== null && view > 20 ? x.part === view : countsIn(terms, view as Term | null, x.term, x.part);

/** `instead`: percents to use in place of the real ones, by item; null leaves one out. */
export function gradeFrom(i: GradeInputs, view: Term | null = i.term, instead: ReadonlyMap<string, number | null> = new Map()): ClassGrade {
  const plain = (v: Place | null) =>
    classGrade(
      i.setup,
      i.work.filter((w) => isIn(i.terms, v, w)).map((w) => ({ id: w.id, categoryId: w.categoryId, points: w.points, grade: instead.has(w.id) ? instead.get(w.id)! : w.grade })),
      i.extra.filter((x) => isIn(i.terms, v, x)),
    );
  return termGrade(i.setup.letters, i.terms, view, plain, (t) => i.saved.find((s) => s.term === t)?.grade);
}
