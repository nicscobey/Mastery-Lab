import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReviewPreviewRunner } from "@/app/ui/review-preview-runner";
import { requireTeacher } from "@/lib/auth";
import { practicePath, practicePeriodPath, practicePreviewPath } from "@/lib/paths";
import { getPreviewReferenceSheets, getReviewPreview, practiceClassOf } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Try it",
};

// ?assignment=<id> ("Preview as a student" on a period's page): the preview
// also offers that period's reference sheets, and Exit goes back there.
export default function PracticePreviewPage({ params, searchParams }: PageProps<"/classes/[id]/practice/[reviewId]/preview">) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" aria-busy="true" />}>
        {Promise.all([params, searchParams]).then(([{ id, reviewId }, query]) => (
          <Preview
            courseId={id}
            reviewId={reviewId}
            assignmentId={typeof query.assignment === "string" ? query.assignment : undefined}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ courseId, reviewId, assignmentId }: { courseId: string; reviewId: string; assignmentId?: string }) {
  const user = await requireTeacher();
  const [home, preview, assignment] = await Promise.all([
    practiceClassOf(user.id, reviewId),
    getReviewPreview(user.id, reviewId),
    getPreviewReferenceSheets(user.id, reviewId, assignmentId),
  ]);
  if (!preview || !home) notFound();
  if (home !== courseId) redirect(practicePreviewPath(home, reviewId, assignmentId));
  return (
    <ReviewPreviewRunner
      preview={preview}
      assignment={assignment}
      exitHref={assignment ? practicePeriodPath(courseId, reviewId, assignment.classId) : practicePath(courseId, reviewId)}
    />
  );
}
