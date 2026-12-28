"use client";

import type { Briefing } from "@/lib/labs/core/guide";

export type LabMode = "guided" | "free_play";

/**
 * The card a lab opens on, before full screen: the lab's briefing (the goal,
 * why it matters, the key ideas and the plan; Salty says it too, in guided
 * mode) and the way in. The lab page sends the student here in one mode
 * (`onlyMode`); without one (the test tools), both are offered.
 */
export function StartCard({
  title,
  briefing,
  onlyMode,
  guided = { button: "Guided, with Salty", hint: "Step by step with your lab partner" },
  freeHint,
  backHref,
  onEnter,
}: {
  title: string;
  briefing: Briefing;
  onlyMode: LabMode | null;
  /** What the guided button says, for a lab without Salty. */
  guided?: { button: string; hint: string };
  /** Under Free play: what the student gets to choose. */
  freeHint: string;
  /** Back to the lab page (when the student came from it). */
  backHref: string;
  onEnter: (mode: LabMode) => void;
}) {
  return (
    <div className="lab-scene flex min-h-0 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-gradient-to-b from-slate-800 to-brand-900 p-8 text-center">
      <div className="max-w-xl">
        <h2 className="text-2xl font-semibold text-white">{title}</h2>
        {/* The briefing every lab gives before its procedure (Salty says it too, in guided mode). */}
        <p className="mt-3 text-slate-100">{briefing.goal.text}</p>
        <div className="mt-4 rounded-lg bg-white/10 p-4 text-left text-sm text-slate-200" data-testid="lab-briefing">
          <p>{briefing.why.map((p) => p.text).join(" ")}</p>
          <dl className="mt-3 space-y-1.5">
            {briefing.ideas.map((idea) => (
              <div key={idea.term}>
                <dt className="inline font-semibold text-white">{idea.term}: </dt>
                <dd className="inline">{idea.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3">{briefing.plan.map((p) => p.text).join(" ")}</p>
        </div>
        <p className="mt-3 text-sm text-slate-300">The lab opens in full screen.</p>
        <div className="mt-6 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          {onlyMode !== "free_play" && (
            <button
              type="button"
              onClick={() => onEnter("guided")}
              className="inline-flex flex-col items-center justify-center rounded-lg bg-white px-6 py-3 text-base font-semibold text-brand-700 shadow-md transition-colors hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              data-testid="enter-lab"
            >
              {guided.button}
              <span className="text-xs font-normal text-slate-500">{guided.hint}</span>
            </button>
          )}
          {onlyMode !== "guided" && (
            <button
              type="button"
              onClick={() => onEnter("free_play")}
              className="inline-flex flex-col items-center justify-center rounded-lg px-6 py-3 text-base font-semibold text-white ring-1 ring-white/60 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              data-testid="enter-free-play"
            >
              Free play
              <span className="text-xs font-normal text-slate-300">{freeHint}</span>
            </button>
          )}
        </div>
        <p className="mt-3 text-xs text-slate-300">Press Esc to leave full screen at any time.</p>
        {onlyMode && (
          <a href={backHref} className="mt-4 inline-block text-sm font-medium text-white underline-offset-2 hover:underline" data-testid="back-to-lab-page">
            ← Back to the lab page
          </a>
        )}
      </div>
    </div>
  );
}
