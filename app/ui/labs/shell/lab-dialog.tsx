"use client";

import { secondaryButtonClass } from "@/app/ui/form-styles";

// Dialogs and the "Your turn" nudge, the same in every lab.

/**
 * The control for the student's next step: a solid amber ring with a glow,
 * a ring that keeps spreading out from it (outline-offset, so it suits any
 * size of control) and a bouncing "Your turn" tag pointing at it (`Nudge`).
 */
export const HIGHLIGHT =
  "relative z-10 ring-4 ring-amber-400 shadow-[0_0_24px_6px_rgba(251,191,36,0.6)] outline-4 outline-amber-400 [animation:lab-nudge-ring_1.3s_ease-out_infinite] motion-reduce:[animation:none]";
export const NUDGE_CSS = `@keyframes lab-nudge-ring { from { outline-offset: 2px; outline-color: rgb(251 191 36 / 0.95); } to { outline-offset: 18px; outline-color: rgb(251 191 36 / 0); } }`;

/** A bouncing "Your turn" tag pointing at the highlighted control, from above or below it. */
export function Nudge({ from }: { from: "above" | "below" }) {
  const arrow = (
    <svg viewBox="0 0 16 10" className={`h-2.5 w-4 fill-amber-400 ${from === "below" ? "rotate-180" : ""}`} aria-hidden>
      <path d="M0 0h16L8 10z" />
    </svg>
  );
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute left-1/2 z-20 flex -translate-x-1/2 flex-col items-center animate-bounce motion-reduce:animate-none ${from === "above" ? "bottom-full mb-2" : "top-full mt-2"}`}
    >
      {from === "below" && arrow}
      <span className="rounded-full bg-amber-400 px-3 py-1 text-xs font-bold whitespace-nowrap text-brand-900 shadow-lg">Your turn</span>
      {from === "above" && arrow}
    </span>
  );
}

/** A small dialog over the lab (the Controls list, Leave lab's confirmation). */
export function LabDialog({ title, onClose, closeLabel = "Close", testId, children }: { title: string; onClose: () => void; closeLabel?: string; testId: string; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-[rgb(0_24_48/0.62)] p-4" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="paper max-h-full w-full max-w-lg overflow-auto rounded-xl border-[1.5px] border-navy bg-white shadow-2xl" data-testid={testId}>
        <div className="bar flex items-center justify-between gap-4 py-2 pr-2 pl-5">
          <h2 className="text-xl font-bold sideways:text-base">{title}</h2>
          <button type="button" onClick={onClose} autoFocus className={secondaryButtonClass} data-testid={`${testId}-close`}>
            {closeLabel}
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

/** The Controls screen (? opens it): every key, as the lab lists them. */
export function ControlsDialog({ controls, onClose }: { controls: readonly (readonly [string, string])[]; onClose: () => void }) {
  return (
    <LabDialog title="Controls" onClose={onClose} testId="controls-help">
      <p className="text-sm text-slate-600">Everything works with a trackpad alone: no right-click or mouse wheel needed.</p>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {controls.map(([keys, does]) => (
          <div key={keys} className="contents">
            <dt className="font-semibold whitespace-nowrap text-slate-900">{keys}</dt>
            <dd className="text-slate-700">{does}</dd>
          </div>
        ))}
      </dl>
    </LabDialog>
  );
}
