import { PageTop, PageSkeleton } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { FreePlayResults, Report } from "@/app/ui/labs/titration/lab-report";
import { requireUser } from "@/lib/auth";
import { DensityReport } from "@/app/ui/labs/density/density-report";
import { DissectionReport } from "@/app/ui/labs/dissection/dissection-report";
import { getDissection } from "@/lib/dissection-attempt-actions";
import { isDissection, regionIdOf } from "@/lib/labs/dissection/labs";
import { regionOn } from "@/lib/labs/dissection/regions";
import { recordOf as dissectionRecord } from "@/lib/labs/dissection/saved";
import { getDensityAttempt } from "@/lib/density-attempt-actions";
import { getLabAttempt } from "@/lib/lab-attempt-actions";
import { LessonScorePage } from "@/app/ui/lessons/lesson-score";
import { getLesson } from "@/lib/lessons/catalog";
import { getLab, labPageHref, MODE_NAMES } from "@/lib/labs/registry";
import { labActivityPath } from "@/lib/paths";
import { LAB_VERSION } from "@/lib/labs/titration/constants";
import { freePlayReport } from "@/lib/labs/titration/report";
import { recordOf } from "@/lib/labs/titration/saved";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Lab report",
};

// One lab attempt's report, for the student and their teachers: the same
// report the lab shows at the end. Loading it through getLabAttempt also
// stores a score that didn't get stored at hand-in (the retry).
// A lesson's is its score page (app/ui/lessons/lesson-score.tsx).
export default function LabReportPage({ params, searchParams }: PageProps<"/labs/[labId]/attempts/[attemptId]">) {
  return (
    <Suspense
      fallback={
        <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
          <PageSkeleton />
        </main>
      }
    >
      {Promise.all([params, searchParams]).then(async ([{ labId, attemptId }, query]) => {
        const lesson = getLesson(labId);
        if (!lesson) {
          return (
            <main className="mx-auto max-w-3xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
              <AttemptReport labId={labId} attemptId={attemptId} />
            </main>
          );
        }
        const practiced = typeof query.practiced === "string" ? query.practiced.split(",").filter(Boolean) : [];
        return (
          <main className="mx-auto max-w-6xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
            <LessonScorePage lesson={lesson} attemptId={attemptId} practiced={practiced} user={await requireUser()} />
          </main>
        );
      })}
    </Suspense>
  );
}

async function AttemptReport({ labId, attemptId }: { labId: string; attemptId: string }) {
  const user = await requireUser();
  const lab = getLab(labId);
  if (!lab || (labId !== "titration" && labId !== "density" && !isDissection(labId))) notFound();
  // Each lab reads its own attempts (a density attempt's metal comes from the server only once it's handed in).
  const result = isDissection(labId) ? await getDissection(labId, attemptId) : labId === "density" ? await getDensityAttempt(attemptId) : await getLabAttempt(attemptId);
  if ("error" in result) notFound();
  const { attempt } = result;
  let body: ReactNode;
  if (attempt.status === "handed_in" && !("unknown" in attempt)) {
    const score = result.score as Parameters<typeof DissectionReport>[0]["score"] | null;
    body = score ? (
      <DissectionReport score={score} record={dissectionRecord(attempt)} region={regionOn("male", regionIdOf(labId))} />
    ) : (
      <p className="text-sm text-slate-700">This attempt is still being scored. Check back in a minute.</p>
    );
  } else if (attempt.status !== "handed_in" || !("unknown" in attempt) || !attempt.unknown) {
    body = <p className="text-sm text-slate-700">This attempt isn&apos;t finished yet, so there&apos;s no report.</p>;
  } else if ("rows" in attempt && "metal" in attempt.unknown) {
    const score = result.score as Parameters<typeof DensityReport>[0]["score"];
    body =
      attempt.mode === "guided" && !score ? (
        <p className="text-sm text-slate-700">This attempt is still being scored. Check back in a minute.</p>
      ) : (
        <DensityReport score={attempt.mode === "guided" ? score : null} metal={attempt.unknown.metal} rows={attempt.rows} />
      );
  } else if ("trials" in attempt && "concentrationM" in attempt.unknown) {
    const score = result.score as Parameters<typeof Report>[0]["score"] | null;
    body =
      attempt.mode === "free_play" ? (
        <FreePlayResults report={freePlayReport(recordOf(attempt, LAB_VERSION))} />
      ) : score ? (
        <Report score={score} unknownM={attempt.unknown.concentrationM} />
      ) : (
        <p className="text-sm text-slate-700">This attempt is still being scored. Check back in a minute.</p>
      );
  }

  // A teacher sees whose attempt it is.
  const supabase = await createClient({ showTestStudent: true });
  let studentName: string | null = null;
  if (attempt.studentId && attempt.studentId !== user.id) {
    const { data } = await supabase.from("profiles").select("display_name").eq("id", attempt.studentId).maybeSingle();
    studentName = data?.display_name ?? null;
  }
  // Back to where it was assigned: the lab's page in the class (teacher) or
  // the assigned lab (student). Free work goes back to the lab, or My Classes.
  const { data: link } = await supabase
    .from("lab_attempts")
    .select("assignment_id, lab_assignments(activity_id, class_id, classes(course_id))")
    .eq("id", attemptId)
    .maybeSingle();
  type Placed = {
    assignment_id: string | null;
    lab_assignments: { activity_id: string; class_id: string; classes: { course_id: string } | null } | null;
  };
  const placed = link as unknown as Placed | null;
  const where = placed?.lab_assignments;
  const back = user.isTeacher
    ? where?.classes
      ? { href: labActivityPath(where.classes.course_id, where.activity_id, where.class_id), text: lab.name }
      : { href: "/classes", text: "My Classes" }
    : { href: labPageHref(lab.id, placed?.assignment_id ?? null), text: lab.name };

  return (
    <>
      <PageTop>
        <Link href={back.href} className="text-sm font-medium text-slate-600 hover:text-slate-900" data-testid="report-back">
          &larr; {back.text}
        </Link>
        <h1 className="mt-1 page-title">
          {studentName ? `${studentName}: ` : ""}
          {lab.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {MODE_NAMES[attempt.mode]} · started <LocalTime value={attempt.startedAt} />
          {attempt.endedAt && (
            <>
              {" "}
              · handed in <LocalTime value={attempt.endedAt} />
            </>
          )}
        </p>
      </PageTop>
      <Card className="mt-6 p-6">{body}</Card>
    </>
  );
}
