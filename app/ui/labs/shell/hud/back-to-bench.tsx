"use client";

import { HIGHLIGHT, Nudge } from "../lab-dialog";

/**
 * "← Back to bench" (or B), top center in any close-up, the same in every
 * lab. Esc is left alone: it leaves full screen. On a phone it sits on the
 * left under the task, clear of the save note and the Menu. `next`: it's the student's next step (nudged).
 */
export function BackToBench({ onClick, next, label = "Back to bench" }: { onClick: () => void; next: boolean; /** Where it goes, when the lab has no bench (the dissection table: the whole body). */ label?: string }) {
  return (
    <div className="absolute top-3 left-1/2 z-30 -translate-x-1/2 max-sm:top-30 max-sm:left-3 max-sm:translate-x-0">
      <button
        type="button"
        onClick={onClick}
        className={`inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-1.5 text-sm font-semibold text-brand-700 shadow-lg ring-1 ring-slate-200 hover:bg-white focus-visible:outline-2 focus-visible:outline-brand-500 ${next ? HIGHLIGHT : ""}`}
        data-testid="view-back"
      >
        ← {label}
        <kbd className="rounded bg-slate-100 px-1.5 font-sans text-xs text-slate-600 max-sm:hidden">B</kbd>
        {next && <Nudge from="below" />}
      </button>
    </div>
  );
}
