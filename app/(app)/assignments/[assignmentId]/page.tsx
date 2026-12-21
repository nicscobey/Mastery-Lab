import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PracticeOverview } from "@/app/ui/practice-overview";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { practicePeriodPath } from "@/lib/paths";
import { getPracticeOverview } from "@/lib/practice";
import { teacherPathForAssignment } from "@/lib/reviews";

export const metadata: Metadata = {
  title: "Assignment",
};

// Students practice an assignment here. Teachers manage a practice in a period
// at /classes/[id]/practice/[reviewId]/periods/[periodId]
// (docs/redesign-phase-3-plan.md §3); their old links to this page go there. A teacher enrolled as a student in
// someone else's class still sees the student page.
export default function AssignmentPage({ params }: PageProps<"/assignments/[assignmentId]">) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-64 rounded-xl border border-slate-300 bg-white" />}>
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
  if (mine) redirect(practicePeriodPath(mine.courseId, mine.reviewId, mine.classId));
  const overview = await getPracticeOverview(user.id, assignmentId);
  if (!overview) notFound();
  return (
    <>
      <UnitBackLink here={{ kind: "practice", id: assignmentId }} />
      <PracticeOverview overview={overview} />
      <ItemSteps here={{ kind: "practice", id: assignmentId }} />
    </>
  );
}
