"use client";

import { useEffect, useId, useRef, useState } from "react";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { choicesForTry, rewatchLabel, triesLeftText, type StudentQuestion } from "@/lib/video-questions";
import { formatTime } from "@/lib/videos";

// The question beside the video (below it on a phone) when the player stops
// at one (docs/unit-videos-design.md, Student 4–5): the question, "Check
// answer", and "Rewatch from 3:10 first". Wrong: "Not quite" with the
// teacher's feedback, then "Rewatch 3:10–4:05" or "Try again now" (choices
// in a new order). After the last try: the right answer, if the teacher
// shows it, then "Keep watching".

export type AnswerState = "idle" | "sending" | "retrying";

export function StudentQuestionPanel({
  question,
  number,
  of,
  state,
  error,
  onAnswer,
  onRewatch,
  onContinue,
}: {
  question: StudentQuestion;
  /** 1-based, for "Question 2 of 4". */
  number: number;
  of: number;
  state: AnswerState;
  error: string | null;
  onAnswer: (answer: { choiceId: string } | { text: string }) => void;
  onRewatch: () => void;
  onContinue: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  // The result of a wrong try shows only right after it, in this opening: the
  // question reopened after "Rewatch" (or a reload) goes straight to the next
  // try. "Try again now" moves this on too.
  const [againAfter, setAgainAfter] = useState<number>(question.tries.length);
  const last = question.tries.at(-1) ?? null;
  const wrongLast = question.kind === "choice" && last !== null && last.correct === false;
  const showResult = question.done || (wrongLast && againAfter !== question.tries.length);
  const tryNumber = question.tries.length + 1;
  const choices = choicesForTry(question.choices, question.id, tryNumber);
  const busy = state !== "idle";

  // Focus the question when it opens, so keyboard users land on it.
  useEffect(() => {
    heading.current?.focus();
  }, [question.id]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (question.kind === "choice") {
      if (picked) onAnswer({ choiceId: picked });
    } else if (text.trim()) {
      onAnswer({ text: text.trim() });
    }
  };

  return (
    <section
      aria-labelledby={`${id}-h`}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
      data-testid="video-question"
      data-question-id={question.id}
    >
      <div>
        <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
          Question {number} of {of} · {formatTime(question.at)}
          {question.kind === "reflection" ? " · not graded" : question.graded ? "" : " · not graded"}
        </p>
        <h2 id={`${id}-h`} ref={heading} tabIndex={-1} className="mt-1 font-semibold whitespace-pre-wrap text-slate-900 outline-none">
          {question.prompt}
        </h2>
      </div>

      {showResult ? (
        <Result question={question} />
      ) : (
        <form onSubmit={submit} className="space-y-3">
          {question.kind === "choice" ? (
            <fieldset>
              <legend className="sr-only">Choices</legend>
              <div className="space-y-2">
                {choices.map((c) => (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${
                      picked === c.id ? "border-brand-500 bg-brand-50" : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${id}-choice`}
                      value={c.id}
                      checked={picked === c.id}
                      onChange={() => setPicked(c.id)}
                      className="mt-0.5 size-4"
                      data-testid="video-choice"
                    />
                    <span className="whitespace-pre-wrap text-slate-900">{c.body}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : (
            <label className="block text-sm text-slate-700">
              Your answer
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                maxLength={5000}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-slate-900"
                data-testid="video-reflection"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-testid="video-answer-error">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              className={primaryButtonClass}
              disabled={busy || (question.kind === "choice" ? !picked : !text.trim())}
              data-testid="video-check"
            >
              {state === "sending" ? "Checking…" : state === "retrying" ? "Not saved, retrying…" : question.kind === "choice" ? "Check answer" : "Save answer"}
            </button>
            <button type="button" className={secondaryButtonClass} onClick={onRewatch} disabled={busy} data-testid="video-rewatch-first">
              Rewatch from {formatTime(question.rewatchFrom)} first
            </button>
          </div>
          {question.kind === "choice" && triesLeftText(question) && <p className="text-xs text-slate-500">{triesLeftText(question)}</p>}
        </form>
      )}

      {showResult && (
        <div className="flex flex-wrap gap-2">
          {question.done ? (
            <button type="button" className={primaryButtonClass} onClick={onContinue} data-testid="video-continue">
              Keep watching
            </button>
          ) : (
            <>
              <button type="button" className={primaryButtonClass} onClick={onRewatch} data-testid="video-rewatch">
                {rewatchLabel(question.rewatchFrom, question.at)}
              </button>
              <button
                type="button"
                className={secondaryButtonClass}
                onClick={() => {
                  setPicked(null);
                  setAgainAfter(question.tries.length);
                }}
                data-testid="video-try-again"
              >
                Try again now
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** After a try: right, "Not quite" (with feedback), or the right answer once out of tries. */
function Result({ question }: { question: StudentQuestion }) {
  if (question.kind === "reflection") {
    return (
      <div className="space-y-2 text-sm" role="status">
        <p className="font-medium text-emerald-800">✓ Saved. Your teacher will read it.</p>
        <p className="rounded-lg bg-slate-50 px-3 py-2 whitespace-pre-wrap text-slate-800">{question.tries[0]?.text}</p>
      </div>
    );
  }
  const last = question.tries.at(-1);
  const right = question.tries.some((t) => t.correct);
  const chosen = question.choices.find((c) => c.id === last?.choiceId);
  const answer = question.choices.find((c) => c.id === question.rightChoiceId);
  return (
    <div className="space-y-2 text-sm" role="status" data-testid="video-result">
      {right ? (
        <p className="font-semibold text-emerald-800">✓ Right!</p>
      ) : (
        <>
          <p className="font-semibold text-amber-800">Not quite.</p>
          {chosen && <p className="text-slate-700">You chose: {chosen.body}</p>}
          {question.feedback && <p className="rounded-lg bg-amber-50 px-3 py-2 whitespace-pre-wrap text-amber-900">{question.feedback}</p>}
          {question.done && (
            <p className="text-slate-700" data-testid="video-right-answer">
              {answer ? (
                <>
                  The right answer: <span className="font-medium text-slate-900">{answer.body}</span>
                </>
              ) : (
                "That was your last try."
              )}
            </p>
          )}
          {!question.done && triesLeftText(question) && <p className="text-xs text-slate-500">{triesLeftText(question)}</p>}
        </>
      )}
    </div>
  );
}
