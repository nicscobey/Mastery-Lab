import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { ReviewForm } from "@/app/ui/review-form";
import { requireTeacher } from "@/lib/auth";
import { practiceEditPath, practicePath } from "@/lib/paths";
import { getReview } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Edit practice",
};

export default function EditPracticePage({ params }: PageProps<"/classes/[id]/practice/[reviewId]/edit">) {
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Edit practice</h1>
      <Suspense fallback={<div className="mt-6 h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ id, reviewId }) => (
          <EditForm courseId={id} reviewId={reviewId} />
        ))}
      </Suspense>
    </main>
  );
}

async function EditForm({ courseId, reviewId }: { courseId: string; reviewId: string }) {
  const user = await requireTeacher();
  const review = await getReview(user.id, reviewId);
  if (!review || !review.courseId || review.archived) notFound();
  if (review.courseId !== courseId) redirect(practiceEditPath(review.courseId, review.id));
  return (
    <Card className="mt-6 p-6">
      <ReviewForm review={review} cancelHref={practicePath(courseId, review.id)} />
    </Card>
  );
}
