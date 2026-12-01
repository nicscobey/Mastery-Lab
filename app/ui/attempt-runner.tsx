"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { ProgressBar } from "@/app/ui/progress-bar";
import {
  finishAttempt,
  startPractice,
  submitAnswer,
  type AnswerFeedback,
} from "@/lib/practice-actions";
import type { AttemptItem, AttemptView } from "@/lib/practice";
import { MASTERY_RULE } from "@/lib/mastery-rule";

const LETTERS = "ABCDEF";

type Answered = {
  selectedChoiceId: string;
  isCorrect: boolean;
  correctChoiceId: string;
  explanation: string | null;
  objective?: AnswerFeedback["objective"];
};

function initialAnswers(items: AttemptItem[]): Record<string, Answered> {
  const out: Record<string, Answered> = {};
  for (const i of items) {
    if (i.answered && i.selectedChoiceId && i.correctChoiceId) {
      out[i.itemId] = {
        selectedChoiceId: i.selectedChoiceId,
        isCorrect: Boolean(i.isCorrect),
        correctChoiceId: i.correctChoiceId,
        explanation: i.explanation ?? null,
      };
    }
  }
  return out;
}

/** One practice attempt: answer each question, get feedback, see a summary. */
export function AttemptRunner({ attempt }: { attempt: AttemptView }) {
  const items = attempt.items;
  const [answers, setAnswers] = useState(() => initialAnswers(items));
  const firstOpen = items.findIndex((i) => !answers[i.itemId]);
  const [index, setIndex] = useState(firstOpen === -1 ? items.length : firstOpen);
  const [selected, setSelected] = useState<string | null>(null);
  const [overallPct, setOverallPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(attempt.status !== "in_progress");
  const [pending, startTransition] = useTransition();
  const nextRef = useRef<HTMLButtonElement>(null);
  const titleFor = new Map(attempt.objectives.map((o) => [o.id, o.title]));

  const item = index < items.length ? items[index] : null;
  const answer = item ? answers[item.itemId] : undefined;
  const answeredCount = Object.keys(answers).length;
  const correctCount = Object.values(answers).filter((a) => a.isCorrect).length;

  // Move keyboard focus to "Next" once feedback appears.
  useEffect(() => {
    if (answer) nextRef.current?.focus();
  }, [answer]);

  function check() {
    if (!item || !selected) return;
    setError(null);
    startTransition(async () => {
      const result = await submitAnswer(item.itemId, selected);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const f = result.value;
      setAnswers((all) => ({
        ...all,
        [item.itemId]: {
          selectedChoiceId: selected,
          isCorrect: f.isCorrect,
          correctChoiceId: f.correctChoiceId,
          explanation: f.explanation,
          objective: f.objective,
        },
      }));
      setOverallPct(f.currentPct);
    });
  }

  function next() {
    setSelected(null);
    setError(null);
    setIndex((i) => i + 1);
  }

  function finish() {
    setError(null);
    startTransition(async () => {
      const result = await finishAttempt(attempt.attemptId, attempt.assignmentId);
      if (result.error) setError(result.error);
      else setFinished(true);
    });
  }

  function practiceAgain() {
    setError(null);
    startTransition(async () => {
      const result = await startPractice(attempt.assignmentId);
      if (result?.error) setError(result.error);
    });
  }

  const back = (
    <Link href={`/assignments/${attempt.assignmentId}`} className="text-sm font-medium text-slate-600 hover:text-slate-900">
      &larr; {attempt.reviewTitle}
    </Link>
  );
  const errorBox = error && (
    <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  // The assignment closed while this attempt was open (archived, removed, …).
  if (attempt.readOnly && attempt.status === "in_progress" && !finished) {
    return (
      <div className="space-y-6">
        {back}
        <Card className="p-6">
          <p className="text-slate-700">This assignment isn&rsquo;t open for practice right now.</p>
        </Card>
        <AnswerReview items={items} answers={answers} titleFor={titleFor} />
      </div>
    );
  }

  // Finished (now or earlier), or every question answered but not yet finished.
  if (finished || !item) {
    // Once an attempt has ended, get_attempt returns only the answered items,
    // and reports the rest as unanswered_count.
    const unanswered = attempt.readOnly ? attempt.unansweredCount : items.length - answeredCount;
    return (
      <div className="space-y-6">
        {back}
        <Card className="p-6">
          <h1 className="text-xl font-semibold text-slate-900">
            {finished ? "Practice complete" : "All questions answered"}
          </h1>
          <p className="mt-2 text-slate-700" data-testid="attempt-score">
            You got <strong>{correctCount}</strong> of <strong>{answeredCount}</strong>{" "}
            {answeredCount === 1 ? "answer" : "answers"} right
            {unanswered > 0 ? `. ${unanswered} unanswered ${unanswered === 1 ? "question comes" : "questions come"} back first next time.` : "."}
          </p>
          {overallPct !== null && (
            <div className="mt-4 max-w-sm">
              <p className="text-sm text-slate-600">
                Overall mastery: <strong className="text-slate-900">{Math.round(overallPct)}%</strong>
              </p>
              <div className="mt-1.5">
                <ProgressBar value={overallPct} label={`Overall mastery ${Math.round(overallPct)}%`} />
              </div>
            </div>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            {finished ? (
              <button type="button" onClick={practiceAgain} disabled={pending} className={primaryButtonClass}>
                {pending ? "Starting…" : "Practice again"}
              </button>
            ) : (
              <button type="button" onClick={finish} disabled={pending} className={primaryButtonClass}>
                {pending ? "Saving…" : "Finish"}
              </button>
            )}
            <Link href={`/assignments/${attempt.assignmentId}`} className={secondaryButtonClass}>
              See my progress
            </Link>
          </div>
          {errorBox && <div className="mt-4">{errorBox}</div>}
        </Card>
        <AnswerReview items={items} answers={answers} titleFor={titleFor} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {back}
        <button
          type="button"
          onClick={finish}
          disabled={pending}
          className="rounded-md px-2 py-1 text-sm font-medium text-slate-600 hover:bg-slate-100"
        >
          End practice
        </button>
      </div>

      <div>
        <p className="text-sm font-medium text-slate-600" data-testid="question-counter">
          Question {index + 1} of {items.length}
        </p>
        <div className="mt-2 flex gap-1.5" aria-hidden="true">
          {items.map((it, i) => {
            const a = answers[it.itemId];
            return (
              <span
                key={it.itemId}
                className={`h-1.5 flex-1 rounded-full ${
                  a ? (a.isCorrect ? "bg-emerald-500" : "bg-red-400") : i === index ? "bg-indigo-400" : "bg-slate-200"
                }`}
              />
            );
          })}
        </div>
      </div>

      <Card className="p-6">
        <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{titleFor.get(item.objectiveId)}</p>
        <p className="mt-2 text-lg whitespace-pre-wrap text-slate-900" data-testid="prompt">
          {item.prompt}
        </p>

        <fieldset className="mt-5" disabled={Boolean(answer) || pending}>
          <legend className="sr-only">Choose an answer</legend>
          <div className="space-y-2">
            {item.choices.map((c, i) => {
              const isSelected = (answer?.selectedChoiceId ?? selected) === c.id;
              const isCorrect = answer?.correctChoiceId === c.id;
              const tone = answer
                ? isCorrect
                  ? "border-emerald-500 bg-emerald-50"
                  : isSelected
                    ? "border-red-400 bg-red-50"
                    : "border-slate-200 opacity-70"
                : isSelected
                  ? "border-indigo-500 bg-indigo-50"
                  : "border-slate-200 hover:border-slate-300 hover:bg-slate-50";
              return (
                <label
                  key={c.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 px-4 py-3 transition-colors ${tone}`}
                >
                  <input
                    type="radio"
                    name={`choice-${item.itemId}`}
                    value={c.id}
                    checked={isSelected}
                    onChange={() => setSelected(c.id)}
                    className="sr-only"
                  />
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      isSelected || isCorrect ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {LETTERS[i]}
                  </span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap text-slate-900">{c.body}</span>
                  {answer && isCorrect && <span className="text-sm font-medium text-emerald-700">Correct answer</span>}
                  {answer && isSelected && !isCorrect && <span className="text-sm font-medium text-red-700">Your answer</span>}
                </label>
              );
            })}
          </div>
        </fieldset>

        {!answer ? (
          <div className="mt-5 space-y-3">
            {errorBox}
            <button type="button" onClick={check} disabled={!selected || pending} className={primaryButtonClass}>
              {pending ? "Checking…" : "Check answer"}
            </button>
          </div>
        ) : (
          <Feedback
            answer={answer}
            choices={item.choices}
            objectiveTitle={titleFor.get(item.objectiveId) ?? "this objective"}
            overallPct={overallPct}
          >
            {index + 1 < items.length ? (
              <button ref={nextRef} type="button" onClick={next} className={primaryButtonClass}>
                Next question
              </button>
            ) : (
              <button ref={nextRef} type="button" onClick={finish} disabled={pending} className={primaryButtonClass}>
                {pending ? "Saving…" : "See results"}
              </button>
            )}
            {errorBox}
          </Feedback>
        )}
      </Card>
    </div>
  );
}

function Feedback({
  answer,
  choices,
  objectiveTitle,
  overallPct,
  children,
}: {
  answer: Answered;
  choices: { id: string }[];
  objectiveTitle: string;
  overallPct: number | null;
  children: React.ReactNode;
}) {
  const letter = LETTERS[choices.findIndex((c) => c.id === answer.correctChoiceId)];
  const o = answer.objective;
  return (
    <div className="mt-5 space-y-4" role="status">
      <p className={`text-base font-semibold ${answer.isCorrect ? "text-emerald-700" : "text-red-700"}`}>
        {answer.isCorrect ? "Correct!" : `Not quite. The answer is ${letter}.`}
      </p>
      {answer.explanation && (
        <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm whitespace-pre-wrap text-slate-700">{answer.explanation}</p>
      )}
      {o && (
        <p className="text-sm text-slate-600" data-testid="objective-feedback">
          {o.mastered ? (
            <strong className="text-emerald-700">You&rsquo;ve mastered {objectiveTitle}!</strong>
          ) : (
            <>
              <span className="font-medium text-slate-800">{objectiveTitle}:</span> {o.distinctAnswered} of{" "}
              {MASTERY_RULE.distinct} different questions answered · {o.windowCorrect} of your last 10 correct (need{" "}
              {MASTERY_RULE.windowRequired})
            </>
          )}
          {overallPct !== null && <> · Overall mastery {Math.round(overallPct)}%</>}
        </p>
      )}
      {children}
    </div>
  );
}

function AnswerReview({
  items,
  answers,
  titleFor,
}: {
  items: AttemptItem[];
  answers: Record<string, Answered>;
  titleFor: Map<string, string>;
}) {
  const answered = items.filter((i) => answers[i.itemId]);
  if (answered.length === 0) return null;
  return (
    <Card title="Your answers">
      <ol className="divide-y divide-slate-100">
        {answered.map((it) => {
          const a = answers[it.itemId];
          return (
            <li key={it.itemId} className="px-5 py-4">
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 text-sm font-semibold ${a.isCorrect ? "text-emerald-700" : "text-red-700"}`}>
                  {a.isCorrect ? "✓" : "✗"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-slate-500">{titleFor.get(it.objectiveId)}</p>
                  <p className="whitespace-pre-wrap text-slate-900">{it.prompt}</p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {it.choices.map((c, i) => (
                      <li
                        key={c.id}
                        className={
                          c.id === a.correctChoiceId
                            ? "font-medium text-emerald-800"
                            : c.id === a.selectedChoiceId
                              ? "text-red-700 line-through"
                              : "text-slate-600"
                        }
                      >
                        {LETTERS[i]}. {c.body}
                      </li>
                    ))}
                  </ul>
                  {a.explanation && <p className="mt-2 text-sm whitespace-pre-wrap text-slate-600">{a.explanation}</p>}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
