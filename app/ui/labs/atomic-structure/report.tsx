"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { results, secondTries, stumbles, type Bench } from "@/lib/labs/atomic-structure/model";
import { PARTS, type LabStep } from "@/lib/labs/atomic-structure/steps";
import { MassData } from "./average";
import { BigNotation } from "./notation";

/** At the end: how the mystery questions went, box by box, and which parts are worth another look. */
export function AtomReport({ steps, bench, onClose, onLeave }: { steps: readonly LabStep[]; bench: Bench; onClose: () => void; onLeave: () => void }) {
  const all = results(steps, bench);
  const right = all.filter((r) => r.right).length;
  const { fixed: second, look } = secondTries(steps, bench);
  // A part is named once: worth another look if anything in it is.
  const fixed = second.filter((s) => !look.some((l) => l.part === s.part));
  const named = (list: LabStep[]) => PARTS.filter((p) => list.some((s) => s.part === p.id)).map((p) => p.name.replace("?", "")).join(", ");
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="atom-report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl max-sm:p-4" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="atom-report-title" className="text-xl font-semibold text-slate-900">
            Your lab report
          </h2>
          <button type="button" autoFocus onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>
        <p className="mt-2 text-4xl font-bold text-brand-700" data-testid="report-total">
          {right}
          <span className="text-xl font-semibold text-slate-500"> of {all.length} right on the mystery questions</span>
        </p>
        <ul className="mt-4 space-y-3">
          {steps
            .filter((s) => s.final)
            .map((s) => (
              <li key={s.id} className="rounded-xl bg-slate-50 px-4 py-3">
                <p className="font-semibold text-slate-900">{s.task.replace(/^Mystery (\d) of 7: (.)/, (_, n: string, c: string) => `${n}. ${c.toUpperCase()}`)}</p>
                {s.card?.show === "target" && <BigNotation atom={s.card.atom} />}
                {s.card?.show === "average" && <MassData of={s.card.of} />}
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
          {look.length > 0 && (
            <>
              <span className="font-semibold text-slate-900">Worth another look:</span> {named(look)}. The second problem took some help too.{" "}
            </>
          )}
          {fixed.length > 0 && (
            <>
              <span className="font-semibold text-slate-900">Worked out:</span> {named(fixed)}. You needed help once, then got the next one on your own.{" "}
            </>
          )}
          {stumbles(steps, bench).length === 0 ? "You got every practice step on the first try, without help." : "Practice never takes points away."}
        </p>
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}
