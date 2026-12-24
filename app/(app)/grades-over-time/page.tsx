import type { Metadata } from "next";
import { Suspense } from "react";
import { GradesOverTime } from "@/app/ui/grade-graph";
import { SeeAllPage } from "@/app/ui/home/see-all-page";
import { PageSkeleton } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { getMyGradesOverTime } from "@/lib/class-grade-data";
import { gradeTracks } from "@/lib/grades-over-time";
import { classGradesPath } from "@/lib/paths";
import { getStudentCourses } from "@/lib/student-pages-data";

export const metadata: Metadata = { title: "My grades over time" };

// A student's grade in every class, on one graph (docs/grades-page-design.md §4a).
export default function MyGradesOverTimePage({ searchParams }: PageProps<"/grades-over-time">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<PageSkeleton />}>
        {searchParams.then(({ from }) => (
          <Graph from={typeof from === "string" ? from : null} />
        ))}
      </Suspense>
    </main>
  );
}

async function Graph({ from }: { from: string | null }) {
  const user = await requireUser();
  const courses = await getStudentCourses(user.id);
  // In no class, as a teacher is: nothing to ask for.
  const grades = courses.length > 0 ? await getMyGradesOverTime() : new Map();
  const now = new Date().getTime();
  const came = courses.find((c) => c.id === from);
  return (
    <SeeAllPage title="My grades over time" back={came ? { href: classGradesPath(came.id), label: `${came.name} grades` } : undefined}>
      {courses.length === 0 ? (
        <p className="empty-state px-5 py-6 text-sm">You aren’t in any classes right now.</p>
      ) : (
        <>
          <p className="text-sm text-slate-600">Point at or tap the graph to see any day.</p>
          <GradesOverTime lines={gradeTracks(courses, grades, now)} now={now} />
        </>
      )}
    </SeeAllPage>
  );
}
