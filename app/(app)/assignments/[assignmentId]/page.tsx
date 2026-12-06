import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PracticeOverview } from "@/app/ui/practice-overview";
import { requireUser } from "@/lib/auth";
import { classReviewPath } from "@/lib/paths";
import { getPracticeOverview } from "@/lib/practice";
import { teacherPathForAssignment } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Assignment",
};

// Students practice an assignment here. Teachers manage a review in a class at
// /reviews/[reviewId]/classes/[classId] (docs/review-classes-design.md §5.2);
// their old links to this page go there. A teacher enrolled as a student in
// someone else's class still sees the student page.
export default function AssignmentPage({ params }: PageProps<"/assignments/[assignmentId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-64 rounded-xl border border-slate-200 bg-white" />}>
        {params.then(({ assignmentId }) => (
          <Assignment assignmentId={assignmentId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Assignment({ assignmentId }: { assignmentId: string }) {
  const user = await requireUser();
  const mine = user.isTeacher ? await teacherPathForAssignment(user.id, assignmentId) : null;
  if (mine) redirect(classReviewPath(mine.reviewId, mine.classId));
  const overview = await getPracticeOverview(user.id, assignmentId);
  if (!overview) notFound();
  return <PracticeOverview overview={overview} />;
}
