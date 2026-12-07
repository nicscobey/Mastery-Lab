import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { requireTeacher } from "@/lib/auth";
import { queryParam } from "@/lib/old-links";
import { practicePreviewPath } from "@/lib/paths";
import { practiceClassOf } from "@/lib/reviews";

// Moved into the practice's class (docs/redesign-phase-3-plan.md §3); keeps ?assignment=.
export default function OldReviewPreviewPage({ params, searchParams }: PageProps<"/reviews/[reviewId]/preview">) {
  return (
    <Suspense fallback={null}>
      {Promise.all([params, searchParams]).then(([{ reviewId }, query]) => (
        <Redirect reviewId={reviewId} assignmentId={queryParam(query.assignment)} />
      ))}
    </Suspense>
  );
}

async function Redirect({ reviewId, assignmentId }: { reviewId: string; assignmentId: string | null }): Promise<never> {
  const user = await requireTeacher();
  const courseId = await practiceClassOf(user.id, reviewId);
  if (!courseId) notFound();
  redirect(practicePreviewPath(courseId, reviewId, assignmentId ?? undefined));
}
