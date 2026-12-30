import { WayBack } from "@/app/ui/way";
import { EditorsOnly } from "@/app/ui/class-role";
import { SeeAsStudent } from "@/app/ui/see-as-student";
import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { plainText } from "@/lib/question-pictures";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ActionButton } from "@/app/ui/action-button";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { NotGivenNote } from "@/app/ui/not-given-note";
import { MakeUp } from "@/app/ui/make-up";
import { ToastProvider } from "@/app/ui/toast";
import { getMakeUp } from "@/lib/make-up-data";
import { LetTryAgain } from "@/app/ui/let-try-again";
import { LocalTime } from "@/app/ui/local-time";
import { StudentTestManage } from "@/app/ui/test-student-controls";
import { ExcuseButton } from "@/app/ui/excuse-work";
import { WaiveLate } from "@/app/ui/waive-late";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassWork } from "@/lib/class-content";
import { ToGradeCount } from "@/app/ui/to-grade-count";
import { studentPath, testGradePath, testPaperPath, testPath, testWrongAnswersPath } from "@/lib/paths";
import { deductionLabel } from "@/lib/late-policy";
import { pts } from "@/lib/after-score";
import { setPracticeMissed } from "@/lib/assessment-actions";
import { answersToGrade, seeSoFarText } from "@/lib/score-so-far";
import { releaseTestResults } from "@/lib/test-actions";
import { getTestResults, type ResultRow, type TestResults } from "@/lib/test-results";
import {
  average,
  departuresLabel,
  durationLabel,
  kindLabel,
  median,
  percentLabel,
  releaseConfirmText,
  releaseLabel,
  scoreLabel,
  stillTakingCount,
  testStatusText,
} from "@/lib/test-rules";

export const metadata: Metadata = {
  title: "Test results",
};

// A test's results in one period (docs/redesign-phase-8-plan.md, 8a): each
// student's score, time used and departures with View paper; the average
// and median; item analysis, hardest first; and the share right by skill.
// Per student (8c): extra time on this test and another attempt (Manage);
// the score is the attempt that counts, marked when the teacher set it.
export default function TestResultsPage({ params }: PageProps<"/classes/[id]/tests/[testId]/periods/[periodId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId, periodId }) => (
          <Results courseId={id} testId={testId} periodId={periodId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Results({ courseId, testId, periodId }: { courseId: string; testId: string; periodId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassWork(teacherId, courseId);
  if (!content) notFound();
  const results = await getTestResults(content, testId, periodId);
  if (!results) notFound();
  const makeUp = await getMakeUp(content, results);
  const { test, rows: everyone, items, skills } = results;
  // The Test student is listed, and in no count.
  const rows = everyone.filter((r) => !r.isTest);
  const scores = rows.filter((r) => r.status === "submitted" && r.scorePercent !== null && !r.removed).map((r) => r.scorePercent!);
  const waiting = rows.filter((r) => r.status === "submitted" && r.scorePercent === null && !r.removed);
  const seeSoFar = seeSoFarText(waiting.filter((r) => r.waiting?.shown).length);
  const avg = average(scores);
  const mid = median(scores);
  const counts = {
    submitted: rows.filter((r) => r.status === "submitted").length,
    inProgress: rows.filter((r) => r.status === "in_progress").length,
    missing: rows.filter((r) => r.status === "missing").length,
  };
  const name = kindLabel(test.kind).toLowerCase();
  // Questions a teacher grades are left out of By question and By skill.
  const noNumbers = counts.submitted === 0 ? "Nobody has submitted yet." : `There are no numbers here, because a teacher grades every question on this ${name}. Each student’s points are on their paper.`;
  const graded = test.assignments.some((a) => a.periodId === periodId && a.graded);

  return (
    <ToastProvider>
      <PageTop>
        <WayBack href={testPath(courseId, testId)} label={test.title} />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="page-title">
              {test.title}: {results.periodLabel}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {results.closesAt ? (
                <>
                  Closes <LocalTime value={results.closesAt} />
                </>
              ) : (
                "Open until you close it"
              )}{" "}
              · Results: {releaseLabel(results.release)}
              {results.releasedAt && " (released)"}
              {results.hidden && " (hidden from students now)"}
              {rows.some((r) => r.attemptsUsed > 1) &&
                ` · With more than one attempt, ${results.attemptCounts === "latest" ? "the latest counts" : results.attemptCounts === "average" ? "the average counts" : "the highest counts"}`}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <SeeAsStudent />
            <EditorsOnly>{makeUp && <MakeUp courseId={courseId} assignmentId={results.periodTestId} testId={testId} title={test.title} {...makeUp} />}</EditorsOnly>
            {results.toGrade > 0 && (
              <Link href={testGradePath(courseId, testId, periodId)} className="btn btn-primary" data-testid="grade-answers-link">
                Grade answers
                <ToGradeCount count={results.toGrade} />
              </Link>
            )}
            <EditorsOnly>
              {!results.releasedAt && (results.hidden || results.release !== "on_submit") && (
                <ActionButton
                  action={releaseTestResults.bind(null, courseId, results.periodTestId)}
                  label="Release results"
                  pendingLabel="Releasing…"
                  tone="primary"
                  confirmMessage={releaseConfirmText(
                    results.periodLabel,
                    name,
                    // Answers come with a release by hand ("Release results"); "After it closes" keeps them until everyone is done.
                    results.showAnswers && results.release === "manual",
                    stillTakingCount(rows),
                    { done: scores.length, waiting: waiting.length, soFar: waiting.some((r) => r.waiting && r.waiting.scored > 0) },
                  )}
                />
              )}
            </EditorsOnly>
          </div>
        </div>
      </PageTop>

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="test-summary">
        <Stat label="Submitted" value={`${counts.submitted} of ${rows.filter((r) => !r.removed && r.status !== "excused").length}`} />
        <Stat label={waiting.length > 0 ? "Average of final scores" : "Average"} value={avg === null ? "—" : percentLabel(avg)} />
        <Stat label={waiting.length > 0 ? "Median of final scores" : "Median"} value={mid === null ? "—" : percentLabel(mid)} />
        <Stat label="In progress · missing" value={`${counts.inProgress} · ${counts.missing}`} />
      </dl>

      <div className="mt-8 space-y-6">
        <Card title="Students">
          {seeSoFar && (
            <p className="border-b border-itemline px-5 py-3 text-sm text-slate-900" data-testid="see-so-far">
              {seeSoFar}
            </p>
          )}
          {everyone.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">No students in {results.periodLabel} yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="site-table w-full text-sm" data-testid="test-results">
                <thead>
                  <tr>
                    <th className="px-5 py-2">Student</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Score</th>
                    <th className="px-3 py-2">Time used</th>
                    <th className="px-3 py-2">Left the {name}</th>
                    <th className="px-5 py-2">
                      <span className="sr-only">Paper</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="text-slate-800">
                  {everyone.map((r) => (
                    <StudentRow key={r.studentId} courseId={courseId} testId={testId} periodId={periodId} periodTestId={results.periodTestId} kindWord={name} row={r} excuse={graded ? { activityId: test.activityId, title: test.title } : null} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <NotGivenNote assignmentId={results.periodTestId} />
        </Card>

        <Card title="By question" description="Hardest first, from submitted papers. A random block's questions reach only some students.">
          {items.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">{noNumbers}</p>
          ) : (
            <ol className="divide-y divide-slate-100" data-testid="test-items">
              {items.map((i) => (
                <li key={i.questionId} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-start sm:gap-4" data-testid="test-item-stat">
                  <span className="w-16 shrink-0 text-lg font-semibold text-slate-900 tabular-nums">{percentLabel(i.shareRight)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-slate-900">{plainText(i.prompt)}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {i.skill} · {i.right} of {i.onPaper} right · answered by {i.answered}
                    </p>
                    {i.topWrong && (
                      <p className="mt-0.5 text-xs text-red-800">
                        {i.typed ? "Most common wrong answer" : "Most-picked wrong answer"}: {i.topWrong} ({i.topWrongCount})
                      </p>
                    )}
                    {i.blankWrong?.map((w) => (
                      <p key={w.n} className="mt-0.5 text-xs text-red-800" data-testid="blank-top-wrong">
                        Blank {w.n}, most common wrong answer: &ldquo;{w.answer}&rdquo; ({w.count})
                      </p>
                    ))}
                    {(i.answerType === "blanks" || i.answerType === "number") && i.shareRight < 1 && (
                      <Link
                        href={testWrongAnswersPath(courseId, testId, periodId, i.questionId)}
                        className="mt-1 inline-flex min-h-8 items-center text-sm font-medium text-brand-700 hover:text-brand-800 max-sm:min-h-11"
                        data-testid="wrong-answers-link"
                      >
                        See answers marked wrong
                      </Link>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card title="By skill" description="The share of questions answered right, from submitted papers.">
          {results.missed && results.missed.lost > 0 && (
            <EditorsOnly>
              <PracticeMissed courseId={courseId} testId={testId} missed={results.missed} students={counts.submitted} periods={test.assignments.length} />
            </EditorsOnly>
          )}
          {skills.length === 0 ? (
            <p className="px-5 py-4 text-sm text-slate-500">{noNumbers}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="site-table w-full text-sm" data-testid="test-skills">
                <thead>
                  <tr>
                    <th className="px-5 py-2">Skill</th>
                    <th className="px-3 py-2 text-right">Right</th>
                    <th className="px-3 py-2 text-right">Lost points</th>
                    {results.missed?.practice && <th className="px-5 py-2 text-right">Practiced since</th>}
                  </tr>
                </thead>
                <tbody className="text-slate-800">
                  {skills.map((s) => (
                    <tr key={s.id ?? s.skill} data-testid="test-skill">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{s.skill}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {s.shareRight === null ? "—" : percentLabel(s.shareRight)} · {s.right} of {s.onPaper}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                        {s.id === null ? "—" : `${s.lost} ${s.lost === 1 ? "student" : "students"}`}
                      </td>
                      {results.missed?.practice && (
                        <td className="px-5 py-2.5 text-right whitespace-nowrap tabular-nums" data-testid="skill-practiced-by">
                          {s.id === null || s.lost === 0 ? "—" : `${s.started} of ${s.lost}${s.finished > 0 ? ` · ${s.finished} finished` : ""}`}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </ToastProvider>
  );
}

/** "Practice what you missed" on these results: who has practiced, and the switch. One setting for every period. */
function PracticeMissed({
  courseId,
  testId,
  missed,
  students,
  periods,
}: {
  courseId: string;
  testId: string;
  missed: NonNullable<TestResults["missed"]>;
  students: number;
  periods: number;
}) {
  const every = periods > 1 ? ` This is for all ${periods} periods.` : "";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-itemline px-5 py-3 text-sm" data-testid="practice-missed-results">
      <p className="min-w-0 flex-1 basis-60 text-slate-700">
        <span className="block font-semibold text-slate-900">Practice what you missed is {missed.practice ? "on" : "off"}</span>
        {missed.practice
          ? `${missed.practiced} of the ${missed.lost} ${missed.lost === 1 ? "student" : "students"} who lost points ${missed.practiced === 1 ? "has" : "have"} practiced.`
          : `${missed.lost} of ${students} ${students === 1 ? "student" : "students"} lost points and could practice those skills with new questions.${every}`}{" "}
        <Link href={`${testPath(courseId, testId)}?tab=settings`} className="font-medium text-brand-700 hover:text-brand-800">
          {missed.practice && missed.share > 0 ? "It earns points back. Change settings" : "Settings"}
        </Link>
      </p>
      <ActionButton
        action={setPracticeMissed.bind(null, courseId, testId, !missed.practice)}
        label={missed.practice ? "Turn it off" : "Turn it on"}
        pendingLabel="Saving…"
        tone={missed.practice ? "default" : "primary"}
      />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="panel px-4 py-3">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
}

function StudentRow({
  courseId,
  testId,
  periodId,
  periodTestId,
  kindWord,
  row: r,
  excuse,
}: {
  courseId: string;
  testId: string;
  periodId: string;
  periodTestId: string;
  kindWord: string;
  row: ResultRow;
  /** A graded assessment: students can be excused from it. */
  excuse: { activityId: string; title: string } | null;
}) {
  return (
    <tr data-testid="test-result-row" className="align-top">
      <td className="px-5 py-2.5 font-medium">
        {r.isTest ? (
          <>
            {r.name}
            <span className="font-normal text-slate-600"> · doesn&rsquo;t count</span>
          </>
        ) : (
          <Link href={studentPath(courseId, r.studentId)} className="text-slate-900 hover:text-brand-700">
            {r.name}
          </Link>
        )}
        {r.removed && <span className="ml-2 text-xs font-normal text-slate-500">Removed</span>}
        {r.extraTime && <span className="ml-2 text-xs font-normal text-slate-500">{r.extraTime}× time</span>}
      </td>
      <td className={`px-3 py-2.5 ${r.status === "missing" ? "font-semibold text-red-800" : r.pausedAt ? "font-medium text-amber-800" : ""}`}>
        {testStatusText(r.status, r.byTimer, { byTeacher: r.byTeacher, paused: r.pausedAt !== null })}
        {r.attemptsUsed > 1 && <span className="block text-xs text-slate-500">{r.attemptsUsed} attempts</span>}
        {r.countedNote && (
          <span className="block text-xs text-slate-500" data-testid="result-counted">
            {r.countedNote}
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 tabular-nums" data-testid="result-score">
        {r.status === "submitted" && r.scorePercent === null
          ? (
              <>
                {r.waiting && r.waiting.scored > 0 && (
                  <span className="block whitespace-nowrap font-medium text-slate-900" data-testid="result-so-far">
                    {pts(r.waiting.earned)} of {pts(r.waiting.possible)} so far
                  </span>
                )}
                <Link href={testGradePath(courseId, testId, periodId, r.studentId)} className="block min-w-28 font-medium text-brand-700 hover:underline" data-testid="result-to-grade">
                  {r.waiting ? answersToGrade(r.waiting) : "To grade"}
                </Link>
              </>
            )
          : r.status === "submitted" && r.overridden
          ? `${percentLabel(r.scorePercent ?? 0)}`
          : r.status === "submitted" && r.pointsEarned !== null && r.pointsPossible !== null
            ? `${scoreLabel(r.pointsEarned, r.pointsPossible)} · ${percentLabel(r.scorePercent ?? 0)}`
            : r.status === "excused" && r.scorePercent !== null
              ? `Scored ${percentLabel(r.scorePercent)}`
            : r.status === "missing"
              ? percentLabel(r.gradePct ?? 0)
              : "—"}
        {r.status === "submitted" && r.earnedBack > 0 && (
          <span className="block text-xs text-slate-600" data-testid="earned-back">
            {pts(r.earnedBack)} earned back by practicing
          </span>
        )}
        {r.status === "submitted" && r.overridden && <span className="ml-1.5 text-xs font-normal text-slate-500">set by you</span>}
        {(r.lateDeduction > 0 || r.late) && (
          <span className="block text-xs font-medium text-amber-800" data-testid="late-deduction">
            {deductionLabel(r.lateDeduction) ?? "Late"}
          </span>
        )}
        {r.lateWaived && r.status !== "excused" && (
          <span className="block text-xs text-slate-500" data-testid="late-waived">
            Late deduction waived
          </span>
        )}
      </td>
      <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
        {r.startedAt && r.submittedAt ? durationLabel(r.startedAt, r.submittedAt) : "—"}
      </td>
      <td className={`px-3 py-2.5 ${r.departures > 0 ? "font-medium text-amber-800" : "text-slate-600"}`}>
        {r.attemptId ? departuresLabel(r.departures) : "—"}
      </td>
      <td className="px-5 py-2.5 text-right">
        <div className="flex flex-col items-end gap-1.5">
          {excuse && !r.removed && (
            <ExcuseButton courseId={courseId} {...excuse} studentId={r.studentId} name={r.name} excused={r.status === "excused"} />
          )}
          {r.status !== "excused" && r.policyOn && (r.lateDeduction > 0 || r.lateWaived) && (
            <WaiveLate courseId={courseId} kind="assessment" itemId={periodTestId} studentId={r.studentId} waived={r.lateWaived} />
          )}
          {r.codeLocked && <LetTryAgain periodTestId={periodTestId} studentId={r.studentId} name={r.name} reload />}
          {r.attemptId && (
            <Link href={testPaperPath(courseId, testId, r.attemptId)} className="font-medium whitespace-nowrap text-brand-700 hover:text-brand-900">
              View paper
            </Link>
          )}
          {!r.removed && (
            <StudentTestManage
              courseId={courseId}
              periodTestId={periodTestId}
              studentId={r.studentId}
              name={r.name}
              kindWord={kindWord}
              multiplier={r.settings?.multiplier ?? null}
              canRetake={r.attemptId !== null && r.status === "submitted" && r.attemptsUsed < 10}
              inProgress={r.status === "in_progress"}
              pastClose={r.pastClose}
              answersSeen={r.answersSeen}
            />
          )}
        </div>
      </td>
    </tr>
  );
}
