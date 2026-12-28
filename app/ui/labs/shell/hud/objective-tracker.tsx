"use client";

// The objective tracker, top left (guided mode): where the student is ("Trial
// 2", with a dot for each of the rough trial and trials 1–3: done, current,
// to do) and the task in hand, the same words the guide gives (including a
// fix-it task while a mistake is put right). Small and see-through, so the
// lab shows behind it. A new task flashes briefly (not with reduced motion).
// Screen readers hear the task from Salty's bubble, so it isn't announced
// twice. A lab with many dots (more than 8, as they need two lines on a phone) numbers only the
// one that's current, and dots that don't fit beside the name go under it.

export type TrialDot = { label: string; state: "done" | "current" | "todo" };

const FLASH_CSS = `@keyframes lab-task-flash { from { background-color: rgb(253 230 138 / 0.95); } to { background-color: rgb(253 230 138 / 0); } }`;

export function ObjectiveTracker({ stage, dots, task, dotsAre = "Trials" }: { stage: string; dots: TrialDot[]; task: string | null; /** What the dots are, for screen readers. */ dotsAre?: string }) {
  return (
    <div
      className="pointer-events-none absolute top-3 left-3 z-30 w-[22rem] max-w-[calc(50vw-8rem)] rounded-xl max-sm:top-14 max-sm:right-3 max-sm:w-auto max-sm:max-w-none bg-white/70 px-3 py-2 shadow-md ring-1 ring-white/60 backdrop-blur-sm"
      data-testid="objective-tracker"
      data-lab-overlay
    >
      <style>{FLASH_CSS}</style>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-xs font-semibold tracking-wide text-brand-700 uppercase" data-testid="tracker-stage">
          {stage}
        </span>
        <ol className="ml-auto flex items-center gap-1.5" aria-label={dotsAre}>
          {dots.map((d) => (
            <li key={d.label} className="flex items-center gap-1 text-[10px] font-medium text-slate-600" title={`${d.label}: ${d.state === "todo" ? "to do" : d.state}`}>
              <span
                className={`h-2 w-2 rounded-full ${
                  d.state === "done" ? "bg-[#009041]" : d.state === "current" ? "bg-amber-400 ring-2 ring-amber-200" : "bg-slate-300"
                }`}
                aria-hidden
              />
              <span className="sr-only">{`${d.label}: ${d.state === "todo" ? "to do" : d.state}`}</span>
              {(dots.length <= 8 || d.state === "current") && <span aria-hidden>{d.label === "Rough" ? "R" : d.label}</span>}
            </li>
          ))}
        </ol>
      </div>
      {/* Keyed by the task, so a new one starts its flash afresh. */}
      <p
        key={task ?? ""}
        className={`mt-1 rounded px-1 -mx-1 text-sm leading-snug ${task ? "font-medium text-slate-900 [animation:lab-task-flash_1.4s_ease-out] motion-reduce:[animation:none]" : "text-slate-500"}`}
        data-testid="tracker-task"
      >
        {task ?? "Listen to Salty"}
      </p>
    </div>
  );
}
