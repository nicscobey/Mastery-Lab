import Link from "next/link";
import { ActionButton } from "@/app/ui/action-button";
import { QuestionText } from "@/app/ui/question-text";
import { StatusBadge } from "@/app/ui/student-class-list";
import { correctLabel, shortPeriod } from "@/lib/class-units";
import { questionEditPath } from "@/lib/paths";
import type { BankQuestion } from "@/lib/question-bank";
import { questionAction } from "@/lib/question-bank-actions";
import { releaseHeldQuestion } from "@/lib/test-actions";
import { heldNote } from "@/lib/test-rules";
import { numberKeySummary, showNumber } from "@/lib/number-answer";
import { blankKeyLine } from "@/lib/blanks-answer";
import { plainText } from "@/lib/question-pictures";
import { gradedSummary, isGraded, type GradedSpec } from "@/lib/graded-answers";
import { isPlaced, type PlacedSpec } from "@/lib/placed-answers";
import { PlacedKey } from "@/app/ui/placed-key";
import { KIND_LABEL } from "@/lib/question-types";
import { CHOICE_LETTERS } from "@/lib/choice-letters";

/** This class's answers to one question: all periods together, and each period. */
export type QuestionStats = {
  all: {
    answers: number;
    correct: number;
    topWrongChoiceId: string | null;
    topWrongPicks: number;
    topWrongValue?: string | null;
    topWrongValuePicks?: number;
  } | null;
  byPeriod: { label: string; answers: number; correct: number }[];
};

const LETTERS = CHOICE_LETTERS;

/**
 * One question on a skill page: a row (number, prompt, status, correct this
 * year) that opens to show the choices, the most-picked wrong answer, the
 * per-period numbers and the question's actions.
 */
export function QuestionRow({
  question: q,
  number,
  courseId,
  objectiveId,
  archivedSkill,
  stats,
  held = null,
}: {
  question: BankQuestion;
  number: number;
  courseId: string;
  objectiveId: string;
  archivedSkill: boolean;
  stats: QuestionStats;
  /** Held out of practice for a test (phase 8, check C). */
  held?: { testTitle: string; assigned: boolean } | null;
}) {
  const act = (op: Parameters<typeof questionAction>[0]) => questionAction.bind(null, op, q.id, objectiveId, courseId);
  const editable = !q.issued && !archivedSkill;
  const all = stats.all;
  const correct = correctLabel(all?.answers ?? 0, all?.correct ?? 0);
  const wrongShare =
    all && all.topWrongChoiceId && all.answers > 0 && correct.text !== "—"
      ? Math.round((100 * all.topWrongPicks) / all.answers)
      : null;

  return (
    <li id={`q-${q.id}`} className="scroll-mt-6 border-t border-slate-100 first:border-t-0">
      <details className="group">
        <summary className="grid cursor-pointer list-none grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-sm hover:bg-slate-50 sm:grid-cols-[2rem_minmax(0,1fr)_7rem_9rem]">
          <span className="text-slate-500">{number}</span>
          <span className="truncate text-slate-900">
            <span aria-hidden className="mr-1.5 inline-block w-3 text-slate-400 group-open:rotate-90">
              ▸
            </span>
            {plainText(q.prompt)}
            {q.answerType === "number" && (
              <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-800" data-testid="number-tag">
                Number
              </span>
            )}
            {q.answerType === "choices" && (
              <span className="ml-2 rounded bg-violet-50 px-1.5 py-0.5 text-xs font-medium text-violet-800" data-testid="all-that-apply-tag">
                All that apply
              </span>
            )}
            {q.answerType === "blanks" && (
              <span className="ml-2 rounded bg-teal-50 px-1.5 py-0.5 text-xs font-medium text-teal-800" data-testid="blanks-tag">
                Fill in the blanks
              </span>
            )}
            {(isGraded(q.answerType) || isPlaced(q.answerType)) && (
              <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-800" data-testid="graded-tag">
                {KIND_LABEL[q.answerType]}
              </span>
            )}
            {held && (
              <span className="mt-0.5 block text-xs font-medium text-amber-800" data-testid="held-note">
                {heldNote(held.testTitle, held.assigned)}
              </span>
            )}
          </span>
          <span className="hidden sm:block">
            {q.status === "active" && <StatusBadge tone="accent">Active</StatusBadge>}
            {q.status === "draft" && <StatusBadge tone="amber">Draft</StatusBadge>}
            {q.status === "archived" && <StatusBadge tone="slate">Archived</StatusBadge>}
          </span>
          <span className="text-right sm:text-left">
            <span className="font-medium text-slate-900">{correct.text}</span>
            {correct.note && <span className="block text-xs text-slate-500">{correct.note}</span>}
          </span>
        </summary>

        <div className="space-y-3 bg-slate-50/60 px-5 pt-1 pb-4 sm:pl-16">
          <div className="flex flex-wrap items-center gap-2">
            {q.issued && <StatusBadge tone="slate">Seen by students</StatusBadge>}
            {q.revisedFromId && <StatusBadge tone="slate">Revised copy</StatusBadge>}
            {!q.shuffleChoices && (q.answerType === "choice" || q.answerType === "choices") && <StatusBadge tone="slate">Fixed order</StatusBadge>}
          </div>
          <QuestionText text={q.prompt} html={q.promptHtml} pictures={q.pictures} />
          {q.answerType === "number" && q.number && (
            <p className="rounded-md bg-accent-50 px-3 py-1.5 text-sm text-accent-900" data-testid="number-key">
              {numberKeySummary(q.number)}
            </p>
          )}
          {q.answerType === "blanks" && q.blanks.length > 0 && (
            <ol className="space-y-1 rounded-md bg-accent-50 px-3 py-1.5 text-sm text-accent-900" data-testid="blanks-key">
              {q.blanks.map((b) => (
                <li key={b.position}>{blankKeyLine(b)}</li>
              ))}
            </ol>
          )}
          {isGraded(q.answerType) && (
            <div className="space-y-1 text-sm text-slate-700" data-testid="graded-settings">
              <p>{gradedSummary(q.answerType, q.spec)}. You grade this one, so it&rsquo;s only asked in quizzes and tests.</p>
              {(q.spec as GradedSpec | null)?.looking && (
                <p className="whitespace-pre-wrap">
                  <span className="font-medium">What you&rsquo;re looking for:</span> {(q.spec as GradedSpec).looking}
                </p>
              )}
            </div>
          )}
          {isPlaced(q.answerType) && q.spec && <PlacedKey type={q.answerType} spec={q.spec as PlacedSpec} pictures={q.pictures} />}
          {q.accepted.length > 0 && (
            <p className="text-sm text-slate-700" data-testid="also-accepted">
              Accepted after a test: {q.accepted.map((a) => (q.blanks.length > 1 ? `${a.text} (blank ${a.blank})` : a.text)).join(", ")}
            </p>
          )}
          {!q.partPoints && (q.answerType === "blanks" || q.answerType === "choices" || (isPlaced(q.answerType) && q.answerType !== "click")) && (
            <p className="text-sm text-slate-600" data-testid="no-partial-points">
              No partial points on tests
            </p>
          )}
          {q.answerType === "number" && all?.topWrongValue && all.answers > 0 && (
            <p className="text-sm text-slate-700" data-testid="number-top-wrong">
              Most common wrong answer: {showNumber(all.topWrongValue)} ({all.topWrongValuePicks} of {all.answers})
            </p>
          )}
          <ul className="space-y-1.5">
            {q.choices.map((c) => {
              const isCorrect = q.answerType === "choices" ? q.correctChoiceIds.includes(c.id) : c.id === q.correctChoiceId;
              const topWrong = wrongShare !== null && c.id === all?.topWrongChoiceId;
              return (
                <li
                  key={c.id}
                  className={`flex gap-2 rounded-md px-3 py-1.5 text-sm ${
                    isCorrect ? "bg-accent-50 text-accent-900" : topWrong ? "bg-amber-50 text-slate-800" : "text-slate-700"
                  }`}
                >
                  <span className="w-4 shrink-0 font-medium text-slate-500">{LETTERS[c.position - 1]}</span>
                  <span className="min-w-0 flex-1">
                    <QuestionText as="span" text={c.body} html={c.body_html} pictures={q.pictures} className="whitespace-pre-wrap" label="Picture in the choice" />
                    {q.feedback?.said[c.position - 1] && (
                      <span className="mt-0.5 block whitespace-pre-wrap text-slate-600" data-testid="choice-feedback">
                        {q.feedback.on ? "If they choose this" : "Feedback, off"}: {q.feedback.said[c.position - 1]}
                      </span>
                    )}
                  </span>
                  {isCorrect && <span className="shrink-0 font-medium text-accent-700">Correct</span>}
                  {topWrong && <span className="shrink-0 font-medium text-amber-800">{wrongShare}% chose this</span>}
                </li>
              );
            })}
          </ul>
          {q.explanation && (
            <div className="border-l-2 border-slate-200 pl-3 text-sm">
              <QuestionText text={q.explanation} html={q.explanationHtml} pictures={q.pictures} className="whitespace-pre-wrap text-slate-600" label="Picture in the explanation" />
            </div>
          )}

          {stats.byPeriod.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-brand-700 hover:text-brand-800">Show by period</summary>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-slate-600">
                {stats.byPeriod.map((p) => {
                  const label = correctLabel(p.answers, p.correct);
                  return (
                    <li key={p.label}>
                      <span className="font-medium text-slate-900">{shortPeriod(p.label)}</span> {label.text}
                      {label.note && <span className="text-xs text-slate-500"> ({label.note})</span>}
                    </li>
                  );
                })}
              </ul>
            </details>
          )}

          {!archivedSkill && (
            <div className="flex flex-wrap items-center gap-1 border-t border-slate-200 pt-3">
              {editable && (
                <Link
                  href={questionEditPath(courseId, objectiveId, q.id)}
                  className="rounded-md px-2 py-1 text-sm font-medium text-slate-700 hover:bg-slate-100"
                >
                  Edit
                </Link>
              )}
              {q.status === "draft" && (
                <ActionButton action={act("activate")} label="Activate" pendingLabel="Activating…" tone="primary" />
              )}
              {held && (
                <ActionButton
                  action={releaseHeldQuestion.bind(null, courseId, q.id)}
                  label="Release to practice"
                  pendingLabel="Releasing…"
                  tone="primary"
                  confirmMessage={`Students may see this question in practice before they take ${held.testTitle}. Release it?`}
                />
              )}
              {q.status === "archived" && (
                <ActionButton action={act("reactivate")} label="Reactivate" pendingLabel="Reactivating…" tone="primary" />
              )}
              <ActionButton
                action={act("duplicate")}
                label={q.issued ? "Duplicate to revise" : "Duplicate"}
                pendingLabel="Duplicating…"
              />
              {q.status !== "archived" && <ActionButton action={act("archive")} label="Archive" pendingLabel="Archiving…" />}
              {!q.issued && !q.hasRevisions && (
                <ActionButton
                  action={act("delete")}
                  label="Delete"
                  pendingLabel="Deleting…"
                  confirmMessage="Delete this question permanently?"
                  tone="danger"
                />
              )}
            </div>
          )}
        </div>
      </details>
    </li>
  );
}
