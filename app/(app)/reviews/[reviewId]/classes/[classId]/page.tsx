import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { practicePeriodPath } from "@/lib/paths";
import { practiceClassOf } from "@/lib/reviews";

// One practice in one period moved into the class (docs/redesign-phase-3-plan.md §3).
export default function OldClassReviewPage({ params }: PageProps<"/reviews/[reviewId]/classes/[classId]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ reviewId, classId }) => (
        <Redirect reviewId={reviewId} periodId={classId} />
      ))}
    </Suspense>
  );
}

async function Redirect({ reviewId, periodId }: { reviewId: string; periodId: string }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await practiceClassOf(user.id, reviewId);
  if (!courseId) notFound();
  redirect(practicePeriodPath(courseId, reviewId, periodId));
}
