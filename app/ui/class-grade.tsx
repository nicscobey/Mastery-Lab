import { EditorsOnly } from "@/app/ui/class-role";
import Link from "next/link";
import { SemesterChips } from "@/app/ui/semester-chips";
import { ProgressBar } from "@/app/ui/progress-bar";
import { gradeText, itemGrade, type CategoryGrade, type ClassGrade } from "@/lib/class-grade";
import type { StudentClassGrade } from "@/lib/student-class-grade";
import { savedText } from "@/lib/semester-close";
import { termName, termsOf, type Term } from "@/lib/semesters";
import { classGradesPath, classSettingsPath } from "@/lib/paths";

// The class grade (docs/class-grade-design.md): its breakdown on
// the teacher's page for one student. The student's own page: my-grades.tsx.

const points = (n: number) => String(Math.round(n * 100) / 100);
const plural = (n: number, word: string, say: (n: number) => string = String) => `${say(n)} ${word}${n === 1 ? "" : "s"}`;

/** Each category: its weight, average and how many items are in it. */
function Categories({ categories, weighted }: { categories: CategoryGrade[]; weighted: boolean }) {
  return (
    <ul className="divide-y divide-slate-100">
      {categories.map((c) => (
        <li key={c.id} className="px-5 py-3.5" data-testid="grade-category">
          <div className="flex items-baseline justify-between gap-4">
            <p className="min-w-0 text-sm">
              <span className="font-medium text-slate-900">{c.name}</span>
              {weighted && <span className="text-slate-600"> · {points(c.weight)}% of the grade</span>}
            </p>
            {c.average !== null && <p className="font-semibold tabular-nums text-slate-900">{gradeText(c.average)}</p>}
          </div>
          {c.average === null ? (
            <p className="mt-1 text-sm text-slate-500">Nothing graded yet, so it doesn&rsquo;t count yet.</p>
          ) : (
            <>
              <div className="mt-2">
                <ProgressBar value={c.average} label={`${c.name} average`} />
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                {points(c.earned)} of {plural(c.possible, "point", points)}, from {plural(c.counted, "graded item")}
                {c.dropped > 0 && `, with ${plural(c.dropped, "score")} dropped`}
                {c.extra > 0 && `, with ${plural(c.extra, "extra credit point", points)}`}
              </p>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/** "Semester 1: 88% B so far." beside a quarter's grade. */
export function besideText(g: StudentClassGrade): string {
  const { term, grade } = g.beside!;
  return `${termName(term)}: ${savedText(grade)}.`;
}

/** The grades a semester's (or year's) is put together from. */
export function Parts({ parts }: { parts: NonNullable<ClassGrade["parts"]> }) {
  return (
    <>
      <ul className="divide-y divide-slate-100 text-sm" data-testid="grade-parts">
        {parts.map((p) => (
          <li key={p.name} className="flex flex-wrap items-baseline justify-between gap-x-4 px-5 py-2.5">
            <span className="font-medium text-slate-900">
              {p.name} <span className="font-normal text-slate-600">· {p.share}%</span>
            </span>
            <span className="tabular-nums text-slate-900">{p.overall === null ? <span className="text-slate-600">No grade yet</span> : gradeText(p.overall)}</span>
          </li>
        ))}
      </ul>
      {parts.some((p) => p.overall === null) && <p className="border-t border-slate-100 px-5 py-2.5 text-sm text-slate-600">One with no grade yet is left out, and the others share its part.</p>}
    </>
  );
}

/** One student's class grade, for the teacher: the number the student sees too, and the categories. */
export function StudentGradeSummary({ g, courseId, semesterHref }: { g: StudentClassGrade; courseId: string; semesterHref: (t: Term) => string }) {
  if (!g.currentYear) return null;
  const { overall, letter, counted, categories } = g.grade;
  const notShared = g.items.filter((i) => !i.released && itemGrade(i) !== null).length;
  const uncounted = g.setup.categories.length === 0 ? 0 : g.items.filter((i) => i.categoryId === null && i.released && itemGrade(i) !== null).length;
  return (
    <section
      aria-labelledby="class-grade"
      className="scroll-mt-6 overflow-hidden panel"
      data-testid="student-class-grade"
    >
      <header className="bar flex flex-wrap items-start justify-between gap-3 px-5 py-3">
        <div>
          <h2 id="class-grade" className="text-xl font-bold">
            {g.term ? `${termName(g.term)} grade` : "Class grade"}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">
            {g.closed ? (overall === null ? "Closed, with no grade." : "Closed: this is the grade saved then.") : overall === null ? "Nothing is graded and shared yet." : `All units, from ${plural(counted, "graded item")}.`}
          </p>
          {notShared > 0 && (
            <p className="mt-0.5 text-sm text-slate-600" data-testid="not-shared">
              {g.closed
                ? `The student may not see this grade until you share ${plural(notShared, "more score")}.`
                : `${plural(notShared, "score")} ${notShared === 1 ? "isn’t" : "aren’t"} in it: not shared with the student yet.`}
            </p>
          )}
          {uncounted > 0 && (
            <p className="mt-0.5 text-sm text-slate-600">
              {plural(uncounted, "graded item")} {uncounted === 1 ? "isn’t" : "aren’t"} counted: no category.{" "}
              <Link href={classGradesPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                Pick one in Grades
              </Link>
            </p>
          )}
        </div>
        {g.term && <SemesterChips terms={termsOf(g.terms)} selected={g.term} hrefFor={semesterHref} />}
        <p className="text-3xl font-semibold tabular-nums text-slate-900">{overall === null ? "—" : gradeText(overall)}
          {letter && <span className="ml-3" data-testid="letter">{letter}</span>}
        </p>
      </header>
      {g.beside && <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-700">{besideText(g)}</p>}
      {g.grade.parts && (
        <div className="border-t border-slate-100">
          <Parts parts={g.grade.parts} />
        </div>
      )}
      {categories.length > 0 && (
        <div className="border-t border-slate-100">
          <Categories categories={categories} weighted={g.setup.weighted} />
        </div>
      )}
      <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">
        {categories.length === 0
          ? "Points earned out of points possible. "
          : g.setup.weighted
            ? "In each category, points earned out of points possible. One with nothing graded yet is left out. "
            : "Points earned out of points possible; categories only group the items. "}
        <EditorsOnly settings>
          <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
            Change in Settings
          </Link>
        </EditorsOnly>
      </p>
    </section>
  );
}
