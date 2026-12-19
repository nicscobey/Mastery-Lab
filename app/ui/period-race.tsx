import { shortPeriod } from "@/lib/class-units";
import type { RaceInfo } from "@/lib/quest";

// The period race (Game mode, GS2): one bar per period, its share of the
// unit's skills at Proficient. No names, no stars, no ranking of students;
// periods stay in their own order, not sorted by score.

export function PeriodRace({ race, who }: { race: RaceInfo; who: "student" | "teacher" }) {
  return (
    <section className="rounded-xl border border-sky-200 bg-white px-4 py-3" data-testid="period-race" aria-labelledby="period-race-title">
      <h3 id="period-race-title" className="text-sm font-bold text-slate-900">
        Period race{race.unitTitle ? `: ${race.unitTitle}` : ""}
      </h3>
      <p className="text-xs text-slate-600">
        {who === "student"
          ? "How much of this unit each period has reached Proficient in, on average. Every skill you reach helps your period."
          : "Each period's average share of the current unit's skills at Proficient. Students see this on practice."}
      </p>
      <ul className="mt-2 space-y-1.5">
        {race.periods.map((p) => (
          <li key={p.label} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-2 text-sm" data-testid="race-period">
            <span className={`truncate ${p.mine ? "font-bold text-sky-900" : "text-slate-700"}`}>
              {shortPeriod(p.label)}
              {p.mine && <span className="sr-only"> (your period)</span>}
            </span>
            <span className="h-3 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
              <span className={`block h-full rounded-full ${p.mine ? "bg-sky-600" : "bg-sky-300"}`} style={{ width: `${p.pct}%` }} />
            </span>
            <span className="text-right tabular-nums text-slate-800">{p.pct}%</span>
          </li>
        ))}
      </ul>
      {who === "student" && race.periods.some((p) => p.mine) && (
        <p className="mt-2 text-xs font-semibold text-sky-900">Your period is in bold.</p>
      )}
    </section>
  );
}
