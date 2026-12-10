import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { GradesFilters } from "@/app/ui/grades-filters";
import { GradesTable } from "@/app/ui/grades-table";
import { PeriodChips } from "@/app/ui/period-chips";
import { requireTeacher } from "@/lib/auth";
import { getClassGrades, readGradesQuery, type GradesQuery } from "@/lib/grades-data";
import { classGradesCsvPath, classGradesPath } from "@/lib/paths";
import { formatSchoolYear } from "@/lib/school-year";

export const metadata: Metadata = {
  title: "Grades",
};

// A class's Grades tab (docs/redesign-phase-5-plan.md §1). Filters live in
// the address: ?period=, ?unit= (a unit id, "none" or "all"), ?all=1 to show
// practice, labs and tests that aren't graded too.
export default function GradesPage({ params, searchParams }: PageProps<"/classes/[id]/grades">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Grades courseId={id} query={readGradesQuery(query)} />
        ))}
      </Suspense>
    </main>
  );
}

async function Grades({ courseId, query }: { courseId: string; query: GradesQuery }) {
  const user = await requireTeacher();
  const grades = await getClassGrades(user.id, courseId, query);
  if (!grades) notFound();
  const { content, periods, selected, unit, onlyGraded } = grades;

  // Every link keeps the other filters.
  const view = { period: selected?.id ?? null, unit, all: !onlyGraded };
  const href = (change: Partial<typeof view>) => classGradesPath(courseId, { ...view, ...change });
  const unitHref = Object.fromEntries(
    [...content.units.map((u) => u.id), "none", "all"].map((id) => [id, href({ unit: id })]),
  );
  const rowCount = grades.groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <div className="space-y-6">
      <ClassHeader
        content={content}
        tab="grades"
        aside={
          <PeriodChips
            periods={periods}
            selectedId={selected?.id ?? null}
            allHref={href({ period: null })}
            hrefFor={(id) => href({ period: id })}
          />
        }
      />

      {grades.pastYear ? (
        <p className="rounded-xl border border-slate-200 bg-white px-5 py-6 text-sm text-slate-600">
          Grades show the current school year only. This class is from {formatSchoolYear(content.course.schoolYear)}.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <GradesFilters
              key={String(onlyGraded)}
              units={content.units}
              unit={unit}
              unitHref={unitHref}
              onlyGraded={onlyGraded}
              toggleHref={href({ all: onlyGraded })}
            />
            {/* Send to Canvas joins Export CSV here once Canvas sync is built. */}
            {grades.columns.length > 0 && rowCount > 0 && (
              <a href={classGradesCsvPath(courseId, view)} download className={secondaryButtonClass}>
                Export CSV
              </a>
            )}
          </div>

          {periods.length === 0 ? (
            <Empty>This class has no open periods yet.</Empty>
          ) : grades.practiceInUnit === 0 ? (
            <Empty>
              No practice, labs or tests in {grades.unitTitle} are assigned to {selected ? selected.label : "a period"} yet.
            </Empty>
          ) : grades.columns.length === 0 ? (
            <Empty>
              Nothing in {grades.unitTitle} counts for a grade yet.{" "}
              <Link href={href({ all: true })} className="font-medium text-brand-700 hover:text-brand-800">
                Show everything
              </Link>
            </Empty>
          ) : rowCount === 0 ? (
            <Empty>
              No students in {selected ? selected.label : "this class"} yet. Share a class code from the Students tab.
            </Empty>
          ) : (
            <>
              <GradesTable grades={grades} courseId={courseId} />
              <p className="text-xs text-slate-500">
                Click a cell to open that student&rsquo;s work. &ldquo;—&rdquo; means not assigned or not in the period
                then. Columns follow the order of the unit. Only this school year is shown.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-slate-300 bg-white px-5 py-6 text-sm text-slate-600">{children}</p>
  );
}
