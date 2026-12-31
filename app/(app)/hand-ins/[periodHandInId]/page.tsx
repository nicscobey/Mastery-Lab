import { KeptPage } from "@/app/ui/kept-page";
import { ItemStrip } from "@/app/ui/class-strip-for";
import { ClassStripPlace } from "@/app/ui/class-strip";
import { isLateClosed } from "@/lib/semester-close-data";
import { PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { StudentHandIn } from "@/app/ui/hand-in/student-hand-in";
import { ItemSteps, UnitBackLink, endedClassOf } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { handInPath } from "@/lib/paths";
import { getMyPaperScore } from "@/lib/class-grade-data";
import { getReadingVersion } from "@/lib/reading-version";
import { getMyHandIn, teacherHandInFor } from "@/lib/student-hand-ins";

export const metadata: Metadata = {
  title: "Hand-in",
};

// A student's hand-in in one of their periods (docs/hand-in-grader-calendar-design.md,
// Part 1): the instructions, their draft pages, and the receipt once handed
// in. A teacher who opens a student's link goes to their own page for it.

export default function StudentHandInPage({ params }: PageProps<"/hand-ins/[periodHandInId]">) {
  return (
    <>
      <Suspense fallback={<ClassStripPlace />}>{params.then(({ periodHandInId }) => (
        <ItemStrip kind="handin" id={periodHandInId} />
      ))}</Suspense>
      <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
        <Suspense fallback={<PageSkeleton />}>{params.then(({ periodHandInId }) => <HandIn periodHandInId={periodHandInId} />)}</Suspense>
      </main>
    </>
  );
}

async function HandIn({ periodHandInId }: { periodHandInId: string }) {
  const user = await requireUser();
  const version = user.isTeacher ? null : await getReadingVersion("handin", periodHandInId);
  const handIn = await getMyHandIn(periodHandInId);
  if (!handIn) {
    if (user.isTeacher) {
      const own = await teacherHandInFor(periodHandInId);
      if (own) redirect(handInPath(own.courseId, own.handInId));
    }
    notFound();
  }
  const [lateClosed, ended, paperScore] = await Promise.all([
    isLateClosed(periodHandInId),
    endedClassOf({ kind: "handin", id: periodHandInId }),
    handIn.submitBy === "online" || handIn.excused ? null : getMyPaperScore(handIn.courseId, periodHandInId),
  ]);
  return (
    <div className="space-y-4">
      <KeptPage me={user.id}>
        <StudentHandIn
          back={<UnitBackLink here={{ kind: "handin", id: periodHandInId }} />}
          handIn={handIn} paperScore={paperScore} studentId={user.id} version={version} now={new Date().getTime()} lateClosed={lateClosed || ended !== null} ended={ended} />
      </KeptPage>
      <ItemSteps here={{ kind: "handin", id: periodHandInId }} />
    </div>
  );
}
