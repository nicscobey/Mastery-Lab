import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { UnitWork } from "@/app/ui/student-class";
import { getClosedUnits } from "@/lib/semester-close-data";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { classPreviewPath, classUnitsPath } from "@/lib/paths";
import { previewCourse } from "@/lib/student-preview";

export const metadata: Metadata = {
  title: "See as a student",
};

// "See as a student" (docs/units-page-design.md §2, U1): the class page as a
// period's students see it, read-only. Built from the teacher's own view of the
// class (lib/student-preview.ts), so no student account is involved and no
// work is recorded. ?period= picks the period (the first one by default).
export default function PreviewPage({ params, searchParams }: PageProps<"/classes/[id]/preview">) {
  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id }, query]) => (
          <Preview courseId={id} periodId={typeof query.period === "string" ? query.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ courseId, periodId }: { courseId: string; periodId: string | null }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  const periods = content.periods.filter((p) => !p.archived);
  const period = periods.find((p) => p.id === periodId) ?? periods[0];
  const course = period ? previewCourse(content, period.id, new Date()) : null;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900">
        <p>
          <strong>Student view{period ? ` of ${period.label}` : ""}.</strong> This is what its students see. It&rsquo;s read-only: links and
          buttons are off, and nothing is saved.
        </p>
        <Link href={classUnitsPath(courseId)} className={secondaryButtonClass}>
          Back to Units
        </Link>
      </div>
      {periods.length > 1 && (
        <nav aria-label="Period" className="flex flex-wrap gap-1.5">
          {periods.map((p) => (
            <Link
              key={p.id}
              href={classPreviewPath(courseId, p.id)}
              aria-current={p.id === period?.id ? "page" : undefined}
              className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-medium ${
                p.id === period?.id ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      )}
      {course ? (
        <div inert data-testid="student-preview">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{course.name}</h1>
          <p className="mt-1 text-sm text-slate-600">{course.periodLabel}</p>
          <UnitWork course={course} closedUnits={await getClosedUnits(course.id)} />
        </div>
      ) : (
        <p className="text-sm text-slate-600">This class has no periods yet, so there&rsquo;s no student view to show.</p>
      )}
    </div>
  );
}
