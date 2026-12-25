"use client";

import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { metalById, type MetalId } from "@/lib/labs/density/constants";
import type { Row } from "@/lib/labs/density/model";
import { ownResults, type Score } from "@/lib/labs/density/scoring";

// The density lab's report, laid out as titration's (titration/lab-report.tsx):
// at the end of the lab, a card over the bench; and on the attempt's report
// page (student and teacher). The points come from the scoring module.

type ReportProps = { score: Score | null; metal: MetalId; rows: Row[] };

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** At the end of the lab: a dialog over the bench. The student can go back and look at the lab, or leave. */
export function DensityReportDialog({ onClose, onLeave, ...report }: ReportProps & { onClose: () => void; onLeave: () => void }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="density-report-title" className="max-h-full w-full max-w-2xl overflow-auto rounded-2xl bg-white p-6 shadow-2xl" data-testid="lab-report">
        <div className="flex items-start justify-between gap-4">
          <h2 id="density-report-title" className="text-xl font-semibold text-slate-900">
            {report.score ? "Your lab report" : "Your free play results"}
          </h2>
          <button type="button" autoFocus onClick={onClose} className={secondaryButtonClass} data-testid="report-close">
            Back to the lab
          </button>
        </div>
        <DensityReport {...report} />
        <div className="mt-4 flex justify-end">
          <button type="button" onClick={onLeave} className={primaryButtonClass} data-testid="report-leave">
            Leave lab
          </button>
        </div>
      </div>
    </div>
  );
}

/** The report itself: the score by area with what lost points (guided), then every reading and result; the true metal either way. */
export function DensityReport({ score, metal, rows }: ReportProps) {
  const truth = metalById(metal)!;
  const own = ownResults(rows);
  const off = own.average === null ? null : (Math.abs(own.average - truth.density) / truth.density) * 100;
  const cell = (v: number | null, places: number) => (v === null ? "—" : v.toFixed(places));
  return (
    <div className="mt-3">
      {score && (
        <p className="text-4xl font-bold text-brand-700" data-testid="report-total">
          {points(score.total)}
          <span className="text-xl font-semibold text-slate-500"> / {score.outOf}</span>
        </p>
      )}
      <p className="mt-1 text-sm text-slate-600">
        The metal was <span className="font-semibold text-slate-900">{truth.name}</span> ({truth.density} g/cm³).{!score && " Free play isn't scored."}
      </p>
      {score && (
        <ul className="mt-4 space-y-3">
          {score.areas.map((a) => (
            <li key={a.id} className="rounded-xl bg-slate-50 px-4 py-3" data-testid={`report-${a.id}`}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-semibold text-slate-900">{a.name}</span>
                <span className="font-semibold text-slate-900">
                  {points(a.points)} / {a.outOf}
                </span>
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
      )}
      <h3 className="mt-5 text-sm font-semibold text-slate-900">Readings and results</h3>
      {rows.every((r) => r.massG === null && r.initialML === null && r.finalML === null) ? (
        <p className="mt-1 text-sm text-slate-700">No readings were recorded.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="mt-1 w-full text-left text-sm whitespace-nowrap" data-testid="report-readings">
            <thead className="text-xs text-slate-500">
              <tr>
                {["Sample", "Mass (g)", "Initial (mL)", "Final (mL)", "Volume (mL)", "Density (g/cm³)"].map((h) => (
                  <th key={h} className="py-1 pr-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-slate-800">
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-slate-100" data-testid={`report-sample-${i + 1}`}>
                  <td className="py-1.5 pr-3">{i + 1}</td>
                  <td className="py-1.5 pr-3">{cell(r.massG, 2)}</td>
                  <td className="py-1.5 pr-3">{cell(r.initialML, 1)}</td>
                  <td className="py-1.5 pr-3">{cell(r.finalML, 1)}</td>
                  <td className="py-1.5 pr-3">{cell(own.volumes[i], 1)}</td>
                  <td className="py-1.5 pr-3 font-semibold">{own.densities[i] === null ? "—" : own.densities[i]!.toPrecision(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-2 text-sm text-slate-700" data-testid="report-average">
        {own.average === null || off === null
          ? "Measure all three samples to get an average density."
          : `Average density: ${own.average.toPrecision(3)} g/cm³, ${off.toFixed(1)}% from the true value.`}
      </p>
      {score && <p className="mt-3 text-xs text-slate-500">The first time Salty corrects a kind of mistake doesn&apos;t cost points; doing it again does.</p>}
    </div>
  );
}
