import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { LiveView } from "@/app/ui/test-live";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import { classPath, testPath } from "@/lib/paths";
import { getAccessCode } from "@/lib/assessment-data";
import { getLiveState, getTestBuilder } from "@/lib/tests";

export const metadata: Metadata = {
  title: "Live view",
};

// The live view of a test (docs/redesign-phase-8-plan.md, 8b): every period
// taking it now, updated as students start, leave, come back and submit.
export default function TestLivePage({ params, searchParams }: PageProps<"/classes/[id]/tests/[testId]/live">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, testId }, sp]) => (
          <Live courseId={id} testId={testId} period={typeof sp.period === "string" ? sp.period : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Live({ courseId, testId, period }: { courseId: string; testId: string; period: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassContent(teacherId, courseId);
  if (!content) notFound();
  const builder = await getTestBuilder(content, testId);
  if (!builder) notFound();
  const [initial, accessCode] = await Promise.all([getLiveState(testId), getAccessCode(testId)]);
  if (!initial) notFound();
  const periodLabels = Object.fromEntries(content.periods.map((p) => [p.id, p.label]));
  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={testPath(courseId, testId)} className="font-medium hover:text-slate-900">
            {builder.test.title}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">Live view</span>
        </nav>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="page-title">Live: {builder.test.title}</h1>
          <SeeAsStudent />
        </div>
        {accessCode && (
          <p className="mt-2 text-slate-700" data-testid="live-access-code">
            Access code: <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xl font-semibold tracking-widest text-slate-900">{accessCode}</span>
          </p>
        )}
      </PageTop>
      <LiveView
        courseId={courseId}
        testId={testId}
        initial={initial}
        periodLabels={periodLabels}
        initialPeriod={period && periodLabels[period] ? period : null}
      />
    </>
  );
}
