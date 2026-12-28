import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { ReviewPreviewRunner } from "@/app/ui/review-preview-runner";
import { requireClassTeacher } from "@/lib/class-access";
import { practicePath, practicePeriodPath, practicePreviewPath } from "@/lib/paths";
import { getPreviewReferenceSheets, getReviewPreview, practiceClassOf } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Try it",
};

// ?assignment=<id> ("Preview as a student" on a period's page): the preview
// also offers that period's reference sheets, and Exit goes back there.
export default function PracticePreviewPage({ params, searchParams }: PageProps<"/classes/[id]/practice/[reviewId]/preview">) {
  return (
    <main data-fills-screen className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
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
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const [home, preview, assignment] = await Promise.all([
    practiceClassOf(reviewId),
    getReviewPreview(teacherId, reviewId),
    getPreviewReferenceSheets(teacherId, reviewId, assignmentId),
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
