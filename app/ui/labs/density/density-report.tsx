import { metalById, type MetalId } from "@/lib/labs/density/constants";
import type { Score } from "@/lib/labs/density/scoring";

// The density lab's report: at the end of the lab, and on the attempt's
// report page (student and teacher). No hooks: it renders on the server too.

/** The report: the score by area with every point lost (guided), or the densities (free play); the true metal either way. */
export function DensityReport({ score, metal, densities, back = null, inline = false }: { score: Score | null; metal: MetalId; densities: (number | null)[]; back?: string | null; inline?: boolean }) {
  const truth = metalById(metal)!;
  return (
    <div className={inline ? "" : "absolute inset-0 z-50 overflow-y-auto bg-white p-6"} data-testid="lab-report">
      <h2 className="text-xl font-semibold text-slate-900">{score ? `${inline ? "Score" : "Your score"}: ${score.total} / 100` : inline ? "Results" : "Your results"}</h2>
      <p className="mt-2 text-slate-700">
        The metal was <strong>{truth.name}</strong> ({truth.density} g/cm³).
      </p>
      <h3 className="mt-4 font-semibold text-slate-900">{inline ? "Densities" : "Your densities"}</h3>
      <ul className="mt-1 list-disc pl-5 text-slate-700">
        {densities.map((d, i) => (
          <li key={i}>
            Sample {i + 1}: {d === null ? "not measured" : `${d.toPrecision(3)} g/cm³`}
          </li>
        ))}
      </ul>
      {score?.areas.map((a) => (
        <section key={a.id} className="mt-4">
          <h3 className="font-semibold text-slate-900">
            {a.name}: {a.points} / {a.outOf}
          </h3>
          {a.lost.length ? (
            <ul className="mt-1 list-disc pl-5 text-sm text-slate-700">
              {a.lost.map((l) => (
                <li key={l.why}>
                  −{l.points}: {l.why}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">Full marks.</p>
          )}
        </section>
      ))}
      {back && (
        <a href={back} className="mt-6 inline-block text-sm font-medium text-brand-700 underline-offset-2 hover:underline" data-testid="back-to-lab-page">
          Back to the lab page
        </a>
      )}
    </div>
  );
}
