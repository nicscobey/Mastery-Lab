import { KeptPage } from "@/app/ui/kept-page";
import { ItemStrip } from "@/app/ui/class-strip-for";
import { ClassStripPlace } from "@/app/ui/class-strip";
import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { PracticeOverview } from "@/app/ui/practice-overview";
import { ItemSteps, UnitBackLink, endedClassOf } from "@/app/ui/student-item-steps";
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
    <>
      <Suspense fallback={<ClassStripPlace />}>{params.then(({ assignmentId }) => (
        <ItemStrip kind="practice" id={assignmentId} />
      ))}</Suspense>
      <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
        <Suspense fallback={<PageSkeleton />}>
          {params.then(({ assignmentId }) => (
            <Assignment assignmentId={assignmentId} />
          ))}
        </Suspense>
      </main>
    </>
  );
}

async function Assignment({ assignmentId }: { assignmentId: string }) {
  const user = await requireUser();
  const mine = user.isTeacher ? await teacherPathForAssignment(assignmentId) : null;
  if (mine) redirect(practicePeriodPath(mine.courseId, mine.reviewId, mine.classId));
  const [overview, ended] = await Promise.all([getPracticeOverview(user.id, assignmentId), endedClassOf({ kind: "practice", id: assignmentId })]);
  if (!overview) notFound();
  return (
    <>
      <KeptPage me={user.id}>
        <PracticeOverview me={user.id} overview={overview} ended={ended !== null} back={<UnitBackLink here={{ kind: "practice", id: assignmentId }} />} />
      </KeptPage>
      <ItemSteps here={{ kind: "practice", id: assignmentId }} />
    </>
  );
}
