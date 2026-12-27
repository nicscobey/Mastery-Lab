"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, smallSecondaryButtonClass } from "@/app/ui/form-styles";
import { Tick, RubricToPick } from "@/app/ui/rubric/view";
import { sendSelfScore } from "@/lib/hand-in-student-actions";
import { rowsLeft, rowsSum, takesScore, type RowPoints } from "@/lib/rubric";
import type { SelfScoring } from "@/lib/student-hand-ins";

/** A student scoring their own work once it's handed in, when their teacher asks for it. Changeable until the score is out. */
export function SelfScore({ scoring }: { scoring: SelfScoring }) {
  const { rubric, versionId } = scoring;
  const [points, setPoints] = useState<RowPoints>(scoring.points);
  const [sent, setSent] = useState(scoring.sent);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const all = rubric.rows.filter((r) => takesScore(rubric, r)).length;
  const done = all - rowsLeft(rubric, points);
  if (all === 0) return null;
  const send = () =>
    start(async () => {
      setError(null);
      const r = await sendSelfScore(versionId, points);
      if (r.error) return setError(r.error);
      setSent(true);
      router.refresh();
    });
  // Once the score is out it's only to look back at.
  if (!scoring.open)
    return (
      <details className="panel overflow-hidden" data-testid="self-score">
        <summary className="cursor-pointer px-4 py-2.5 text-sm font-semibold text-brand-700">How you scored yourself</summary>
        <p className="border-y border-itemline px-4 py-3 text-sm text-slate-700">What you sent your teacher. It didn’t change your grade.</p>
        <RubricToPick rubric={rubric} points={points} disabled onPick={() => {}} />
      </details>
    );
  return (
    <section className="panel overflow-hidden" data-testid="self-score">
      <header className="bar px-4 py-2">
        <h2 className="text-lg font-bold">How do you think you did?</h2>
      </header>
      <p className="border-b border-itemline px-4 py-3 text-sm text-slate-700">
        Pick the level that fits your work. Your teacher sees this when grading. It doesn’t change your grade.
      </p>
      <RubricToPick rubric={rubric} points={points} disabled={sent || pending} onPick={(i, v) => setPoints(points.map((p, j) => (j === i ? v : p)))} />
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-itemline px-4 py-3">
        <p className="text-sm font-semibold" role="status">
          You’ve scored {done} of {all} {all === 1 ? "row" : "rows"}.
        </p>
        {sent ? (
          <span className="flex items-center gap-3 text-sm font-semibold text-accent-700">
            <span className="flex items-center gap-1">
              <Tick />
              Sent
            </span>
            <button type="button" className={smallSecondaryButtonClass} onClick={() => setSent(false)}>
              Change it
            </button>
          </span>
        ) : (
          <button type="button" className={`${primaryButtonClass} max-sm:w-full`} disabled={rowsSum(points) === null || pending} onClick={send}>
            {pending ? "Sending…" : "Send to your teacher"}
          </button>
        )}
        {error && (
          <p role="alert" className="w-full text-sm text-red-700">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
