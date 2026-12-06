import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Card } from "@/app/ui/card";
import { LocalTime } from "@/app/ui/local-time";
import { FreePlayResults, Report } from "@/app/ui/labs/3d/lab-report";
import { requireUser } from "@/lib/auth";
import { getLabAttempt } from "@/lib/lab-attempt-actions";
import { getLab, labPageHref, MODE_NAMES } from "@/lib/labs/registry";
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
export default function LabReportPage({ params }: PageProps<"/labs/[labId]/attempts/[attemptId]">) {
  return (
    <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl bg-slate-200/50" aria-busy="true" aria-label="Loading the report" />}>
        {params.then(({ labId, attemptId }) => (
          <AttemptReport labId={labId} attemptId={attemptId} />
        ))}
      </Suspense>
    </main>
  );
}

async function AttemptReport({ labId, attemptId }: { labId: string; attemptId: string }) {
  const user = await requireUser();
  const lab = getLab(labId);
  if (!lab || labId !== "titration") notFound();
  const result = await getLabAttempt(attemptId);
  if ("error" in result) notFound();
  const { attempt, score } = result;

  // A teacher sees whose attempt it is.
  let studentName: string | null = null;
  if (attempt.studentId && attempt.studentId !== user.id) {
    const supabase = await createClient();
    const { data } = await supabase.from("profiles").select("display_name").eq("id", attempt.studentId).maybeSingle();
    studentName = data?.display_name ?? null;
  }

  return (
    <>
      <Link href={user.isTeacher ? "/labs" : labPageHref(lab.id)} className="text-sm font-medium text-slate-600 hover:text-slate-900">
        &larr; {user.isTeacher ? "Labs" : lab.name}
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">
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
      <Card className="mt-6 p-6">
        {attempt.status !== "handed_in" || !attempt.unknown ? (
          <p className="text-sm text-slate-700">This attempt isn&apos;t finished yet, so there&apos;s no report.</p>
        ) : attempt.mode === "free_play" ? (
          <FreePlayResults report={freePlayReport(recordOf(attempt, LAB_VERSION))} />
        ) : score ? (
          <Report score={score} unknownM={attempt.unknown.concentrationM} />
        ) : (
          <p className="text-sm text-slate-700">This attempt is still being scored. Check back in a minute.</p>
        )}
      </Card>
    </>
  );
}
