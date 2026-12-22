import type { Metadata } from "next";
import Link from "next/link";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ExcusedNote, LateClosedNote } from "@/app/ui/excused-note";
import { isLateClosed } from "@/lib/semester-close-data";
import { LocalTime } from "@/app/ui/local-time";
import { AnswerList, TestRules, TestTaker } from "@/app/ui/test-sitting";
import { ItemSteps, UnitBackLink } from "@/app/ui/student-item-steps";
import { requireUser } from "@/lib/auth";
import { getMyResult, getMyTest, getShowsAnswers, getTestStartInfo, resumeAttempt } from "@/lib/student-tests";
import { attemptOf, countsSentence, nextStep, releaseSentence } from "@/lib/test-sitting";
import { studentTestPath } from "@/lib/paths";

export const metadata: Metadata = {
  title: "Test",
};

// The student's test in one of their periods (docs/redesign-phase-8-plan.md,
// 8a): the start page while it's open, the sitting while an attempt is in
// progress (a reload resumes it), and the result once submitted. With
// another attempt (the class's attempts, docs/one-page-builder-design.md §7,
// or one from the teacher, 8c), the result offers "Start attempt 2 of 3"
// (?attempt=next: the start page again); after the lock, "Retake for
// practice" (?attempt=practice).

export default function StudentTestPage({ params, searchParams }: PageProps<"/tests/[periodTestId]">) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <Suspense fallback={<div className="h-96 rounded-xl border border-slate-300 bg-white" aria-busy="true" />}>
        {Promise.all([params, searchParams]).then(([{ periodTestId }, query]) => (
          <>
            <UnitBackLink here={{ kind: "test", id: periodTestId }} />
            <StudentTest periodTestId={periodTestId} wants={query.attempt === "next" || query.attempt === "practice" ? query.attempt : null} />
            <ItemSteps here={{ kind: "test", id: periodTestId }} />
          </>
        ))}
      </Suspense>
    </main>
  );
}

async function StudentTest({ periodTestId, wants }: { periodTestId: string; wants: "next" | "practice" | null }) {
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
    if (again) return <Result test={again} kindWord={kindWord} now={now} />;
    notFound();
  }

  const next = nextStep(test, now);
  const practice = test.status === "submitted" && wants === "practice" && next?.kind === "practice";
  if (test.status === "submitted" && !(wants === "next" && next?.kind === "start") && !practice) {
    return <Result test={test} kindWord={kindWord} now={now} />;
  }

  if (!practice && (await isLateClosed(periodTestId))) {
    return (
      <div className="rounded-xl border border-slate-300 bg-white p-6">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <LateClosedNote what={`take this ${kindWord}`} className="mt-3" />
        <Link href="/" className={`${secondaryButtonClass} mt-5`}>
          Back to Home
        </Link>
      </div>
    );
  }

  if (test.excused && !practice) {
    return (
      <div className="rounded-xl border border-slate-300 bg-white p-6" data-testid="test-excused">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <ExcusedNote what={kindWord} still="There's nothing to take." className="mt-3" />
        <Link href="/" className={`${secondaryButtonClass} mt-5`}>
          Back to Home
        </Link>
      </div>
    );
  }

  if (test.status === "upcoming" || test.status === "closed") {
    return (
      <div className="rounded-xl border border-slate-300 bg-white p-6" data-testid="test-not-open">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <p className="mt-3 text-slate-700">
          {test.status === "upcoming" ? (
            <>
              This {kindWord} opens <LocalTime value={test.opensAt} />.
            </>
          ) : (
            <>
              This {kindWord} closed{test.closesAt && (
                <>
                  {" "}
                  <LocalTime value={test.closesAt} />
                </>
              )}
              . You didn&rsquo;t take it.
            </>
          )}
        </p>
        <Link href="/" className={`${secondaryButtonClass} mt-5`}>
          Back to Home
        </Link>
      </div>
    );
  }

  const start = await getTestStartInfo(test.testId, periodTestId);
  const attempt = !practice && test.status === "submitted" && next?.kind === "start" ? next.attempt : null;
  return (
    <TestTaker
      periodTestId={periodTestId}
      initial={null}
      release={test.release}
      // A practice retake needs no access code.
      needsCode={start.needsCode && !practice}
      exitHref="/"
      rules={
        <>
          {attempt && (
            <p className="rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="test-attempt-note">
              <span className="font-semibold">{attemptOf(attempt, test.attemptsAllowed)}.</span> New questions or a new order.{" "}
              {countsSentence(test.attemptCounts)}
            </p>
          )}
          {practice && (
            <p className="rounded-lg border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-900" data-testid="test-practice-note">
              <span className="font-semibold">Practice retake.</span> It won&rsquo;t change your grade.
            </p>
          )}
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
          instructionsHtml={start.instructionsHtml}
          instructionsFiles={start.instructionsFiles}
          oneAtATime={start.oneAtATime ? { allowBack: start.allowBack } : null}
        />
        <LinkedResourceLine
          kind="test"
          resources={start.resources}
          className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700"
        />
        </>
      }
    />
  );
}

async function Result({ test, kindWord, now }: { test: NonNullable<Awaited<ReturnType<typeof getMyTest>>>; kindWord: string; now: number }) {
  // The attempt that counts once released (with "highest", which one isn't shown before); else the latest.
  const shownAttempt = test.countedAttemptId ?? (test.practice ? null : test.attemptId);
  // The latest practice retake: shown under the result that counts.
  const practiceAttempt = test.practice && test.attemptId !== shownAttempt ? test.attemptId : null;
  const [result, showsAnswers, practice] = await Promise.all([
    shownAttempt ? getMyResult(shownAttempt) : Promise.resolve(null),
    getShowsAnswers(test.periodTestId),
    practiceAttempt ? getMyResult(practiceAttempt) : Promise.resolve(null),
  ]);
  const next = nextStep(test, now);
  const page = studentTestPath(test.periodTestId);
  return (
    <div className="space-y-5" data-testid="test-result">
      {test.excused && <ExcusedNote what={kindWord} />}
      <div className="rounded-xl border border-slate-300 bg-white p-6">
        <h1 className="text-2xl font-semibold text-slate-900">{test.title}</h1>
        <p className="mt-1 text-sm text-slate-600">
          {result?.status === "submitted_by_timer"
            ? "Submitted when time ran out"
            : result?.status === "submitted_by_teacher"
              ? "Submitted by your teacher"
              : "Submitted"}
          {test.submittedAt && (
            <>
              {" "}
              <LocalTime value={test.submittedAt} />
            </>
          )}
        </p>
        {(test.attemptsUsed > 1 || test.attemptsAllowed !== 1) && (
          <p className="mt-1 text-sm text-slate-600" data-testid="test-attempts">
            {attemptOf(test.attemptsUsed, test.attemptsAllowed)} · {countsSentence(test.attemptCounts)}
          </p>
        )}
        {result?.released ? (
          <p className="mt-3 text-lg font-semibold text-slate-900" data-testid="test-score">
            {result.overridden
              ? `${Math.round(result.scorePercent ?? 0)}% (set by your teacher)`
              : `${result.pointsEarned} / ${result.pointsPossible} points · ${Math.round(result.scorePercent ?? 0)}%`}
          </p>
        ) : (
          <p className="mt-3 text-slate-700">{releaseSentence(test.release)}</p>
        )}
        {result?.released && test.lateDeduction > 0 && shownAttempt === test.countedAttemptId && (
          <p className="mt-1 text-sm font-medium text-amber-800" data-testid="test-late">
            Handed in late: {Math.round(test.lateDeduction * 100) / 100} points off. Your grade: {Math.round(test.scorePercent ?? 0)}%.
          </p>
        )}
        {result?.released && !result.answers && (
          <p className="mt-2 text-sm text-slate-500" data-testid={showsAnswers ? "answers-later" : "answers-hidden"}>
            {showsAnswers
              ? `You’ll see each answer once the ${kindWord} has closed for everyone.`
              : `Your teacher isn’t showing the answers for this ${kindWord}.`}
          </p>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {next?.kind === "start" && (
            <Link href={`${page}?attempt=next`} className={primaryButtonClass} data-testid="start-next-attempt">
              Start {attemptOf(next.attempt, test.attemptsAllowed).toLowerCase()}
            </Link>
          )}
          {next?.kind === "practice" && (
            <Link href={`${page}?attempt=practice`} className={primaryButtonClass} data-testid="start-practice-retake">
              Retake for practice
            </Link>
          )}
          <Link href="/" className={secondaryButtonClass}>
            Back to Home
          </Link>
        </div>
        {next?.kind === "wait" && (
          <p className="mt-3 text-sm text-slate-600" data-testid="test-attempt-wait">
            You can start {attemptOf(next.attempt, test.attemptsAllowed).toLowerCase()} <LocalTime value={next.until} />.
          </p>
        )}
        {next?.kind === "practice" && (
          <p className="mt-3 text-sm text-slate-600">Your grade is final. A practice retake won&rsquo;t change it.</p>
        )}
      </div>
      {result?.answers && <AnswerList answers={result.answers} />}
      {practice && (
        <div className="rounded-xl border border-slate-300 bg-white p-6" data-testid="test-practice-result">
          <h2 className="text-lg font-semibold text-slate-900">Your practice retake</h2>
          <p className="mt-1 text-sm text-slate-600">It doesn&rsquo;t change your grade.</p>
          {practice.released && (
            <p className="mt-3 font-semibold text-slate-900">
              {practice.pointsEarned} / {practice.pointsPossible} points · {Math.round(practice.scorePercent ?? 0)}%
            </p>
          )}
        </div>
      )}
      {practice?.answers && <AnswerList answers={practice.answers} />}
    </div>
  );
}
