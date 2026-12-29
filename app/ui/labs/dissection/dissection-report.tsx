"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { answerInWords, askedInWords, drawPractical, gaveInWords, isRight } from "@/lib/labs/dissection/practical";
import type { Region } from "@/lib/labs/dissection/region";
import { practiceOf, type DissectionRecord, type Score } from "@/lib/labs/dissection/scoring";

// The dissection's report, laid out as titration's: at the end of the lab, a
// card over the table; and on the attempt's report page (student and teacher).
// The points come from the scoring module.

type ReportProps = { score: Score; record: DissectionRecord; region: Region };
const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** At the end of the lab: a dialog over the table. The student can go back and look at the lab, or leave. */
export function DissectionReportDialog({ onClose, onLeave, title, children }: { onClose: () => void; onLeave: () => void; title: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="dissection-report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="dissection-report-title" className="text-xl font-semibold text-slate-900">{title}</h2>
          <button type="button" autoFocus onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>
        {children}
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}

/** The score by area with what lost points, then every question of the practical. */
export function DissectionReport({ score, record, region }: ReportProps) {
  const practice = practiceOf(record.events);
  return (
    <div className="mt-3">
      <p className="text-4xl font-bold text-brand-700" data-testid="report-total">
        {points(score.total)}
        <span className="text-xl font-semibold text-slate-500"> / {score.outOf}</span>
      </p>
      <ul className="mt-4 space-y-3">
        {score.areas.map((a) => (
          <li key={a.id} className="rounded-xl bg-slate-50 px-4 py-3" data-testid={`report-${a.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold text-slate-900">{a.name}</span>
              <span className="font-semibold text-slate-900">{points(a.points)} / {a.outOf}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <div className="h-full rounded-full bg-brand-600" style={{ width: `${(a.points / a.outOf) * 100}%` }} />
            </div>
            {a.lost.length ? (
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {a.lost.map((l) => (
                  <li key={l.why} className="flex justify-between gap-3">
                    <span>{l.why}</span>
                    <span className="shrink-0 font-semibold text-red-700">−{points(l.points)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-[#007a37]">Full marks.</p>
            )}
          </li>
        ))}
      </ul>
      <h3 className="mt-5 text-sm font-semibold text-slate-900">The lab practical, question by question</h3>
      <ol className="mt-1 divide-y divide-slate-100 text-sm text-slate-800" data-testid="report-practical">
        {drawPractical(region, record.attemptId).map((s, i) => {
          const gave = gaveInWords(region, s, record.answers[s.id]), right = isRight(region, s, record.answers[s.id]);
          return (
            <li key={s.id} className="py-2">
              <p className="font-medium text-slate-900">{i + 1}. {askedInWords(region, s)}</p>
              <p className={right ? "text-[#007a37]" : "text-red-700"}>{right ? "✓ Right: " : gave === null ? "Not answered" : "✗ Not right: "}{gave}</p>
              {!right && <p>Answer: {answerInWords(region, s)}</p>}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-sm text-slate-700" data-testid="report-practice">
        {practice ? `Practice before it: ${practice.rounds} ${practice.rounds === 1 ? "round" : "rounds"}, best ${practice.right} of ${practice.asked}. Practice isn’t scored.` : "No practice round was finished before it. Practice isn’t scored."}
      </p>
    </div>
  );
}
