import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { AnswerList, TestRules, TestTaker } from "@/app/ui/test-sitting";
import { requireUser } from "@/lib/auth";
import { getMyResult, getMyTest, getTestInstructions, resumeAttempt } from "@/lib/student-tests";
import { releaseSentence } from "@/lib/test-sitting";

export const metadata: Metadata = {
  title: "Test",
};

// The student's test in one of their periods (docs/redesign-phase-8-plan.md,
// 8a): the start page while it's open, the sitting while an attempt is in
// progress (a reload resumes it), and the result once submitted.

export default function StudentTestPage({ params }: PageProps<"/tests/[periodTestId]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-200 bg-white" aria-busy="true" />}>
        {params.then(({ periodTestId }) => (
          <StudentTest periodTestId={periodTestId} />
        ))}
      </Suspense>
    </main>
  );
}

async function StudentTest({ periodTestId }: { periodTestId: string }) {
  await requireUser();
  const test = await getMyTest(periodTestId);
  if (!test) notFound();
  const kindWord = test.kind === "test" ? "test" : "quiz";
  const now = new Date().getTime();

  if (test.status === "in_progress") {
    const state = await resumeAttempt(periodTestId);
    if (state && state.status === "in_progress") {
      return (
        <TestTaker key={state.attempt_id} periodTestId={periodTestId} initial={state} rules={null} release={test.release} exitHref="/" />
      );
    }
    // The timer closed it in the meantime: fall through to the result.
    const again = await getMyTest(periodTestId);
    if (again) return <Result test={again} kindWord={kindWord} />;
    notFound();
  }

  if (test.status === "submitted") return <Result test={test} kindWord={kindWord} />;

  if (test.status === "upcoming" || test.status === "closed") {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6" data-testid="test-not-open">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <p className="mt-3 text-slate-700">
          {test.status === "upcoming" ? (
            <>
              This {kindWord} opens <LocalTime value={test.opensAt} />.
            </>
          ) : (
            <>
              This {kindWord} closed <LocalTime value={test.closesAt} />. You didn&rsquo;t take it.
            </>
          )}
        </p>
        <Link href="/" className={`${secondaryButtonClass} mt-5`}>
          Back to Home
        </Link>
      </div>
    );
  }

  const instructions = await getTestInstructions(test.testId);
  return (
    <TestTaker
      periodTestId={periodTestId}
      initial={null}
      release={test.release}
      exitHref="/"
      rules={
        <TestRules
          title={test.title}
          kind={test.kind}
          minutes={test.minutes}
          extraTime={test.extraTime}
          questions={test.questions}
          closesAt={test.closesAt}
          now={now}
          sheetIds={test.sheets}
          release={test.release}
          instructions={instructions}
        />
      }
    />
  );
}

async function Result({ test, kindWord }: { test: NonNullable<Awaited<ReturnType<typeof getMyTest>>>; kindWord: string }) {
  const result = test.attemptId ? await getMyResult(test.attemptId) : null;
  return (
    <div className="space-y-5" data-testid="test-result">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {result?.status === "submitted_by_timer" ? "Submitted when time ran out" : "Submitted"}
          {test.submittedAt && (
            <>
              {" "}
              <LocalTime value={test.submittedAt} />
            </>
          )}
        </p>
        {result?.released ? (
          <p className="mt-3 text-lg font-semibold text-slate-900" data-testid="test-score">
            {result.pointsEarned} / {result.pointsPossible} points · {Math.round(result.scorePercent ?? 0)}%
          </p>
        ) : (
          <p className="mt-3 text-slate-700">{releaseSentence(test.release)}</p>
        )}
        {result?.released && !result.answers && (
          <p className="mt-2 text-sm text-slate-500">Your teacher isn&rsquo;t showing the answers for this {kindWord}.</p>
        )}
        <Link href="/" className={`${secondaryButtonClass} mt-5`}>
          Back to Home
        </Link>
      </div>
      {result?.answers && <AnswerList answers={result.answers} />}
    </div>
  );
}
