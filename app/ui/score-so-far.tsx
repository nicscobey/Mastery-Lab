import { pts } from "@/lib/after-score";
import { soFarLines, soFarNext, soFarPoints, soFarTitle, type SoFar } from "@/lib/score-so-far";

// The score so far, the same everywhere a student or an observer meets it:
// after they submit, on the result, and in an opened row on Grades.

const HATCH = { background: "repeating-linear-gradient(135deg, #ffffff 0 5px, #9aa4af 5px 7px)" };

export function ScoreSoFar({ s, your = "your", heading: H = "h2" }: { s: SoFar; your?: string; heading?: "h2" | "h4" }) {
  const lines = soFarLines(s);
  const total = s.possible + s.waitingPoints;
  const share = (n: number) => ({ width: `${(n / total) * 100}%` });
  return (
    <div data-testid="score-so-far">
      <H className="text-sm font-semibold text-slate-700">{soFarTitle(s, your)}</H>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900" data-testid="so-far-points">
        {soFarPoints(s)}
      </p>
      <div
        role="img"
        aria-label={`${pts(s.earned)} of ${pts(s.possible)} points so far, and ${pts(s.waitingPoints)} points still being graded`}
        className="mt-3 flex h-3.5 max-w-[520px] overflow-hidden rounded-full border border-box bg-white"
      >
        <span className="bg-[#00682f]" style={share(s.earned)} />
        <span style={share(s.possible - s.earned)} />
        <span className="border-l border-box" style={{ ...share(s.waitingPoints), ...HATCH }} />
      </div>
      <ul className="mt-3 space-y-1.5 text-sm text-slate-900">
        <li className="flex items-start gap-2">
          <span className="mt-1 size-3 shrink-0 rounded-sm bg-[#00682f]" aria-hidden="true" />
          <span>
            <strong>{lines.scored[0]}</strong> {lines.scored[1]}
          </span>
        </li>
        <li className="flex items-start gap-2">
          <span className="mt-1 size-3 shrink-0 rounded-sm border border-box" style={HATCH} aria-hidden="true" />
          <span>
            <strong>{lines.waiting[0]}</strong> {lines.waiting[1]}
          </span>
        </li>
      </ul>
      <p className="mt-3 text-sm text-slate-700">{soFarNext(s, your)}</p>
    </div>
  );
}
