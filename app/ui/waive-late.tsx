"use client";

import { useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { setLateWaiver, type WaiverKind } from "@/lib/late-policy-actions";

// Waive the class's late deduction for one student on one item (§8.1), or
// take the points off again. Logged in the database; the page refreshes.
export function WaiveLate({
  courseId,
  kind,
  itemId,
  studentId,
  waived,
}: {
  courseId: string;
  kind: WaiverKind;
  itemId: string;
  studentId: string;
  waived: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end" data-testid="waive-late">
      <button
        type="button"
        disabled={pending} aria-busy={pending}
        className="rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:text-slate-500"
        onClick={() =>
          start(async () => {
            const result = await setLateWaiver(courseId, kind, itemId, studentId, !waived);
            setError(result.error ?? null);
          })
        }
      >
        {pending ? "Saving…" : waived ? "Take the late points off again" : "Waive late deduction"}
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
