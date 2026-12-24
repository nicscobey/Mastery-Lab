import { getNoteCounts } from "@/lib/student-notes-data";
import { EditorsOnly } from "@/app/ui/class-role";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassCodeCard } from "@/app/ui/class-code-card";
import { ClassHeader, ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { PeriodChips } from "@/app/ui/period-chips";
import { StudentsRoster } from "@/app/ui/students-roster";
import { requireClassTeacher } from "@/lib/class-access";
import { classStudentsPath, managePeriodsPath, studentPath } from "@/lib/paths";
import { getClassStudents } from "@/lib/students";

export const metadata: Metadata = {
  title: "Students",
};

// A class's Students tab (docs/redesign-phase-4-plan.md §1): a card per
// period with its class code, and the roster. ?period= selects one period;
// the old period page redirects here with it.
export default function StudentsPage({ params, searchParams }: PageProps<"/classes/[id]/students">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Students courseId={id} periodId={typeof query.period === "string" ? query.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Students({ courseId, periodId }: { courseId: string; periodId: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const data = await getClassStudents(teacherId, courseId);
  if (!data) notFound();
  const { content, periods } = data;

  // A selected period may be archived (from an old link); the chips list open ones.
  const selected = periods.find((p) => p.id === periodId) ?? null;
  const openPeriods = periods.filter((p) => !p.archived);
  const cards = selected ? [selected] : openPeriods;
  const inView = (periodOf: string) => !selected || periodOf === selected.id;
  const rows = data.active.filter((r) => inView(r.periodId));
  const removed = data.removed.filter((r) => inView(r.periodId));
  const studentHref = Object.fromEntries(
    [...data.active, ...data.removed].map((r) => [r.studentId, studentPath(courseId, r.studentId, { period: selected?.id })]),
  );

  const noteCounts = await getNoteCounts(courseId);

  return (
    <div className="space-y-6">
      <ClassHeader
        content={content}
        tab="students"
        aside={
          <PeriodChips
            periods={openPeriods}
            selectedId={selected?.id ?? null}
            allHref={classStudentsPath(courseId)}
            hrefFor={(id) => classStudentsPath(courseId, id)}
          />
        }
      />

      <section aria-labelledby="periods" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="periods" className="text-xl font-bold text-slate-900">
            {selected ? "Period" : "Periods"}
          </h2>
          <EditorsOnly settings>
            <Link href={managePeriodsPath(courseId)} className={secondaryButtonClass}>
              Manage periods
            </Link>
          </EditorsOnly>
        </div>
        {cards.length === 0 ? (
          <div className="empty-state px-5 py-6 text-sm">
            This class has no open periods. Add one from Manage periods.
          </div>
        ) : (
          cards.map((p) => <ClassCodeCard key={p.id} period={p} />)
        )}
      </section>

      <StudentsRoster
        courseId={courseId}
        rows={rows}
        removed={removed}
        unitTitle={data.currentUnit?.title ?? null}
        studentHref={studentHref}
        noteCounts={noteCounts}
        emptyText={
          selected
            ? `No students in ${selected.label} yet. Share its class code to get started.`
            : "No students yet. Share a class code to get started."
        }
      />
    </div>
  );
}
