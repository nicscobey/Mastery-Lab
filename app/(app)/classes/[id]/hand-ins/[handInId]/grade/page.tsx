import { getGradingNotes } from "@/lib/student-notes-data";
import { sayGrading } from "@/lib/grading-together-actions";
import { getTogether } from "@/lib/grading-together-data";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense, type ComponentProps } from "react";
import { Grader } from "@/app/ui/grader/grader";
import { WarmPdf } from "@/app/ui/grader/warm-pdf";
import { requireClassTeacher } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { entryOf, firstToGrade } from "@/lib/grader";
import { loadGraderItem, loadGraderSetup, loadGraderSetupAll, loadGraderStudent, loadSavedComments } from "@/lib/grader-data";
import { getOwnCourses } from "@/lib/own-courses";
import { ALL_PERIODS, handInPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Grade",
};

// The grader (docs/hand-in-grader-calendar-design.md, Part 2;
// docs/review/grader.md): one period's hand-ins, one student at a time.
// ?period= the period (else the first; "all" is every period together), ?student= (else the first not graded
// yet), ?version= an earlier version.
export default function GradePage({ params, searchParams }: PageProps<"/classes/[id]/hand-ins/[handInId]/grade">) {
  const work = Promise.all([params, searchParams]).then(([{ id, handInId }, query]) =>
    loadWork({
      courseId: id,
      handInId,
      period: typeof query.period === "string" ? query.period : null,
      student: typeof query.student === "string" ? query.student : null,
      version: typeof query.version === "string" ? query.version : null,
    }),
  );
  return (
    <main data-fills-screen className="w-full">
      <WarmPdf
        first={work.then(
          ({ first }) => (first?.pdfUrl ? { versionId: first.version.id, url: first.pdfUrl } : null),
          () => null,
        )}
      />
      <Suspense fallback={<GraderSkeleton />}>
        {work.then((props) => (
          <Grader key={`${props.setup.assignmentId}:${props.setup.periodId}`} {...props} />
        ))}
      </Suspense>
    </main>
  );
}

async function loadWork({ courseId, handInId, period, student, version }: { courseId: string; handInId: string; period: string | null; student: string | null; version: string | null }): Promise<ComponentProps<typeof Grader>> {
  if (!isUuid(courseId) || !isUuid(handInId)) notFound();
  const supabase = await createClient({ showTestStudent: true });
  // Asked for while the sign-in is checked, and only used after it.
  const found = loadGraderItem(supabase, courseId, handInId);
  found.catch(() => {});
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const item = await found;
  const chosen = item?.periods.find((p) => p.periodId === period) ?? item?.periods[0];
  if (!item || !chosen) notFound();

  const [setup, saved, jar, together, notes, courses] = await Promise.all([
    period === ALL_PERIODS && item.periods.length > 1 ? loadGraderSetupAll(supabase, item) : loadGraderSetup(supabase, item.handIn, chosen),
    loadSavedComments(supabase),
    cookies(),
    getTogether(courseId),
    getGradingNotes(courseId),
    getOwnCourses(teacherId),
  ]);
  const open = together && !student ? await sayGrading(item.activityId, null) : {};
  const who =
    (student && [entryOf(setup.roster, student)].find((s) => s?.versionId)) || firstToGrade(setup.roster, open);
  const first = who ? await loadGraderStudent(supabase, who.assignmentId ?? setup.assignmentId, who.studentId, version && isUuid(version) ? version : null) : null;

  return {
    courseId,
    activityId: item.activityId,
    className: courses.data?.find((c) => c.id === courseId)?.name ?? "",
    resultsHref: handInPath(courseId, handInId, "results"),
    setup,
    first,
    savedComments: saved,
    together,
    notes,
    hideNamesDefault: jar.get("grader_hide_names")?.value === "1",
  };
}

function GraderSkeleton() {
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col lg:h-dvh" aria-busy="true" aria-label="Loading the grader">
      <div className="h-14 bg-navy" />
      <div className="flex flex-1">
        <div className="hidden w-28 border-r border-slate-200 bg-slate-50 lg:block" />
        <div className="flex-1 bg-slate-100 p-4">
          <div className="mx-auto aspect-[8.5/11] max-w-3xl animate-pulse rounded bg-white" />
        </div>
        <div className="hidden w-96 border-l border-slate-200 bg-white lg:block" />
      </div>
    </div>
  );
}
