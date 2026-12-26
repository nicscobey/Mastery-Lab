"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { sig } from "@/lib/labs/stoichiometry/chem";
import { ownPercent, type LabStep } from "@/lib/labs/stoichiometry/lesson";
import { counted, results, stumbles, type Run } from "@/lib/labs/stoichiometry/run";
import { ProblemView } from "./cards";
import { DataTable } from "./notebook";

const SLIPS: Record<string, string> = {
  hot_by_hand: "Use the tongs for a hot dish.",
  weighed_hot: "Let the dish cool before weighing it.",
  heated_on_high: "Heat on Medium, so no salt jumps out.",
  reading_rejected: "Check the balance's number once more before recording it.",
  no_goggles: "Goggles go on before anything else.",
};

/** At the end: how the three problems went, the student's yield, and what's worth another look. */
export function StoichReport({ steps, run, onClose, onLeave }: { steps: readonly LabStep[]; run: Run; onClose: () => void; onLeave: () => void }) {
  const all = results(steps, run);
  const right = all.filter((r) => r.right).length;
  const first = steps.filter((s) => s.final && !s.again).flatMap((s) => Object.values(run.answers[s.id] ?? {})).filter((a) => a.right).length;
  const again = stumbles(steps, run);
  const slips = Object.keys(run.slips).filter((k) => SLIPS[k]);
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl max-sm:p-4" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="report-title" className="text-xl font-semibold text-slate-900">
            Your lab report
          </h2>
          <button type="button" autoFocus onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>
        <p className="mt-2 text-4xl font-bold text-brand-700" data-testid="report-total">
          {right}
          <span className="text-xl font-semibold text-slate-500"> of {all.length} right on your own</span>
        </p>
        {first !== right && <p className="mt-1 text-sm text-slate-700">{first} of {all.length} on the first try, then you did another like it.</p>}
        <h3 className="mt-4 font-semibold text-slate-900">Your salt: {sig(ownPercent(run.bench))}% yield</h3>
        <div className="mt-2 max-w-md">
          <DataTable run={run} />
        </div>
        <ul className="mt-4 space-y-3">
          {counted(steps, run)
            .map((s) => (
              <li key={s.id} className="rounded-xl bg-slate-50 px-4 py-3">
                <p className="font-semibold text-slate-900">
                  {(s.again ? steps.find((x) => x.id === s.again)! : s).task}
                  {s.again && <span className="font-medium text-slate-600"> (your second try, which counts)</span>}
                </p>
                <div className="max-w-md">{s.problem && <ProblemView problem={s.problem} solved />}</div>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {all
                    .filter((r) => r.step === s.id)
                    .map((r) => (
                      <li key={r.label}>
                        <span className={r.right ? "text-[#007a37]" : "text-red-700"} aria-hidden>
                          {r.right ? "✓" : "✗"}
                        </span>{" "}
                        <span className="text-slate-700">{r.label.endsWith("?") ? r.label : `${r.label}:`} </span>
                        <span className="font-semibold text-slate-900">
                          {r.given === "" ? "left blank" : `${r.given} ${r.unit}`}
                        </span>
                        {!r.right && (
                          <>
                            <span className="text-slate-700"> (right answer: </span>
                            <span className="font-semibold text-slate-900">
                              {r.correct} {r.unit}
                            </span>
                            <span className="text-slate-700">)</span>
                          </>
                        )}
                        {r.help && <span className="mt-0.5 block pl-5 text-slate-700">{r.help}</span>}
                      </li>
                    ))}
                </ul>
              </li>
            ))}
        </ul>
        <p className="mt-4 text-sm text-slate-700">
          {again.length ? (
            <>
              <span className="font-semibold text-slate-900">Worth another look:</span> {again.map((s) => s.task[0].toLowerCase() + s.task.slice(1)).join("; ")}. You needed more than one try or some help there, which didn&apos;t cost anything.
            </>
          ) : (
            "You got every practice step on the first try."
          )}
        </p>
        {slips.length > 0 && (
          <p className="mt-2 text-sm text-slate-700">
            <span className="font-semibold text-slate-900">At the bench:</span> {slips.map((k) => SLIPS[k]).join(" ")}
          </p>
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
