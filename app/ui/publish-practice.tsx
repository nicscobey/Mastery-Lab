"use client";

import { useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { ActionButton } from "@/app/ui/action-button";
import { AssignNow } from "@/app/ui/assign-now";
import { BrowserOnly } from "@/app/ui/assignment-forms";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { publishPractice } from "@/lib/assignment-actions";

// The practice page's Publish card (phase 7, "Assign now"). Draft: Publish,
// with an optional Assign now section that assigns it to the ticked periods
// in the same step. Published: Unpublish. One component for both, so a
// message about periods that couldn't be assigned stays after the page
// switches to Published.

export function PublishCard({
  reviewId,
  published,
  canPublish,
  periods,
  unpublish,
  children,
}: {
  reviewId: string;
  published: boolean;
  canPublish: boolean;
  /** Live periods that don't have it yet. */
  periods: { id: string; label: string }[];
  unpublish: () => Promise<{ error?: string } | undefined>;
  /** What to do before publishing (draft only). */
  children?: React.ReactNode;
}) {
  const [state, action, pending] = useActionState(publishPractice.bind(null, reviewId), undefined);
  const [assign, setAssign] = useState(false);
  const [count, setCount] = useState(0);

  const message = state?.error ? (
    <p
      role="alert"
      className={`rounded-lg px-3 py-2 text-sm ${published ? "bg-amber-50 text-amber-900" : "bg-red-50 text-red-700"}`}
      data-testid="publish-result"
    >
      {state.error}
    </p>
  ) : null;

  if (published) {
    return (
      <div className="space-y-3">
        {message}
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-slate-600">
            Published: you can assign it to periods. Unpublishing stops assigning it to more periods; periods that have it
            keep working.
          </p>
          <ActionButton action={unpublish} label="Unpublish" pendingLabel="Unpublishing…" />
        </div>
      </div>
    );
  }

  return (
    <div>
      {children}
      <BrowserOnly>
        <form action={action} className="mt-4 space-y-4" data-testid="publish-form">
          {canPublish && (
            <AssignNow kind="practice" periods={periods} assign={assign} onAssignChange={setAssign} onRowsChange={(rows) => setCount(rows.length)} />
          )}
          {message}
          <button type="submit" disabled={pending || (assign && count === 0)} aria-busy={pending} className={primaryButtonClass}>
            {pending
              ? "Publishing…"
              : assign && canPublish
                ? count === 0
                  ? "Choose a period"
                  : `Publish and assign to ${count} ${count === 1 ? "period" : "periods"}`
                : "Publish practice"}
          </button>
        </form>
      </BrowserOnly>
    </div>
  );
}
