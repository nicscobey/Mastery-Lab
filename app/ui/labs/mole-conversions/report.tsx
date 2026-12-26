"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { results, stumbles, type Bench } from "@/lib/labs/mole-conversions/model";
import { CHALLENGE_SKILL, PARTS, type LabStep } from "@/lib/labs/mole-conversions/steps";

/** At the end: how the challenge went, box by box, and which parts are worth another look. */
export function MoleReport({ steps, bench, first, onAgain, onClose, onLeave }: { steps: readonly LabStep[]; bench: Bench; /** The first try's score, once the challenge has been redone. */ first?: number; onAgain: () => void; onClose: () => void; onLeave: () => void }) {
  const all = results(steps, bench);
  const right = all.filter((r) => r.right).length;
  const again = PARTS.filter((p) => stumbles(steps, bench).some((s) => s.part === p.id));
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="mole-report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl max-sm:p-4" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="mole-report-title" className="text-xl font-semibold text-slate-900">
            Your lab report
          </h2>
          <button type="button" autoFocus onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>
        <p className="mt-2 text-4xl font-bold text-brand-700" data-testid="report-total">
          {right}
          <span className="text-xl font-semibold text-slate-500"> of {all.length} right on the challenge</span>
        </p>
        {first !== undefined && <p className="text-sm font-medium text-slate-700" data-testid="report-first">On your first try: {first} of {all.length}</p>}
        {right < all.length && <p className="mt-1 text-sm text-slate-700">Each one you missed has its working below. Read those, then try the challenge again with new numbers.</p>}
        <ul className="mt-4 space-y-3">
          {steps
            .filter((s) => s.final)
            .map((s) => (
              <li key={s.id} className="rounded-xl bg-slate-50 px-4 py-3">
                <p className="font-semibold text-slate-900">{s.task.replace(/^Challenge (\d) of 7: .*/, `$1. ${CHALLENGE_SKILL[s.id]}`)}</p>
                {s.ask && <p className="text-sm text-slate-700">{s.ask}</p>}
                <ul className="mt-1 space-y-1.5 text-sm">
                  {all
                    .filter((r) => r.step === s.id)
                    .map((r) => (
                      <li key={r.label}>
                        <span className={r.right ? "text-[#007a37]" : "text-red-700"} aria-hidden>
                          {r.right ? "✓" : "✗"}
                        </span>{" "}
                        <span className="text-slate-700">{r.label.endsWith("?") ? r.label : `${r.label}:`} </span>
                        <span className="font-semibold text-slate-900">{r.given}</span>
                        {!r.right && (
                          <>
                            <span className="text-slate-700"> (right answer: </span>
                            <span className="font-semibold text-slate-900">{r.correct}</span>
                            <span className="text-slate-700">)</span>
                            {r.help && <span className="mt-0.5 block pl-5 text-slate-700">{r.help}</span>}
                          </>
                        )}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
        </ul>
        <p className="mt-4 text-sm text-slate-700">
          {again.length ? (
            <>
              <span className="font-semibold text-slate-900">Worth another look:</span> {again.map((p) => p.name).join(", ")}. Those took more practice along the way, which didn&apos;t cost anything.
            </>
          ) : (
            "You got every practice step on the first try."
          )}
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onAgain} className={right < all.length ? primaryButtonClass : secondaryButtonClass} data-testid="report-again">
            Try the challenge again
          </button>
          <button type="button" onClick={onLeave} className={right < all.length ? secondaryButtonClass : primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}
