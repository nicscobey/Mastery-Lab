import { getGradingNotes } from "@/lib/student-notes-data";
import { sayGrading } from "@/lib/grading-together-actions";
import { getTogether } from "@/lib/grading-together-data";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Grader } from "@/app/ui/grader/grader";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassContent } from "@/lib/class-content";
import { isUuid } from "@/lib/classes";
import { entryOf, firstToGrade } from "@/lib/grader";
import { loadGraderSetup, loadGraderSetupAll, loadGraderStudent, loadSavedComments } from "@/lib/grader-data";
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
  return (
    <main className="w-full">
      <Suspense fallback={<GraderSkeleton />}>
        {Promise.all([params, searchParams]).then(([{ id, handInId }, query]) => (
          <Grade
            courseId={id}
            handInId={handInId}
            period={typeof query.period === "string" ? query.period : null}
            student={typeof query.student === "string" ? query.student : null}
            version={typeof query.version === "string" ? query.version : null}
          />
        ))}
      </Suspense>
    </main>
  );
}

async function Grade({ courseId, handInId, period, student, version }: { courseId: string; handInId: string; period: string | null; student: string | null; version: string | null }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassContent(teacherId, courseId);
  if (!content || !isUuid(handInId)) notFound();
  const placed = content.handIns.find((h) => h.handInId === handInId);
  if (!placed) notFound();
  const labelFor = new Map(content.periods.map((p) => [p.id, p.label]));
  const periods = placed.assignments
    .map((a) => ({ periodId: a.periodId, label: labelFor.get(a.periodId) ?? "" }))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const chosen = periods.find((p) => p.periodId === period) ?? periods[0];
  if (!chosen) notFound();

  const supabase = await createClient({ showTestStudent: true });
  const [setup, saved, jar, together, notes] = await Promise.all([
    period === ALL_PERIODS && periods.length > 1 ? loadGraderSetupAll(supabase, handInId, periods) : loadGraderSetup(supabase, handInId, chosen.periodId, chosen.label),
    loadSavedComments(supabase),
    cookies(),
    getTogether(courseId),
    getGradingNotes(courseId),
  ]);
  if (!setup) notFound();
  const open = together && !student ? await sayGrading(placed.activityId, null) : {};
  const who =
    (student && [entryOf(setup.roster, student)].find((s) => s?.versionId)) || firstToGrade(setup.roster, open);
  const first = who ? await loadGraderStudent(supabase, who.assignmentId ?? setup.assignmentId, who.studentId, version && isUuid(version) ? version : null) : null;

  return (
    <Grader
      key={`${setup.assignmentId}:${setup.periodId}`}
      courseId={courseId}
      activityId={placed.activityId}
      resultsHref={handInPath(courseId, handInId, "results")}
      setup={setup}
      first={first}
      savedComments={saved}
      together={together}
      notes={notes}
      hideNamesDefault={jar.get("grader_hide_names")?.value === "1"}
    />
  );
}

function GraderSkeleton() {
  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col" aria-busy="true" aria-label="Loading the grader">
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
