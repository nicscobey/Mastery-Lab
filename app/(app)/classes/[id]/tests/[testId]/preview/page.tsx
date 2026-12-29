import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ClassSkeleton } from "@/app/ui/class-header";
import { TestRules, TestTaker } from "@/app/ui/test-sitting";
import { handGradedOf } from "@/lib/test-sitting";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassOutline } from "@/lib/class-content";
import { testPath } from "@/lib/paths";
import { questionCount } from "@/lib/test-rules";
import { getAssessmentPage } from "@/lib/assessment-data";
import { getTestPreview } from "@/lib/tests";
import { filesFor } from "@/lib/content-files-data";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Preview as student",
};

// "Preview as student" (docs/redesign-phase-8-plan.md, 8a): the start page
// and the sitting as a student sees them, with a paper drawn now (random
// blocks and shuffles), a working timer and reference sheets. Nothing is
// saved and nothing is reported.
export default function TestPreviewPage({ params }: PageProps<"/classes/[id]/tests/[testId]/preview">) {
  return (
    <main data-fills-screen className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId }) => (
          <Preview courseId={id} testId={testId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ courseId, testId }: { courseId: string; testId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassOutline(teacherId, courseId);
  if (!content) notFound();
  const page = await getAssessmentPage(content, testId);
  if (!page) notFound();
  const { builder, settings } = page;
  const { paper, keys } = await getTestPreview(builder);
  const { test } = builder;
  // The assessment's own settings (each period starts with a copy of them).
  const sheets = settings.sheets;
  const release = settings.release;
  const instructionsHtml = settings.instructionsHtml.trim() === "" ? null : settings.instructionsHtml;
  const instructionsFiles = await filesFor(await createClient(), instructionsHtml);
  const now = new Date();
  const back = testPath(courseId, test.id);

  return (
    <div className="space-y-4">
      <TestTaker
        periodTestId=""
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
            instructions_html: instructionsHtml,
            reference_sheet_ids: sheets,
            calculator: settings.calculator,
            one_at_a_time: settings.oneAtATime,
            allow_back: settings.allowBack,
            lock_on_leave: settings.lockOnLeave,
            furthest_position: 1,
            paper,
          },
        }}
        rules={
          <TestRules
            key="rules"
            note={
      <p className="mb-6 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900" data-testid="preview-banner">
        Preview as student, with this assessment&rsquo;s settings (a period with its own settings may differ). Nothing is
        saved. <Link href={back} className="font-medium underline">Back to the assessment</Link>
      </p>
            }
            title={test.title}
            kind={test.kind}
            minutes={test.timeLimitMinutes}
            extraTime={false}
            questions={questionCount(builder.items)}
            closesAt={null}
            now={now.getTime()}
            sheetIds={sheets}
            release={release}
            handGraded={handGradedOf(page.graded.hand, page.graded.other)}
            instructionsHtml={instructionsHtml}
            instructionsFiles={instructionsFiles}
            oneAtATime={settings.oneAtATime ? { allowBack: settings.allowBack } : null}
            lockOnLeave={settings.lockOnLeave}
          />
        }
      />
    </div>
  );
}
