import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ReviewForm } from "@/app/ui/review-form";
import { requireTeacher } from "@/lib/auth";
import { getReview } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Edit review",
};

export default function EditReviewPage({ params }: PageProps<"/reviews/[reviewId]/edit">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Edit review</h1>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ reviewId }) => (
          <EditForm reviewId={reviewId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditForm({ reviewId }: { reviewId: string }) {
  const user = await requireTeacher();
  const review = await getReview(user.id, reviewId);
  if (!review || review.archived) notFound();
  return (
    <Card className="mt-6 p-6">
      <ReviewForm review={review} />
    </Card>
  );
}
