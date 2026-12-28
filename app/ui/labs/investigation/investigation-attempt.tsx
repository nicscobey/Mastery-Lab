import Link from "next/link";
import { notFound } from "next/navigation";
import { LocalTime } from "@/app/ui/local-time";
import { PageTop } from "@/app/ui/page-top";
import { requireUser } from "@/lib/auth";
import { getInvestigation } from "@/lib/investigation-attempt-actions";
import { attemptPlace } from "@/lib/labs/attempt-place";
import { SUB } from "@/lib/labs/investigation/chem";
import { LAB_ID } from "@/lib/labs/investigation/constants";
import { stateOf } from "@/lib/labs/investigation/saved";
import { modelProof } from "@/lib/labs/investigation/scoring";
import { getLab } from "@/lib/labs/registry";
import { createClient } from "@/lib/supabase/server";
import { InvestigationReport, Proof } from "./investigation-report";
import { ReadProof } from "./read-proof";

// One investigation's page: the student's report, or, for a teacher, the
// proof to read and give its points, with the report under it. The points
// already worked out come from the saved log (lib/labs/investigation).

export async function InvestigationAttempt({ attemptId }: { attemptId: string }) {
  const user = await requireUser();
  const lab = getLab(LAB_ID)!;
  const result = await getInvestigation(attemptId);
  if ("error" in result) notFound();
  const { attempt, score } = result;
  const state = stateOf(attempt);
  const { studentName, at, back } = await attemptPlace(user, lab, attemptId, attempt.studentId);
  const reading = user.isTeacher && attempt.studentId !== user.id;
  const waiting = reading && at ? await proofsLeft(at.activityId) : [];
  const made = state?.made && state.proven ? state.made : null;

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
          Started <LocalTime value={attempt.startedAt} />
          {attempt.endedAt && (
            <>
              {" "}
              · handed in <LocalTime value={attempt.endedAt} />
            </>
          )}
        </p>
      </PageTop>
      {attempt.status !== "handed_in" || !state || !attempt.jar || !score ? (
        <p className="panel mt-6 px-4 py-4 text-base text-slate-700">This one isn&rsquo;t finished yet, so there&rsquo;s no report.</p>
      ) : reading ? (
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="lg:sticky lg:top-4">
            <ReadProof
              key={attempt.attemptId}
              attemptId={attempt.attemptId}
              activityId={at?.activityId ?? ""}
              backHref={back.href}
              first={studentName ?? "This student"}
              saved={attempt.reading}
              soFar={score.areas.filter((a) => a.id !== "proof").reduce((n, a) => n + a.points, 0)}
              left={waiting.filter((id) => id !== attempt.attemptId).length}
            >
              <div>
                <h3 className="text-sm font-semibold text-slate-700">The proof</h3>
                <p className="mt-0.5 text-sm text-slate-600">
                  The jar held {SUB[attempt.jar.jar].formula}.{made && ` They were asked how they know it can’t be ${SUB[made.run].formula}.`}
                </p>
                <div className="mt-2 rounded-lg border border-box bg-slate-50 px-3 py-3">
                  <Proof text={attempt.answers.proof} />
                </div>
              </div>
              {made && (
                <details>
                  <summary className="min-h-9 cursor-pointer text-base font-semibold text-brand-700 underline underline-offset-2">See one good way to say it</summary>
                  <p className="mt-1 text-base">{modelProof(made, attempt.jar)}</p>
                </details>
              )}
            </ReadProof>
          </div>
          <InvestigationReport state={state} jar={attempt.jar} score={score} proof={attempt.answers.proof} reader="teacher" />
        </div>
      ) : (
        <div className="mx-auto mt-6 max-w-3xl">
          <InvestigationReport state={state} jar={attempt.jar} score={score} proof={attempt.answers.proof} />
        </div>
      )}
    </>
  );
}

/** The attempts of this lab still waiting for a teacher to read them. */
async function proofsLeft(activityId: string): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("proofs_to_read", { p_activity_id: activityId });
  return ((data ?? []) as { attempt_id: string }[]).map((r) => r.attempt_id);
}
