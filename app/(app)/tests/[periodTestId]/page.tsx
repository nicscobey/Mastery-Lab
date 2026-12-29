import { ItemStrip } from "@/app/ui/class-strip-for";
import { ClassStripPlace } from "@/app/ui/class-strip";
import { Card } from "@/app/ui/card";
import { PageSkeleton, PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ExcusedNote, LateClosedNote } from "@/app/ui/excused-note";
import { isLateClosed } from "@/lib/semester-close-data";
import { ScoreSoFar } from "@/app/ui/score-so-far";
import { PaperPhotos } from "@/app/ui/answer-files";
import { LocalTime } from "@/app/ui/local-time";
import { AnswerList, ResultAnswers, RubricScores, TestRules, TestTaker } from "@/app/ui/test-sitting";
import { UnlockMac } from "@/app/ui/test-lock";
import { MissedSkills } from "@/app/ui/missed-skills";
import { ItemSteps, UnitBackLink, endedClassOf } from "@/app/ui/student-item-steps";
import { pointsWord, pts } from "@/lib/after-score";
import { requireUser } from "@/lib/auth";
import { gradeText } from "@/lib/class-grade";
import { getMissedWork } from "@/lib/missed-practice";
import { getMyResult, getMyTest, getShowsAnswers, getTestStartInfo, pageAskedFor } from "@/lib/student-tests";
import { finishedText, partsText } from "@/lib/score-so-far";
import { attemptOf, BEING_GRADED, countsSentence, nextStep, releaseSentence } from "@/lib/test-sitting";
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
    <>
      <Suspense fallback={<ClassStripPlace />}>{params.then(({ periodTestId }) => (
        <ItemStrip kind="test" id={periodTestId} />
      ))}</Suspense>
      <main className="mx-auto max-w-5xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
        <Suspense fallback={<PageSkeleton />}>
          {Promise.all([params, searchParams]).then(([{ periodTestId }, query]) => (
            <>
              <StudentTest
                periodTestId={periodTestId}
                back={<UnitBackLink here={{ kind: "test", id: periodTestId }} />}
                wants={query.attempt === "next" || query.attempt === "practice" ? query.attempt : null} />
              <ItemSteps here={{ kind: "test", id: periodTestId }} />
            </>
          ))}
        </Suspense>
      </main>
    </>
  );
}

async function StudentTest({ periodTestId, wants, back }: { back: React.ReactNode; periodTestId: string; wants: "next" | "practice" | null }) {
  await requireUser();
  const test = await getMyTest(periodTestId);
  if (!test) notFound();
  const kindWord = test.kind === "test" ? "test" : "quiz";
  const now = new Date().getTime();
  // Once its class has ended it's a result to look back at, or nothing.
  const ended = await endedClassOf({ kind: "test", id: periodTestId });
  if (ended && test.status === "submitted") return <Result test={test} kindWord={kindWord} now={now} back={back} ended />;

  if (test.status === "in_progress" && !ended) {
    const askedId = await pageAskedFor(test.attemptId!);
    // The page opens it, not this: drawn twice, it would look like a second device (openTestAttempt).
    // No key: drawn again while they work, it's the same page and nothing on it starts over.
    return (
      <TestTaker
        periodTestId={periodTestId}
        resume={{ attemptId: test.attemptId!, title: test.title, kind: test.kind, askedId }}
        rules={null}
        release={test.release}
        exitHref="/"
        back={back}
      />
    );
  }

  const next = nextStep(test, now);
  const practice = test.status === "submitted" && wants === "practice" && next?.kind === "practice";
  if (test.status === "submitted" && !(wants === "next" && next?.kind === "start") && !practice) {
    return <Result test={test} kindWord={kindWord} now={now} back={back} />;
  }

  if (ended || (!practice && (await isLateClosed(periodTestId)))) {
    return (
      <div>
        <UnlockMac />
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">{test.title}</h1>
        </PageTop>
        <div className="panel p-6">
          <LateClosedNote what={`take this ${kindWord}`} ended={ended} />
          <Link href="/" className={`${secondaryButtonClass} mt-5`}>
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (test.excused && !practice) {
    return (
      <div data-testid="test-excused">
        <UnlockMac />
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">{test.title}</h1>
        </PageTop>
        <div className="panel p-6">
          <ExcusedNote what={kindWord} still="There's nothing to take." />
          <Link href="/" className={`${secondaryButtonClass} mt-5`}>
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (test.status === "upcoming" || test.status === "closed") {
    return (
      <div data-testid="test-not-open">
        <UnlockMac />
        <PageTop>
          {back}
          <h1 className="mt-1 page-title">{test.title}</h1>
        </PageTop>
        <div className="panel p-6">
        <p className="text-slate-700">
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
      </div>
    );
  }

  const start = await getTestStartInfo(test.testId, periodTestId);
  const attempt = !practice && test.status === "submitted" && next?.kind === "start" ? next.attempt : null;
  return (
    <TestTaker
      periodTestId={periodTestId}
      release={test.release}
      // A practice retake needs no access code.
      needsCode={start.needsCode && !practice}
      exitHref="/"
      back={back}
      rules={
        <>
        <TestRules
          back={back}
          note={
            <>
          {attempt && (
            <p className="mb-6 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900" data-testid="test-attempt-note">
              <span className="font-semibold">{attemptOf(attempt, test.attemptsAllowed)}.</span> New questions or a new order.{" "}
              {countsSentence(test.attemptCounts)}
            </p>
          )}
          {practice && (
            <p className="mb-6 rounded-lg border border-accent-200 bg-accent-50 px-4 py-3 text-sm text-accent-900" data-testid="test-practice-note">
              <span className="font-semibold">Practice retake.</span> It won&rsquo;t change your grade.
            </p>
          )}
            </>
          }
          title={test.title}
          kind={test.kind}
          minutes={test.minutes}
          extraTime={test.extraTime}
          questions={test.questions}
          closesAt={test.closesAt}
          now={now}
          sheetIds={test.sheets}
          release={test.release}
          handGraded={start.handGraded}
          instructionsHtml={start.instructionsHtml}
          instructionsFiles={start.instructionsFiles}
          oneAtATime={start.oneAtATime ? { allowBack: start.allowBack } : null}
          lockOnLeave={start.lockOnLeave && !practice}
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

async function Result({ test, kindWord, now, back, ended = false }: { ended?: boolean; back: React.ReactNode; test: NonNullable<Awaited<ReturnType<typeof getMyTest>>>; kindWord: string; now: number }) {
  // The attempt that counts once released (with "highest", which one isn't shown before); else the latest.
  const shownAttempt = test.countedAttemptId ?? (test.practice ? null : test.attemptId);
  // The latest practice retake: shown under the result that counts.
  const practiceAttempt = test.practice && test.attemptId !== shownAttempt ? test.attemptId : null;
  const [result, showsAnswers, practice, missed] = await Promise.all([
    shownAttempt ? getMyResult(shownAttempt) : Promise.resolve(null),
    getShowsAnswers(test.periodTestId),
    practiceAttempt ? getMyResult(practiceAttempt) : Promise.resolve(null),
    // Excused work keeps its result, with nothing more to do.
    test.released && !test.excused && !ended ? getMissedWork(test.periodTestId) : Promise.resolve(null),
  ]);
  const next = ended ? null : nextStep(test, now);
  // Attempts still being graded that could change the score.
  const others = result?.othersSoFar ?? [];
  const page = studentTestPath(test.periodTestId);
  // Points earned back by practicing. With one plain score (not late, not an
  // average), it's the score shown; otherwise the grade is said under it.
  const earnedBack = result?.released ? (missed?.back ?? 0) : 0;
  const late = test.lateDeduction > 0 && shownAttempt === test.countedAttemptId;
  const together = earnedBack > 0 && !late && test.attemptCounts !== "average" && missed?.pointsEarned != null && missed.pointsPossible != null;
  // The practice of what they missed leads; retaking the whole thing is second.
  const canPractice = Boolean(missed?.practice && missed.skills.some((s) => s.ready));
  // The average counts: it's the score, and what it's made of is listed under it.
  const averaged = result?.released && test.attemptCounts === "average" && shownAttempt === test.countedAttemptId && test.scorePercent !== null && (result.finished?.length ?? 0) > 1 ? result.finished! : null;
  const steps = (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-3 empty:hidden">
        {next?.kind === "start" && (
          <Link href={`${page}?attempt=next`} className={primaryButtonClass} data-testid="start-next-attempt">
            Start {attemptOf(next.attempt, test.attemptsAllowed).toLowerCase()}
          </Link>
        )}
        {next?.kind === "practice" && (
          <Link href={`${page}?attempt=practice`} className={canPractice ? secondaryButtonClass : primaryButtonClass} data-testid="start-practice-retake">
            Retake for practice
          </Link>
        )}
        {!ended && (
          <Link href="/" className={secondaryButtonClass}>
            Back to Home
          </Link>
        )}
      </div>
      {next?.kind === "wait" && (
        <p className="mt-3 text-sm text-slate-600" data-testid="test-attempt-wait">
          You can start {attemptOf(next.attempt, test.attemptsAllowed).toLowerCase()} <LocalTime value={next.until} />.
        </p>
      )}
      {next?.kind === "practice" && (
        <p className="mt-3 text-sm text-slate-600">{missed?.open && missed.practice ? "A practice retake won’t change your grade." : "Your grade is final. A practice retake won’t change it."}</p>
      )}
    </>
  );
  return (
    <div className="space-y-5" data-testid="test-result">
      <UnlockMac />
      <PageTop>
        {back}
        <h1 className="mt-1 page-title">{test.title}</h1>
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
      </PageTop>
      {test.excused && <ExcusedNote what={kindWord} />}
      {test.attemptId && !test.practice && !test.excused && <PaperPhotos attemptId={test.attemptId} />}
      {!result?.released && result?.finished?.map((f) => (
        <div key={f.attempt} className="panel p-6" data-testid="finished-attempt">
          <h2 className="mb-1 text-sm font-semibold text-slate-700">Attempt {f.attempt}</h2>
          <p className="text-2xl font-semibold tabular-nums text-slate-900">
            {finishedText(f)}
          </p>
          {f.lateDeduction > 0 && (
            <p className="mt-1 text-sm font-medium text-amber-800">Handed in late: {Math.round(f.lateDeduction * 100) / 100} points off.</p>
          )}
        </div>
      ))}
      <div className="panel p-6">
        {(result?.parts || others.length > 0 || averaged) && result?.released && (
          <h2 className="mb-1 text-sm font-semibold text-slate-700" data-testid="test-score-title">
            {others.length === 0 ? (next?.kind === "start" || next?.kind === "wait" ? "Your score" : "Your final score") : result.attemptNumber && test.attemptCounts === "highest" ? `Your score now, from attempt ${result.attemptNumber}` : "Your score now"}
          </h2>
        )}
        {result?.released ? (
          <p className={`font-semibold text-slate-900 ${result.parts || others.length > 0 || averaged ? "text-2xl tabular-nums" : "text-lg"}`} data-testid="test-score">
            {averaged
              ? `${pts(test.pointsEarned ?? 0)} / ${pts(test.pointsPossible ?? 0)} points · ${gradeText(test.scorePercent!)}`
              : result.overridden
              ? `${gradeText(result.scorePercent ?? 0)} (set by your teacher)`
              : together
                ? `${pts(missed!.pointsEarned!)} / ${pts(missed!.pointsPossible!)} points · ${gradeText(missed!.scorePercent ?? 0)}`
                : `${result.pointsEarned} / ${result.pointsPossible} points · ${gradeText(result.scorePercent ?? 0)}`}
          </p>
        ) : result?.soFar ? (
          <ScoreSoFar s={result.soFar} />
        ) : (
          <p className="text-slate-700">{result?.beingGraded ? BEING_GRADED : releaseSentence(test.release === "on_submit" ? "manual" : test.release)}</p>
        )}
        {averaged && (
          <div className="mt-2 text-sm text-slate-700" data-testid="averaged-attempts">
            <p>The average of your {averaged.length} {others.length > 0 ? "graded " : ""}attempts{earnedBack > 0 ? `, with ${pointsWord(earnedBack)} you earned back` : ""}:</p>
            <ul className="mt-1 space-y-1">
              {averaged.map((f) => (
                <li key={f.attempt}>
                  <strong>Attempt {f.attempt}:</strong> <span className="tabular-nums">{finishedText(f)}</span>
                  {f.lateDeduction > 0 && `, minus ${Math.round(f.lateDeduction * 100) / 100} points for being late`}
                </li>
              ))}
            </ul>
          </div>
        )}
        {result?.released && result.parts && others.length === 0 && !averaged && (
          <p className="mt-2 text-sm text-slate-700" data-testid="score-parts">
            {partsText(result.parts)}
          </p>
        )}
        {together && (
          <p className="mt-1 text-sm text-slate-700" data-testid="points-back-line">
            {pts(result!.pointsEarned ?? 0)} on the {kindWord}, and {pts(earnedBack)} earned back
          </p>
        )}
        {result?.released && late && !averaged && (
          <p className="mt-1 text-sm font-medium text-amber-800" data-testid="test-late">
            Handed in late: {Math.round(test.lateDeduction * 100) / 100} points off.{earnedBack > 0 ? ` You earned back ${pointsWord(earnedBack)}.` : ""} Your grade: {gradeText(test.scorePercent ?? 0)}.
          </p>
        )}
        {earnedBack > 0 && !together && !late && !averaged && (
          <p className="mt-1 text-sm text-slate-700" data-testid="points-back-line">
            You earned back {pointsWord(earnedBack)}. Your grade: {gradeText(test.scorePercent ?? 0)}.
          </p>
        )}
        {result?.released && !result.answers && (
          <p className="mt-2 text-sm text-slate-500" data-testid={result.questionsPutAway ? "questions-put-away" : showsAnswers ? "answers-later" : "answers-hidden"}>
            {result.questionsPutAway
              ? "Your score and your teacher’s notes stay here. The questions are put away."
              : showsAnswers
              ? `You’ll see each answer once the ${kindWord} has closed for everyone.`
              : `Your teacher isn’t showing the answers for this ${kindWord}.`}
          </p>
        )}
        {others.length === 0 && steps}
      </div>
      {others.map((s, i) => (
        <div key={s.attempt} className="panel p-6">
          <ScoreSoFar s={s} />
          {i === others.length - 1 && steps}
        </div>
      ))}
      {/* What's below is about the finished attempt, not the one just above. */}
      {(others.length > 0 || averaged) && !!result?.attemptNumber && (missed || result.answers || !!result.notes?.length) && (
        <h2 className="text-base font-semibold text-brand-700" data-testid="about-attempt">About attempt {result.attemptNumber}</h2>
      )}
      {result?.released && missed && (
        <MissedSkills periodTestId={test.periodTestId} work={missed} kindWord={kindWord} answersShown={Boolean(result.answers)} answersLater={showsAnswers && !result.answers} />
      )}
      {result?.answers && <ResultAnswers answers={result.answers} rubrics={result.rubrics} />}
      {!!result?.notes?.length && (
        <Card title="Notes from your teacher">
          <ul className="divide-y divide-slate-200 text-sm" data-testid="test-notes">
            {result.notes.map((n) => (
              <li key={n.position} className="px-5 py-3">
                <b>Question {n.position}</b>
                <p className="mt-0.5 whitespace-pre-wrap">{n.comment}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {result && !result.answers && !!result.rubrics?.length && <RubricScores rubrics={result.rubrics} />}
      {practice && (
        <div className="panel p-6" data-testid="test-practice-result">
          <h2 className="text-lg font-semibold text-slate-900">Your practice retake</h2>
          <p className="mt-1 text-sm text-slate-600">It doesn&rsquo;t change your grade.</p>
          {practice.released && (
            <p className="mt-3 font-semibold text-slate-900">
              {practice.pointsEarned} / {practice.pointsPossible} points · {gradeText(practice.scorePercent ?? 0)}
            </p>
          )}
        </div>
      )}
      {practice?.answers && <AnswerList answers={practice.answers} rubrics={practice.rubrics} />}
    </div>
  );
}
