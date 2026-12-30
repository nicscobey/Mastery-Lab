import { WayBack } from "@/app/ui/way";
import { getGradingNotes } from "@/lib/student-notes-data";
import { getTogether } from "@/lib/grading-together-data";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { GradeAnswers } from "@/app/ui/grade-answers";
import { PageTop } from "@/app/ui/page-top";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassWork } from "@/lib/class-content";
import { ALL_PERIODS, testPath, testResultsPath } from "@/lib/paths";
import { getGrading, getGradingAll } from "@/lib/test-grading-data";

export const metadata: Metadata = {
  title: "Grade answers",
};

// "Grade answers" (docs/review/question-types.md, part 5): the typed and paper
// answers of an assessment in one period, or in every period together when the
// address says "all" in place of a period. "?student=" opens one student's.
export default function GradeAnswersPage({ params, searchParams }: PageProps<"/classes/[id]/tests/[testId]/periods/[periodId]/grade">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, testId, periodId }, { student }]) => (
          <Grade courseId={id} testId={testId} periodId={periodId} student={typeof student === "string" ? student : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Grade({ courseId, testId, periodId, student }: { courseId: string; testId: string; periodId: string; student: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassWork(teacherId, courseId);
  if (!content) notFound();
  const all = periodId === ALL_PERIODS;
  const [grading, together, notes] = await Promise.all([
    all ? getGradingAll(content, testId) : getGrading(content, testId, periodId),
    getTogether(courseId),
    getGradingNotes(courseId),
  ]);
  if (!grading) notFound();
  return (
    <>
      <PageTop>
        <WayBack href={all ? testPath(courseId, testId) : testResultsPath(courseId, testId, periodId)} label={all ? grading.test.title : <>{grading.test.title}: {grading.periodLabel}</>} />
        <h1 className="page-title">
          Grade answers: {grading.test.title}, {all ? "all periods" : grading.periodLabel}
        </h1>
      </PageTop>
      {grading.papers.length === 0 ? (
        <p className="panel mt-6 p-6 text-slate-700">Nothing to grade yet. Typed and paper answers show here once students submit.</p>
      ) : (
        <GradeAnswers courseId={courseId} activityId={grading.test.activityId} together={together} notes={notes} questions={grading.questions} papers={grading.papers} readAt={grading.readAt} student={student} />
      )}
    </>
  );
}
