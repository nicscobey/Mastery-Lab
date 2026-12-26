"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { partsToRepeat, results, type Bench } from "@/lib/labs/molecules/model";
import { PARTS, type LabStep, type PartId } from "@/lib/labs/molecules/steps";
import { Figure } from "./cards";

/** At the end: how the mystery questions went, box by box, and which parts are worth another look. */
export function MoleculeReport({ steps, bench, onClose, onLeave, onAgain }: { steps: readonly LabStep[]; bench: Bench; onClose: () => void; onLeave: () => void; /** Practice one part again. */ onAgain: (part: PartId) => void }) {
  const all = results(steps, bench);
  const right = all.filter((r) => r.right).length;
  const again = partsToRepeat(steps, bench).map((id) => PARTS.find((p) => p.id === id)!);
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="molecule-report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl max-sm:p-4" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="molecule-report-title" className="text-xl font-semibold text-slate-900">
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
                <p className="text-sm text-slate-700">{s.ask}</p>
                {s.card?.show === "lewis" && (
                  <div className="w-52">
                    <Figure card={s.card} />
                  </div>
                )}
                <ul className="mt-1 space-y-1.5 text-sm">
                  {all
                    .filter((r) => r.step === s.id)
                    .map((r) => (
                      <li key={r.label}>
                        <span className={r.right ? "text-[#007a37]" : "text-red-700"} aria-hidden>
                          {r.right ? "✓" : "✗"}
                        </span>{" "}
                        <span className="text-slate-700">{/[?]$|(is|are)$/.test(r.label) ? r.label : `${r.label}:`} </span>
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
        {again.length > 0 ? (
          <div className="mt-4" data-testid="report-again">
            <p className="text-sm text-slate-700">
              <span className="font-semibold text-slate-900">Worth another look.</span> These parts had a miss in them. Practicing one again won&apos;t change your score.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {again.map((p) => (
                <button key={p.id} type="button" onClick={() => onAgain(p.id)} className={secondaryButtonClass} data-testid={`again-${p.id}`}>
                  Practice {p.id === "lewis" ? "shapes from Lewis structures" : p.name.toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-700">You got every step on the first try.</p>
        )}
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}
