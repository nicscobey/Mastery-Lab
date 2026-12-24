import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FamilyClassHeader } from "@/app/ui/family-class";
import { PageSkeleton } from "@/app/ui/page-top";
import { SyllabusRead } from "@/app/ui/syllabus-read";
import { requireUser } from "@/lib/auth";
import { getLinkedStudents } from "@/lib/family";
import { getFamilyOverview, getFamilySyllabus } from "@/lib/class-overview-data";

export const metadata: Metadata = {
  title: "Syllabus",
};

/** The class's syllabus for an observer, once the teacher shows it. */
export default function FamilySyllabusPage({ params }: PageProps<"/family/[studentId]/classes/[courseId]/syllabus">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10 print:max-w-none print:p-0">
      <Suspense fallback={<PageSkeleton tabs />}>
        {params.then(({ studentId, courseId }) => (
          <FamilySyllabus studentId={studentId} courseId={courseId} />
        ))}
      </Suspense>
    </main>
  );
}

async function FamilySyllabus({ studentId, courseId }: { studentId: string; courseId: string }) {
  await requireUser();
  const [overview, data, students] = await Promise.all([getFamilyOverview(studentId, courseId), getFamilySyllabus(studentId, courseId), getLinkedStudents()]);
  if (!overview) notFound();
  return (
    <div className="space-y-6">
      {/* "contents": the students at the top stay there over the whole page. */}
      <div className="contents print:hidden">
        <FamilyClassHeader studentId={studentId} courseId={courseId} overview={overview} tab="syllabus" students={students} />
      </div>
      {data ? (
        <SyllabusRead name={overview.name} syllabus={data.syllabus} files={data.files} />
      ) : (
        <p className="text-slate-600" data-testid="syllabus-none">
          The teacher hasn&rsquo;t shared a syllabus yet.
        </p>
      )}
    </div>
  );
}
