import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ReviewPreviewRunner } from "@/app/ui/review-preview-runner";
import { requireTeacher } from "@/lib/auth";
import { getReviewPreview } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Preview review",
};

export default function ReviewPreviewPage({ params }: PageProps<"/reviews/[reviewId]/preview">) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" aria-busy="true" />}>
        {params.then(({ reviewId }) => (
          <Preview reviewId={reviewId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Preview({ reviewId }: { reviewId: string }) {
  const user = await requireTeacher();
  const preview = await getReviewPreview(user.id, reviewId);
  if (!preview) notFound();
  return <ReviewPreviewRunner preview={preview} />;
}
