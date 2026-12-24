import { EditorsOnly } from "@/app/ui/class-role";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { AcceptAnswers } from "@/app/ui/accept-answers";
import { ClassSkeleton } from "@/app/ui/class-header";
import { PageTop } from "@/app/ui/page-top";
import { QuestionText } from "@/app/ui/question-text";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import { classPath, testPath, testResultsPath } from "@/lib/paths";
import { getWrongAnswers } from "@/lib/test-results";

export const metadata: Metadata = {
  title: "Answers marked wrong",
};

// A fill in the blanks or number question after a test
// (docs/review/question-types.md, part 3): the answers marked wrong, most
// common first, and "Accept this", which scores every paper with it again.
export default function WrongAnswersPage({ params }: PageProps<"/classes/[id]/tests/[testId]/periods/[periodId]/questions/[questionId]">) {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId, periodId, questionId }) => (
          <WrongAnswers courseId={id} testId={testId} periodId={periodId} questionId={questionId} />
        ))}
      </Suspense>
    </main>
  );
}

async function WrongAnswers({ courseId, testId, periodId, questionId }: { courseId: string; testId: string; periodId: string; questionId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  const view = await getWrongAnswers(content, testId, periodId, questionId);
  if (!view) notFound();
  const heading = view.number ? `Question ${view.number}` : "Question";
  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={testPath(courseId, testId)} className="font-medium hover:text-slate-900">
            {view.test.title}
          </Link>
          <span aria-hidden>/</span>
          <Link href={testResultsPath(courseId, testId, periodId)} className="font-medium hover:text-slate-900">
            {view.periodLabel}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{heading}</span>
        </nav>
        <h1 className="page-title mt-4">{heading}: answers marked wrong</h1>
      </PageTop>

      <div className="mt-6 flex flex-col gap-6">
        <section className="panel flex flex-col gap-3 px-5 py-4">
          <QuestionText text={view.prompt} html={view.promptHtml} pictures={view.pictures} />
          <div className="rounded-md bg-accent-50 px-3 py-1.5 text-sm text-accent-900" data-testid="right-answer">
            {view.key.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </section>
        <EditorsOnly>
          <AcceptAnswers courseId={courseId} questionId={questionId} manyBlanks={view.manyBlanks} answers={view.answers} periods={view.test.assignments.length} />
        </EditorsOnly>
      </div>
    </>
  );
}
