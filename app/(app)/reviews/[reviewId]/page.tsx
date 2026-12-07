import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { practicePath } from "@/lib/paths";
import { practiceClassOf } from "@/lib/reviews";

// A practice's page moved into its class (docs/redesign-phase-3-plan.md §3).
export default function OldReviewPage({ params }: PageProps<"/reviews/[reviewId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ reviewId }) => (
        <Redirect reviewId={reviewId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ reviewId }: { reviewId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await practiceClassOf(user.id, reviewId);
  if (!courseId) notFound();
  redirect(practicePath(courseId, reviewId));
}
