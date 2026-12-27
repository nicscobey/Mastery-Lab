"use client";

import { browserZone } from "@/lib/day-later";
import { DetailsCaret } from "@/app/ui/caret";
import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { shiftAssessmentDates } from "@/lib/assessment-actions";

// The assessment page after assigning (docs/one-page-builder-design.md §6):
// the header's More menu and "Shift all dates…".

/** More ▾: a small menu of less frequent actions (Duplicate, Archive). */
export function MoreMenu({ children }: { children: React.ReactNode }) {
  return (
    <details className="group relative" data-testid="more-menu">
      <summary className={`${secondaryButtonClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`} aria-label="More actions">
        More <DetailsCaret />
      </summary>
      <div className="menu menu-sheet paper absolute right-0 z-40 mt-1 flex min-w-52 flex-col items-stretch">
        {children}
      </div>
    </details>
  );
}

/** "Shift all dates…": every period that hasn't closed moves N classes (or days) later. */
export function ShiftDates({ courseId, testId, calendar }: { courseId: string; testId: string; calendar: boolean }) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState("1");
  const [result, setResult] = useState<{ error?: string; message?: string } | null>(null);
  const [pending, start] = useTransition();
  const n = Number(count);
  const valid = Number.isInteger(n) && n >= 1 && n <= 10;
  if (!open) {
    return (
      <>
        <button type="button" className={secondaryButtonClass} onClick={() => { setResult(null); setOpen(true); }} data-testid="shift-dates">
          Shift all dates…
        </button>
        {result?.message && (
          <span role="status" className="text-sm text-emerald-700" data-testid="shift-dates-done">
            ✓ {result.message}
          </span>
        )}
      </>
    );
  }
  return (
    <div className="flex basis-full flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm" data-testid="shift-dates-form">
      <label htmlFor="shift-count">Move every period that hasn&rsquo;t closed</label>
      <input
        id="shift-count"
        type="number"
        min={1}
        max={10}
        value={count}
        onChange={(e) => setCount(e.target.value)}
        className="w-16 rounded-md border border-slate-300 px-2 py-1"
        aria-invalid={!valid || undefined}
      />
      <span>{calendar ? "class meetings later (days for periods without the school calendar)" : n === 1 ? "day later" : "days later"}</span>
      <button
        type="button"
        className={secondaryButtonClass}
        disabled={!valid || pending}
        onClick={() =>
          start(async () => {
            const r = await shiftAssessmentDates(courseId, testId, n, browserZone());
            setResult(r);
            if (!r.error) setOpen(false);
          })
        }
        data-testid="shift-dates-apply"
      >
        {pending ? "Moving…" : "Move dates"}
      </button>
      <button type="button" className="text-sm text-slate-600 underline" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {!valid && <span className="basis-full text-xs font-medium text-red-700">Pick 1 to 10.</span>}
      {result?.error && (
        <p role="alert" className="basis-full text-xs font-medium text-red-700">
          {result.error}
        </p>
      )}
    </div>
  );
}
