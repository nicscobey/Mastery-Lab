import { PageTop } from "@/app/ui/page-top";
import Link from "next/link";
import { LinkedResourceLine } from "@/app/ui/linked-resources";
import { Card } from "@/app/ui/card";
import { FullScreenNote, StartIfAble } from "@/app/ui/full-screen-need";
import { ExcusedNote } from "@/app/ui/excused-note";
import { LocalTime } from "@/app/ui/local-time";
import { PracticeButton } from "@/app/ui/practice-button";
import { ProgressBar } from "@/app/ui/progress-bar";
import { ModeBadge } from "@/app/ui/review-status";
import { RichContent } from "@/app/ui/rich-content";
import { StatusBadge } from "@/app/ui/student-class-list";
import { MASTERY_RULE, SCORE_SENTENCE, skillCredit } from "@/lib/mastery-rule";
import type { ObjectiveProgress, PracticeOverview as Overview } from "@/lib/practice";
import { lockedNote } from "@/lib/practice-page";

function Meter({ value, of, need, label }: { value: number; of: number; need: number; label: string }) {
  const met = value >= need;
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-sm font-medium ${met ? "text-accent-700" : "text-slate-800"}`}>
        {value} <span className="font-normal text-slate-500">/ {of} (need {need})</span>
      </p>
    </div>
  );
}

function ObjectiveRow({ o }: { o: ObjectiveProgress }) {
  const status = o.fluent ? (
    <span className="flex gap-1.5">
      <StatusBadge tone="accent">Proficient</StatusBadge>
      <StatusBadge tone="accent">Fluent</StatusBadge>
    </span>
  ) : o.mastered ? (
    <StatusBadge tone="accent">Proficient</StatusBadge>
  ) : o.distinctAnswered === 0 ? (
    <StatusBadge tone="slate">Not started</StatusBadge>
  ) : (
    <StatusBadge tone="amber">Developing</StatusBadge>
  );
  return (
    <li className="px-5 py-4" data-testid="objective-progress">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium text-slate-900">{o.code ? `${o.code} · ${o.title}` : o.title}</p>
        <span className="flex shrink-0 items-center gap-2">
          {o.distinctAnswered > 0 && (
            <span className="text-sm font-semibold text-slate-900 tabular-nums" data-testid="skill-score">
              {Math.round(skillCredit(o.mastered, o.windowCorrect))}%
            </span>
          )}
          {status}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <Meter
          value={Math.min(o.distinctAnswered, MASTERY_RULE.distinct)}
          of={MASTERY_RULE.distinct}
          need={MASTERY_RULE.distinct}
          label="Different questions"
        />
        <Meter value={o.windowCorrect} of={MASTERY_RULE.window} need={MASTERY_RULE.windowRequired} label="Last 10 correct" />
        <Meter value={o.recent5Correct} of={MASTERY_RULE.recent} need={MASTERY_RULE.recentRequired} label="Last 5 correct" />
      </div>
      {o.mastered && !o.fluent && (
        <p className="mt-2 text-xs text-slate-500">
          Fluent: {Math.min(o.qualifyingRepeats, 3)} of 3 repeat answers as fast as or faster than before.
        </p>
      )}
    </li>
  );
}

const attemptStatus: Record<string, string> = {
  in_progress: "In progress",
  completed: "Finished",
  abandoned: "Ended",
};

/** The student's view of an assignment: progress per skill and practice. */
export function PracticeOverview({ overview: a, ended = false, back }: { overview: Overview; /** Its class has ended: nothing more to do. */ ended?: boolean; back?: React.ReactNode }) {
  const mastered = a.objectives.filter((o) => o.mastered).length;
  return (
    <>
      <PageTop>
        {back}
        <p className="text-sm text-slate-600">{a.classSection ? `${a.className} · ${a.classSection}` : a.className}</p>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="page-title">{a.reviewTitle}</h1>
          <ModeBadge mode={a.mode} />
        </div>
        <p className="mt-1 text-slate-600">
          {a.dueAt ? (
            <>
              Due <LocalTime value={a.dueAt} />
            </>
          ) : (
            "No due date"
          )}
        </p>
      </PageTop>
      {a.excused && <ExcusedNote what="practice" still="You can still practice." className="mt-4 max-w-3xl" />}
      {!a.excused && a.gradeLocked && a.gradeLocksAt && (
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-800" data-testid="grade-locked">
          {lockedNote(a.grade ? (a.grade.adjustedPct ?? a.grade.finalPct) : (a.policyGradePct ?? a.bestPctBeforeDue), a.gradeLocksAt, a.afterLock)}
        </p>
      )}
      {a.instructionsHtml && (
        <div className="mt-4 max-w-3xl panel px-5 py-4" data-testid="practice-instructions">
          <RichContent html={a.instructionsHtml} files={a.instructionsFiles} />
        </div>
      )}
      <LinkedResourceLine
        kind="practice"
        resources={a.resources}
        className="mt-4 max-w-3xl panel px-5 py-3 text-sm text-slate-700"
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="space-y-6">
          <Card title="Your proficiency" description={MASTERY_RULE.sentence}>
            <div className="border-b border-slate-100 px-5 py-4">
              <div className="flex items-baseline justify-between">
                <p className="text-sm text-slate-600">
                  Proficient in {mastered} of {a.objectives.length} {a.objectives.length === 1 ? "skill" : "skills"}
                </p>
                <p className="text-lg font-semibold text-slate-900 tabular-nums" data-testid="overall-mastery">
                  {Math.round(a.currentPct)}%
                </p>
              </div>
              {a.carriedFrom && (
                <p className="mt-1 text-sm text-slate-600" data-testid="carried-from">
                  Your progress came with you from {a.carriedFrom}.
                </p>
              )}
              <p className="mt-1 text-sm text-slate-600" data-testid="score-rule">
                {SCORE_SENTENCE}
              </p>
              <div className="mt-2">
                <ProgressBar value={a.currentPct} label={`Practice score ${Math.round(a.currentPct)}%`} />
              </div>
              {!a.excused && a.mode === "graded" && a.bestPctBeforeDue !== null && !a.finalized && (
                <p className="mt-2 text-sm text-slate-500">
                  Your best score so far is {Math.round(a.bestPctBeforeDue)}%. Your grade is your best score by the due time.
                </p>
              )}
              {!a.excused && a.grade && (
                <div className="mt-3 rounded-lg bg-slate-50 px-4 py-3" data-testid="final-grade">
                  <p className="text-sm font-medium text-slate-900">
                    Final grade: {Math.round(a.grade.adjustedPct ?? a.grade.finalPct)}%
                    {a.grade.adjustedPct !== null && (
                      <span className="font-normal text-slate-500">
                        {" "}
                        (adjusted by your teacher from {Math.round(a.grade.finalPct)}%)
                      </span>
                    )}
                  </p>
                  {a.grade.note && <p className="mt-1 text-sm text-slate-600">&ldquo;{a.grade.note}&rdquo;</p>}
                  <p className="mt-1 text-xs text-slate-500">You can keep practicing; it won&rsquo;t change this grade.</p>
                </div>
              )}
            </div>
            <ul className="divide-y divide-slate-100">
              {a.objectives.map((o) => (
                <ObjectiveRow key={o.id} o={o} />
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="panel-title">Practice</h2>
            <p className="mt-1 mb-4 text-sm text-slate-600" hidden={ended}>
              Cards keep coming until you end the session, mixing your skills. Questions come back so you can
              show you&rsquo;ve got them, and get faster.
            </p>
            {ended ? (
              <p className="mt-1 text-sm" data-testid="practice-ended">
                This class has ended, so practice is closed. Your sessions and skills are still here.
              </p>
            ) : a.gradeLocked && a.afterLock === "closed" ? (
              <p className="text-sm font-medium text-slate-700" data-testid="practice-closed">
                This practice has closed.
              </p>
            ) : (
              <>
                <FullScreenNote required={a.fullScreen} className="font-medium" />
                <StartIfAble required={a.fullScreen}>
                  <PracticeButton assignmentId={a.id} resume={a.inProgressAttemptId !== null} />
                </StartIfAble>
              </>
            )}
          </Card>
          {a.attempts.length > 0 && (
            <Card title="Past sessions">
              <ul className="divide-y divide-slate-100">
                {a.attempts.map((t) => (
                  <li key={t.id}>
                    <Link href={`/attempts/${t.id}`} className="flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-slate-50">
                      <span className="text-slate-700">
                        <LocalTime value={t.startedAt} />
                      </span>
                      <span className="text-slate-500">
                        {t.answered} answered · {attemptStatus[t.status]}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
