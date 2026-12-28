"use client";

import { useId } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { inputClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { recordPaperScore } from "@/lib/print-actions";

/**
 * A printed copy's score (docs/one-page-builder-design.md §11): the teacher
 * types the student's total as a percent, and the version if there was one.
 * It's saved as a submitted attempt noted "Paper, version 7".
 */
export function PaperScoreForm({
  courseId,
  periodTestId,
  studentId,
  name,
}: {
  courseId: string;
  periodTestId: string;
  studentId: string;
  name: string;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(recordPaperScore.bind(null, courseId, periodTestId, studentId), undefined);
  return (
    <form action={action} className="space-y-2" data-testid="paper-score">
      <p className="text-sm font-medium text-slate-900">Paper score</p>
      <p className="text-xs text-slate-500">For a printed copy: {name}&rsquo;s total. It counts as an attempt.</p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-pct`} className="block text-xs font-medium text-slate-700">
            Score (%)
          </label>
          <input id={`${id}-pct`} name="percent" type="number" min={0} max={100} step={0.01} required className={`${inputClass} w-24`} />
        </div>
        <div>
          <label htmlFor={`${id}-version`} className="block text-xs font-medium text-slate-700">
            Version (optional)
          </label>
          <input id={`${id}-version`} name="version" type="number" min={1} step={1} className={`${inputClass} w-20`} />
        </div>
      </div>
      {state?.error && (
        <p className="text-xs font-medium text-red-700" role="alert">
          {state.error}
        </p>
      )}
      {state?.saved && (
        <p className="text-xs font-medium text-emerald-700" role="status">
          ✓ Saved
        </p>
      )}
      <button type="submit" disabled={pending} aria-busy={pending} className={secondaryButtonClass}>
        {pending ? "Saving…" : "Save paper score"}
      </button>
    </form>
  );
}
