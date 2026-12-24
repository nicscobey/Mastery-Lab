import type { Metadata } from "next";
import { Suspense } from "react";
import { EmptyLine, HomePanel } from "@/app/ui/home/panels";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { COULD_NOT_CHECK, GradeRows } from "@/app/ui/needs-grading";
import { PageSkeleton } from "@/app/ui/page-top";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import { requireTeacher } from "@/lib/auth";
import { getHomeGrading } from "@/lib/teacher-home-data";

export const metadata: Metadata = { title: "Needs grading" };

// All the work waiting for a score, in every class, and what was dismissed from Home.
export default function NeedsGradingPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        <Waiting />
      </Suspense>
    </main>
  );
}

async function Waiting() {
  await requireTeacher();
  const rows = await getHomeGrading();
  const shown = (rows ?? []).filter((r) => !r.dismissedId);
  const gone = (rows ?? []).filter((r) => r.dismissedId);
  return (
    <SeeAllPage title="Needs grading">
      <HomePanel title="Waiting for a score" count={<ToGradeCount count={shown.reduce((n, r) => n + r.waiting, 0)} />} testId="needs-grading">
        {rows === null ? <EmptyLine>{COULD_NOT_CHECK}</EmptyLine> : shown.length === 0 ? <EmptyLine>Nothing to grade right now.</EmptyLine> : <GradeRows items={shown} />}
      </HomePanel>
      {gone.length > 0 && (
        <HomePanel title="Dismissed" testId="dismissed">
          <p className="border-b border-slate-200 px-4 py-2 text-sm text-slate-600">These still need a score. They come back by themselves when more work is handed in.</p>
          <GradeRows items={gone} />
        </HomePanel>
      )}
    </SeeAllPage>
  );
}
