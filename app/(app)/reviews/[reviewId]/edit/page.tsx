import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { practiceEditPath } from "@/lib/paths";
import { practiceClassOf } from "@/lib/reviews";

// Moved into the practice's class (docs/redesign-phase-3-plan.md §3).
export default function OldEditReviewPage({ params }: PageProps<"/reviews/[reviewId]/edit">) {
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
  redirect(practiceEditPath(courseId, reviewId));
}
