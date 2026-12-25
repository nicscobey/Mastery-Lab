import type { Metadata } from "next";
import { Suspense } from "react";
import { GradesOverTime } from "@/app/ui/grade-graph";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { getObservedGrades } from "@/lib/class-grade-data";
import { whose } from "@/lib/class-overview";
import { observedCourses, type FamilyStudentView } from "@/lib/family";
import { gradeTracks } from "@/lib/grades-over-time";

export const metadata: Metadata = { title: "Grades over time" };

/** The grade in every class of the student on screen, on one graph: only what the student sees. */
export default function ObservedGradesOverTimePage({ params }: PageProps<"/family/[studentId]/grades">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {params.then(({ studentId }) => (
          <ObservedSubPage studentId={studentId} page="grades" title={(v) => `${whose(v.name)} grades over time`} say="Point at or tap the graph to see any day.">
            {(v) => <Graph studentId={studentId} view={v} />}
          </ObservedSubPage>
        ))}
      </Suspense>
    </main>
  );
}

async function Graph({ studentId, view }: { studentId: string; view: FamilyStudentView }) {
  const { grades } = await getObservedGrades(studentId);
  const now = new Date().getTime();
  if (view.classes.length === 0) return <p className="text-sm text-slate-600">Not in any classes right now.</p>;
  return <GradesOverTime lines={gradeTracks(observedCourses(view), grades, now)} now={now} />;
}
