import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FamilyClassHeader } from "@/app/ui/family-class";
import { GradesPage } from "@/app/ui/grades-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { PrintPage } from "@/app/ui/print-page";
import { requireUser } from "@/lib/auth";
import { getObservedClassGrade } from "@/lib/class-grade-data";
import { firstNameOf } from "@/lib/class-overview";
import { getFamilyOverview } from "@/lib/class-overview-data";
import { getFamilyStudent, getLinkedStudents, observedCourses } from "@/lib/family";
import { getMissedLeft } from "@/lib/missed-practice";
import { toTerm, type Term } from "@/lib/semesters";

export const metadata: Metadata = {
  title: "Grades",
};

// A student's Grades page for their observer (docs/grades-page-design.md):
// the same grades, never one the student can't see yet. Anyone not linked to
// this student, or a class they aren't in, gets "not found".
export default function ObservedGradesPage({ params, searchParams }: PageProps<"/family/[studentId]/classes/[courseId]/grades">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton tabs />}>
        {Promise.all([params, searchParams]).then(([{ studentId, courseId }, { semester }]) => (
          <ObservedGrades studentId={studentId} courseId={courseId} semester={toTerm(semester)} />
        ))}
      </Suspense>
    </main>
  );
}

async function ObservedGrades({ studentId, courseId, semester }: { studentId: string; courseId: string; semester: Term | null }) {
  await requireUser();
  // The overview is the check: a link, and a class the student is in.
  const overview = await getFamilyOverview(studentId, courseId);
  if (!overview) notFound();
  const [grade, students, missed, view] = await Promise.all([getObservedClassGrade(studentId, courseId, semester), getLinkedStudents(), getMissedLeft(courseId, studentId), getFamilyStudent(studentId)]);
  if (!grade) notFound();
  return (
    <div data-testid="family-grades-page">
      <FamilyClassHeader studentId={studentId} courseId={courseId} overview={overview} tab="grades" students={students} aside={<PrintPage />} />
      <GradesPage g={grade} student={overview.student} courseId={courseId} missed={missed} classes={observedCourses(view)} observed={{ studentId, name: firstNameOf(overview.student) }} />
    </div>
  );
}
