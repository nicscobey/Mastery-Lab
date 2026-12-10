import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { TestRules, TestTaker } from "@/app/ui/test-sitting";
import { requireTeacher } from "@/lib/auth";
import { getClassContent } from "@/lib/class-content";
import { testPath } from "@/lib/paths";
import { questionCount } from "@/lib/test-rules";
import { getTestBuilder, getTestPreview } from "@/lib/tests";

export const metadata: Metadata = {
  title: "Preview as student",
};

// "Preview as student" (docs/redesign-phase-8-plan.md, 8a): the start page
// and the sitting as a student sees them, with a paper drawn now (random
// blocks and shuffles), a working timer and reference sheets. Nothing is
// saved and nothing is reported.
export default function TestPreviewPage({ params }: PageProps<"/classes/[id]/tests/[testId]/preview">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId }) => (
          <Preview courseId={id} testId={testId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ courseId, testId }: { courseId: string; testId: string }) {
  const user = await requireTeacher();
  const content = await getClassContent(user.id, courseId);
  if (!content) notFound();
  const builder = await getTestBuilder(content, testId);
  if (!builder) notFound();
  const { paper, keys } = await getTestPreview(builder);
  const { test } = builder;
  // The first period's settings, if it's assigned anywhere; otherwise the defaults.
  const period = builder.periods.find((p) => !p.archived) ?? null;
  const sheets = period?.sheets ?? [];
  const release = period?.release ?? "after_close";
  const now = new Date();
  const back = testPath(courseId, test.id);

  return (
    <div className="space-y-4">
      <p className="rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="preview-banner">
        Preview as student: {period ? "this uses the first period's settings" : "not assigned yet, so no reference sheets"}.
        Nothing is saved. <Link href={back} className="font-medium underline">Back to the {test.kind === "test" ? "test" : "quiz"}</Link>
      </p>
      <TestTaker
        periodTestId=""
        initial={null}
        release={release}
        exitHref={back}
        preview={{
          keys,
          minutes: test.timeLimitMinutes,
          state: {
            attempt_id: "preview",
            status: "in_progress",
            started_at: now.toISOString(),
            deadline_at: now.toISOString(),
            submitted_at: null,
            time_multiplier: 1,
            server_now: now.toISOString(),
            title: test.title,
            kind: test.kind,
            instructions: test.instructions,
            reference_sheet_ids: sheets,
            paper,
          },
        }}
        rules={
          <TestRules
            key="rules"
            title={test.title}
            kind={test.kind}
            minutes={test.timeLimitMinutes}
            extraTime={false}
            questions={questionCount(builder.items)}
            closesAt={null}
            now={now.getTime()}
            sheetIds={sheets}
            release={release}
            instructions={test.instructions}
          />
        }
      />
    </div>
  );
}
