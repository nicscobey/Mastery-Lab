import { LetterScale } from "@/app/ui/letter-scale";
import { dropLines } from "@/lib/drop-lowest";
import { gradingLines, latePolicyLines, type Syllabus } from "@/lib/syllabus";

// The syllabus's filled-in blocks (R4): read from the class's settings each
// time it's shown, so they always match how grading works. Server or browser.

export function SyllabusBlocks({ s }: { s: Syllabus }) {
  const weightsShown = s.weighted && s.categories.length > 0;
  return (
    <>
      {s.showGrading && (
        <section className="syllabus-block" aria-labelledby="syllabus-grading" data-testid="syllabus-grading">
          <h2 id="syllabus-grading" className="text-lg font-semibold text-slate-900">
            How grades work
          </h2>
          {gradingLines(s).map((line) => (
            <p key={line} className="mt-2 text-slate-700">
              {line}
            </p>
          ))}
          {weightsShown && (
            <table className="mt-3 w-full max-w-md text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th scope="col" className="py-1.5 font-medium">
                    Part
                  </th>
                  <th scope="col" className="py-1.5 text-right font-medium">
                    Weight
                  </th>
                </tr>
              </thead>
              <tbody>
                {s.categories.map((c) => (
                  <tr key={c.name} className="border-b border-slate-100">
                    <td className="py-1.5 text-slate-900">{c.name}</td>
                    <td className="py-1.5 text-right text-slate-900 tabular-nums">{Number.isInteger(c.weight) ? c.weight : c.weight.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {dropLines(s.categories).map((line) => (
            <p key={line} className="mt-2 text-slate-700">
              {line}
            </p>
          ))}
          {s.letters && (
            <>
              <h3 className="mt-4 mb-2 font-semibold text-slate-900">Letter grades</h3>
              <LetterScale letters={s.letters} />
            </>
          )}
        </section>
      )}
      {s.showLate && (
        <section className="syllabus-block" aria-labelledby="syllabus-late" data-testid="syllabus-late">
          <h2 id="syllabus-late" className="text-lg font-semibold text-slate-900">
            Late and missing work
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
            {latePolicyLines(s.late).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {s.showUnits && s.units.length > 0 && (
        <section className="syllabus-block" aria-labelledby="syllabus-units" data-testid="syllabus-units">
          <h2 id="syllabus-units" className="text-lg font-semibold text-slate-900">
            Units
          </h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-700">
            {s.units.map((u, i) => (
              <li key={`${i}:${u}`}>{u}</li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
