"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { useInBrowser } from "@/app/ui/local-time";
import { dayOfIso, dayText, gradeGraph, isoOfDay, localDay, longDayText, lookOf, toGraphClass, utcDay, type GradeGraph, type GraphChoice, type Range } from "@/lib/grade-graph";
import type { GradeTrack } from "@/lib/grades-over-time";

/** A class's line. `place`: which of the student's classes it is, for the color and shape it keeps everywhere. */
export type ClassLine = { line: GradeTrack; place: number };

const link = "font-semibold text-brand-700 underline underline-offset-2";
const dateInput = "min-h-9 rounded-lg border border-box bg-white px-2 text-sm";

/**
 * Grades over time (docs/grades-page-design.md §4a): every class on one graph,
 * with classes and dates to choose. `single`: one class's own, on its Grades
 * tab. Everything on it is also in words below, a press away from the
 * keyboard; days are the viewer's own.
 */
export function GradesOverTime({ lines, now, single = false, start = "semester", more }: { lines: ClassLine[]; now: number; single?: boolean; start?: Range; more?: { href: string; label: string } }) {
  const inBrowser = useInBrowser();
  const [choice, setChoice] = useState<GraphChoice>({ hidden: [], range: start, from: null, to: null, day: null });
  const [listed, setListed] = useState(false);
  const pickId = useId();
  const set = (c: Partial<GraphChoice>) => setChoice((was) => ({ ...was, day: null, ...c }));
  // The server doesn't know the viewer's time zone: it holds the place, unseen.
  const dayOf = inBrowser ? localDay : utcDay;
  const today = dayOf(now);
  const classes = useMemo(() => lines.map((l) => toGraphClass(l.line, lookOf(l.place), dayOf, today)), [lines, dayOf, today]);
  const height = single ? 200 : 320;
  const g = gradeGraph(classes, choice, today, height);
  const graded = classes.filter((c) => c.stretches.length > 0);
  const term = classes.find((c) => c.semester)?.semester ?? null;
  const ranges: [Range, string][] = [
    ["2w", "Last 2 weeks"],
    ["4w", "Last 4 weeks"],
    ["semester", term?.name ?? "All dates"],
    ...(term?.second ? ([["year", "Whole year"]] as [Range, string][]) : []),
    ["pick", "Pick dates"],
  ];
  const few = g.empty === "few" ? g.rows[0] : null;

  return (
    <section className="panel overflow-hidden" aria-label={single ? "Grade over time" : "Grades over time"} data-testid="grades-over-time">
      <header className="bar px-4 py-2">
        <h2 className="text-lg font-bold">{single ? "Grade over time" : "Every class"}</h2>
      </header>
      <div className={`space-y-4 px-4 py-4 ${inBrowser ? "" : "invisible"}`}>
        {!single && (
          <div className="print:hidden">
            <p className="mb-1.5 text-sm font-semibold text-slate-900">
              Classes <span className="font-normal text-slate-600">(pick one to show or hide it)</span>
            </p>
            <div role="group" aria-label="Classes to show" className="flex flex-wrap gap-2">
              {classes.map((c) => {
                const has = c.stretches.length > 0;
                const on = has && !choice.hidden.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={!has}
                    aria-pressed={on}
                    className={`flex min-h-9 items-center gap-2 rounded-lg border px-3 py-1 text-left text-sm font-semibold ${on ? "border-navy bg-white text-slate-900" : "border-box bg-gray text-slate-700"}`}
                    onClick={() => set({ hidden: on ? [...choice.hidden, c.id] : choice.hidden.filter((id) => id !== c.id) })}
                  >
                    <Shape shape={c.shape} color={on ? c.color : "#fff"} edge={on ? c.color : "#5b6672"} />
                    <span className="min-w-0">
                      {c.name}
                      {!has && ": no grade yet"}
                    </span>
                    {on && (
                      <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-navy" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4.5 10.5l3.5 3.5 7.5-8" />
                      </svg>
                    )}
                  </button>
                );
              })}
              {graded.some((c) => choice.hidden.includes(c.id)) && (
                <button type="button" className={`min-h-9 px-1 text-sm ${link}`} onClick={() => set({ hidden: [] })}>
                  Show all classes
                </button>
              )}
            </div>
          </div>
        )}
        <div className="print:hidden">
          <p className="mb-1.5 text-sm font-semibold text-slate-900">Dates</p>
          <div role="group" aria-label="Dates to show" className="flex flex-wrap gap-2">
            {ranges.map(([range, text]) => (
              <button
                key={range}
                type="button"
                aria-pressed={choice.range === range}
                className={`btn btn-small ${choice.range === range ? "btn-main" : "btn-plain"}`}
                onClick={() => set(range === "pick" && choice.range !== "pick" ? { range, from: g.from, to: g.to } : { range })}
              >
                {text}
              </button>
            ))}
          </div>
          {choice.range === "pick" && (
            <>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <span className="flex items-center gap-2">
                  <label htmlFor={`${pickId}-from`}>From</label>
                  <input id={`${pickId}-from`} type="date" className={dateInput} max={isoOfDay(today)} value={isoOfDay(choice.from ?? g.from)} onChange={(e) => e.target.value && set({ from: dayOfIso(e.target.value) })} />
                </span>
                <span className="flex items-center gap-2">
                  <label htmlFor={`${pickId}-to`}>To</label>
                  <input id={`${pickId}-to`} type="date" className={dateInput} max={isoOfDay(today)} value={isoOfDay(choice.to ?? g.to)} onChange={(e) => e.target.value && set({ to: Math.min(today, dayOfIso(e.target.value)) })} />
                </span>
              </div>
              {!g.ok && (
                <p role="alert" className="mt-2 text-sm font-semibold text-red-800">
                  Pick a “From” date before the “To” date.
                </p>
              )}
            </>
          )}
        </div>
        <div>
          {g.empty === "hidden" && <p className="py-6 text-base text-slate-900">{graded.length === 0 ? "No grades yet. A class shows here once its first score is shared." : "Every class is hidden. Pick a class above to see its line."}</p>}
          {few && (
            <p className="mb-4 text-base text-slate-900" data-testid="graph-few">
              {g.one ? `${few.name} has ${few.say.startsWith("No") ? "no scores in these dates." : few.say.replace("The line", "Its line")}` : "None of these classes has 5 scores yet, where a line starts."} Until then, one score moves the grade a lot.
            </p>
          )}
          {!g.empty && (
            <>
              <p className="text-base text-slate-900" data-testid="graph-summary">
                {g.summary}
              </p>
              <Plot g={g} height={height} names={!single} pick={(day) => setChoice((c) => (c.day === day ? c : { ...c, day }))} />
            </>
          )}
          {g.empty !== "hidden" && (
            <div className="border-t border-itemline pt-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <button type="button" className="btn btn-small btn-plain px-2 print:hidden" aria-label="Earlier change" disabled={g.before === null} onClick={() => set({ day: g.before })}>
                  <Arrow d="M12.5 5l-5 5 5 5" />
                </button>
                <button type="button" className="btn btn-small btn-plain px-2 print:hidden" aria-label="Later change" disabled={g.day === null} onClick={() => set({ day: g.after })}>
                  <Arrow d="M7.5 5l5 5-5 5" />
                </button>
                <h3 className="text-base font-bold text-slate-900" aria-live="polite" data-testid="graph-day">
                  {g.heading}
                </h3>
                {g.day !== null && (
                  <button type="button" className={`min-h-8 text-sm print:hidden ${link}`} onClick={() => set({})}>
                    Back to the latest
                  </button>
                )}
              </div>
              <ul className="divide-y divide-slate-200 border-y border-itemline">
                {g.rows.map((r) => (
                  <li key={r.id} className={`flex items-center gap-3 px-1 py-2 ${r.changed ? "bg-weekgray" : ""}`} data-testid="graph-row">
                    <Shape shape={r.shape} color={r.color} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-slate-900">{r.name}</span>
                      <span className="block text-sm text-slate-600">{r.say}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <strong className="block tabular-nums text-slate-900">{r.grade}</strong>
                      {r.move && <span className={`block text-sm font-semibold tabular-nums ${r.by > 0.04 ? "text-accent-700" : r.by < -0.04 ? "text-red-800" : "text-slate-600"}`}>{r.move}</span>}
                      {!g.one && (
                        <button type="button" className={`min-h-8 text-sm sm:hidden print:hidden ${link}`} aria-label={`Show only ${r.name}`} onClick={() => set({ hidden: graded.filter((c) => c.id !== r.id).map((c) => c.id) })}>
                          Show only this
                        </button>
                      )}
                    </span>
                    {!g.one && (
                      <span className="hidden w-28 shrink-0 text-right sm:block print:hidden">
                        <button type="button" className={`min-h-8 text-sm ${link}`} aria-label={`Show only ${r.name}`} onClick={() => set({ hidden: graded.filter((c) => c.id !== r.id).map((c) => c.id) })}>
                          Show only this
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {(g.early || g.twins) && (
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-slate-600">
                  {g.early && (
                    <p className="flex items-center gap-2">
                      <svg width="28" height="8" className="shrink-0" aria-hidden="true">
                        <path d="M0 4H28" stroke="#4a535e" strokeWidth="1.5" strokeDasharray="2 4" />
                      </svg>
                      Fewer than 5 scores. Big jumps are normal here{g.off && ", even off the graph"}.
                    </p>
                  )}
                  {g.twins && (
                    <p className="flex items-center gap-2">
                      <svg width="36" height="8" className="shrink-0" aria-hidden="true">
                        <path d="M0 4H36" stroke="#1ea28f" strokeWidth="2.75" />
                        <path d="M0 4H36" stroke="#3d2ccd" strokeWidth="2.75" strokeDasharray="9 9" />
                      </svg>
                      Two colors in one line: both classes have the same grade.
                    </p>
                  )}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
                <button type="button" className="btn btn-small btn-plain" aria-expanded={listed} onClick={() => setListed(!listed)}>
                  {listed ? "Hide every change" : "See every change as a list"}
                </button>
                {more && (
                  <Link href={more.href} className={`inline-flex min-h-8 items-center text-sm ${link}`}>
                    {more.label}
                  </Link>
                )}
              </div>
              {listed && <Changes changes={g.changes} />}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Changes({ changes }: { changes: GradeGraph["changes"] }) {
  if (changes.length === 0) return <p className="mt-3 text-sm text-slate-600">No grade changed in these dates.</p>;
  return (
    <ul className="mt-3 divide-y divide-slate-200 border-y border-itemline text-sm" aria-label="Every change, newest first" data-testid="graph-changes">
      {changes.map((c) => (
        <li key={c.key} className="py-2">
          <p className="flex flex-wrap items-center gap-x-3">
            <span className="w-24 text-slate-600">{longDayText(c.d)}</span>
            <span className="flex items-center gap-1.5 font-semibold">
              <Shape shape={c.shape} color={c.color} size={12} />
              {c.name}
            </span>
            <strong className="tabular-nums">{c.grade}</strong>
            {c.move && <span className="tabular-nums">{c.move}</span>}
          </p>
          {c.why.map((w) => (
            <p key={w} className="text-slate-700">
              {w}
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** The picture. A mouse picks the nearest change as it moves, a finger where it taps; the buttons below do the same. */
function Plot({ g, height, names, pick }: { g: GradeGraph; height: number; names: boolean; pick: (day: number) => void }) {
  const at = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const day = g.nearest((e.clientX - box.left) / box.width);
    if (day !== null) pick(day);
  };
  return (
    <div
      className={`relative mt-4 mr-20 mb-9 ml-11 cursor-pointer ${names ? "sm:mr-52" : ""}`}
      style={{ height }}
      role="img"
      aria-label={`Line graph of ${g.labels.map((l) => l.name).join(", ") || "grades"} from ${dayText(g.from)} to ${dayText(g.to)}. The list below has every grade.`}
      data-testid="grade-plot"
      onClick={at}
      onMouseMove={at}
    >
      {g.grid.map((y) => (
        <span key={y.value}>
          <span className={`absolute inset-x-0 h-px ${y.base ? "bg-box" : "bg-[#dfe3e7]"}`} style={{ top: `${y.y}%` }} />
          <span className="absolute right-full mr-1.5 -translate-y-1/2 text-xs tabular-nums text-slate-600" style={{ top: `${y.y}%` }}>
            {y.value}%
          </span>
        </span>
      ))}
      {g.ticks.map((k, i) => (
        // On a phone, every other date: they'd run into each other.
        <span key={k.d} className={g.ticks.length > 4 && (g.ticks.length - 1 - i) % 2 === 1 ? "max-sm:hidden" : ""}>
          <span className="absolute top-full mt-1.5 -translate-x-1/2 text-xs whitespace-nowrap text-slate-600" style={{ left: `${k.x}%` }}>
            {k.text}
          </span>
          <span className="absolute top-full h-[5px] w-px bg-box" style={{ left: `${k.x}%` }} />
        </span>
      ))}
      {g.day !== null && <span className="absolute inset-y-0 w-px bg-[#4a535e]" style={{ left: `${g.dayX}%` }} />}
      <svg className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
        {g.lines.map((l) => (
          <g key={l.id} stroke={l.color} data-line={l.id}>
            <path d={l.early} strokeWidth="1.5" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
            <path d={l.line} strokeWidth="2.75" strokeLinecap="square" vectorEffect="non-scaling-stroke" />
            <path d={l.same} strokeWidth="2.75" strokeDasharray="9 9" vectorEffect="non-scaling-stroke" />
          </g>
        ))}
      </svg>
      {g.marks.map((m) => (
        <svg key={m.key} viewBox="0 0 14 14" className="absolute -translate-1/2 overflow-visible" style={{ left: `${m.x}%`, top: `${m.y}%`, width: m.size, height: m.size }} aria-hidden="true">
          <path d={m.shape} fill={m.color} stroke="#fff" strokeWidth="2.5" paintOrder="stroke" />
        </svg>
      ))}
      <svg className="absolute top-0 left-full h-full w-4 overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden="true">
        {g.labels.map((l) => (
          <path key={l.id} d={`M0 ${l.y.toFixed(2)}L100 ${l.at.toFixed(2)}`} stroke={l.color} strokeWidth="1.25" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
      {g.labels.map((l) => (
        <span key={l.id} className="absolute left-full ml-[18px] flex -translate-y-1/2 items-center gap-1.5 text-sm leading-[18px] whitespace-nowrap text-slate-900" style={{ top: `${l.at}%` }} data-testid="graph-label">
          <Shape shape={l.shape} color={l.color} size={12} />
          <strong className="tabular-nums">{l.grade}</strong>
          {names && <span className="max-w-32 truncate max-sm:hidden">{l.name}</span>}
        </span>
      ))}
    </div>
  );
}

function Shape({ shape, color, edge = color, size = 14 }: { shape: string; color: string; edge?: string; size?: number }) {
  return (
    <svg viewBox="0 0 14 14" width={size} height={size} className="shrink-0 overflow-visible" aria-hidden="true">
      <path d={shape} fill={color} stroke={edge} strokeWidth={edge === color ? 0 : 1.25} />
    </svg>
  );
}

function Arrow({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 20 20" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}
