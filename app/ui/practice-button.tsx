"use client";

import { useActionState } from "@/app/ui/use-action-state";
import { primaryButtonClass } from "@/app/ui/form-styles";
import { startPractice } from "@/lib/practice-actions";

/** Starts (or resumes) practice for an assignment and opens it. */
export function PracticeButton({ assignmentId, resume }: { assignmentId: string; resume: boolean }) {
  const [state, action, pending] = useActionState<{ error?: string } | undefined>(
    startPractice.bind(null, assignmentId),
    undefined,
  );
  return (
    <form action={action} className="space-y-2">
      <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
        {pending ? "Opening…" : resume ? "Continue practice" : "Start practice"}
      </button>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
