import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReviewPreviewRunner } from "@/app/ui/review-preview-runner";
import { requireTeacher } from "@/lib/auth";
import { getPreviewReferenceSheets, getReviewPreview } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Preview review",
};

// ?assignment=<id> (the "Preview as a student" link on an assignment):
// the preview also offers that assignment's reference sheets.
export default function ReviewPreviewPage({ params, searchParams }: PageProps<"/reviews/[reviewId]/preview">) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" aria-busy="true" />}>
        {Promise.all([params, searchParams]).then(([{ reviewId }, query]) => (
          <Preview reviewId={reviewId} assignmentId={typeof query.assignment === "string" ? query.assignment : undefined} />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ reviewId, assignmentId }: { reviewId: string; assignmentId?: string }) {
  const user = await requireTeacher();
  const [preview, assignment] = await Promise.all([
    getReviewPreview(user.id, reviewId),
    getPreviewReferenceSheets(user.id, reviewId, assignmentId),
  ]);
  if (!preview) notFound();
  return <ReviewPreviewRunner preview={preview} assignment={assignment} />;
}
