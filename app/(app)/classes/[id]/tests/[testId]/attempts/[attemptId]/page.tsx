import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import { QuestionText } from "@/app/ui/question-text";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment, Suspense } from "react";
import { PassageView } from "@/app/ui/passage-view";
import { Card } from "@/app/ui/card";
import { ClassSkeleton } from "@/app/ui/class-header";
import { LocalTime } from "@/app/ui/local-time";
import { ScoreOverrideForm } from "@/app/ui/test-student-controls";
import { requireClassTeacher } from "@/lib/class-access";
import { getClassWork } from "@/lib/class-content";
import { isGraded } from "@/lib/graded-answers";
import { isPlaced, marksLine } from "@/lib/placed-answers";
import { PlacedAnswer } from "@/app/ui/placed-answer";
import { AnswerPages } from "@/app/ui/answer-pages";
import { GivenAnswer } from "@/app/ui/written-answer";
import { classPath, testGradePath, testPaperPath, testPath } from "@/lib/paths";
import { showNumber } from "@/lib/number-answer";
import { getTestPaper } from "@/lib/test-results";
import { durationLabel, eventText, percentLabel, scoreLabel } from "@/lib/test-rules";
import { CHOICE_LETTERS } from "@/lib/choice-letters";
import { partPoints, tickCounts } from "@/lib/choices-answer";
import { BlanksText } from "@/app/ui/blanks-text";
import { blanksPoints } from "@/lib/blanks-answer";

export const metadata: Metadata = {
  title: "Paper",
};

const LETTERS = CHOICE_LETTERS;

// One student's paper (docs/redesign-phase-8-plan.md, 8a): each answer with
// right and wrong, and the timeline of what happened during the sitting.
// With 8c: the student's other attempts (which counts), and the teacher's
// own score with a note.
export default function TestPaperPage({ params }: PageProps<"/classes/[id]/tests/[testId]/attempts/[attemptId]">) {
  return (
    <main className="mx-auto max-w-7xl px-4 pb-8 sm:px-6 lg:px-10 lg:pb-10">
      <Suspense fallback={<ClassSkeleton />}>
        {params.then(({ id, testId, attemptId }) => (
          <Paper courseId={id} testId={testId} attemptId={attemptId} />
        ))}
      </Suspense>
    </main>
  );
}

async function Paper({ courseId, testId, attemptId }: { courseId: string; testId: string; attemptId: string }) {
  const { teacherId } = await requireClassTeacher(courseId, "see");
  const content = await getClassWork(teacherId, courseId);
  if (!content) notFound();
  const paper = await getTestPaper(content, testId, attemptId);
  if (!paper) notFound();
  const test = content.tests.find((t) => t.testId === testId)!;
  const submitted = paper.status !== "in_progress";
  const periodId = test.assignments.find((a) => a.id === paper.assignmentId)?.periodId;
  const byHand = submitted && paper.questions.some((q) => isGraded(q.answerType));

  return (
    <>
      <PageTop>
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
          <Link href={classPath(courseId)} className="font-medium hover:text-slate-900">
            {content.course.name}
          </Link>
          <span aria-hidden>/</span>
          <Link href={testPath(courseId, testId)} className="font-medium hover:text-slate-900">
            {test.title}
          </Link>
          <span aria-hidden>/</span>
          <span className="text-slate-900">{paper.studentName}</span>
        </nav>

        <h1 className="mt-1 page-title">
          {paper.studentName}: {test.title}
        </h1>
        <p className="mt-1 text-sm text-slate-600" data-testid="paper-summary">
          {paper.attempts.length > 1 && `Attempt ${paper.attemptNumber} · `}
          {paper.paper
            ? `Scored on paper${paper.paperVersion !== null ? `, version ${paper.paperVersion}` : ""}: ${percentLabel(paper.scorePercent ?? 0)}`
            : submitted && paper.override?.percent !== null && paper.override?.percent !== undefined
            ? `${percentLabel(paper.override.percent)} (set by you; graded ${percentLabel(paper.computedPercent ?? 0)})`
            : submitted && paper.toGrade > 0
              ? `${paper.toGrade} ${paper.toGrade === 1 ? "answer" : "answers"} to grade`
            : submitted && paper.pointsEarned !== null && paper.pointsPossible !== null
              ? `${scoreLabel(paper.pointsEarned, paper.pointsPossible)} points · ${percentLabel(paper.scorePercent ?? 0)}`
              : paper.pausedAt
                ? "Paused"
                : "In progress"}
          {paper.paper ? " · typed in " : " · started "}
          <LocalTime value={paper.startedAt} />
          {!paper.paper && paper.submittedAt && ` · time used ${durationLabel(paper.startedAt, paper.submittedAt)}`}
          {paper.status === "submitted_by_timer" && " · submitted when time ran out"}
          {paper.status === "submitted_by_teacher" && !paper.paper && " · submitted by you"}
          {paper.extraTime && ` · ${paper.extraTime}× time`}
        </p>
        {byHand && periodId && (
          <Link href={testGradePath(courseId, testId, periodId, paper.studentId)} className={`btn ${paper.toGrade > 0 ? "btn-primary" : "btn-plain"} mt-3`} data-testid="grade-paper">
            {paper.toGrade > 0 ? "Grade answers" : "Change points or comments"}
          </Link>
        )}
      </PageTop>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        {paper.paper && paper.questions.length === 0 ? (
          <p className="panel p-5 text-sm text-slate-600" data-testid="paper-on-paper">
            This attempt was done on a printed copy, so its answers aren&rsquo;t online: only the score you typed in.
          </p>
        ) : (
        <ol className="space-y-3" data-testid="paper-answers">
          {paper.questions.map((q, qi) => {
            const number = q.answerType === "number";
            const multi = q.answerType === "choices";
            const blanks = q.answerType === "blanks";
            const rightBlanks = (q.blankResults ?? []).filter(Boolean).length;
            const graded = isGraded(q.answerType);
            const placed = isPlaced(q.answerType) ? q.placed : undefined;
            const answered = placed ? placed.given !== null : graded ? Boolean(q.given) : blanks ? (q.blankAnswers ?? []).some((b) => b.trim() !== "") : number ? q.typedAnswer !== null : multi ? (q.choiceIds?.length ?? 0) > 0 : q.choiceId !== null;
            const right = placed
              ? placed.marks.correct
              : blanks
              ? q.correct === true
              : number
              ? q.correct === true
              : multi
                ? answered && sameSet(q.choiceIds ?? [], q.correctChoiceIds ?? [])
                : q.choiceId !== null && q.choiceId === q.correctChoiceId;
            // All that apply: part points, as graded (before grading, worked out the same way).
            // Fill in the blanks: right blanks / blanks of the points.
            const part = placed
              ? answered && !right
                ? (q.earned ?? (placed.allOrNothing ? 0 : Math.round(q.points * placed.marks.part * 100) / 100))
                : null
              : blanks
              ? answered && !right
                ? (q.earned ?? blanksPoints(q.points, rightBlanks, q.blanks?.length ?? 0))
                : null
              : multi && answered && !right
                ? (q.earned ?? partPoints(q.points, tickCounts(q.choiceIds ?? [], q.correctChoiceIds ?? []), q.choices.length))
                : // A number with its units or significant figures off: the share the teacher set.
                  number && !right
                  ? q.earned
                  : null;
            return (
              <Fragment key={q.position}>
              {q.passage && q.passage.id !== paper.questions[qi - 1]?.passage?.id && (
                <li className="list-none">
                  <PassageView html={q.passage.html} fold />
                </li>
              )}
              <li className="panel p-5">
                <p className="text-sm font-semibold text-slate-500">
                  Question {q.position} · {q.points} {q.points === 1 ? "point" : "points"} ·{" "}
                  {graded ? (
                    <span className={q.waiting ? "text-amber-800" : "text-slate-800"} data-testid="paper-graded">
                      {q.waiting ? "To grade" : q.earned === null ? (answered ? "Answered" : "Not answered yet") : `${q.earned} of ${q.points}`}
                    </span>
                  ) : !answered ? (
                    <span className="text-slate-600">Not answered</span>
                  ) : right ? (
                    <span className="text-accent-700">Right</span>
                  ) : part ? (
                    <span className="text-amber-800" data-testid="paper-part-points">
                      Partly right: {part} of {q.points} {q.points === 1 ? "point" : "points"}
                    </span>
                  ) : (
                    <span className="text-red-700">Wrong</span>
                  )}
                  {multi && <span className="ml-2 font-normal text-slate-500">All that apply</span>}
                  {blanks && answered && !right && (
                    <span className="ml-2 font-normal text-slate-500" data-testid="paper-blanks-right">
                      {rightBlanks} of {q.blanks?.length ?? 0} blanks right
                    </span>
                  )}
                  {q.flagged && <span className="ml-2 text-amber-700">Flagged</span>}
                </p>
                {blanks ? (
                  <div className="mt-2 space-y-2 text-sm" data-testid="paper-blanks">
                    <BlanksText
                      html={q.promptHtml}
                      text={q.prompt}
                      pictures={q.pictures}
                      layout={q.blanks ?? []}
                      values={q.blankAnswers ?? []}
                      disabled
                      results={q.blankAnswers ? q.blankResults : null}
                      shown={q.blankAnswers ? q.blanksShown : null}
                      testId={`paper-blanks-${q.position}`}
                    />
                    <ul className="text-slate-600" data-testid="paper-blank-key">
                      {(q.blankKey ?? []).map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                <div className="mt-2">
                  <QuestionText text={q.prompt} html={q.promptHtml} pictures={q.pictures} />
                </div>
                )}
                {placed && isPlaced(q.answerType) ? (
                  <>
                    <PlacedAnswer type={q.answerType} ask={placed.ask} given={placed.given} marks={placed.marks} own={false} pictures={q.pictures} disabled />
                    {answered && !right && <p className="mt-2 text-sm text-slate-700">{marksLine(q.answerType, placed.marks)}</p>}
                  </>
                ) : graded && q.ask ? (
                  <div className="mt-3 space-y-2">
                    <GivenAnswer ask={q.ask} given={q.given} />
                    <AnswerPages pages={paper.pages.filter((p) => p.questionId === ("how" in q.ask! && q.ask.how === "paper" ? null : q.questionId))} />
                    {q.comment && (
                      <p className="whitespace-pre-wrap text-slate-800">
                        <span className="font-semibold">Your comment:</span> {q.comment}
                      </p>
                    )}
                  </div>
                ) : blanks ? null : number ? (
                  <div className="mt-3 space-y-1 text-sm" data-testid="paper-number-answer">
                    <p className={right ? "text-accent-800" : answered ? "text-red-800" : "text-slate-600"}>
                      Their answer: {q.typedAnswer ? `${showNumber(q.typedAnswer)}${q.typedUnit ? ` ${q.typedUnit}` : ""}` : "none"}
                      {answered && !right && q.offPart === "sig_figs" && " · the number is right; the significant figures are off"}
                      {answered && !right && q.offPart === "units" && " · the number is right; the units are off"}
                    </p>
                    {q.numberKey && <p className="text-slate-600">{q.numberKey}</p>}
                  </div>
                ) : (
                <ul className="mt-3 space-y-1.5">
                  {q.choices.map((c, i) => {
                    const mine = multi ? Boolean(q.choiceIds?.includes(c.id)) : c.id === q.choiceId;
                    const correct = multi ? Boolean(q.correctChoiceIds?.includes(c.id)) : c.id === q.correctChoiceId;
                    return (
                      <li
                        key={c.id}
                        className={`flex gap-2 rounded-md px-3 py-1.5 text-sm ${correct ? "bg-accent-50 text-accent-900" : mine ? "bg-red-50 text-red-900" : "text-slate-700"}`}
                      >
                        <span className="w-4 shrink-0 font-medium text-slate-500">{LETTERS[i]}</span>
                        <span className="min-w-0 flex-1">
                          <QuestionText as="span" text={c.body} html={c.body_html} pictures={q.pictures} className="whitespace-pre-wrap" label="Picture in the choice" />
                        </span>
                        {correct && <span className="shrink-0 font-medium">{multi && mine ? "Correct answer · ticked" : "Correct answer"}</span>}
                        {mine && !correct && <span className="shrink-0 font-medium">{multi ? "Ticked · not right" : "Their answer"}</span>}
                      </li>
                    );
                  })}
                </ul>
                )}
              </li>
              </Fragment>
            );
          })}
        </ol>
        )}
        <div className="space-y-6">
        {paper.attempts.length > 1 && (
          <Card title="Attempts" description={paper.countedNote ?? undefined}>
            <ol className="divide-y divide-slate-100 text-sm" data-testid="paper-attempts">
              {paper.attempts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-5 py-2.5">
                  {a.id === paper.attemptId ? (
                    <span className="font-semibold text-slate-900">{a.label}</span>
                  ) : (
                    <Link href={testPaperPath(courseId, testId, a.id)} className="font-medium text-brand-700 hover:text-brand-900">
                      {a.label}
                    </Link>
                  )}
                  <span className="text-slate-600 tabular-nums">
                    {a.status === "in_progress" ? "In progress" : a.scorePercent === null ? "—" : percentLabel(a.scorePercent)}
                    {a.counts && (
                      <span className="ml-2 rounded bg-accent-50 px-1.5 py-0.5 text-xs font-medium text-accent-800" data-testid="attempt-counts-badge">
                        {paper.attemptCounts === "average" ? "In the average" : "Counts"}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        )}
        {submitted && (
          <Card title="Set the score" description="Your score replaces the graded one in Grades, with your note. The student sees the score, not the note.">
            {paper.override && (
              <p className="px-5 pt-4 text-sm text-slate-600" data-testid="override-note">
                {paper.override.percent === null ? "Back to the graded score" : `Set to ${percentLabel(paper.override.percent)}`}:{" "}
                {paper.override.note} (<LocalTime value={paper.override.at} />)
              </p>
            )}
            <ScoreOverrideForm
              courseId={courseId}
              attemptId={paper.attemptId}
              current={paper.scorePercent}
              overridden={paper.override !== null && paper.override.percent !== null}
            />
          </Card>
        )}
        <Card title="Timeline">
          <ol className="divide-y divide-slate-100 text-sm" data-testid="paper-timeline">
            {paper.events.map((e) => (
              <li
                key={e.id}
                className={`px-5 py-2.5 ${e.excused ? "text-slate-400" : e.kind === "left" || e.kind === "connection_lost" ? "text-amber-900" : "text-slate-700"}`}
                data-excused={e.excused || undefined}
              >
                <span className="block text-xs text-slate-500">
                  <LocalTime value={e.at} />
                </span>
                {eventText(e.kind, e.detail, e.excused)}
              </li>
            ))}
          </ol>
        </Card>
        </div>
      </div>
    </>
  );
}

/** The same boxes, in any order. */
function sameSet(a: string[], b: string[]) {
  return a.length === b.length && a.every((x) => b.includes(x));
}
