import { requireClassTeacher } from "@/lib/class-access";
import { EditorsOnly } from "@/app/ui/class-role";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { GradesPage as MyGradesPage } from "@/app/ui/grades-page";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { GradeFilterBar } from "@/app/ui/grade-filter-bar";
import { GroupByPeriod } from "@/app/ui/grade-view-controls";
import { GradesFilters } from "@/app/ui/grades-filters";
import { GradesTable } from "@/app/ui/grades-table";
import { ClosedGrades } from "@/app/ui/closed-grades";
import { SemesterClosing } from "@/app/ui/semester-closing";
import { SemesterChips } from "@/app/ui/semester-chips";
import { PeriodChips } from "@/app/ui/period-chips";
import { PrintPage } from "@/app/ui/print-page";
import { StudentClassGone, StudentClassHeader } from "@/app/ui/student-class";
import { ToastProvider } from "@/app/ui/toast";
import { UncategorizedItems } from "@/app/ui/uncategorized-items";
import { requireUser } from "@/lib/auth";
import { getMyClassGrade } from "@/lib/class-grade-data";
import { filterCount, NO_FILTERS, type GradeFilters } from "@/lib/grade-filters";
import { dropLines } from "@/lib/drop-lowest";
import { termName, type Term } from "@/lib/semesters";
import { scaleText } from "@/lib/letters";
import { getLatePolicy } from "@/lib/gradebook-data";
import { getClassGrades, readGradesQuery, type GradesQuery } from "@/lib/grades-data";
import { getMissedLeft } from "@/lib/missed-practice";
import { classGradesCsvPath, classGradesPath, classSettingsPath } from "@/lib/paths";
import { getStudentCourse, getStudentCourses, resolveStudentClass } from "@/lib/student-pages-data";

export const metadata: Metadata = {
  title: "Grades",
};

// A class's Grades tab (docs/redesign-phase-5-plan.md §1). Filters live in
// the address: ?period=, ?unit= (a unit id, "none" or "all"), ?all=1 to show
// practice, labs and tests that aren't graded too, and the filter bar's
// (lib/grade-filters.ts). A student gets their own
// grades here (docs/class-grade-design.md).
export default function GradesPage({ params, searchParams }: PageProps<"/classes/[id]/grades">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Grades courseId={id} query={readGradesQuery(query)} />
        ))}
      </Suspense>
    </main>
  );
}

async function Grades({ courseId, query }: { courseId: string; query: GradesQuery }) {
  const user = await requireUser();
  if (!user.isTeacher) return <StudentGrades studentId={user.id} name={user.displayName} id={courseId} semester={query.semester ?? null} />;
  const [grades, late] = await Promise.all([getClassGrades(courseId, query, { testStudents: true }), getLatePolicy(courseId).catch(() => null)]);
  if (!grades) notFound();
  const { access } = await requireClassTeacher(courseId, "see");
  const policy = late?.applied ?? null;
  const { content, periods, selected, unit, onlyGraded } = grades;
  const closed = content.course.closedAt !== null;

  // Every link keeps the other filters.
  const { filters, options } = grades;
  const filtered = filterCount(filters) > 0;
  const view = { period: selected?.id ?? null, unit, all: !onlyGraded, semester: grades.semester };
  const href = (change: Partial<typeof view> & { filters?: GradeFilters }) => classGradesPath(courseId, { ...view, filters, ...change });
  const unitHref = Object.fromEntries(
    [...content.units.map((u) => u.id), "none", "all"].map((id) => [id, href({ unit: id, filters: { ...filters, items: [], sort: null } })]),
  );
  const rowCount = grades.groups.reduce((n, g) => n + g.rows.length, 0);
  const shownStudents = new Set(grades.groups.flatMap((g) => g.rows.filter((r) => !r.isTest).map((r) => r.studentId))).size;
  // Before the filters: whether there's a table at all.
  const anyItems = options.items.length > 0;
  const anyStudents = options.students.length > 0;

  return (
    <div className="flex flex-col gap-6 sideways:gap-3">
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

        <>
          <div className="flex flex-wrap items-center justify-between gap-3 sideways:flex-nowrap">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 sideways:flex-nowrap sideways:gap-x-3">
              {grades.semester && (
                <SemesterChips
                  terms={grades.semesters}
                  selected={grades.semester}
                  hrefFor={(t) => href({ semester: t, unit: "all", filters: { ...filters, items: [] } })}
                />
              )}
              <GradesFilters
                key={String(onlyGraded)}
                units={content.units}
                unit={unit}
                unitHref={unitHref}
                onlyGraded={onlyGraded}
                toggleHref={href({ all: onlyGraded })}
              />
              {/* One period, or one chosen: nothing to group. */}
              {!selected && periods.length > 1 && anyItems && anyStudents && (
                <EditorsOnly settings>
                  <GroupByPeriod courseId={courseId} initial={grades.byPeriod} />
                </EditorsOnly>
              )}
            </div>
            {/* Send to Canvas joins Export CSV here once Canvas sync is built. */}
            {grades.columns.length > 0 && rowCount > 0 && (
              <a href={classGradesCsvPath(courseId, { ...view, filters })} download className={secondaryButtonClass}>
                {closed ? "Download grades" : "Export CSV"}
              </a>
            )}
          </div>

          {closed ? access.canChangeSettings && (
            <ClosedGrades courseId={courseId} closing={grades.closing} letters={grades.setup.letters ?? null} />
          ) : grades.closing && (
            <EditorsOnly settings>
              <SemesterClosing key={JSON.stringify([grades.closing.term, grades.closing.readyAt, grades.closing.closedAt])} courseId={courseId} closing={grades.closing} />
            </EditorsOnly>
          )}

          {periods.length === 0 ? (
            <Empty>This class has no open periods yet.</Empty>
          ) : grades.practiceInUnit === 0 ? (
            <Empty>
              No practice, labs or tests in {grades.unitTitle} are assigned to {selected ? selected.label : "a period"} yet.
            </Empty>
          ) : !anyItems ? (
            <Empty>
              Nothing in {grades.unitTitle} counts {grades.semester ? `in ${termName(grades.semester)}` : "for a grade"} yet.{" "}
              <Link href={href({ all: true })} className="font-medium text-brand-700 hover:text-brand-800">
                Show everything
              </Link>
            </Empty>
          ) : !anyStudents ? (
            <Empty>
              No students in {selected ? selected.label : "this class"} yet. Share a class code from the Students tab.
            </Empty>
          ) : (
            <>
              <EditorsOnly>
                <UncategorizedItems courseId={courseId} items={grades.uncategorized} categories={grades.setup.categories} />
              </EditorsOnly>
              <p className="text-sm text-slate-600 sideways:order-last" data-testid="class-grade-rule">
                <span className="font-medium text-slate-900">{grades.semester ? `${termName(grades.semester)} grade` : "Class grade"}:</span>{" "}
                {grades.setup.categories.length === 0
                  ? "points earned out of points possible."
                  : grades.setup.weighted
                    ? `${grades.setup.categories.map((c) => `${c.name} ${c.weight}%`).join(" · ")}. In each, points earned out of points possible.`
                    : "points earned out of points possible; categories only group the items."}{" "}
                {dropLines(grades.setup.categories).map((l) => `${l} `)}
                {grades.setup.letters && `Letters: ${scaleText(grades.setup.letters.scale)}. `}
                Work counts once it&rsquo;s handed in, graded and shared, due or not. Missing work counts once it&rsquo;s past due.{" "}
                <EditorsOnly settings>
                  <Link href={classSettingsPath(courseId)} className="font-medium text-brand-700 hover:text-brand-800">
                    Change in Settings
                  </Link>
                </EditorsOnly>
              </p>
              <GradeFilterBar
                courseId={courseId}
                view={view}
                filters={filters}
                students={options.students}
                groups={options.groups}
                items={options.items}
                categories={grades.setup.categories.map((c) => ({ id: c.id, label: c.name }))}
                summary={`${shownStudents} of ${options.students.length} ${options.students.length === 1 ? "student" : "students"} · ${grades.columns.length} of ${options.items.length} ${options.items.length === 1 ? "item" : "items"}`}
              />
              {filtered && (grades.columns.length === 0 || rowCount === 0) ? (
                <Empty>
                  Nothing matches these filters.{" "}
                  <Link href={href({ filters: NO_FILTERS })} className="font-medium text-brand-700 hover:text-brand-800">
                    Clear filters
                  </Link>
                </Empty>
              ) : (
                <ToastProvider>
                  <GradesTable grades={grades} courseId={courseId} policy={policy} />
                </ToastProvider>
              )}
              {!closed && (
              <p className="text-xs text-slate-500">
                What you enter sits beside the student&rsquo;s own score, which is always kept. A score typed over theirs stays until you take it away; one typed where there was none gives way to their real score. A small corner mark means you entered it. To open a student&rsquo;s work, open the cell&rsquo;s details. <span className="max-sm:hidden sideways:hidden">Drag the right edge of a heading to make its column wider or narrower. </span>&ldquo;—&rdquo; means not assigned or not in the period
                then. &ldquo;Not given&rdquo; means you gave it to other students only: it never counts. Columns follow the order of the unit. Filters hide rows and columns; they never change a grade or an average.
              </p>
              )}
            </>
          )}
        </>
    </div>
  );
}

/** The student's own grades in this class. */
async function StudentGrades({ studentId, name, id, semester }: { studentId: string; name: string; id: string; semester: Term | null }) {
  const found = await resolveStudentClass(studentId, id);
  if (!found) notFound();
  if (found.kind === "period") redirect(classGradesPath(found.courseId));
  if (found.status !== "active") return <StudentClassGone name={found.name} archived={found.status === "archived"} />;
  const [course, courses, grade, missed] = await Promise.all([getStudentCourse(studentId, id), getStudentCourses(studentId), getMyClassGrade(id, semester), getMissedLeft(id, null)]);
  if (!course) notFound();
  return (
    <div className="space-y-4">
      <StudentClassHeader course={course} tab="grades" aside={<PrintPage />} />
      <MyGradesPage g={grade} student={name} courseId={id} missed={missed} classes={courses} />
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="empty-state px-5 py-6 text-sm">{children}</p>
  );
}
