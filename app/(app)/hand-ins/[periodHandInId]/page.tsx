import { isLateClosed } from "@/lib/semester-close-data";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { StudentHandIn } from "@/app/ui/hand-in/student-hand-in";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { handInPath } from "@/lib/paths";
import { getMyHandIn, teacherHandInFor } from "@/lib/student-hand-ins";

export const metadata: Metadata = {
  title: "Hand-in",
};

// A student's hand-in in one of their periods (docs/hand-in-grader-calendar-design.md,
// Part 1): the instructions, their draft pages, and the receipt once handed
// in. A teacher who opens a student's link goes to their own page for it.

export default function StudentHandInPage({ params }: PageProps<"/hand-ins/[periodHandInId]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<HandInSkeleton />}>{params.then(({ periodHandInId }) => <HandIn periodHandInId={periodHandInId} />)}</Suspense>
    </main>
  );
}

async function HandIn({ periodHandInId }: { periodHandInId: string }) {
  const user = await requireUser();
  const handIn = await getMyHandIn(periodHandInId);
  if (!handIn) {
    if (user.isTeacher) {
      const own = await teacherHandInFor(periodHandInId);
      if (own) redirect(handInPath(own.courseId, own.handInId));
    }
    notFound();
  }
  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-x-4 text-sm text-slate-600">
        <Link href="/" className="font-medium hover:text-slate-900">
          Home
        </Link>
        <UnitBackLink here={{ kind: "handin", id: periodHandInId }} />
      </nav>
      <StudentHandIn handIn={handIn} studentId={user.id} now={new Date().getTime()} lateClosed={await isLateClosed(periodHandInId)} />
      <ItemSteps here={{ kind: "handin", id: periodHandInId }} />
    </div>
  );
}

/** The page's shape while it loads. */
function HandInSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the hand-in">
      <div className="h-8 w-2/3 animate-pulse rounded bg-slate-200" />
      <div className="h-4 w-1/3 animate-pulse rounded bg-slate-200" />
      <div className="h-24 w-full animate-pulse rounded-xl bg-slate-200" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aspect-square animate-pulse rounded-lg bg-slate-200" />
        ))}
      </div>
    </div>
  );
}
