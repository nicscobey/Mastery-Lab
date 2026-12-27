"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { Card } from "@/app/ui/card";
import { acceptTestAnswer } from "@/lib/test-actions";
import { acceptedLine } from "@/lib/accepted-line";
import type { WrongAnswer } from "@/lib/test-results";

const keyOf = (a: WrongAnswer) => `${a.position} ${a.answer} ${a.unit ?? ""}`;

/** The answers marked wrong on one question, most common first, each with "Accept this" (and Undo). */
export function AcceptAnswers({
  courseId,
  questionId,
  manyBlanks,
  answers,
  periods,
}: {
  courseId: string;
  questionId: string;
  manyBlanks: boolean;
  answers: WrongAnswer[];
  periods: number;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [, start] = useTransition();

  const accept = (a: WrongAnswer, on: boolean) => {
    if (busy) return;
    setBusy(keyOf(a));
    setError(null);
    start(async () => {
      const r = await acceptTestAnswer(courseId, questionId, a, on).catch(() => ({ error: "That didn't save. Check your connection and try again." }) as const);
      setBusy(null);
      if (r.error !== undefined) {
        setError(r.error);
        return;
      }
      setSaid(acceptedLine(r, on));
    });
  };

  return (
    <Card
      title="Answers marked wrong"
      description={periods > 1 ? `All ${periods} periods together. Accepting an answer changes the scores in every period.` : "Accepting an answer changes every score it affects."}
    >
      {answers.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-600">No typed answers were marked wrong.</p>
      ) : (
        <ul className="divide-y divide-slate-100" data-testid="wrong-answers">
          {answers.map((a) => {
            const text = a.unit ? `${a.answer} ${a.unit}` : a.answer;
            return (
              <li key={keyOf(a)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3" data-testid="wrong-answer">
                <div className="min-w-0">
                  <p className="font-medium break-words text-slate-900">{text}</p>
                  <p className="text-sm text-slate-600">
                    {manyBlanks && `Blank ${a.position} · `}
                    {a.students} {a.students === 1 ? "student" : "students"}
                  </p>
                </div>
                {a.accepted ? (
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-accent-700">✓ Accepted</span>
                    <button type="button" className="btn btn-small btn-plain" aria-label={`Undo accepting ${text}`} disabled={busy !== null} aria-busy={busy === keyOf(a)} onClick={() => accept(a, false)}>
                      Undo
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-small btn-plain" aria-label={`Accept this: ${text}`} disabled={busy !== null} aria-busy={busy === keyOf(a)} onClick={() => accept(a, true)}>
                    {busy === keyOf(a) ? "Updating scores…" : "Accept this"}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && (
        <p role="alert" className="mx-5 my-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <p role="status" className={said ? "border-t border-slate-100 bg-accent-50 px-5 py-3 font-medium text-accent-900" : "sr-only"} data-testid="accept-said">
        {said}
      </p>
      <p className="border-t border-slate-100 px-5 py-3 text-sm text-slate-600">
        Scores you changed by hand stay as you set them. Practice counts an accepted answer from now on.
      </p>
    </Card>
  );
}
