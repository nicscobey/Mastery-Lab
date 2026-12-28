import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { FamilyOverview } from "@/app/ui/class-overview";
import { FamilyClassHeader } from "@/app/ui/family-class";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { getObservedGrades } from "@/lib/class-grade-data";
import { getLinkedStudents, getObservedYears } from "@/lib/family";
import { settledWork } from "@/lib/observer-home";
import { familyGradesPath } from "@/lib/paths";
import { getFamilyOverview } from "@/lib/class-overview-data";

export const metadata: Metadata = {
  title: "Class",
};

// A class's Overview for an observer, read-only (docs/class-overview-design.md §4).
// Anyone not linked to this student, or a class they aren't in, gets "not found".
export default function FamilyClassPage({ params }: PageProps<"/family/[studentId]/classes/[courseId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton tabs />}>
        {params.then(({ studentId, courseId }) => (
          <FamilyClass studentId={studentId} courseId={courseId} />
        ))}
      </Suspense>
    </main>
  );
}

async function FamilyClass({ studentId, courseId }: { studentId: string; courseId: string }) {
  await requireUser();
  const [overview, students] = await Promise.all([getFamilyOverview(studentId, courseId), getLinkedStudents()]);
  if (!overview) notFound();
  // An ended class has nothing coming up: its grades are what there is to see.
  if ((await getObservedYears(studentId))[courseId]?.closed_at) redirect(familyGradesPath(studentId, courseId));
  // Only when something looks late: the grades say whether practice already has full credit.
  const work = overview.work.some((w) => w.kind === "practice" && w.state === "past_due")
    ? settledWork(overview.work, (await getObservedGrades(studentId)).grades.get(courseId))
    : overview.work;
  return (
    <div data-testid="family-class-page">
      <FamilyClassHeader studentId={studentId} courseId={courseId} overview={overview} tab="overview" students={students} />
      <FamilyOverview studentId={studentId} courseId={courseId} overview={{ ...overview, work }} />
    </div>
  );
}
